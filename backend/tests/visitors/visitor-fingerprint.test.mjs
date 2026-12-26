/**
 * Visitors' fingerprints at the Visitor Desk, against an in-memory database:
 * the desk asks a connector (1.1.0+, online) with the visitor's agreement;
 * the connector collects the request (held open until there is one), says
 * how far it got and ends it (a visitor found, or a new fingerprint); the
 * visit is saved with it; a visitor's fingerprint goes to connectors that ask
 * for visitors and never marks attendance. Also: a visit with only a name.
 */
import crypto from 'crypto';
import { describe, it, expect, beforeEach, afterAll, afterEach } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, call, prisma } from '../attendance/fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const biometric = require('../../src/routes/biometric.routes.js');
const machine = require('../../src/routes/machinePush.routes.js');
const desk = require('../../src/routes/visitorDesk.routes.js');
const VF = require('../../src/services/visitorFingerprint.service.js');
afterAll(() => db.restore());

const admin = { id: 1, role: 'admin', email: 'office@school.pk', name: 'Office' };
const gate = { id: 3, role: 'gatekeeper', name: 'Gate' };
const teacher = { id: 2, role: 'teacher' };
const TMPL = Buffer.from('ZKFinger10 visitor template for tests '.repeat(6)).toString('base64');
const SIM = Buffer.from('ILMFORGE-SIMULATED-FINGERPRINT-TESTING-ONLY|finger|sample'.padEnd(200, '.')).toString('base64');
const settings = JSON.stringify({ attendanceDevices: { lateAfter: '08:00', gapMinutes: 30 } });

beforeEach(() => db.reset({
  school: [{ id: 1, name: 'Future Foundation School', slug: 'ffs', settingsJson: settings }, { id: 2, name: 'Other School', slug: 'other', settingsJson: settings }],
  campus: [{ id: 1, schoolId: 1, name: 'Main', isMain: true }],
  user: [{ id: 1, schoolId: 1, name: 'Office', role: 'admin' }, { id: 3, schoolId: 1, name: 'Gate', role: 'gatekeeper' }],
}));
afterEach(() => { delete process.env.BIOMETRIC_ALLOW_SIMULATED; delete process.env.BIOMETRIC_TEMPLATE_KEY; });

const json = (o) => Buffer.from(JSON.stringify(o));
const dev = (key, opts) => call(machine, { ...opts, headers: { Authorization: `Bearer ${key}` } });
const deskCall = (opts, user = gate, schoolId = 1) => call(desk, { user, schoolId, ...opts });

/* A paired connector that said hello (online) with a version. */
async function connector({ version = '1.1.0', schoolId = 1, name = 'Reception PC' } = {}) {
  const r = await call(biometric, { method: 'POST', url: '/connector/pair', user: admin, schoolId, body: { name, computer: 'RECEPTION-1', appVersion: version } });
  expect(r.status).toBe(201);
  const { key, device } = r.body.data;
  const h = await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ appVersion: version, computer: 'RECEPTION-1', reader: { connected: true }, clockUtc: new Date().toISOString() }) });
  expect(h.status).toBe(200);
  return { key, id: device.id };
}
const ask = (deviceId, body = {}, user = gate) => deskCall({ method: 'POST', url: '/fingerprint', body: { deviceId, agreed: true, ...body } }, user);
const status = (token, user = gate, schoolId = 1) => deskCall({ method: 'GET', url: `/fingerprint/${token}` }, user, schoolId);
const jobs = (key, wait = 0) => dev(key, { method: 'GET', url: '/connector/v1/jobs', query: { wait: String(wait) } });
const report = (key, id, body) => dev(key, { method: 'POST', url: `/connector/v1/jobs/${id}`, body: json(body) });
const checkIn = (body, user = gate) => deskCall({ method: 'POST', url: '/visits', body }, user);

