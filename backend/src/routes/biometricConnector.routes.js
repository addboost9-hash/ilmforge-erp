/**
 * IlmForge Biometric Connector — what the school's administrator does from
 * the connector, signed in with their own IlmForge account
 * (services/biometricConnector.service.js).
 *
 * Mounted in biometric.routes.js, so behind the sign-in, the school and the
 * attendance roles; every route here is for the administrator only.
 *
 *   GET    /biometric/connector/setup                     the school, its branches, how fingerprints are kept
 *   POST   /biometric/connector/pair                      pair this computer: its key, shown once
 *   POST   /biometric/connector/pair-code                 a one-use code (15 minutes) to type into the connector instead of signing in there
 *   GET    /biometric/connector/overview                  connectors, enrolled people, fingerprints of people who left
 *   GET    /biometric/connector/enrolment/:kind/:id       a person's fingers, agreement and history
 *   POST   /biometric/connector/enrol                     keep a fingerprint the connector enrolled
 *   DELETE /biometric/connector/enrol/:kind/:id           ?finger=0-9 (one finger) &withdraw=1 (agreement too)
 *   POST   /biometric/connector/purge-left                delete fingerprints of people who left
 *
 * Searching people reuses GET /biometric/people. The connector's own work
 * (alive, fingerprints, scans) is under /machine/connector with its key
 * (routes/connectorDevice.routes.js).
 */
const express = require('express');
const C = require('../services/biometricConnector.service');

const router = express.Router();
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);
const ADMIN = ['super_admin', 'admin', 'principal'];
const adminOnly = (req, res, next) => (ADMIN.includes(req.user?.role)
  ? next() : res.status(403).json({ success: false, message: 'Only the administrator can do this.' }));
const meta = (req) => ({ ip: req.ip, ua: req.get?.('user-agent') });
const send = (res, r, created = false) => (r.error
  ? res.status(r.status || 400).json({ success: false, message: r.error, ...(r.code && { code: r.code }) })
  : res.status(created ? 201 : 200).json({ success: true, ...r }));

router.use(adminOnly);
router.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });

router.get('/setup', wrap(async (req, res) => {
  res.json({ success: true, data: await C.setup(req.schoolId) });
}));

router.post('/pair', wrap(async (req, res) => {
  send(res, await C.pair({ schoolId: req.schoolId, user: req.user, body: req.body || {}, ...meta(req) }), true);
}));

router.post('/pair-code', wrap(async (req, res) => {
  send(res, await C.makePairCode({ schoolId: req.schoolId, user: req.user, ...meta(req) }), true);
}));

router.get('/overview', wrap(async (req, res) => {
  send(res, await C.overview(req.schoolId));
}));

router.get('/enrolment/:kind/:id', wrap(async (req, res) => {
  send(res, await C.enrolment({ schoolId: req.schoolId, kind: req.params.kind, personId: req.params.id }));
}));

router.post('/enrol', wrap(async (req, res) => {
  const device = await C.ownConnector(req.schoolId, req.get?.('x-connector-device') || req.headers?.['x-connector-device']);
  send(res, await C.enrol({ schoolId: req.schoolId, user: req.user, body: req.body || {}, deviceId: device?.id || null, campusId: device?.campusId || null, ...meta(req) }), true);
}));

router.delete('/enrol/:kind/:id', wrap(async (req, res) => {
  send(res, await C.removeFingers({
    schoolId: req.schoolId, user: req.user, kind: req.params.kind, personId: req.params.id,
    finger: req.query.finger, withdraw: req.query.withdraw === '1' || req.query.withdraw === 'true', ...meta(req),
  }));
}));

router.post('/purge-left', wrap(async (req, res) => {
  send(res, await C.purgeLeft({ schoolId: req.schoolId, user: req.user, ...meta(req) }));
}));

module.exports = router;
