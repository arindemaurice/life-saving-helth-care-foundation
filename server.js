const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Pool } = require('pg');

const PORT = process.env.PORT || 8000;
const ROOT_DIR = __dirname;
const DATA_DIR = path.join(ROOT_DIR, 'data');
const DATA_FILE = path.join(DATA_DIR, 'site-data.json');
const UPLOADS_DIR = path.join(ROOT_DIR, 'uploads');
const PUBLIC_HTML_FILES = new Set([
  'index.html',
  'about.html',
  'admin.html',
  'blog.html',
  'donate.html',
  'insurance.html',
  'sitemap.xml',
  'robots.txt',
]);
const PUBLIC_ASSET_ROOT_FILES = new Set([
  'back.jpg',
  'life logo.jpg',
  'outreach vid.mp4',
  'rohopay.js',
  'site.js',
  'styles.css',
  'tailwind.generated.css',
]);
const PUBLIC_ASSET_DIRS = new Set(['audio', 'images', 'uploads']);
const PAYMENT_RATE_LIMIT_WINDOW_MS = 60 * 1000;
const PAYMENT_RATE_LIMIT_MAX = 10;
const paymentRequestLog = new Map();
const DATABASE_CONNECTION_STRING = process.env.DATABASE_URL || process.env.NEON_DATABASE_URL || process.env.POSTGRES_URL || process.env.POSTGRESQL_URL || '';
const databasePool = DATABASE_CONNECTION_STRING ? new Pool({ connectionString: DATABASE_CONNECTION_STRING, ssl: { rejectUnauthorized: false }, max: 5 }) : null;
let paymentTableReady;
function ensurePaymentTable() {
  if (!databasePool) throw new Error('Payment database is not configured.');
  if (!paymentTableReady) paymentTableReady = databasePool.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id BIGSERIAL PRIMARY KEY,
      provider_reference TEXT UNIQUE NOT NULL,
      payment_type TEXT NOT NULL CHECK (payment_type IN ('donation','insurance','appointment')),
      customer_name TEXT NOT NULL DEFAULT '',
      phone TEXT NOT NULL,
      amount_ugx INTEGER NOT NULL,
      currency TEXT NOT NULL DEFAULT 'UGX',
      description TEXT NOT NULL DEFAULT '',
      service_date TEXT NOT NULL DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','successful','failed')),
      provider_response JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      paid_at TIMESTAMPTZ
    )
  `);
  return paymentTableReady.catch((err) => { paymentTableReady = null; throw err; });
}
function normalizedPaymentStatus(value) {
  const status = String(value || '').toLowerCase();
  if (['successful','success','completed','paid'].includes(status)) return 'successful';
  if (['failed','cancelled','canceled','rejected','expired'].includes(status)) return 'failed';
  return 'pending';
}
function providerReference(data) {
  return data?.reference || data?.transaction_reference || data?.transactionReference || data?.transaction_id || data?.id || data?.data?.reference || data?.data?.transaction_id || '';
}

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD;
if (!ADMIN_PASSWORD) {
  throw new Error('Missing required ADMIN_PASSWORD environment variable.');
}
const activeTokens = new Set();

const ROHOPAY_API_BASE = 'https://api.rohopay.com/api/v1';
// Payments remain unavailable until the live provider credentials are configured.
const ROHOPAY_API_KEY = process.env.ROHOPAY_API_KEY || process.env.ROHOPAY_TEST_API_KEY || process.env.ROHOPAY_SECRET_KEY || '';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.mp4': 'video/mp4',
  '.ico': 'image/x-icon',
};

const DEFAULT_SITE_DATA = {
  activities: [
    {
      id: 'act-1',
      category: 'Maternal Follow-up',
      title: 'Visiting Mothers Post-Delivery',
      description:
        'Our nursing and midwife team conducts follow-up home visits for mothers who gave birth at our facility to monitor postpartum recovery, offer newborn checks, and support breastfeeding success.',
      schedule: 'Regular Ongoing Activity',
      image: 'images/mmertanal.webp',
      createdAt: '2026-01-10T08:00:00.000Z',
    },
    {
      id: 'act-2',
      category: 'Child Immunization',
      title: 'Vaccinating Young Babies',
      description:
        'Protecting the next generation through routine and free infant vaccination drives. We maintain full cold-chain safety to ensure every child gets key protection on schedule.',
      schedule: 'Weekly Immunization Drives',
      image: 'images/immunization.jpg',
      createdAt: '2026-01-12T08:00:00.000Z',
    },
  ],
  events: [
    {
      id: 'evt-1',
      title: 'Free Community Health Camp',
      date: '2026-11-28',
      location: 'Life Saving Medical Center, Wakiso',
      description:
        'Free health checkups, dental screening, general consultations, and child wellness reviews for families across Wakiso District.',
      image: 'images/banner.jpg',
      createdAt: '2026-01-15T08:00:00.000Z',
    },
  ],
  gallery: [
    {
      id: 'gal-1',
      title: 'Community health camp student screenings',
      category: 'Outreach',
      image: 'images/under tree.jpg',
      createdAt: '2026-01-05T08:00:00.000Z',
    },
    {
      id: 'gal-2',
      title: 'Classroom health consultation sessions',
      category: 'School Health',
      image: 'images/check up.jpg',
      createdAt: '2026-01-06T08:00:00.000Z',
    },
    {
      id: 'gal-3',
      title: 'Issuing health assessment feedback forms',
      category: 'School Health',
      image: 'images/students form.jpg',
      createdAt: '2026-01-07T08:00:00.000Z',
    },
  ],
  inquiries: [],
};

function ensureStorage() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(DATA_FILE, JSON.stringify(DEFAULT_SITE_DATA, null, 2), 'utf8');
  }
}

function readSiteData() {
  ensureStorage();
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
    return {
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      events: Array.isArray(parsed.events) ? parsed.events : [],
      gallery: Array.isArray(parsed.gallery) ? parsed.gallery : [],
      inquiries: Array.isArray(parsed.inquiries) ? parsed.inquiries : [],
    };
  } catch {
    return { ...DEFAULT_SITE_DATA };
  }
}

function writeSiteData(data) {
  ensureStorage();
  fs.writeFileSync(DATA_FILE, JSON.stringify(data, null, 2), 'utf8');
}

function upsertPaymentInquiry(payment) {
  const data = readSiteData();
  const existing = data.inquiries.find((item) => item.isPayment && item.reference === payment.reference);
  const inquiry = {
    id: existing?.id || `payment-${crypto.createHash('sha256').update(String(payment.reference)).digest('hex').slice(0, 20)}`,
    isPayment: true,
    name: payment.customerName || existing?.name || 'Customer',
    contact: payment.phone || existing?.contact || '',
    subject: `Payment — ${payment.paymentType || existing?.paymentType || 'donation'}`,
    message: [
      `Amount: UGX ${Number(payment.amount ?? existing?.amount ?? 0).toLocaleString('en-UG')}`,
      payment.description || existing?.description || '',
      payment.serviceDate || existing?.serviceDate ? `Service date: ${payment.serviceDate || existing?.serviceDate}` : '',
      `RohoPay reference: ${String(payment.reference)}`
    ].filter(Boolean).join(' | '),
    reference: String(payment.reference),
    paymentType: payment.paymentType || existing?.paymentType || 'donation',
    amount: Number(payment.amount ?? existing?.amount ?? 0),
    description: payment.description || existing?.description || '',
    serviceDate: payment.serviceDate || existing?.serviceDate || '',
    paymentStatus: payment.status || existing?.paymentStatus || 'pending',
    status: (payment.status || existing?.paymentStatus) === 'successful' ? 'paid' : (payment.status || existing?.paymentStatus || 'pending'),
    createdAt: existing?.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString()
  };
  if (existing) Object.assign(existing, inquiry);
  else data.inquiries.unshift(inquiry);
  writeSiteData(data);
}

function updatePaymentInquiryStatus(reference, status) {
  const data = readSiteData();
  const item = data.inquiries.find((entry) => entry.isPayment && entry.reference === String(reference));
  if (item) {
    item.paymentStatus = status;
    item.status = status === 'successful' ? 'paid' : status;
    item.updatedAt = new Date().toISOString();
    if (status === 'successful') item.paidAt = item.updatedAt;
    writeSiteData(data);
  }
}

function saveBase64Image(dataUrl, prefix = 'img') {
  if (!dataUrl || typeof dataUrl !== 'string') return '';
  if (!dataUrl.startsWith('data:image/')) {
    return dataUrl;
  }
  const match = dataUrl.match(/^data:image\/(png|jpeg|jpg|webp|gif);base64,(.+)$/i);
  if (!match) {
    throw new Error('Unsupported image format. Please upload PNG, JPG, WEBP, or GIF.');
  }
  const ext = match[1].toLowerCase() === 'jpeg' ? 'jpg' : match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 5 * 1024 * 1024) {
    throw new Error('Image is too large (max 5 MB).');
  }
  const fileName = `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}.${ext}`;
  ensureStorage();
  fs.writeFileSync(path.join(UPLOADS_DIR, fileName), buffer);
  return `uploads/${fileName}`;
}

function removeUploadedFileIfLocal(imagePath) {
  if (!imagePath || typeof imagePath !== 'string') return;
  if (!imagePath.startsWith('uploads/')) return;
  const target = path.resolve(ROOT_DIR, imagePath);
  if (target.startsWith(UPLOADS_DIR) && fs.existsSync(target)) {
    fs.unlink(target, () => {});
  }
}

function sendJson(res, statusCode, data) {
  res.writeHead(statusCode, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

function readRequestBody(req, maxBytes = 8 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Request payload too large.'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function isAuthorizedAdmin(req) {
  const auth = req.headers['authorization'] || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  return Boolean(token && activeTokens.has(token));
}

async function handleRohoPayProxy(req, res, urlPath) {
  if (!ROHOPAY_API_KEY) {
    sendJson(res, 503, { success: false, message: 'Payments are temporarily unavailable while the payment provider account is being approved.' });
    return;
  }
  try {
    if (req.method === 'POST' && urlPath === '/api/rohopay/collect') {
      const rawBody = await readRequestBody(req, 64 * 1024);
      let body;
      try {
        body = JSON.parse(rawBody || '{}');
      } catch {
        sendJson(res, 400, { success: false, message: 'Invalid JSON payment request.' });
        return;
      }
      const phoneDigits = String(body.phone || '').replace(/\D/g, '');
      const phone = phoneDigits.startsWith('0') && phoneDigits.length >= 10
        ? '256' + phoneDigits.slice(1)
        : phoneDigits;
      if (!/^256\d{9}$/.test(phone)) {
        sendJson(res, 400, { success: false, message: 'Please enter a valid Ugandan mobile number.' });
        return;
      }
      const amount = Number(body.amount);
      if (!Number.isInteger(amount) || amount < 500 || amount > 10000000) {
        sendJson(res, 400, { success: false, message: 'Amount must be a whole number between UGX 500 and UGX 10,000,000.' });
        return;
      }
      if (String(body.currency || 'UGX').toUpperCase() !== 'UGX') {
        sendJson(res, 400, { success: false, message: 'Only UGX payments are accepted.' });
        return;
      }
      const description = String(body.description || 'Life Saving Health Care Foundation Payment').trim().slice(0, 160);
      const paymentType = String(body.paymentType || 'donation').toLowerCase();
      const customerName = String(body.customerName || '').trim().slice(0, 100);
      const serviceDate = String(body.serviceDate || '').trim().slice(0, 40);
      if (!['donation', 'insurance', 'appointment'].includes(paymentType)) {
        sendJson(res, 400, { success: false, message: 'Invalid payment category.' });
        return;
      }
      const now = Date.now();
      for (const [ip, times] of paymentRequestLog.entries()) {
        const activeTimes = times.filter((time) => now - time < PAYMENT_RATE_LIMIT_WINDOW_MS);
        if (activeTimes.length) {
          paymentRequestLog.set(ip, activeTimes);
        } else {
          paymentRequestLog.delete(ip);
        }
      }
      if (paymentRequestLog.size >= 10000) {
        sendJson(res, 429, { success: false, message: 'Payment service is temporarily busy. Please try again shortly.' });
        return;
      }
      const clientIp = req.socket.remoteAddress || 'unknown';
      const requestTimes = (paymentRequestLog.get(clientIp) || []).filter((time) => now - time < PAYMENT_RATE_LIMIT_WINDOW_MS);
      if (requestTimes.length >= PAYMENT_RATE_LIMIT_MAX) {
        sendJson(res, 429, { success: false, message: 'Too many payment requests. Please try again shortly.' });
        return;
      }
      requestTimes.push(now);
      paymentRequestLog.set(clientIp, requestTimes);

      const idempotencyKey = req.headers['idempotency-key'] || crypto.randomUUID();
      const upstream = await fetch(`${ROHOPAY_API_BASE}/collect`, {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${ROHOPAY_API_KEY}`,
          'Content-Type': 'application/json',
          'Accept': 'application/json',
          'Idempotency-Key': String(idempotencyKey),
        },
        body: JSON.stringify({
          phone,
          amount,
          currency: 'UGX',
          description,
        }),
      });
      const text = await upstream.text();
      let providerPayload = {};
      try { providerPayload = JSON.parse(text || '{}'); } catch { providerPayload = { message: 'Unparseable provider response' }; }
      if (upstream.ok) {
        const data = providerPayload.data || providerPayload;
        const reference = providerReference(data);
        if (reference) {
          const initialStatus = normalizedPaymentStatus(data.status || providerPayload.status);
          upsertPaymentInquiry({ reference, paymentType, customerName, phone, amount, description, serviceDate, status: initialStatus });
          const safeResponse = { success: providerPayload.success, status: data.status || providerPayload.status || 'pending', reference };
          if (databasePool) {
            try {
              await ensurePaymentTable();
              await databasePool.query(
                `INSERT INTO payment_transactions (provider_reference, payment_type, customer_name, phone, amount_ugx, description, service_date, status, provider_response, paid_at)
                 VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,CASE WHEN $8='successful' THEN NOW() ELSE NULL END)
                 ON CONFLICT (provider_reference) DO UPDATE SET updated_at=NOW(), provider_response=EXCLUDED.provider_response`,
                [String(reference), paymentType, customerName, phone, amount, description, serviceDate, normalizedPaymentStatus(data.status || providerPayload.status), JSON.stringify(safeResponse)]
              );
            } catch (dbErr) {
              console.error('Payment started with RohoPay, but Neon recording failed:', dbErr.message);
            }
          }
        } else {
          console.error('RohoPay accepted collection but returned no transaction reference; payment was not recorded.');
        }
      }
      res.writeHead(upstream.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
      return;
    }

    if (req.method === 'GET' && urlPath.startsWith('/api/rohopay/transactions/')) {
      const reference = urlPath.slice('/api/rohopay/transactions/'.length);
      if (!reference) {
        sendJson(res, 400, { success: false, message: 'Missing transaction reference.' });
        return;
      }
      const upstream = await fetch(
        `${ROHOPAY_API_BASE}/transactions/${encodeURIComponent(decodeURIComponent(reference))}`,
        {
          method: 'GET',
          headers: {
            'Authorization': `Bearer ${ROHOPAY_API_KEY}`,
            'Accept': 'application/json',
          },
        }
      );
      const text = await upstream.text();
      if (upstream.ok) {
        try {
          const payload = JSON.parse(text || '{}');
          const data = payload.data || payload;
          const status = normalizedPaymentStatus(data.status || payload.status);
          updatePaymentInquiryStatus(reference, status);
          if (databasePool) {
            await ensurePaymentTable();
            await databasePool.query(
              `UPDATE payment_transactions SET status=$1, updated_at=NOW(), paid_at=CASE WHEN $1='successful' THEN COALESCE(paid_at,NOW()) ELSE paid_at END, provider_response=$2::jsonb WHERE provider_reference=$3`,
              [status, JSON.stringify({ status: data.status || payload.status || 'pending', reference: String(reference) }), String(decodeURIComponent(reference))]
            );
          }
        } catch (dbErr) {
          console.error('Could not update payment status in database:', dbErr.message);
        }
      }
      res.writeHead(upstream.status, { 'Content-Type': 'application/json; charset=utf-8' });
      res.end(text);
      return;
    }

    sendJson(res, 404, { success: false, message: 'Unknown RohoPay proxy endpoint.' });
  } catch (err) {
    sendJson(res, 502, { success: false, message: err.message || 'Upstream RohoPay request failed.' });
  }
}