describe('a visit with only a name', () => {
  it('is saved: no CNIC, mobile, address or reason (it is "Other")', async () => {
    const r = await checkIn({ visitor: { name: 'Arshad' } });
    expect(r.status).toBe(201);
    expect(r.body.data.visit).toMatchObject({ visitorName: 'Arshad', reason: 'other', reasonLabel: 'Other', method: 'manual' });
    expect(db.store.visitor).toHaveLength(1);
    expect(db.store.visitor[0]).toMatchObject({ name: 'Arshad', visitCount: 1 });
    expect(db.store.visitor[0].cnic ?? null).toBeNull();
  });

  it('a first visit no longer needs the address', async () => {
    const r = await checkIn({ visitor: { name: 'Arshad', phone: '0346 5146609', city: 'Rawalpindi' }, reason: 'meet_principal' });
    expect(r.status).toBe(201);
    expect(db.store.visitor[0]).toMatchObject({ phone: '+923465146609', city: 'Rawalpindi' });
  });

  it('but not without the name', async () => {
    const r = await checkIn({ visitor: { cnic: '35202-1234567-1' } });
    expect(r.status).toBe(400);
    expect(r.body.errors.name).toBeTruthy();
  });
});

describe('the desk asks a connector', () => {
  it('lists the connectors: online, version, whether they can read visitors', async () => {
    const a = await connector({ name: 'Reception PC' });
    await connector({ name: 'Gate PC', version: '1.0.0' });
    const r = await deskCall({ method: 'GET', url: '/readers' });
    expect(r.body.minVersion).toBe('1.1.0');
    expect(r.body.data).toEqual([
      expect.objectContaining({ id: a.id, name: 'Reception PC', online: true, supports: true, version: '1.1.0', readerConnected: true }),
      expect.objectContaining({ name: 'Gate PC', supports: false, version: '1.0.0' }),
    ]);
  });

  it('only with the visitor\'s agreement', async () => {
    const c = await connector();
    const r = await ask(c.id, { agreed: false });
    expect(r.status).toBe(400);
    expect(r.body.code).toBe('consent');
    expect(db.store.fingerprintRequest).toHaveLength(0);
  });

  it('not a connector too old, offline, or of another school', async () => {
    const old = await connector({ version: '1.0.0' });
    expect((await ask(old.id)).body).toMatchObject({ code: 'version' });
    const c = await connector();
    db.store.biometricDevice.find((d) => d.id === c.id).lastSyncAt = new Date(Date.now() - 10 * 60e3);
    expect((await ask(c.id)).body).toMatchObject({ code: 'offline' });
    const other = await connector({ schoolId: 2 });
    expect((await ask(other.id)).status).toBe(404);
  });

  it('the same desk asking again replaces its own request on that connector', async () => {
    const c = await connector();
    const first = (await ask(c.id)).body.data.token;
    const second = (await ask(c.id)).body.data.token;
    expect((await status(first)).body.data).toMatchObject({ status: 'cancelled', message: 'Stopped: a newer fingerprint request was made on this connector.' });
    expect((await status(second)).body.data.status).toBe('waiting');
    expect(db.store.auditLog.filter((a) => a.action === 'VISITOR_FINGERPRINT_REQUESTED')).toHaveLength(2);
  });

  it("another desk does not cancel a request that is still running: it is asked to wait", async () => {
    const c = await connector();
    const mine = (await ask(c.id)).body.data.token;
    await jobs(c.key, 0); // the connector is reading it
    const other = await ask(c.id, {}, admin);
    expect(other.status).toBe(409);
    expect(other.body.code).toBe('busy');
    expect(other.body.message).toMatch(/^Reception PC is reading another visitor's finger now \(started \d+ seconds? ago\)\. Wait a moment, or cancel it on that desk\.$/);
    expect((await status(mine)).body.data.status).toBe('taken');
    // Once it ran too long (it ends by itself), the other desk may ask.
    db.store.fingerprintRequest.find((r) => r.token === mine).takenAt = new Date(Date.now() - VF.RUN_MS - 1000);
    expect((await ask(c.id, {}, admin)).status).toBe(201);
    expect((await status(mine)).body.data.status).toBe('failed');
  });

  it('a finished request is no obstacle for another desk', async () => {
    const c = await connector();
    const mine = (await ask(c.id)).body.data.token;
    await jobs(c.key, 0);
    await report(c.key, mine, { state: 'new', template: TMPL });
    expect((await ask(c.id, {}, admin)).status).toBe(201);
    expect((await status(mine)).body.data.status).toBe('done');
  });

  it('a request is the school\'s own: another school does not find it', async () => {
    const c = await connector();
    const { token } = (await ask(c.id)).body.data;
    expect((await status(token, admin, 2)).status).toBe(404);
  });

  it('is for reception and the admin, not a teacher', async () => {
    const c = await connector();
    expect((await ask(c.id, {}, teacher)).status).toBe(403);
  });
});

describe('the connector reads the finger', () => {
  it('collects the request at once, or as soon as a desk asks (held open)', async () => {
    const c = await connector();
    expect((await jobs(c.key, 0)).body.data.job).toBeNull();
    const waiting = jobs(c.key, 20);
    await new Promise((r) => setTimeout(r, 30));
    const t0 = Date.now();
    const { token } = (await ask(c.id)).body.data;
    const got = await waiting;
    expect(Date.now() - t0).toBeLessThan(2000);
    expect(got.body.data.job).toMatchObject({ id: token, kind: 'visitor-finger', of: 3 });
    expect((await status(token)).body.data.status).toBe('taken');
    // Collected once.
    expect((await jobs(c.key, 0)).body.data.job).toBeNull();
  });

  it('a new fingerprint: progress, then three presses joined → kept with the visit', async () => {
    const c = await connector();
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    expect((await report(c.key, token, { state: 'progress', step: 1, of: 3, message: 'Press again (1 of 3)' })).body.data.status).toBe('taken');
    expect((await status(token)).body.data).toMatchObject({ status: 'taken', step: 1, message: 'Press again (1 of 3)' });
    expect((await report(c.key, token, { state: 'new', template: TMPL, format: 'reader' })).body.data.status).toBe('done');
    expect((await status(token)).body.data).toMatchObject({ status: 'done', fingerprint: true, visitorId: null });

    const r = await checkIn({ visitor: { name: 'Arshad' }, fingerprintToken: token });
    expect(r.status).toBe(201);
    expect(r.body.message).toMatch(/Fingerprint kept/);
    expect(db.store.visitorFingerprint).toHaveLength(1);
    expect(db.store.visitorFingerprint[0]).toMatchObject({ schoolId: 1, visitorId: db.store.visitor[0].id, deviceId: c.id, format: 'reader' });
    expect(db.store.fingerprintRequest[0]).toMatchObject({ status: 'used', data: null });
    expect(db.store.auditLog.some((a) => a.action === 'VISITOR_FINGERPRINT_SAVED')).toBe(true);
    // Used once.
    const again = await checkIn({ visitor: { name: 'Arshad' }, fingerprintToken: token });
    expect(again.status).toBe(400);
    expect(again.body.errors.fingerprint).toBeTruthy();
  });

  it('a visitor found by the finger: the form is filled and the same record is used', async () => {
    const c = await connector();
    // First visit, fingerprint kept.
    let { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'new', template: TMPL });
    await checkIn({ visitor: { name: 'Arshad', phone: '03465146609', address: 'Adyala', city: 'Rawalpindi' }, reason: 'meet_principal', fingerprintToken: token });
    const visitorId = db.store.visitor[0].id;

    // Next visit: the connector matched the finger.
    ({ token } = (await ask(c.id)).body.data);
    await jobs(c.key, 0);
    expect((await report(c.key, token, { state: 'found', visitorId })).body.data.status).toBe('done');
    const s = (await status(token)).body.data;
    expect(s).toMatchObject({ status: 'done', visitorId, fingerprint: false });
    expect(s.visitor).toMatchObject({ id: visitorId, name: 'Arshad', address: 'Adyala', city: 'Rawalpindi', visitCount: 1, hasFingerprint: true });
    expect(s.visitor.recent).toHaveLength(1);

    const r = await checkIn({ visitor: { name: 'Arshad' }, reason: 'fee', fingerprintToken: token });
    expect(r.status).toBe(201);
    expect(r.body.data.visit).toMatchObject({ method: 'thumb', visitorId });
    expect(db.store.visitor).toHaveLength(1);
    expect(db.store.visitor[0]).toMatchObject({ visitCount: 2, address: 'Adyala' });
    expect(db.store.visitorFingerprint).toHaveLength(1);
  });

  it('found, but the CNIC typed is another visitor\'s: refused before saving', async () => {
    const c = await connector();
    let { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'new', template: TMPL });
    await checkIn({ visitor: { name: 'Arshad' }, fingerprintToken: token });
    await checkIn({ visitor: { name: 'Bilal', cnic: '35202-1234567-1' } });
    const arshad = db.store.visitor.find((v) => v.name === 'Arshad');
    ({ token } = (await ask(c.id)).body.data);
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'found', visitorId: arshad.id });
    const r = await checkIn({ visitor: { name: 'Arshad', cnic: '35202-1234567-1' }, fingerprintToken: token });
    expect(r.status).toBe(400);
    expect(r.body.errors.cnic).toMatch(/another visitor \(Bilal\)/);
    expect(db.store.visitorLog).toHaveLength(2);
  });

  it('"found" for a visitor whose fingerprint is not kept fails; so does a simulated finger', async () => {
    const c = await connector();
    let { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    expect((await report(c.key, token, { state: 'found', visitorId: 99 })).body.data.status).toBe('failed');
    ({ token } = (await ask(c.id)).body.data);
    await jobs(c.key, 0);
    const sim = await report(c.key, token, { state: 'new', template: SIM });
    expect(sim.body.data.status).toBe('failed');
    expect((await status(token)).body.data.message).toMatch(/simulated reader/);
    process.env.BIOMETRIC_ALLOW_SIMULATED = '1';
    ({ token } = (await ask(c.id)).body.data);
    await jobs(c.key, 0);
    expect((await report(c.key, token, { state: 'new', template: SIM })).body.data.status).toBe('done');
  });

  it('the connector says why it could not (a staff member\'s finger, no reader)', async () => {
    const c = await connector();
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'failed', message: "This is Sana Bibi's fingerprint (staff), not a visitor's." });
    expect((await status(token)).body.data).toMatchObject({ status: 'failed', message: "This is Sana Bibi's fingerprint (staff), not a visitor's." });
  });

  it('cancelled at the desk: the connector is told to stop', async () => {
    const c = await connector();
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    expect((await deskCall({ method: 'DELETE', url: `/fingerprint/${token}` })).body.data.cancelled).toBe(true);
    expect((await report(c.key, token, { state: 'progress', step: 1 })).body.data.status).toBe('cancelled');
    expect((await report(c.key, token, { state: 'new', template: TMPL })).body.data.status).toBe('cancelled');
    expect(db.store.fingerprintRequest[0].data ?? null).toBeNull();
  });

  it('a request nobody collects, or that runs too long, ends by itself', async () => {
    const c = await connector();
    const { token } = (await ask(c.id)).body.data;
    db.store.fingerprintRequest[0].createdAt = new Date(Date.now() - VF.TAKE_MS - 1000);
    expect((await status(token)).body.data).toMatchObject({ status: 'failed', message: expect.stringMatching(/did not answer/) });
    expect((await jobs(c.key, 0)).body.data.job).toBeNull();
    const two = (await ask(c.id)).body.data.token;
    await jobs(c.key, 0);
    db.store.fingerprintRequest.find((r) => r.token === two).takenAt = new Date(Date.now() - VF.RUN_MS - 1000);
    expect((await report(c.key, two, { state: 'new', template: TMPL })).body.data.status).toBe('failed');
  });

  it('a connector reports only its own requests', async () => {
    const c = await connector();
    const other = await connector({ name: 'Gate PC' });
    const { token } = (await ask(c.id)).body.data;
    expect((await report(other.key, token, { state: 'new', template: TMPL })).status).toBe(404);
  });
});

