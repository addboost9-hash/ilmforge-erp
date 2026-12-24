/**
 * IlmForge Biometric Connector — the connector's own work, with its key
 * (services/biometricConnector.service.js). No sign-in: the connector runs
 * the attendance screen all day without anyone signed in.
 *
 *   POST /machine/connector/v1/hello       alive: version, reader, scans waiting → school, rules, changes
 *   GET  /machine/connector/v1/templates   ?format=reader&since=<serverTime> the fingerprints to match against
 *   POST /machine/connector/v1/events      { events: [{ eventId, pin, at, direction? }] } → a result for each
 *
 * The key goes in the Authorization header (Bearer ifc_…), never in the
 * address, so it is not written to access logs. Mounted inside
 * machinePush.routes.js (/machine: the machines' rate limit, before the JSON
 * parser, raw body), so the body is read here.
 */
const express = require('express');
const C = require('../services/biometricConnector.service');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const MAX_BODY = 512 * 1024;

const reply = (res, status, body) => res.status(status).json(body);

/* The JSON body (the raw buffer of /machine, or already parsed). */
function bodyOf(req) {
  const b = req.body;
  if (Buffer.isBuffer(b)) {
    if (!b.length) return {};
    if (b.length > MAX_BODY) return { tooBig: true };
    try { return JSON.parse(b.toString('utf8')) || {}; } catch { return null; }
  }
  if (b && typeof b === 'object') return b;
  if (typeof b === 'string' && b) { try { return JSON.parse(b); } catch { return null; } }
  return {};
}

router.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

// Every route: the connector's key.
router.use('/v1', wrap(async (req, res, next) => {
  const auth = req.get?.('authorization') || req.headers?.authorization;
  const r = await C.deviceForKey(auth);
  if (r.error) return reply(res, r.status, { success: false, message: r.error, code: r.code });
  req.connector = r.device;
  req.schoolId = r.device.schoolId;
  return next();
}));

router.post('/v1/hello', wrap(async (req, res) => {
  const body = bodyOf(req);
  if (!body || body.tooBig) return reply(res, 400, { success: false, message: 'The connector sent something unreadable.' });
  reply(res, 200, { success: true, data: await C.hello(req.connector, body) });
}));

router.get('/v1/templates', wrap(async (req, res) => {
  const r = await C.templates(req.connector, { format: String(req.query?.format || 'reader'), since: req.query?.since || null });
  if (r.error) return reply(res, r.status, { success: false, message: r.error });
  return reply(res, 200, { success: true, data: r });
}));

router.post('/v1/events', wrap(async (req, res) => {
  const body = bodyOf(req);
  if (!body) return reply(res, 400, { success: false, message: 'The connector sent something unreadable.' });
  if (body.tooBig) return reply(res, 413, { success: false, message: `Send at most ${C.MAX_EVENTS} scans at a time.` });
  const r = await C.takeEvents(req.connector, body.events);
  if (r.error) return reply(res, r.status, { success: false, message: r.error });
  return reply(res, 200, { success: true, data: r });
}));

router.use((req, res) => reply(res, 404, { success: false, message: 'Not a connector address.' }));

module.exports = router;
