/**
 * /api/v1/pay — called from outside IlmForge, with no sign-in:
 *
 *   JazzCash    POST /jazzcash/:schoolId/return     the parent's browser coming back
 *               POST /jazzcash/:schoolId/ipn        JazzCash's payment notification
 *   Easypaisa   ANY  /easypaisa/:schoolId/return/:ref        step 1 back: on to Confirm.jsf
 *               ANY  /easypaisa/:schoolId/return/:ref/done   step 2 back: the result
 *               ANY  /easypaisa/:schoolId/ipn                Easypaisa's notification
 *   1Bill / Kuickpay
 *               POST /biller/:schoolId/inquiry
 *               POST /biller/:schoolId/payment
 *
 * Nothing that arrives here is believed by itself: a JazzCash result counts
 * only with its secure hash; an Easypaisa result is always asked again from
 * Easypaisa (with the school's API account); a bill network must send the
 * username and password the school set with it. A notification that names
 * an order of another school finds nothing, as every lookup is by schoolId.
 *
 * Mounted in app.js before CORS and the JSON limits: the browser posts come
 * from the gateways' own sites, and they post forms.
 */
const express = require('express');
const crypto = require('crypto');
const prisma = require('../config/prisma');
const svc = require('../services/onlinePay.service');
const { readSettings } = require('../utils/schoolSettings');
const jazzcash = require('../services/gateways/jazzcash');
const easypaisa = require('../services/gateways/easypaisa');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const schoolOf = (req) => {
  const n = parseInt(req.params.schoolId, 10);
  return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null;
};
const meta = (t) => { try { return JSON.parse(t?.metadata || '{}') || {}; } catch { return {}; } };
const cleanRef = (v) => String(v || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 40);

/* Back to the app: the parent portal, or Payment Settings after a test. */
function backTo(res, m, ref, result) {
  const allowed = (o) => /^http:\/\/localhost:\d+$/.test(o) || (process.env.FRONTEND_URL && o === process.env.FRONTEND_URL.replace(/\/+$/, ''));
  const origin = m?.back && allowed(m.back) ? m.back : (process.env.FRONTEND_URL || '').replace(/\/+$/, '');
  const path = m?.test ? '/settings/payments' : '/parent-portal';
  const q = new URLSearchParams({ ...(m?.test ? { tab: 'online' } : {}), pay: ref || '', result: result || 'unknown' });
  res.redirect(303, `${origin}${path}?${q}`);
}

async function credsOf(schoolId, name) {
  const payment = (await readSettings(schoolId)).payment || {};
  return svc.credsOf(payment, name);
}

/* ── JazzCash ───────────────────────────────────────────────────────── */
router.post('/jazzcash/:schoolId/return', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  const ref = cleanRef(req.body?.pp_TxnRefNo);
  const t = schoolId && ref && await prisma.paymentTransaction.findFirst({ where: { schoolId, transactionNo: ref, channel: 'gw_jazzcash' } });
  if (!t) return backTo(res, null, ref, 'unknown');
  const creds = await credsOf(schoolId, 'jazzcash');
  const r = creds.integritySalt ? jazzcash.readResult(req.body, creds) : { outcome: 'invalid', ref };
  const out = await svc.settle({ schoolId, name: 'jazzcash', ...r, ref });
  backTo(res, meta(t), ref, out.status === 'pending' ? 'waiting' : out.status);
}));

router.post('/jazzcash/:schoolId/ipn', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  const creds = schoolId ? await credsOf(schoolId, 'jazzcash') : {};
  if (!creds.integritySalt) return res.status(404).json({ pp_ResponseCode: '001', pp_ResponseMessage: 'Unknown merchant' });
  const r = jazzcash.readResult(req.body, creds);
  if (r.valid && r.ref) await svc.settle({ schoolId, name: 'jazzcash', ...r, ref: cleanRef(r.ref) });
  res.json(jazzcash.ipnAnswer(r.valid, creds));
}));

/* ── Easypaisa ──────────────────────────────────────────────────────── */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