async function handleApiRequest(req, res, urlPath) {
  try {
    // Public site data
    if (req.method === 'GET' && urlPath === '/api/site-data') {
      const data = readSiteData();
      sendJson(res, 200, {
        activities: data.activities,
        events: data.events,
        gallery: data.gallery,
      });
      return;
    }

    // Public inquiry submission
    if (req.method === 'POST' && urlPath === '/api/inquiries') {
      const body = JSON.parse((await readRequestBody(req, 512 * 1024)) || '{}');
      const name = String(body.name || '').trim();
      const contact = String(body.contact || '').trim();
      const subject = String(body.subject || 'General Inquiry').trim();
      const message = String(body.message || '').trim();
      if (!name || !contact || !message) {
        sendJson(res, 400, { success: false, message: 'Name, contact, and message are required.' });
        return;
      }
      const data = readSiteData();
      const inquiry = {
        id: 'inq-' + crypto.randomBytes(4).toString('hex'),
        name,
        contact,
        subject,
        message,
        status: 'new',
        createdAt: new Date().toISOString(),
      };
      data.inquiries.unshift(inquiry);
      writeSiteData(data);
      sendJson(res, 201, { success: true, inquiry });
      return;
    }

    // Admin login
    if (req.method === 'POST' && urlPath === '/api/admin/login') {
      const body = JSON.parse((await readRequestBody(req, 64 * 1024)) || '{}');
      if (String(body.password || '') !== ADMIN_PASSWORD) {
        sendJson(res, 401, { success: false, message: 'Invalid administrator password.' });
        return;
      }
      const token = crypto.randomBytes(24).toString('hex');
      activeTokens.add(token);
      sendJson(res, 200, { success: true, token });
      return;
    }

    // Protected admin endpoints
    if (urlPath.startsWith('/api/admin/')) {
      if (!isAuthorizedAdmin(req)) {
        sendJson(res, 401, { success: false, message: 'Unauthorized. Please log in.' });
        return;
      }

      if (req.method === 'GET' && urlPath === '/api/admin/overview') {
        const data = readSiteData();
        let paymentInquiries = [];
        if (databasePool) {
          try {
            await ensurePaymentTable();
            const result = await databasePool.query(
              `SELECT id, provider_reference, payment_type, customer_name, phone, amount_ugx, currency, description, service_date, status, created_at, paid_at
               FROM payment_transactions
               ORDER BY created_at DESC
               LIMIT 200`
            );
            paymentInquiries = result.rows.map((payment) => ({
              id: `payment-${payment.id}`,
              isPayment: true,
              name: payment.customer_name || 'Customer',
              contact: payment.phone || '',
              subject: `Payment — ${payment.payment_type}`,
              message: [
                `Amount: ${payment.currency || 'UGX'} ${Number(payment.amount_ugx).toLocaleString('en-UG')}`,
                payment.description || '',
                payment.service_date ? `Appointment date: ${payment.service_date}` : '',
                `RohoPay reference: ${payment.provider_reference}`
              ].filter(Boolean).join(' | '),
              reference: payment.provider_reference,
              paymentType: payment.payment_type,
              paymentStatus: payment.status,
              status: payment.status === 'successful' ? 'paid' : payment.status,
              createdAt: payment.paid_at || payment.created_at
            }));
          } catch (paymentReadError) {
            console.error('Could not load payment inquiries for admin:', paymentReadError.message);
          }
        }
        const paymentRefs = new Set(paymentInquiries.map((item) => item.reference));
        const fallbackPayments = data.inquiries.filter((item) => item.isPayment && !paymentRefs.has(item.reference));
        const ordinaryInquiries = data.inquiries.filter((item) => !item.isPayment);
        data.inquiries = [...paymentInquiries, ...fallbackPayments, ...ordinaryInquiries].sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0));
        sendJson(res, 200, { success: true, data });
        return;
      }

      // Activities
      if (req.method === 'POST' && urlPath === '/api/admin/activities') {
        const body = JSON.parse((await readRequestBody(req)) || '{}');
        const title = String(body.title || '').trim();
        const description = String(body.description || '').trim();
        if (!title || !description) {
          sendJson(res, 400, { success: false, message: 'Title and description are required.' });
          return;
        }
        const image = body.imageData
          ? saveBase64Image(body.imageData, 'activity')
          : String(body.image || '').trim();
        const data = readSiteData();
        const item = {
          id: 'act-' + crypto.randomBytes(4).toString('hex'),
          category: String(body.category || 'Community Care').trim(),
          title,
          description,
          schedule: String(body.schedule || 'Ongoing Activity').trim(),
          image,
          createdAt: new Date().toISOString(),
        };
        data.activities.unshift(item);
        writeSiteData(data);
        sendJson(res, 201, { success: true, item });
        return;
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/admin/activities/')) {
        const id = urlPath.slice('/api/admin/activities/'.length);
        const data = readSiteData();
        const target = data.activities.find((a) => a.id === id);
        if (!target) {
          sendJson(res, 404, { success: false, message: 'Activity not found.' });
          return;
        }
        removeUploadedFileIfLocal(target.image);
        data.activities = data.activities.filter((a) => a.id !== id);
        writeSiteData(data);
        sendJson(res, 200, { success: true });
        return;
      }

      // Events
      if (req.method === 'POST' && urlPath === '/api/admin/events') {
        const body = JSON.parse((await readRequestBody(req)) || '{}');
        const title = String(body.title || '').trim();
        const description = String(body.description || '').trim();
        if (!title || !description) {
          sendJson(res, 400, { success: false, message: 'Event title and description are required.' });
          return;
        }
        const image = body.imageData
          ? saveBase64Image(body.imageData, 'event')
          : String(body.image || '').trim();
        const data = readSiteData();
        const item = {
          id: 'evt-' + crypto.randomBytes(4).toString('hex'),
          title,
          date: String(body.date || '').trim(),
          location: String(body.location || 'Life Saving Medical Center, Wakiso').trim(),
          description,
          image,
          createdAt: new Date().toISOString(),
        };
        data.events.unshift(item);
        writeSiteData(data);
        sendJson(res, 201, { success: true, item });
        return;
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/admin/events/')) {
        const id = urlPath.slice('/api/admin/events/'.length);
        const data = readSiteData();
        const target = data.events.find((e) => e.id === id);
        if (!target) {
          sendJson(res, 404, { success: false, message: 'Event not found.' });
          return;
        }
        removeUploadedFileIfLocal(target.image);
        data.events = data.events.filter((e) => e.id !== id);
        writeSiteData(data);
        sendJson(res, 200, { success: true });
        return;
      }

      // Gallery
      if (req.method === 'POST' && urlPath === '/api/admin/gallery') {
        const body = JSON.parse((await readRequestBody(req)) || '{}');
        const title = String(body.title || '').trim();
        if (!title || !body.imageData) {
          sendJson(res, 400, { success: false, message: 'Photo and caption are required.' });
          return;
        }
        const image = saveBase64Image(body.imageData, 'gallery');
        const data = readSiteData();
        const item = {
          id: 'gal-' + crypto.randomBytes(4).toString('hex'),
          title,
          category: String(body.category || 'Gallery').trim(),
          image,
          createdAt: new Date().toISOString(),
        };
        data.gallery.unshift(item);
        writeSiteData(data);
        sendJson(res, 201, { success: true, item });
        return;
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/admin/gallery/')) {
        const id = urlPath.slice('/api/admin/gallery/'.length);
        const data = readSiteData();
        const target = data.gallery.find((g) => g.id === id);
        if (!target) {
          sendJson(res, 404, { success: false, message: 'Photo not found.' });
          return;
        }
        removeUploadedFileIfLocal(target.image);
        data.gallery = data.gallery.filter((g) => g.id !== id);
        writeSiteData(data);
        sendJson(res, 200, { success: true });
        return;
      }

      // Inquiries
      if (req.method === 'PATCH' && urlPath.startsWith('/api/admin/inquiries/')) {
        const id = urlPath.slice('/api/admin/inquiries/'.length);
        const body = JSON.parse((await readRequestBody(req, 64 * 1024)) || '{}');
        const data = readSiteData();
        const item = data.inquiries.find((i) => i.id === id);
        if (!item) {
          sendJson(res, 404, { success: false, message: 'Inquiry not found.' });
          return;
        }
        item.status = String(body.status || 'reviewed');
        writeSiteData(data);
        sendJson(res, 200, { success: true, item });
        return;
      }

      if (req.method === 'DELETE' && urlPath.startsWith('/api/admin/inquiries/')) {
        const id = urlPath.slice('/api/admin/inquiries/'.length);
        const data = readSiteData();
        data.inquiries = data.inquiries.filter((i) => i.id !== id);
        writeSiteData(data);
        sendJson(res, 200, { success: true });
        return;
      }
    }

    sendJson(res, 404, { success: false, message: 'API endpoint not found.' });
  } catch (err) {
    sendJson(res, 400, { success: false, message: err.message || 'Invalid request.' });
  }
}

