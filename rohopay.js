/**
 * RohoPay Payment Gateway Client
 * Project ID: 770f4fa9-913c-47ef-b1ae-816639f63198
 */
const ROHOPAY_CONFIG = {
  proxyBaseUrl: '/api/rohopay',
  apiBaseUrl: 'https://api.rohopay.com/api/v1',
  projectId: '770f4fa9-913c-47ef-b1ae-816639f63198',
  apiKey: 'test_bdd497a1f0af242f8b215646b9024a83715e844ef3e7dd940f0293b129e6b2c3',
  currency: 'UGX',
};

function getRohoPayEndpoint(path) {
  const isHttpServer =
    typeof window !== 'undefined' &&
    (window.location.protocol === 'http:' || window.location.protocol === 'https:');
  return isHttpServer
    ? `${ROHOPAY_CONFIG.proxyBaseUrl}${path}`
    : `${ROHOPAY_CONFIG.apiBaseUrl}${path}`;
}

/**
 * Normalizes a Ugandan phone number to international format without '+' (e.g. 2567XXXXXXXX).
 * Preserves already-formatted international numbers (256..., 254..., 255..., 250...).
 */
function normalizePhoneNumber(rawPhone) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0') && digits.length >= 10) {
    return '256' + digits.slice(1);
  }
  return digits;
}

/**
 * Generates a UUID v4 idempotency key for safe request retries.
 */
function createIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'roho-' + Date.now() + '-' + Math.random().toString(36).slice(2, 10);
}

/**
 * Initiates a Mobile Money collection via RohoPay.
 * @param {Object} params
 * @param {string} params.phone - Customer phone number
 * @param {number} params.amount - Amount in UGX
 * @param {string} params.description - Payment description
 */
async function rohopayCollect({ phone, amount, description }) {
  const normalizedPhone = normalizePhoneNumber(phone);
  if (!normalizedPhone || normalizedPhone.length < 10) {
    throw new Error('Please enter a valid phone number (e.g. 07XXXXXXXX or 2567XXXXXXXX).');
  }

  const numericAmount = Number(amount);
  if (!Number.isFinite(numericAmount) || numericAmount < 500) {
    throw new Error('Please enter a valid amount of at least UGX 500.');
  }

  let response;
  try {
    response = await fetch(getRohoPayEndpoint('/collect'), {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${ROHOPAY_CONFIG.apiKey}`,
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'Idempotency-Key': createIdempotencyKey(),
      },
      body: JSON.stringify({
        phone: normalizedPhone,
        amount: numericAmount,
        currency: ROHOPAY_CONFIG.currency,
        description: description || 'Life Saving Health Care Foundation Payment',
      }),
    });
  } catch (err) {
    throw new Error('Could not reach the payment server. Please make sure the local Node server (server.js) is running.');
  }

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    const message =
      payload.message ||
      payload.error ||
      (Array.isArray(payload.errors) && payload.errors[0]?.message) ||
      `Payment request failed (HTTP ${response.status}).`;
    throw new Error(message);
  }

  return payload.data || payload;
}

/**
 * Fetches the current status of a RohoPay transaction by reference.
 * @param {string} reference
 */
async function rohopayGetTransaction(reference) {
  const response = await fetch(
    getRohoPayEndpoint(`/transactions/${encodeURIComponent(reference)}`),
    {
      method: 'GET',
      headers: {
        'Authorization': `Bearer ${ROHOPAY_CONFIG.apiKey}`,
        'Accept': 'application/json',
      },
    }
  );

  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload.success === false) {
    throw new Error(payload.message || `Unable to verify transaction (${response.status}).`);
  }

  return payload.data || payload;
}

/**
 * Polls transaction status until terminal state (successful / failed) or timeout.
 */
async function rohopayPollTransaction(reference, { maxAttempts = 10, intervalMs = 2500, onUpdate } = {}) {
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    if (attempt > 0) {
      await new Promise((resolve) => setTimeout(resolve, intervalMs));
    }
    const tx = await rohopayGetTransaction(reference);
    if (typeof onUpdate === 'function') {
      onUpdate(tx);
    }
    const status = String(tx.status || '').toLowerCase();
    if (status === 'successful' || status === 'success' || status === 'completed' || status === 'failed' || status === 'cancelled') {
      return tx;
    }
  }
  return null;
}