/* Step 1 is back with auth_token: the browser goes straight on to Confirm.jsf. */
router.all('/easypaisa/:schoolId/return/:ref', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  const ref = cleanRef(req.params.ref);
  const t = schoolId && ref && await prisma.paymentTransaction.findFirst({ where: { schoolId, transactionNo: ref, channel: 'gw_easypaisa' } });
  if (!t) return backTo(res, null, ref, 'unknown');
  const m = meta(t);
  const token = String(req.query.auth_token || req.body?.auth_token || '');
  if (!token) return backTo(res, m, ref, 'failed');
  const base = svc.apiBase(req);
  const form = easypaisa.confirmForm(token, `${base}/api/v1/pay/easypaisa/${schoolId}/return/${ref}/done`, m.mode);
  const nonce = crypto.randomBytes(16).toString('base64');
  const target = new URL(form.action).origin;
  res.set('Content-Security-Policy', `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline'; form-action ${target} 'self'; base-uri 'none'; frame-ancestors 'none'`);
  res.set('Cache-Control', 'no-store');
  res.type('html').send(`<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Easypaisa</title></head>
<body style="font-family:system-ui,sans-serif;text-align:center;padding:48px 16px;color:#1f2937">
<p>Taking you to Easypaisa to finish the payment…</p>
<form id="f" method="POST" action="${esc(form.action)}">${Object.entries(form.fields).map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join('')}
<noscript><button type="submit">Continue</button></noscript></form>
<script nonce="${nonce}">document.getElementById('f').submit();</script>
</body></html>`);
}));

/* Step 2 is back: whatever the browser says, Easypaisa is asked. */
router.all('/easypaisa/:schoolId/return/:ref/done', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  const ref = cleanRef(req.params.ref);
  const t = schoolId && ref && await prisma.paymentTransaction.findFirst({ where: { schoolId, transactionNo: ref, channel: 'gw_easypaisa' } });
  if (!t) return backTo(res, null, ref, 'unknown');
  let status = 'waiting';
  try {
    const out = await svc.easypaisaCheck(schoolId, ref);
    status = out.status === 'pending' ? 'waiting' : out.status;
  } catch (e) {
    console.error('Easypaisa inquiry failed:', e.message);
  }
  backTo(res, meta(t), ref, status);
}));

/* The notification is only a cue: the order it names is asked from Easypaisa.
   Its own "url" field is never fetched. */
router.all('/easypaisa/:schoolId/ipn', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  const q = { ...(req.query || {}), ...(req.body || {}) };
  let ref = cleanRef(q.orderRefNumber || q.orderRefNum || q.orderId || q.order_id);
  if (!ref && q.url) ref = cleanRef(String(q.url).split(/[/?#]/).filter(Boolean).pop());
  if (!schoolId || !ref) return res.status(400).json({ ok: false });
  try {
    const out = await svc.easypaisaCheck(schoolId, ref);
    res.json({ ok: true, status: out.status });
  } catch (e) {
    console.error('Easypaisa inquiry failed:', e.message);
    res.status(502).json({ ok: false });
  }
}));

/* ── 1Bill / Kuickpay ───────────────────────────────────────────────── */
router.post('/biller/:schoolId/inquiry', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  if (!schoolId) return res.status(404).json({ response_Code: '01' });
  const r = await svc.billerInquiry(schoolId, req);
  res.status(r.http).json(r.body);
}));

router.post('/biller/:schoolId/payment', wrap(async (req, res) => {
  const schoolId = schoolOf(req);
  if (!schoolId) return res.status(404).json({ response_Code: '01' });
  const r = await svc.billerPayment(schoolId, req);
  res.status(r.http).json(r.body);
}));

// Never the app's HTML error page, and never a stack: these callers read codes.
// eslint-disable-next-line no-unused-vars
router.use((err, req, res, next) => {
  console.error(`Payment callback failed: ${req.method} ${req.originalUrl} —`, err.message);
  if (/\/biller\//.test(req.path)) return res.status(500).json({ response_Code: '05', reserved: '' });
  res.status(500).json({ success: false, message: 'Could not be processed. It will be checked again.' });
});

module.exports = router;