describe('visitors\' fingerprints on the connectors', () => {
  async function keptFor(c, name = 'Arshad') {
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'new', template: TMPL });
    await checkIn({ visitor: { name }, fingerprintToken: token });
    return db.store.visitor.find((v) => v.name === name);
  }

  it('go to a connector that asks for visitors, as kind "visitor" with pin V<id>', async () => {
    const c = await connector();
    const v = await keptFor(c);
    const r = await dev(c.key, { method: 'GET', url: '/connector/v1/templates', query: { format: 'reader', visitors: '1' } });
    expect(r.status).toBe(200);
    expect(r.body.data.people).toEqual([expect.objectContaining({ pin: `V${v.id}`, kind: 'visitor', id: v.id, name: 'Arshad' })]);
    const [t] = r.body.data.templates;
    expect(t).toMatchObject({ pin: `V${v.id}`, data: TMPL });
    expect(t.id).toBeGreaterThan(VF.VISITOR_ID_BASE);
  });

  it('never to an older connector (it would take them for attendance)', async () => {
    const c = await connector();
    await keptFor(c);
    const r = await dev(c.key, { method: 'GET', url: '/connector/v1/templates', query: { format: 'reader' } });
    expect(r.body.data.people).toEqual([]);
    expect(r.body.data.templates).toEqual([]);
  });

  it('a new one changes the signature, so connectors download again', async () => {
    const c = await connector();
    const hello = async () => (await dev(c.key, { method: 'POST', url: '/connector/v1/hello', body: json({ appVersion: '1.1.0' }) })).body.data.templates.signature;
    const before = await hello();
    await keptFor(c);
    expect(await hello()).not.toBe(before);
  });

  it('a visitor\'s finger sent as a scan never marks attendance', async () => {
    const c = await connector();
    const v = await keptFor(c);
    const r = await dev(c.key, { method: 'POST', url: '/connector/v1/events', body: json({ events: [{ eventId: 'evt-visitor-0001', pin: `V${v.id}`, at: new Date().toISOString() }] }) });
    expect(r.body.data.results[0]).toMatchObject({ result: 'refused', message: expect.stringMatching(/visitor's fingerprint/) });
    expect(db.store.biometricPunch).toHaveLength(0);
  });

  it('the visit shows the fingerprint is kept; the admin can remove it, reception cannot', async () => {
    const c = await connector();
    const v = await keptFor(c);
    const visit = db.store.visitorLog[0];
    expect((await deskCall({ method: 'GET', url: `/visits/${visit.id}` })).body.data.hasFingerprint).toBe(true);
    expect((await deskCall({ method: 'DELETE', url: `/visitors/${v.id}/fingerprint` })).status).toBe(403);
    const r = await deskCall({ method: 'DELETE', url: `/visitors/${v.id}/fingerprint` }, admin);
    expect(r.body.data.removed).toBe(1);
    expect(db.store.visitorFingerprint).toHaveLength(0);
    expect(db.store.auditLog.some((a) => a.action === 'VISITOR_FINGERPRINT_REMOVED')).toBe(true);
  });
});

describe('versions', () => {
  it('1.1.0 and later read visitors', () => {
    expect(VF.versionAtLeast('1.1.0')).toBe(true);
    expect(VF.versionAtLeast('1.2')).toBe(true);
    expect(VF.versionAtLeast('2.0.0-beta')).toBe(true);
    expect(VF.versionAtLeast('1.0.9')).toBe(false);
    expect(VF.versionAtLeast('1.0.0-test')).toBe(false);
    expect(VF.versionAtLeast('')).toBe(false);
    expect(VF.isVisitorPin('V12')).toBe(true);
    expect(VF.isVisitorPin('1012')).toBe(false);
    expect(VF.isVisitorPin('VX')).toBe(false);
  });
});

describe('the connector collecting a request at the moment its wait ends', () => {
  // take() marks the request "taken" slowly (a slow database), so the wait
  // ends while it is still running: the request must reach the connector, or
  // go back to waiting, never be lost as "taken" by nobody.
  const slowTake = () => {
    const real = prisma.fingerprintRequest.updateMany;
    prisma.fingerprintRequest.updateMany = async (a) => { if (a?.data?.status === 'taken') await new Promise((r) => setTimeout(r, 200)); return real(a); };
    return () => { prisma.fingerprintRequest.updateMany = real; };
  };

  it('a look still running when the wait ends is waited for, and its request delivered', async () => {
    const c = await connector();
    const device = db.store.biometricDevice.find((d) => d.id === c.id);
    const restore = slowTake();
    try {
      const waiting = VF.nextJob(device, { waitMs: 300 });
      await new Promise((r) => setTimeout(r, 150));
      const { token } = (await ask(c.id)).body.data; // rings: a look starts, still running at 300 ms
      const job = await waiting;
      expect(job).toMatchObject({ id: token, kind: 'visitor-finger' });
      expect((await status(token)).body.data.status).toBe('taken');
    } finally { restore(); }
  });

  it('taken after the connector went away: back to waiting, and its next ask gets it', async () => {
    const c = await connector();
    const device = db.store.biometricDevice.find((d) => d.id === c.id);
    const restore = slowTake();
    const stop = new AbortController();
    let token;
    try {
      const waiting = VF.nextJob(device, { waitMs: 5000, signal: stop.signal });
      await new Promise((r) => setTimeout(r, 50));
      ({ token } = (await ask(c.id)).body.data);
      setTimeout(() => stop.abort(), 50); // gone while take() is still marking it
      expect(await waiting).toBeNull();
    } finally { restore(); }
    expect(db.store.fingerprintRequest.find((r) => r.token === token)).toMatchObject({ status: 'waiting', takenAt: null });
    expect((await jobs(c.key, 0)).body.data.job).toMatchObject({ id: token });
  });

  it('release puts back only a request nothing was read for yet', async () => {
    const c = await connector();
    const device = db.store.biometricDevice.find((d) => d.id === c.id);
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'progress', step: 1, of: 3 });
    expect(await VF.release(device, token)).toBe(false);
    expect(db.store.fingerprintRequest[0].status).toBe('taken');
  });
});

