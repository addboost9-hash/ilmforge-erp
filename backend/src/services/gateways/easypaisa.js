/**
 * Easypaisa hosted checkout ("Easypay", redirect method).
 *
 *   1  The parent's browser posts the order to Easypay (Index.jsf). The order
 *      is sealed in merchantHashedReq: the fields as name=value pairs in
 *      alphabetical order joined by "&", encrypted with the store's Hash Key
 *      (AES, ECB, PKCS5 padding), in base64.
 *   2  Easypay sends the browser back to us with an auth_token; we post it on
 *      to Easypay (Confirm.jsf), where the parent pays.
 *   3  Easypay sends the browser back again with status and the order number.
 *
 * The browser's word is not proof of payment: a payment counts only when
 * Easypaisa's transaction inquiry (with the store's API username and
 * password) says PAID, for the right amount.
 *
 * This follows the Easypay merchant integration guide as it is widely used;
 * Easypaisa gives each merchant the guide with its staging account. A school's
 * Easypaisa stays in Test mode until a staging payment has gone through end to
 * end, so a difference in the guide shows up there, never on a real payment.
 */
const crypto = require('crypto');

const HOSTS = {
  sandbox: 'https://easypaystg.easypaisa.com.pk',
  live: 'https://easypay.easypaisa.com.pk',
};
const host = (mode) => HOSTS[mode === 'live' ? 'live' : 'sandbox'];

/* yyyyMMdd HHmmss, Pakistan time. */
function pkExpiry(date) {
  const d = new Date(date.getTime() + 5 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())} ${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

function seal(text, hashKey) {
  const key = Buffer.from(String(hashKey || ''), 'utf8');
  const bits = { 16: 128, 24: 192, 32: 256 }[key.length];
  if (!bits) throw Object.assign(new Error('The Easypaisa Hash Key must be 16, 24 or 32 characters long, as Easypaisa gave it.'), { status: 400 });
  const c = crypto.createCipheriv(`aes-${bits}-ecb`, key, null);
  return Buffer.concat([c.update(text, 'utf8'), c.final()]).toString('base64');
}

const rupees = (paisa) => (Number(paisa) / 100).toFixed(1);

/**
 * Step 1: the form the parent's browser posts to Easypay.
 *   creds: { storeId, hashKey }
 *   pay:   { ref, amountPaisa, returnUrl, mobile?, email?, method?, now? }
 */
function checkout(creds, pay, mode = 'sandbox') {
  const now = pay.now || new Date();
  const order = {
    amount: rupees(pay.amountPaisa),
    autoRedirect: '1',
    emailAddr: pay.email || '',
    expiryDate: pkExpiry(new Date(now.getTime() + 24 * 3600 * 1000)),
    mobileNum: String(pay.mobile || '').replace(/\D/g, ''),
    orderRefNum: pay.ref,
    paymentMethod: pay.method || 'MA_PAYMENT_METHOD',
    postBackURL: pay.returnUrl,
    storeId: String(creds.storeId),
  };
  const text = Object.keys(order).sort().map((k) => `${k}=${order[k]}`).join('&');
  return { action: `${host(mode)}/easypay/Index.jsf`, method: 'POST', fields: { ...order, merchantHashedReq: seal(text, creds.hashKey) } };
}

/* Step 2: pass the auth_token on to Easypay; it returns to finalUrl. */
const confirmForm = (authToken, finalUrl, mode = 'sandbox') => ({
  action: `${host(mode)}/easypay/Confirm.jsf`, method: 'POST', fields: { auth_token: String(authToken || ''), postBackURL: finalUrl },
});

/**
 * Ask Easypaisa what became of an order. fetchImpl is injectable for tests.
 *   creds: { storeId, accountNum, apiUsername, apiPassword }
 */
async function inquire(creds, ref, mode = 'sandbox', fetchImpl = fetch) {
  const res = await fetchImpl(`${host(mode)}/easypay-service/rest/v4/inquire-transaction`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      Credentials: Buffer.from(`${creds.apiUsername}:${creds.apiPassword}`).toString('base64'),
    },
    body: JSON.stringify({ orderId: ref, storeId: String(creds.storeId), accountNum: String(creds.accountNum || '') }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Easypaisa answered ${res.status} to the transaction inquiry.`);
  return readInquiry(await res.json());
}

function readInquiry(r) {
  const status = String(r?.transactionStatus || '').toUpperCase();
  const amount = Number(r?.transactionAmount);
  const ok = String(r?.responseCode || '') === '0000';
  return {
    outcome: !ok ? 'unknown' : status === 'PAID' ? 'paid' : ['FAILED', 'REVERSED', 'EXPIRED', 'DROPPED'].includes(status) ? 'failed' : 'waiting',
    amountPaisa: Number.isFinite(amount) ? Math.round(amount * 100) : null,
    providerRef: String(r?.transactionId || r?.orderId || ''),
    message: String(r?.responseDesc || status || ''),
  };
}

const CREDENTIALS = [
  { key: 'storeId', label: 'Store ID', secret: false },
  { key: 'accountNum', label: 'Easypaisa account number', secret: false },
  { key: 'hashKey', label: 'Hash Key', secret: true },
  { key: 'apiUsername', label: 'API username (transaction inquiry)', secret: false },
  { key: 'apiPassword', label: 'API password', secret: true },
];

module.exports = { checkout, confirmForm, inquire, readInquiry, seal, pkExpiry, rupees, HOSTS, CREDENTIALS };
