/**
 * Bill payment networks: 1Bill (1Link) and Kuickpay.
 *
 * The school is registered as a "biller". Each challan has a consumer number
 * (the biller prefix the network gave the school, then the challan number).
 * A parent pays it from any bank app, ATM, JazzCash or Easypaisa; the network
 * calls IlmForge twice:
 *
 *   Bill inquiry   { consumer_number, bank_mnemonic, reserved }
 *                  -> who it is, U(npaid)/P(aid)/B(locked), amounts before and
 *                     after the due date
 *   Bill payment   { consumer_number, tran_auth_id, transaction_amount,
 *                    tran_date, tran_time, bank_mnemonic, reserved }
 *                  -> 00 recorded; 03 when the same tran_auth_id comes again
 *                     (it was recorded the first time, never twice)
 *
 * Both carry the username and password the school set with the network.
 * Amounts are 14 characters: a sign, then 13 digits with the last two after
 * the decimal point (+0000000350000 = Rs 3,500.00).
 *
 * This is the biller format 1Link publishes to its billers and Kuickpay
 * follows; each network gives the school its own document with the account.
 * A school's connection stays in Test mode until the network's test calls
 * have gone through, so a difference shows up there, never on a real payment.
 */
const crypto = require('crypto');

const CODES = {
  ok: '00', notFound: '01', blocked: '02', duplicate: '03', invalid: '04', failed: '05',
};

const amount14 = (paisa) => `+${String(Math.max(0, Math.round(Number(paisa) || 0))).padStart(13, '0')}`;

/* "0000000350000", "+0000000350000", "3500.00" -> 350000 */
function readAmount(v) {
  const s = String(v ?? '').trim();
  if (/^[+-]?\d+$/.test(s)) return Number(s.replace(/^\+/, ''));
  if (/^\d+(\.\d{1,2})?$/.test(s)) return Math.round(Number(s) * 100);
  return null;
}

const ymd = (pkDay) => String(pkDay || '').replace(/-/g, '');

/* The challan number in a consumer number: the school's prefix taken off. */
function challanOf(consumerNumber, prefix) {
  const c = String(consumerNumber || '').trim();
  const p = String(prefix || '').trim();
  if (!c) return null;
  if (p && !c.startsWith(p)) return null;
  return c.slice(p.length) || null;
}

const sameText = (a, b) => {
  const x = crypto.createHash('sha256').update(String(a ?? '')).digest();
  const y = crypto.createHash('sha256').update(String(b ?? '')).digest();
  return crypto.timingSafeEqual(x, y);
};

/* The username/password headers (some networks send them in the body). */
function signedIn(req, creds) {
  const user = req.headers?.username ?? req.body?.username;
  const pass = req.headers?.password ?? req.body?.password;
  return !!creds?.username && !!creds?.password && sameText(user, creds.username) && sameText(pass, creds.password);
}

function inquiryAnswer(a) {
  if (a.code && a.code !== CODES.ok) return blank(a.code);
  return {
    response_Code: CODES.ok,
    consumer_Detail: String(a.name || '').replace(/[^A-Za-z0-9 .-]/g, ' ').slice(0, 30).padEnd(30, ' '),
    bill_status: a.status, // U | P | B
    due_date: ymd(a.dueDate),
    amount_within_dueDate: amount14(a.amountWithin),
    amount_after_dueDate: amount14(a.amountAfter),
    email_address: '',
    contact_number: '',
    billing_month: a.billingMonth || '', // YYMM
    date_paid: a.paidOn ? ymd(a.paidOn) : '',
    amount_paid: a.amountPaid ? String(Math.round(a.amountPaid)).padStart(12, '0') : '',
    tran_auth_Id: a.authId || '',
    reserved: '',
  };
}
const blank = (code) => ({
  response_Code: code, consumer_Detail: '', bill_status: '', due_date: '', amount_within_dueDate: '', amount_after_dueDate: '',
  email_address: '', contact_number: '', billing_month: '', date_paid: '', amount_paid: '', tran_auth_Id: '', reserved: '',
});

const paymentAnswer = (code, identification = '') => ({ response_Code: code, Identification_parameter: String(identification), reserved: '' });

/* The payment call, checked. */
function readPayment(body) {
  const b = body || {};
  const amount = readAmount(b.transaction_amount);
  const date = String(b.tran_date || '');
  const day = /^\d{8}$/.test(date) ? `${date.slice(0, 4)}-${date.slice(4, 6)}-${date.slice(6, 8)}` : null;
  const authId = String(b.tran_auth_id || b.tran_auth_Id || '').trim();
  return {
    consumer: String(b.consumer_number || '').trim(),
    authId,
    amountPaisa: amount,
    day,
    bank: String(b.bank_mnemonic || '').trim(),
    ok: !!authId && Number.isInteger(amount) && amount > 0 && !!day,
  };
}

const CREDENTIALS = [
  { key: 'prefix', label: 'Biller prefix (start of every consumer number)', secret: false },
  { key: 'username', label: 'API username', secret: false },
  { key: 'password', label: 'API password', secret: true },
];

module.exports = {
  CODES, amount14, readAmount, challanOf, signedIn, inquiryAnswer, paymentAnswer, readPayment, CREDENTIALS,
};