describe('a new fingerprint for a visitor who already has one kept', () => {
  const TMPL_B = Buffer.from('a different finger, same mobile number '.repeat(6)).toString('base64');
  async function readNew(c, template) {
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'new', template });
    return token;
  }

  it('is refused (409, in the fingerprint box): the old one is not replaced', async () => {
    const c = await connector();
    await checkIn({ visitor: { name: 'Arshad', phone: '03465146609' }, fingerprintToken: await readNew(c, TMPL) });
    const kept = db.store.visitorFingerprint[0].data;
    // Someone else (or the same person's finger not matching) with Arshad's mobile number.
    const token = await readNew(c, TMPL_B);
    const r = await checkIn({ visitor: { name: 'Bilal', phone: '0346 5146609' }, fingerprintToken: token });
    expect(r.status).toBe(409);
    expect(r.body.errors.fingerprint).toBe(VF.alreadyKept('Arshad'));
    expect(r.body.errors.fingerprint).toMatch(/^Arshad already has a fingerprint kept, and this finger did not match it\. If this is someone else, clear the mobile number and CNIC\./);
    expect(r.body.errors.fingerprint).toMatch(/Visitors by day → open the visit → Remove fingerprint/);
    expect(db.store.visitorFingerprint).toHaveLength(1);
    expect(db.store.visitorFingerprint[0].data).toBe(kept);
    expect(db.store.visitorLog).toHaveLength(1);
    // Without the mobile number it is a new visitor, with this fingerprint.
    const ok = await checkIn({ visitor: { name: 'Bilal' }, fingerprintToken: token });
    expect(ok.status).toBe(201);
    expect(db.store.visitorFingerprint).toHaveLength(2);
  });

  it('also when found only while saving (kept from another desk a moment before)', async () => {
    const c = await connector();
    await checkIn({ visitor: { name: 'Arshad', cnic: '35202-1234567-1' }, fingerprintToken: await readNew(c, TMPL) });
    const token = await readNew(c, TMPL_B);
    const realHas = VF.has;
    VF.has = async () => false; // the desk's check saw none yet
    try {
      const r = await checkIn({ visitor: { name: 'Arshad', cnic: '35202-1234567-1' }, fingerprintToken: token });
      expect(r.status).toBe(409);
      expect(r.body.errors.fingerprint).toMatch(/already has a fingerprint kept/);
    } finally { VF.has = realHas; }
    expect(db.store.visitorFingerprint).toHaveLength(1);
  });

  it('two desks keeping a first fingerprint for the same visitor at once: no "duplicate entry"', async () => {
    const c = await connector();
    const token = await readNew(c, TMPL);
    const real = prisma.visitorFingerprint.create;
    prisma.visitorFingerprint.create = async () => { throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }); };
    try {
      const r = await checkIn({ visitor: { name: 'Arshad' }, fingerprintToken: token });
      expect(r.status).toBe(409);
      expect(r.body.errors.fingerprint).toMatch(/^Arshad already has a fingerprint kept/);
      expect(r.body.message).not.toMatch(/duplicate/i);
    } finally { prisma.visitorFingerprint.create = real; }
  });

  it('the same fingerprint read used twice is told in the fingerprint box', async () => {
    const c = await connector();
    const token = await readNew(c, TMPL);
    const realPeek = VF.peek;
    const row = { ...db.store.fingerprintRequest[0] };
    VF.peek = async () => ({ row, visitorId: null }); // as if read before the other desk used it
    try {
      db.store.fingerprintRequest[0].status = 'used';
      const r = await checkIn({ visitor: { name: 'Arshad' }, fingerprintToken: token });
      expect(r.status).toBe(409);
      expect(r.body.errors.fingerprint).toMatch(/just saved with another visit/);
    } finally { VF.peek = realPeek; }
  });
});

describe("a visitor's fingerprint the server cannot unseal", () => {
  it('is listed without data, so the connector keeps its copy', async () => {
    process.env.BIOMETRIC_TEMPLATE_KEY = crypto.randomBytes(32).toString('hex');
    const c = await connector();
    const { token } = (await ask(c.id)).body.data;
    await jobs(c.key, 0);
    await report(c.key, token, { state: 'new', template: TMPL });
    await checkIn({ visitor: { name: 'Arshad' }, fingerprintToken: token });
    delete process.env.BIOMETRIC_TEMPLATE_KEY;
    const r = await dev(c.key, { method: 'GET', url: '/connector/v1/templates', query: { format: 'reader', visitors: '1' } });
    expect(r.body.data.people).toEqual([expect.objectContaining({ kind: 'visitor', name: 'Arshad' })]);
    expect(r.body.data.templates).toHaveLength(1);
    expect(r.body.data.templates[0]).not.toHaveProperty('data');
    expect(r.body.data.unreadable).toBe(1);
  });
});
