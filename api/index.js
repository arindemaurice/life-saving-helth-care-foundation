const crypto = require('crypto');

const SUPABASE_URL = (process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || '';
const ADMIN_TOKEN_SECRET = process.env.ADMIN_TOKEN_SECRET || '';
const ROHOPAY_API_KEY = process.env.ROHOPAY_API_KEY || '';
const BUCKET = 'site-media';
const MAX_IMAGE_BYTES = 3 * 1024 * 1024;

function send(res, status, payload) {
  res.status(status).json(payload);
}
function fail(res, status, message) {
  return send(res, status, { success: false, message });
}
function configReady() {
  return SUPABASE_URL && SUPABASE_SERVICE_ROLE_KEY && ADMIN_PASSWORD && ADMIN_TOKEN_SECRET;
}
function headers(extra = {}) {
  return {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: 'Bearer ' + SUPABASE_SERVICE_ROLE_KEY,
    ...extra,
  };
}
async function supabase(path, options = {}) {
  const response = await fetch(SUPABASE_URL + path, {
    ...options,
    headers: headers(options.headers || {}),
  });
  const raw = await response.text();
  let data = null;
  try { data = raw ? JSON.parse(raw) : null; } catch { data = raw; }
  if (!response.ok) {
    const message = data && (data.message || data.error_description || data.error) || 'Supabase request failed.';
    const error = new Error(message);
    error.status = response.status;
    throw error;
  }
  return data;
}
async function loadData() {
  const rows = await supabase('/rest/v1/site_data?id=eq.main&select=data');
  if (!Array.isArray(rows) || !rows[0] || !rows[0].data) {
    throw new Error('Website data row "main" was not found. Run the Supabase schema SQL first.');
  }
  const d = rows[0].data;
  return {
    activities: Array.isArray(d.activities) ? d.activities : [],
    events: Array.isArray(d.events) ? d.events : [],
    gallery: Array.isArray(d.gallery) ? d.gallery : [],
    inquiries: Array.isArray(d.inquiries) ? d.inquiries : [],
  };
}
async function saveData(data) {
  await supabase('/rest/v1/site_data?id=eq.main', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ data, updated_at: new Date().toISOString() }),
  });
}
function createToken() {
  const payload = Buffer.from(JSON.stringify({
    sub: 'admin',
    exp: Date.now() + 12 * 60 * 60 * 1000,
  })).toString('base64url');
  const signature = crypto.createHmac('sha256', ADMIN_TOKEN_SECRET).update(payload).digest('base64url');
  return payload + '.' + signature;
}
function validToken(req) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const expected = crypto.createHmac('sha256', ADMIN_TOKEN_SECRET).update(parts[0]).digest();
  let supplied;
  try { supplied = Buffer.from(parts[1], 'base64url'); } catch { return false; }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
  try {
    const payload = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
    return payload.sub === 'admin' && Number(payload.exp) > Date.now();
  } catch { return false; }
}
function bodyOf(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body || '{}');
  return {};
}
async function saveImage(dataUrl, prefix) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:image/')) {
    throw new Error('Please choose a valid image.');
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error('Unsupported image format. Use PNG, JPG, WEBP, or GIF.');
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const mime = ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
  const buffer = Buffer.from(match[2], 'base64');
  if (!buffer.length || buffer.length > MAX_IMAGE_BYTES) throw new Error('Image must be smaller than 5 MB.');
  const name = prefix + '-' + Date.now() + '-' + crypto.randomBytes(5).toString('hex') + '.' + ext;
  const response = await fetch(SUPABASE_URL + '/storage/v1/object/' + BUCKET + '/' + name, {
    method: 'POST',
    headers: headers({ 'Content-Type': mime, 'x-upsert': 'false' }),
    body: buffer,
  });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error('Image upload failed: ' + detail.slice(0, 240));
  }
  return SUPABASE_URL + '/storage/v1/object/public/' + BUCKET + '/' + name;
}
async function removeImageIfStored(url) {
  const marker = '/storage/v1/object/public/' + BUCKET + '/';
  if (!url || !url.startsWith(SUPABASE_URL + marker)) return;
  const name = url.slice((SUPABASE_URL + marker).length);
  if (!name || name.includes('..')) return;
  await supabase('/storage/v1/object/' + BUCKET, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: [name] }),
  });
}
function id(prefix) {
  return prefix + '-' + crypto.randomBytes(6).toString('hex');
}
function clean(value, fallback = '') {
  return String(value == null ? fallback : value).trim();
}
async function handleRohoPay(req, res, pathname) {
  if (!ROHOPAY_API_KEY) return fail(res, 503, 'Payments are unavailable while the payment provider account is under review.');
  if (req.method === 'POST' && pathname === '/api/rohopay/collect') {
    const b = bodyOf(req);
    const digits = clean(b.phone).replace(/\D/g, '');
    const phone = digits.startsWith('0') && digits.length >= 10 ? '256' + digits.slice(1) : digits;
    const amount = Number(b.amount);
    if (!/^256\d{9}$/.test(phone)) return fail(res, 400, 'Please enter a valid Ugandan mobile number.');
    if (!Number.isInteger(amount) || amount < 500 || amount > 10000000) return fail(res, 400, 'Amount must be between UGX 500 and UGX 10,000,000.');
    if (clean(b.currency || 'UGX').toUpperCase() !== 'UGX') return fail(res, 400, 'Only UGX payments are accepted.');
    const upstream = await fetch('https://api.rohopay.com/api/v1/collect', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + ROHOPAY_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json', 'Idempotency-Key': clean(req.headers['idempotency-key'] || crypto.randomUUID()) },
      body: JSON.stringify({ phone, amount, currency: 'UGX', description: clean(b.description, 'Life Saving Health Care Foundation Payment').slice(0, 160) }),
    });
    const data = await upstream.json().catch(() => ({ success: false, message: 'Invalid payment provider response.' }));
    return send(res, upstream.status, data);
  }
  if (req.method === 'GET' && pathname.startsWith('/api/rohopay/transactions/')) {
    const reference = pathname.slice('/api/rohopay/transactions/'.length);
    if (!reference) return fail(res, 400, 'Missing transaction reference.');
    const upstream = await fetch('https://api.rohopay.com/api/v1/transactions/' + encodeURIComponent(decodeURIComponent(reference)), {
      headers: { Authorization: 'Bearer ' + ROHOPAY_API_KEY, Accept: 'application/json' },
    });
    const data = await upstream.json().catch(() => ({ success: false, message: 'Invalid payment provider response.' }));
    return send(res, upstream.status, data);
  }
  return fail(res, 404, 'Unknown RohoPay proxy endpoint.');
}
module.exports = async function handler(req, res) {
  try {
    const requestUrl = new URL(req.url, 'https://vercel.invalid');
    const pathname = requestUrl.searchParams.get('route') ? '/api/' + requestUrl.searchParams.get('route') : requestUrl.pathname;
    if (!configReady()) return fail(res, 500, 'Server configuration is incomplete. Check the required Vercel environment variables.');
    if (pathname.startsWith('/api/rohopay/')) return await handleRohoPay(req, res, pathname);
    if (req.method === 'GET' && pathname === '/api/site-data') {
      const data = await loadData();
      return send(res, 200, { activities: data.activities, events: data.events, gallery: data.gallery });
    }
    if (req.method === 'POST' && pathname === '/api/inquiries') {
      const b = bodyOf(req);
      const name = clean(b.name), contact = clean(b.contact), subject = clean(b.subject, 'General Inquiry'), message = clean(b.message);
      if (!name || !contact || !message) return fail(res, 400, 'Name, contact, and message are required.');
      const data = await loadData();
      const inquiry = { id: id('inq'), name, contact, subject, message, status: 'new', createdAt: new Date().toISOString() };
      data.inquiries.unshift(inquiry);
      await saveData(data);
      return send(res, 201, { success: true, inquiry });
    }
    if (req.method === 'POST' && pathname === '/api/admin/login') {
      const b = bodyOf(req);
      if (typeof b.password !== 'string' || b.password !== ADMIN_PASSWORD) return fail(res, 401, 'Invalid administrator password.');
      return send(res, 200, { success: true, token: createToken() });
    }
    if (pathname.startsWith('/api/admin/')) {
      if (!validToken(req)) return fail(res, 401, 'Unauthorized. Please log in.');
      if (req.method === 'GET' && pathname === '/api/admin/overview') {
        return send(res, 200, { success: true, data: await loadData() });
      }
      const routes = [
        { key: 'activities', prefix: 'act', label: 'Activity' },
        { key: 'events', prefix: 'evt', label: 'Event' },
        { key: 'gallery', prefix: 'gal', label: 'Photo' },
        { key: 'inquiries', prefix: 'inq', label: 'Inquiry' },
      ];
      for (const route of routes) {
        const base = '/api/admin/' + route.key;
        if (req.method === 'POST' && pathname === base && route.key !== 'inquiries') {
          const b = bodyOf(req);
          const data = await loadData();
          let item;
          if (route.key === 'activities') {
            const title = clean(b.title), description = clean(b.description);
            if (!title || !description) return fail(res, 400, 'Title and description are required.');
            const image = b.imageData ? await saveImage(b.imageData, 'activity') : clean(b.image);
            item = { id: id('act'), category: clean(b.category, 'Community Care'), title, description, schedule: clean(b.schedule, 'Ongoing Activity'), image, createdAt: new Date().toISOString() };
          } else if (route.key === 'events') {
            const title = clean(b.title), description = clean(b.description);
            if (!title || !description) return fail(res, 400, 'Event title and description are required.');
            const image = b.imageData ? await saveImage(b.imageData, 'event') : clean(b.image);
            item = { id: id('evt'), title, date: clean(b.date), location: clean(b.location, 'Life Saving Medical Center, Wakiso'), description, image, createdAt: new Date().toISOString() };
          } else {
            const title = clean(b.title);
            if (!title || !b.imageData) return fail(res, 400, 'Photo and caption are required.');
            const image = await saveImage(b.imageData, 'gallery');
            item = { id: id('gal'), title, category: clean(b.category, 'Gallery'), image, createdAt: new Date().toISOString() };
          }
          data[route.key].unshift(item);
          await saveData(data);
          return send(res, 201, { success: true, item });
        }
        const match = pathname.match(new RegExp('^' + base + '/([^/]+)$'));
        if (match) {
          const itemId = decodeURIComponent(match[1]);
          const data = await loadData();
          const list = data[route.key];
          const index = list.findIndex(item => item.id === itemId);
          if (route.key === 'inquiries' && req.method === 'PATCH') {
            if (index < 0) return fail(res, 404, 'Inquiry not found.');
            const b = bodyOf(req);
            list[index].status = clean(b.status, 'reviewed');
            await saveData(data);
            return send(res, 200, { success: true, item: list[index] });
          }
          if (req.method === 'DELETE') {
            if (index < 0 && route.key !== 'inquiries') return fail(res, 404, route.label + ' not found.');
            if (index >= 0 && route.key !== 'inquiries') await removeImageIfStored(list[index].image);
            data[route.key] = list.filter(item => item.id !== itemId);
            await saveData(data);
            return send(res, 200, { success: true });
          }
        }
      }
    }
    return fail(res, 404, 'API endpoint not found.');
  } catch (error) {
    console.error('API error:', error);
    return fail(res, error.status || 400, error.message || 'Request failed.');
  }
};
