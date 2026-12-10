/**
 * JazzCash hosted checkout ("Page Redirection", version 1.1).
 *
 * The parent's browser posts a form to JazzCash; JazzCash takes the payment
 * (JazzCash wallet, card, or a voucher paid at a shop) and posts the result
 * back to our return URL. Every message carries pp_SecureHash:
 *
 *   HMAC-SHA256( key = Integrity Salt,
 *                text = Integrity Salt & value & value & … )
 *
 * where the values are those of the non-empty pp_ / ppmpf_ fields (all but
 * pp_SecureHash), in alphabetical order of the field names, joined by "&";
 * written as upper-case hex.
 *
 * This follows the merchant integration guide as it is widely used; JazzCash
 * gives each merchant the guide with its sandbox account. A school's JazzCash
 * stays in Test mode until a sandbox payment has gone through end to end, so
 * a difference in the guide shows up there, never on a real payment.
 */
const crypto = require('crypto');

const URLS = {
  sandbox: 'https://sandbox.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/',
  live: 'https://payments.jazzcash.com.pk/CustomerPortal/transactionmanagement/merchantform/',
};

/* pp_ResponseCode values: 000 paid; 124 a voucher was issued and will be paid
   at a shop (the result comes later, by the payment notification). */
const PAID = new Set(['000', '121']);
const WAITING = new Set(['124', '157']);

const signed = (k) => /^(pp_|ppmpf_)/.test(k) && k !== 'pp_SecureHash';

function secureHash(fields, salt) {
  const values = Object.keys(fields)
    .filter((k) => signed(k) && fields[k] !== undefined && fields[k] !== null && String(fields[k]) !== '')
    .sort()
    .map((k) => String(fields[k]));
  const text = [salt, ...values].join('&');
  return crypto.createHmac('sha256', salt).update(text, 'utf8').digest('hex').toUpperCase();
}

const sameHash = (a, b) => {
  const x = Buffer.from(String(a || '').toUpperCase());
  const y = Buffer.from(String(b || '').toUpperCase());
  return x.length === y.length && x.length > 0 && crypto.timingSafeEqual(x, y);
};

/* yyyyMMddHHmmss in Pakistan time (JazzCash reads the time as local). */
function pkStamp(date) {
  const d = new Date(date.getTime() + 5 * 3600 * 1000);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

/**
 * The form the parent's browser posts to JazzCash.
 *   creds: { merchantId, password, integritySalt }
 *   pay:   { ref, amountPaisa, description, billRef, returnUrl, now?, minutes? }
 */
function checkout(creds, pay, mode = 'sandbox') {
  const now = pay.now || new Date();
  const fields = {
    pp_Version: '1.1',
    pp_TxnType: '',
    pp_Language: 'EN',
    pp_MerchantID: creds.merchantId,
    pp_SubMerchantID: '',
    pp_Password: creds.password,
    pp_BankID: '',
    pp_ProductID: '',
    pp_TxnRefNo: pay.ref,
    pp_Amount: String(pay.amountPaisa),
    pp_TxnCurrency: 'PKR',
    pp_TxnDateTime: pkStamp(now),
    pp_BillReference: String(pay.billRef || pay.ref).replace(/[^A-Za-z0-9]/g, '').slice(0, 20),
    pp_Description: String(pay.description || 'School fee').replace(/[^A-Za-z0-9 .,-]/g, ' ').slice(0, 100),
    pp_TxnExpiryDateTime: pkStamp(new Date(now.getTime() + (pay.minutes || 60 * 24) * 60000)),
    pp_ReturnURL: pay.returnUrl,
    ppmpf_1: pay.studentRef || '',
  };
  fields.pp_SecureHash = secureHash(fields, creds.integritySalt);
  return { action: URLS[mode === 'live' ? 'live' : 'sandbox'], method: 'POST', fields };
}

/**
 * A result posted back by JazzCash (to the return URL or as a payment
 * notification). valid: the hash is JazzCash's; then paid / waiting / failed.
 */
function readResult(body, creds) {
  const b = body || {};
  const valid = sameHash(b.pp_SecureHash, secureHash(b, creds.integritySalt));
  const code = String(b.pp_ResponseCode || '');
  const amount = Number(b.pp_Amount);
  return {
    valid,
    ref: String(b.pp_TxnRefNo || ''),
    amountPaisa: Number.isInteger(amount) ? amount : null,
    providerRef: String(b.pp_RetreivalReferenceNo || b.pp_RetrievalReferenceNo || b.pp_TxnRefNo || ''),
    code,
    message: String(b.pp_ResponseMessage || ''),
    outcome: !valid ? 'invalid' : PAID.has(code) ? 'paid' : WAITING.has(code) ? 'waiting' : 'failed',
    merchantId: String(b.pp_MerchantID || ''),
  };
}

/* What JazzCash expects back from a payment notification (IPN). */
const ipnAnswer = (ok, creds) => {
  const out = { pp_ResponseCode: ok ? '000' : '001', pp_ResponseMessage: ok ? 'Received' : 'Not accepted' };
  return { ...out, pp_SecureHash: secureHash(out, creds.integritySalt) };
};

const CREDENTIALS = [
  { key: 'merchantId', label: 'Merchant ID', secret: false },
  { key: 'password', label: 'Password', secret: true },
  { key: 'integritySalt', label: 'Integrity Salt (hash key)', secret: true },
];

module.exports = { checkout, readResult, ipnAnswer, secureHash, pkStamp, URLS, CREDENTIALS };