function handleStaticFile(req, res, urlPath) {
  let cleanPath;
  try {
    cleanPath = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end('Bad Request');
    return;
  }
  const relativePath = cleanPath === '/' ? 'index.html' : cleanPath.replace(/^\/+/, '');
  if (relativePath.includes('\\') || relativePath.split(/[\\/]/).includes('..')) {
    res.writeHead(403, { 'X-Content-Type-Options': 'nosniff' });
    res.end('Forbidden');
    return;
  }
  const normalizedRelative = path.normalize(relativePath).replace(/\\/g, '/');
  const isPublicRootFile =
    PUBLIC_HTML_FILES.has(normalizedRelative) ||
    PUBLIC_ASSET_ROOT_FILES.has(normalizedRelative);
  const isPublicAsset = Array.from(PUBLIC_ASSET_DIRS).some((dir) =>
    normalizedRelative === dir || normalizedRelative.startsWith(dir + '/')
  );
  if (!isPublicRootFile && !isPublicAsset) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    res.end('Not Found');
    return;
  }

  const fullPath = path.resolve(ROOT_DIR, relativePath);
  const publicBoundary = ROOT_DIR + path.sep;
  if (fullPath !== path.join(ROOT_DIR, 'index.html') && !fullPath.startsWith(publicBoundary)) {
    res.writeHead(403, { 'X-Content-Type-Options': 'nosniff' });
    res.end('Forbidden');
    return;
  }

  fs.stat(fullPath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Not Found');
      return;
    }
    const ext = path.extname(fullPath).toLowerCase();
    res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
    fs.createReadStream(fullPath).pipe(res);
  });
}

ensureStorage();

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  if (urlPath.startsWith('/api/rohopay/')) {
    handleRohoPayProxy(req, res, urlPath);
    return;
  }
  if (urlPath.startsWith('/api/')) {
    handleApiRequest(req, res, urlPath);
    return;
  }
  handleStaticFile(req, res, req.url || '/');
});

server.listen(PORT, () => {
  console.log(`Server running at http://localhost:${PORT}`);
});
