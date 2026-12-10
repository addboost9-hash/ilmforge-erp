/**
 * /api/v1/online-pay — fees paid from outside the office (see
 * services/onlinePay.service.js).
 *
 *   Parent / student (their own children only)
 *     GET  /ways?studentId=          what the school takes, the dues, the
 *                                    payments sent and their state
 *     POST /claims                   "I have paid": wallet / Raast / bank
 *                                    transfer with its transaction ID
 *     POST /checkout                 start a JazzCash / Easypaisa payment
 *
 *   School office (admin, accountant)
 *     GET  /status                   which ways are on (no credentials)
 *     GET  /queue?status=pending|done
 *     POST /claims/:id/approve       { amount?, paidOn? }
 *     POST /claims/:id/reject        { reason }
 *     POST /payments/:id/check       ask Easypaisa again about an order
 *
 *   Admin
 *     GET  /settings                 wallets, connections (no secret is sent)
 *     PUT  /settings/wallets         { jazzcash, easypaisa, raast }
 *     PUT  /settings/gateways/:name  credentials, on/off, Test/Live
 *     POST /settings/gateways/:name/test   a Rs 10 test payment
 */
const express = require('express');
const prisma = require('../config/prisma');
const { requireModulePermission } = require('../middleware/permission.middleware');
const { readSettings, mergeSettings } = require('../utils/schoolSettings');
const svc = require('../services/onlinePay.service');
const { cleanWallets } = require('../services/payWays');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch((err) => {
  if (err.status) return res.status(err.status).json({ success: false, message: err.message });
  return next(err);
});
const only = (...roles) => (req, res, next) => (roles.includes(req.user?.role)
  ? next()
  : res.status(403).json({ success: false, message: 'Access denied. Insufficient permissions.' }));
const FAMILY = only('parent', 'student');
const OFFICE = [only('super_admin', 'admin', 'accountant'), requireModulePermission('fees')];
const ADMIN = [only('super_admin', 'admin'), requireModulePermission('settings')];
const idOf = (v) => { const n = parseInt(v, 10); return Number.isInteger(n) && n > 0 && n < 2 ** 31 ? n : null; };

/* The page the browser comes back to: the app it was sent from. */
function originOf(req) {
  const o = req.get('origin') || '';
  const allowed = /^http:\/\/localhost:\d+$/.test(o) || (process.env.FRONTEND_URL && o === process.env.FRONTEND_URL.replace(/\/+$/, ''));
  return allowed ? o : '';
}

/* ── Parent / student ───────────────────────────────────────────────── */
router.get('/ways', only('parent', 'student', 'super_admin', 'admin', 'accountant'), wrap(async (req, res) => {
  const student = await svc.studentFor(req, req.query.studentId);
  res.json({ success: true, data: await svc.waysFor(req.schoolId, student) });
}));

router.post('/claims', FAMILY, wrap(async (req, res) => {
  const b = req.body || {};
  const student = await svc.studentFor(req, b.studentId);
  const data = await svc.createClaim({
    schoolId: req.schoolId, user: req.user, student, channel: b.channel, amount: b.amount, ref: b.ref, paidOn: b.paidOn, sender: b.sender, note: b.note,
  });
  res.status(201).json({ success: true, data, message: 'Sent. The school will check it and the fee will show as paid.' });
}));

router.post('/checkout', FAMILY, wrap(async (req, res) => {
  const b = req.body || {};
  const student = await svc.studentFor(req, b.studentId);
  const data = await svc.startCheckout({
    schoolId: req.schoolId, base: svc.apiBase(req), name: b.gateway, student, amount: b.amount, user: req.user, test: false, back: originOf(req),
  });
  res.json({ success: true, data });
}));

/* ── School office ──────────────────────────────────────────────────── */
router.get('/status', OFFICE, wrap(async (req, res) => {
  res.json({ success: true, data: await svc.statusFor(req.schoolId) });
}));

