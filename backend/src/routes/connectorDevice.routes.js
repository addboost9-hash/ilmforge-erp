/**
 * IlmForge Biometric Connector — the connector's own work, with its key
 * (services/biometricConnector.service.js). No sign-in: the connector runs
 * the attendance screen all day without anyone signed in.
 *
 *   POST /machine/connector/v1/hello       alive: version, reader, scans waiting → school, rules, changes
 *   GET  /machine/connector/v1/templates   ?format=reader&since=<serverTime>&visitors=1 the fingerprints to match against
 *   POST /machine/connector/v1/events      { events: [{ eventId, pin, at, direction? }] } → a result for each
 *   GET  /machine/connector/v1/jobs        ?wait=25 work from the Visitor Desk (read a visitor's finger), held open until there is some
 *   POST /machine/connector/v1/jobs/:id    { state: progress|found|new|failed, … } how far it got → its status (anything but "taken": stop)
 *
 * Before it has a key, pairing with a code made on the website (no sign-in
 * on the connector):
 *
 *   POST /machine/connector/pair/check     { code } → the school, its branches and rules (the code stays usable)
 *   POST /machine/connector/pair/claim     { code, name, computer, appVersion, campusId?, replaceId? } → its key, shown once
 *
 * The key goes in the Authorization header (Bearer ifc_…), never in the
 * address, so it is not written to access logs. Mounted inside
 * machinePush.routes.js (/machine: the machines' rate limit, before the JSON
 * parser, raw body), so the body is read here.
 */
const express = require('express');
const C = require('../services/biometricConnector.service');
const VF = require('../services/visitorFingerprint.service');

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

/* Pairing codes. A code is 8 of 32 letters and digits and lives 15 minutes,
   so guessing one is hopeless; wrong codes are still limited per address
   (20 in 15 minutes) so nobody can try. Right ones are not counted. */
const PAIR_TRIES = 20;
const PAIR_WINDOW_MS = 15 * 60e3;
const pairTries = new Map();
const pairBlocked = (ip) => {
  const t = pairTries.get(ip);
  return Boolean(t && t.until > Date.now() && t.n >= PAIR_TRIES);
};
const pairFailed = (ip) => {
  const now = Date.now();
  const t = pairTries.get(ip);
  if (!t || t.until <= now) pairTries.set(ip, { n: 1, until: now + PAIR_WINDOW_MS });
  else t.n += 1;
  if (pairTries.size > 10000) for (const [k, v] of pairTries) if (v.until <= now) pairTries.delete(k);
};
router.resetPairTries = () => pairTries.clear(); // tests

const pairRoute = (work) => wrap(async (req, res) => {
  const ip = String(req.ip || 'unknown');
  if (pairBlocked(ip)) return reply(res, 429, { success: false, code: 'too_many', message: 'Too many wrong pairing codes from this computer. Wait 15 minutes, then type a new code.' });
  const body = bodyOf(req);
  if (!body || body.tooBig) return reply(res, 400, { success: false, message: 'The connector sent something unreadable.' });
  const r = await work(body, { ip, ua: req.get?.('user-agent') });
  if (r.error) {
    if (r.code === 'bad_code') pairFailed(ip);
    return reply(res, r.status, { success: false, message: r.error, ...(r.code && { code: r.code }) });
  }
  return reply(res, 200, { success: true, data: r.data });
});

router.post('/pair/check', pairRoute((body) => C.checkPairCode(body.code)));
router.post('/pair/claim', pairRoute((body, meta) => C.claimPairCode(body, meta)));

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
  const r = await C.templates(req.connector, { format: String(req.query?.format || 'reader'), since: req.query?.since || null, visitors: req.query?.visitors === '1' });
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

// Held open until a desk asks this connector for something (or wait seconds pass).
router.get('/v1/jobs', wrap(async (req, res) => {
  const wait = Math.min(Math.max(parseInt(req.query?.wait, 10) || 0, 0), 30) * 1000;
  const stop = new AbortController();
  let job = null;
  // The connector went away (res, not req: a request's "close" comes as soon
  // as its body is read). Gone before the answer, or before the answer
  // reached it: a request it took goes back to waiting for its next ask.
  res.on?.('close', () => {
    if (!res.writableEnded) stop.abort();
    else if (job && res.writableFinished === false) VF.release(req.connector, job.id).catch(() => null);
  });
  job = await VF.nextJob(req.connector, { waitMs: wait, signal: stop.signal });
  if (stop.signal.aborted) {
    if (job) await VF.release(req.connector, job.id).catch(() => null);
    return undefined;
  }
  try {
    return reply(res, 200, { success: true, data: { job } });
  } catch (err) {
    if (job) await VF.release(req.connector, job.id).catch(() => null);
    throw err;
  }
}));

router.post('/v1/jobs/:id', wrap(async (req, res) => {
  const body = bodyOf(req);
  if (!body || body.tooBig) return reply(res, 400, { success: false, message: 'The connector sent something unreadable.' });
  const r = await VF.updateJob(req.connector, req.params.id, body);
  if (r.error) return reply(res, r.status, { success: false, message: r.error });
  return reply(res, 200, { success: true, data: r.data });
}));

router.use((req, res) => reply(res, 404, { success: false, message: 'Not a connector address.' }));

module.exports = router;