router.get('/queue', OFFICE, wrap(async (req, res) => {
  const status = req.query.status === 'done' ? 'done' : 'pending';
  res.json({ success: true, data: await svc.queue({ schoolId: req.schoolId, status }) });
}));

router.post('/claims/:id/approve', OFFICE, wrap(async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ success: false, message: 'Payment not found.' });
  const data = await svc.approveClaim({ schoolId: req.schoolId, userId: req.user.id, id, amount: req.body?.amount, paidOn: req.body?.paidOn });
  res.json({ success: true, data, message: `Approved. Receipt ${data.receiptNo}.` });
}));

router.post('/claims/:id/reject', OFFICE, wrap(async (req, res) => {
  const id = idOf(req.params.id);
  if (!id) return res.status(400).json({ success: false, message: 'Payment not found.' });
  res.json({ success: true, data: await svc.decline({ schoolId: req.schoolId, userId: req.user.id, id, reason: req.body?.reason }) });
}));

router.post('/payments/:id/check', OFFICE, wrap(async (req, res) => {
  const id = idOf(req.params.id);
  const t = id && await prisma.paymentTransaction.findFirst({ where: { id, schoolId: req.schoolId, channel: { in: ['gw_jazzcash', 'gw_easypaisa'] } } });
  if (!t) return res.status(404).json({ success: false, message: 'Payment not found.' });
  if (t.channel !== 'gw_easypaisa') {
    return res.json({ success: true, data: { status: t.status }, message: 'JazzCash sends the result itself. If it shows Waiting for long, look the order up in the JazzCash merchant portal.' });
  }
  let r;
  try {
    r = await svc.easypaisaCheck(req.schoolId, t.transactionNo);
  } catch (e) {
    return res.status(502).json({ success: false, message: `Easypaisa could not be asked just now (${e.message}). Try again in a few minutes.` });
  }
  res.json({ success: true, data: { status: r.status }, message: r.status === 'paid' ? 'Easypaisa says it is paid: the fee is recorded.' : r.status === 'failed' ? 'Easypaisa says it was not paid.' : 'Easypaisa has no result for it yet.' });
}));

/* ── Admin ──────────────────────────────────────────────────────────── */
router.get('/settings', ADMIN, wrap(async (req, res) => {
  res.json({ success: true, data: await svc.settingsFor(req.schoolId, svc.apiBase(req)) });
}));

router.put('/settings/wallets', ADMIN, wrap(async (req, res) => {
  const { wallets, errors } = cleanWallets(req.body || {});
  if (errors.length) return res.status(400).json({ success: false, message: errors.join(' ') });
  const payment = (await readSettings(req.schoolId)).payment || {};
  await mergeSettings(req.schoolId, { payment: { ...payment, wallets } });
  await prisma.auditLog.create({
    data: { schoolId: req.schoolId, userId: req.user.id, action: 'PAYMENT_WALLETS_SAVED', resource: 'settings', details: JSON.stringify(Object.fromEntries(Object.entries(wallets).map(([k, w]) => [k, !!w.on]))) },
  }).catch(() => {});
  res.json({ success: true, data: await svc.settingsFor(req.schoolId, svc.apiBase(req)), message: 'Saved.' });
}));

router.put('/settings/gateways/:name', ADMIN, wrap(async (req, res) => {
  const data = await svc.saveGateway({ schoolId: req.schoolId, userId: req.user.id, name: req.params.name, body: req.body || {}, base: svc.apiBase(req) });
  res.json({ success: true, data, message: 'Saved.' });
}));

router.post('/settings/gateways/:name/test', ADMIN, wrap(async (req, res) => {
  const data = await svc.startCheckout({
    schoolId: req.schoolId, base: svc.apiBase(req), name: req.params.name, student: null, user: req.user, test: true, back: originOf(req),
  });
  res.json({ success: true, data });
}));

module.exports = router;
