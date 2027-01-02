/**
 * The IlmForge Biometric Connector against an in-memory database: pairing
 * and the key, enrolling with a guardian's agreement, the fingerprints a
 * connector downloads (branch, people who left, sealing), scans marked by
 * markPass and received once, and one school never reaching another's.
 */
import { describe, it, expect, beforeEach, afterAll, afterEach } from 'vitest';
import { createRequire } from 'module';
import crypto from 'crypto';
import { installFakeDb, call, yesterdayAt, prisma } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const biometric = require('../../src/routes/biometric.routes.js');
const machine = require('../../src/routes/machinePush.routes.js');
const C = require('../../src/services/biometricConnector.service.js');
const M = require('../../src/services/biometricMachines.service.js');
const T = require('../../src/utils/templateCrypto.js');
afterAll(() => db.restore());

const admin = { id: 1, role: 'admin', email: 'office@school.pk' };
const teacher = { id: 2, role: 'teacher' };
const TMPL = Buffer.from('ZKFinger10 template for tests '.repeat(8)).toString('base64');
const TMPL2 = Buffer.from('another finger template for tests '.repeat(8)).toString('base64');
const settings = JSON.stringify({ attendanceDevices: { lateAfter: '08:00', staffLateAfter: '08:30', gapMinutes: 30 } });
const consent = { by: 'Raza Ahmed', relation: 'father', confirmed: true };
const sha = (k) => crypto.createHash('sha256').update(k).digest('hex');

beforeEach(() => db.reset({
  school: [{ id: 1, name: 'Future Foundation School', slug: 'ffs', settingsJson: settings }, { id: 2, name: 'Other School', slug: 'other', settingsJson: settings }],
  campus: [{ id: 1, schoolId: 1, name: 'Main', isMain: true }, { id: 2, schoolId: 1, name: 'Girls branch', isMain: false }, { id: 9, schoolId: 2, name: 'Other main' }],
  student: [
    { id: 7, schoolId: 1, campusId: 1, name: 'Ali Raza', rollNo: '25', status: 'active', deletedAt: null, classId: 3, sectionId: 4, class: { name: 'Class 5' }, section: { name: 'A' } },
    { id: 8, schoolId: 1, campusId: 2, name: 'Hina Khan', rollNo: '26', status: 'active', deletedAt: null, class: { name: 'Class 6' }, section: { name: 'B' } },
    { id: 9, schoolId: 1, campusId: 1, name: 'Usman Ali', rollNo: '27', status: 'passout', deletedAt: null, class: { name: 'Class 10' }, section: null },
    { id: 50, schoolId: 2, campusId: 9, name: 'Other Student', rollNo: '25', status: 'active', deletedAt: null, class: { name: 'One' }, section: null },
  ],
  staff: [{ id: 5, schoolId: 1, campusId: 2, name: 'Sana Bibi', empCode: 'T5', designation: 'Teacher', isActive: true, deletedAt: null }],
}));
afterEach(() => { delete process.env.BIOMETRIC_TEMPLATE_KEY; delete process.env.CONNECTOR_LATEST_VERSION; });

async function pairAs(schoolId = 1, body = {}) {
  const r = await call(biometric, { method: 'POST', url: '/connector/pair', user: admin, schoolId, body: { name: 'Office PC', computer: 'OFFICE-1', appVersion: '1.0.0', ...body } });
  expect(r.status).toBe(201);
  return r.body.data;
}
const dev = (key, opts) => call(machine, { ...opts, headers: { Authorization: `Bearer ${key}` } });
const json = (o) => Buffer.from(JSON.stringify(o));
const enrolAs = (body, user = admin, schoolId = 1) => call(biometric, { method: 'POST', url: '/connector/enrol', user, schoolId, body: { format: 'reader', template: TMPL, ...body } });
const scan = (key, events) => dev(key, { method: 'POST', url: '/connector/v1/events', body: json({ events }) });
const ev = (pin, at, extra = {}) => ({ eventId: crypto.randomUUID(), pin, at: at.toISOString(), ...extra });

describe('pairing', () => {
  it('gives the computer a key once and keeps only its hash', async () => {
    const { key, device, school } = await pairAs(1, { campusId: 2 });
    expect(key).toMatch(/^ifc_[A-Za-z0-9_-]{40,}$/);
    expect(school).toMatchObject({ id: 1, name: 'Future Foundation School' });
    const row = db.store.biometricDevice.find((d) => d.id === device.id);
    expect(row).toMatchObject({ kind: 'connector', schoolId: 1, campusId: 2, keyHash: sha(key) });
    expect(JSON.stringify(db.store)).not.toContain(key);
    expect(db.store.auditLog.at(-1)).toMatchObject({ action: 'BIOMETRIC_CONNECTOR_PAIRED', schoolId: 1, userId: 1 });
  });

  it('is for the administrator only, and only to a branch of the school', async () => {
    const r = await call(biometric, { method: 'POST', url: '/connector/pair', user: teacher, body: {} });
    expect(r.status).toBe(403);
    const other = await call(biometric, { method: 'POST', url: '/connector/pair', user: admin, body: { campusId: 9 } });
    expect(other.status).toBe(404);
    expect(db.store.biometricDevice).toHaveLength(0);
  });

  it('pairing the same computer again ends the old key', async () => {
    const first = await pairAs();
    const again = await pairAs(1, { replaceId: first.device.id });
    expect(again.device.id).toBe(first.device.id);
    expect((await dev(first.key, { method: 'POST', url: '/connector/v1/hello', body: json({}) })).status).toBe(401);
    expect((await dev(again.key, { method: 'POST', url: '/connector/v1/hello', body: json({}) })).status).toBe(200);
  });

  it('the machines list shows the connector but never its key hash', async () => {
    const { key } = await pairAs();
    await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ appVersion: '1.0.0', computer: 'OFFICE-1', pending: 3, reader: { vendor: 'ZKTeco', model: 'Live20R', connected: true } }) });
    const r = await call(biometric, { url: '/devices', user: admin });
    const row = r.body.data.find((d) => d.kind === 'connector');
    expect(row).toMatchObject({ kindName: 'Biometric Connector', online: true, connector: { computer: 'OFFICE-1', appVersion: '1.0.0', pending: 3 } });
    expect(row.connector.reader).toMatchObject({ model: 'Live20R', connected: true });
    expect(JSON.stringify(r.body)).not.toContain('keyHash');
    expect(JSON.stringify(r.body)).not.toContain(sha(key));
  });
});

describe('the key', () => {
  it('no key, a wrong key, a removed or switched-off connector', async () => {
    expect((await call(machine, { method: 'POST', url: '/connector/v1/hello', body: json({}) })).body.code).toBe('unpaired');
    expect((await dev('ifc_thisIsNotTheRightKeyAtAll000000', { method: 'POST', url: '/connector/v1/hello', body: json({}) })).body.code).toBe('revoked');
    const { key, device } = await pairAs();
    await call(biometric, { method: 'PUT', url: `/devices/${device.id}`, user: admin, body: { isActive: false } });
    const off = await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({}) });
    expect([off.status, off.body.code]).toEqual([403, 'off']);
    await call(biometric, { method: 'DELETE', url: `/devices/${device.id}`, user: admin });
    const gone = await dev(key, { method: 'POST', url: '/connector/v1/events', body: json({ events: [] }) });
    expect([gone.status, gone.body.code]).toEqual([401, 'revoked']);
  });

  it('hello: the school, its rules, the clock and whether fingerprints changed', async () => {
    const { key, device } = await pairAs();
    const r = await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ clockUtc: new Date(Date.now() - 120e3).toISOString() }) });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ school: { id: 1, name: 'Future Foundation School' }, device: { id: device.id }, encryption: false });
    expect(r.body.data.rules).toMatchObject({ lateAfter: '08:00', gapMinutes: 30, timeZone: '+05:00' });
    expect(r.body.data.clockOffsetSec).toBeGreaterThanOrEqual(119);
    const sig = r.body.data.templates.signature;
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    const r2 = await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({}) });
    expect(r2.body.data.templates.signature).not.toBe(sig);
    expect(db.store.biometricDevice[0].lastSyncAt).toBeInstanceOf(Date);
  });

  it('an unreadable body is refused, not guessed at', async () => {
    const { key } = await pairAs();
    const r = await dev(key, { method: 'POST', url: '/connector/v1/events', body: Buffer.from('{not json') });
    expect(r.status).toBe(400);
  });
});

describe('enrolling', () => {
  it("a student's fingerprint needs a parent's or guardian's agreement", async () => {
    const r = await enrolAs({ personType: 'student', personId: 7, finger: 6 });
    expect([r.status, r.body.code]).toEqual([400, 'consent']);
    const half = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent: { by: 'Raza Ahmed', relation: 'father' } });
    expect(half.status).toBe(400);
    expect(db.store.biometricTemplate).toHaveLength(0);
  });

  it('keeps it as a reader fingerprint under the Device ID, with the agreement', async () => {
    const { device } = await pairAs();
    const r = await call(biometric, { method: 'POST', url: '/connector/enrol', user: admin, headers: { 'X-Connector-Device': String(device.id) }, body: { personType: 'student', personId: 7, finger: 6, format: 'reader', template: TMPL, consent } });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ pin: '17', finger: 6, fingerName: 'right index', replaced: false, person: { name: 'Ali Raza', code: '25', className: 'Class 5' } });
    expect(db.store.biometricTemplate[0]).toMatchObject({ schoolId: 1, pin: '17', kind: 'finger', slot: 106, format: 'reader', data: TMPL, deviceId: device.id });
    expect(db.store.biometricUser[0]).toMatchObject({ pin: '17', personType: 'student', personId: 7, consentBy: 'Raza Ahmed', consentRel: 'father', consentUser: 1 });
    const log = db.store.auditLog.find((a) => a.action === 'BIOMETRIC_ENROLLED');
    expect(log).toMatchObject({ resource: 'biometric_student', resourceId: 7 });
    expect(log.details).not.toContain(TMPL.slice(0, 20));
  });

  it('the same finger again needs Re-enrol', async () => {
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    const again = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, template: TMPL2 });
    expect([again.status, again.body.code]).toEqual([409, 'enrolled']);
    const re = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, template: TMPL2, replace: true });
    expect(re.body.data.replaced).toBe(true);
    expect(db.store.biometricTemplate).toHaveLength(1);
    expect(db.store.biometricTemplate[0].data).toBe(TMPL2);
    expect(db.store.auditLog.some((a) => a.action === 'BIOMETRIC_REENROLLED')).toBe(true);
  });

  it('staff agree for themselves; people who left and other schools are refused', async () => {
    const staff = await enrolAs({ personType: 'staff', personId: 5, finger: 5, consent: { confirmed: true } });
    expect(staff.status).toBe(201);
    expect(db.store.biometricUser.find((u) => u.personType === 'staff')).toMatchObject({ pin: '25', consentRel: 'self', consentBy: 'Sana Bibi' });
    expect((await enrolAs({ personType: 'student', personId: 9, finger: 6, consent })).status).toBe(409);
    expect((await enrolAs({ personType: 'student', personId: 50, finger: 6, consent })).status).toBe(404);
    expect((await enrolAs({ personType: 'student', personId: 7, finger: 6, consent }, teacher)).status).toBe(403);
  });

  it('refuses what is not a fingerprint, or another format', async () => {
    expect((await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, template: 'short' })).status).toBe(400);
    expect((await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, template: '<script>'.repeat(20) })).status).toBe(400);
    expect((await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, format: 'iso19794' })).status).toBe(400);
    expect((await enrolAs({ personType: 'student', personId: 7, finger: 12, consent })).status).toBe(400);
  });

  it("refuses the simulated reader's fingerprints (testing only) unless the server allows them", async () => {
    const fake = Buffer.from('ILMFORGE-SIMULATED-FINGERPRINT-TESTING-ONLY|ali-index|enrolled|'.padEnd(96, '.')).toString('base64');
    const r = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, template: fake });
    expect([r.status, r.body.code]).toEqual([400, 'simulated']);
    expect(r.body.message).toMatch(/simulated reader/);
    expect(db.store.biometricTemplate).toHaveLength(0);
    process.env.BIOMETRIC_ALLOW_SIMULATED = '1';
    try {
      expect((await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, template: fake })).status).toBeLessThan(300);
    } finally { delete process.env.BIOMETRIC_ALLOW_SIMULATED; }
  });

  it("a branch's connector does not enrol another branch's student (its finger would not load there)", async () => {
    const { device } = await pairAs(1, { campusId: 1 });
    const viaConnector = (personId) => call(biometric, { method: 'POST', url: '/connector/enrol', user: admin, schoolId: 1, headers: { 'X-Connector-Device': String(device.id) }, body: { format: 'reader', template: TMPL, personType: 'student', personId, finger: 6, consent } });
    const other = await viaConnector(8);
    expect([other.status, other.body.code]).toEqual([409, 'branch']);
    expect(other.body.message).toMatch(/Hina Khan is in another branch/);
    expect((await viaConnector(7)).status).toBeLessThan(300);
  });

  it('status, removing one finger, all fingers, and withdrawing the agreement', async () => {
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    await enrolAs({ personType: 'student', personId: 7, finger: 3, consent, template: TMPL2 });
    let s = await call(biometric, { url: '/connector/enrolment/student/7', user: admin });
    expect(s.body.data.fingers.map((f) => f.finger)).toEqual([3, 6]);
    expect(s.body.data.consent).toMatchObject({ by: 'Raza Ahmed', relation: 'father' });
    const one = await call(biometric, { method: 'DELETE', url: '/connector/enrol/student/7', user: admin, query: { finger: '3' } });
    expect(one.body.data.removed).toBe(1);
    const all = await call(biometric, { method: 'DELETE', url: '/connector/enrol/student/7', user: admin, query: { withdraw: '1' } });
    expect(all.body.data).toEqual({ removed: 1, withdrawn: true });
    s = await call(biometric, { url: '/connector/enrolment/student/7', user: admin });
    expect(s.body.data.fingers).toEqual([]);
    expect(s.body.data.consent).toBeNull();
    expect(db.store.auditLog.map((a) => a.action)).toEqual(expect.arrayContaining(['BIOMETRIC_DELETED', 'BIOMETRIC_CONSENT_WITHDRAWN']));
  });
});

describe('the fingerprints a connector downloads', () => {
  beforeEach(async () => {
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    await enrolAs({ personType: 'student', personId: 8, finger: 6, consent, template: TMPL2 });
    await enrolAs({ personType: 'staff', personId: 5, finger: 5, consent: { confirmed: true } });
  });

  it('everyone of the school, with who they are', async () => {
    const { key } = await pairAs();
    const r = await dev(key, { url: '/connector/v1/templates', query: { format: 'reader' } });
    expect(r.status).toBe(200);
    expect(r.body.data.templates.map((t) => [t.pin, t.finger, !!t.data])).toEqual([['17', 6, true], ['18', 6, true], ['25', 5, true]]);
    expect(r.body.data.people.find((p) => p.pin === '17')).toMatchObject({ kind: 'student', id: 7, name: 'Ali Raza', code: '25', className: 'Class 5', sectionName: 'A' });
  });

  it("a branch's connector: its own students, and all staff", async () => {
    const { key } = await pairAs(1, { campusId: 1 });
    const r = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(r.body.data.templates.map((t) => t.pin)).toEqual(['17', '25']);
  });

  it('a student with no branch is on every branch connector', async () => {
    db.store.student.find((x) => x.id === 8).campusId = null;
    const { key } = await pairAs(1, { campusId: 1 });
    const r = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(r.body.data.templates.map((t) => t.pin)).toEqual(['17', '18', '25']);
  });

  it('after a download, only what changed comes with its data', async () => {
    const { key } = await pairAs();
    const first = await dev(key, { url: '/connector/v1/templates', query: {} });
    for (const t of db.store.biometricTemplate) t.updatedAt = new Date(Date.now() - 60e3);
    db.store.biometricTemplate.find((t) => t.pin === '18').updatedAt = new Date(Date.now() + 1000);
    const next = await dev(key, { url: '/connector/v1/templates', query: { since: first.body.data.serverTime } });
    expect(next.body.data.templates.map((t) => [t.pin, !!t.data])).toEqual([['17', false], ['18', true], ['25', false]]);
  });

  it('leaves out people who left, and another format', async () => {
    db.store.student.find((s) => s.id === 7).status = 'inactive';
    const { key } = await pairAs();
    const r = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(r.body.data.templates.map((t) => t.pin)).toEqual(['18', '25']);
    expect((await dev(key, { url: '/connector/v1/templates', query: { format: 'fp' } })).status).toBe(400);
  });

  it("another school's connector gets none of them", async () => {
    const { key } = await pairAs(2);
    const r = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(r.body.data.templates).toEqual([]);
    expect(r.body.data.people).toEqual([]);
  });
});

describe('sealed fingerprints (BIOMETRIC_TEMPLATE_KEY)', () => {
  it('kept sealed, opened only for a connector', async () => {
    process.env.BIOMETRIC_TEMPLATE_KEY = crypto.randomBytes(32).toString('hex');
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    const stored = db.store.biometricTemplate[0].data;
    expect(stored.startsWith('enc1:')).toBe(true);
    expect(stored).not.toContain(TMPL.slice(0, 16));
    const { key } = await pairAs();
    const r = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(r.body.data.templates[0].data).toBe(TMPL);
    // The key lost: never sent broken, but still listed (without data), so a
    // connector keeps the copy it has instead of forgetting it.
    delete process.env.BIOMETRIC_TEMPLATE_KEY;
    const lost = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(lost.body.data.templates).toEqual([expect.objectContaining({ pin: '17', finger: 6 })]);
    expect(lost.body.data.templates[0]).not.toHaveProperty('data');
    expect(lost.body.data.unreadable).toBe(1);
  });

  it('seal and open; plain without a key; a wrong-size key is reported', () => {
    expect(T.seal('abc')).toBe('abc');
    process.env.BIOMETRIC_TEMPLATE_KEY = crypto.randomBytes(32).toString('base64');
    const s = T.seal('abc');
    expect(s).not.toBe(T.seal('abc')); // a new IV each time
    expect(T.open(s)).toBe('abc');
    expect(T.open('plain')).toBe('plain');
    const tampered = `enc1:${Buffer.from(Buffer.from(s.slice(5), 'base64').map((b, i) => (i === 30 ? b ^ 1 : b))).toString('base64')}`;
    expect(() => T.open(tampered)).toThrow();
    process.env.BIOMETRIC_TEMPLATE_KEY = 'too-short';
    expect(T.status()).toMatchObject({ sealed: false });
    expect(T.status().problem).toMatch(/32 bytes/);
  });
});

describe('scans', () => {
  let key;
  let deviceId;
  beforeEach(async () => {
    ({ key, device: { id: deviceId } } = await pairAs());
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    await enrolAs({ personType: 'staff', personId: 5, finger: 5, consent: { confirmed: true } });
  });

  it('a student: marked present at the time of the scan, by markPass', async () => {
    const e = ev('17', yesterdayAt('07:40'));
    const r = await scan(key, [e]);
    expect(r.status).toBe(200);
    expect(r.body.data.results).toEqual([expect.objectContaining({ eventId: e.eventId, result: 'marked', action: 'in', status: 'present', person: expect.objectContaining({ name: 'Ali Raza' }) })]);
    expect(db.store.attendance).toHaveLength(1);
    expect(db.store.attendance[0]).toMatchObject({ studentId: 7, status: 'present', method: 'biometric' });
    expect(db.store.biometricPunch[0]).toMatchObject({ eventId: e.eventId, deviceId, method: 'fingerprint', personType: 'student', personId: 7 });
  });

  it('the same scan sent again is received once', async () => {
    const e = ev('17', yesterdayAt('07:40'));
    await scan(key, [e]);
    const again = await scan(key, [e]);
    expect(again.body.data.results[0]).toMatchObject({ eventId: e.eventId, result: 'duplicate' });
    expect(db.store.biometricPunch).toHaveLength(1);
    expect(db.store.attendance).toHaveLength(1);
  });

  it('late after the school time; quick second scans are "already marked"', async () => {
    const r = await scan(key, [ev('17', yesterdayAt('08:20')), ev('17', yesterdayAt('08:21')), ev('17', yesterdayAt('08:22'))]);
    expect(r.body.data.results.map((x) => [x.result, x.action, x.status])).toEqual([['marked', 'in', 'late'], ['marked', 'again', 'late'], ['marked', 'again', 'late']]);
    expect(db.store.attendance).toHaveLength(1);
    expect(db.store.attendance[0].status).toBe('late');
  });

  it('staff: checked in, then checked out after the gap', async () => {
    const r = await scan(key, [ev('25', yesterdayAt('08:10')), ev('25', yesterdayAt('14:05'))]);
    expect(r.body.data.results.map((x) => x.action)).toEqual(['in', 'out']);
    expect(db.store.staffAttendance[0]).toMatchObject({ staffId: 5, status: 'present' });
    expect(db.store.staffAttendance[0].checkOut).toEqual(yesterdayAt('14:05'));
  });

  it('a check-in / check-out screen sends its direction', async () => {
    const r = await scan(key, [ev('25', yesterdayAt('08:10'), { direction: 'out' })]);
    expect(r.body.data.results[0].action).toBe('out');
  });

  it('a user number linked to nobody is kept, and received once', async () => {
    const e = ev('999', yesterdayAt('07:50'));
    const r = await scan(key, [e]);
    expect(r.body.data.results[0]).toMatchObject({ result: 'unlinked' });
    expect(db.store.biometricPunch.find((p) => p.pin === '999')).toMatchObject({ matched: false, eventId: e.eventId });
    expect((await scan(key, [e])).body.data.results[0].result).toBe('duplicate');
  });

  it('too old, ahead of the clock, not a scan, a student who left', async () => {
    db.store.student.find((s) => s.id === 7).status = 'inactive';
    const old = ev('17', new Date(Date.now() - 40 * 864e5));
    const ahead = ev('17', new Date(Date.now() + 3600e3));
    const r = await scan(key, [old, ahead, { eventId: 'x', pin: '17', at: new Date().toISOString() }, { eventId: crypto.randomUUID(), at: 'yesterday' }, ev('17', yesterdayAt('07:30'))]);
    expect(r.body.data.results.map((x) => x.result)).toEqual(['refused', 'refused', 'invalid', 'invalid', 'refused']);
    expect(r.body.data.results[4].message).toMatch(/left the school/);
    expect(db.store.attendance).toHaveLength(0);
  });

  it("a computer clock minutes off: scan times corrected by its last hello, shown on the machine's card", async () => {
    // Ten minutes slow: a scan it calls 07:30 was at 07:40.
    await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ clockUtc: new Date(Date.now() - 600e3).toISOString() }) });
    const slow = ev('17', new Date(yesterdayAt('07:30').getTime()));
    expect((await scan(key, [slow])).body.data.results[0].result).toBe('marked');
    const punch = db.store.biometricPunch.find((x) => x.eventId === slow.eventId);
    expect(Math.abs(punch.punchTime.getTime() - yesterdayAt('07:40').getTime())).toBeLessThan(5000);
    const list = await call(biometric, { url: '/devices', user: admin, schoolId: 1 });
    const card = list.body.data.find((d) => d.kind === 'connector');
    expect(card.clockOffsetSec).toBeGreaterThanOrEqual(599);

    // Ten minutes fast: its "now + 8 min" is two minutes ago, not refused as ahead.
    await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ clockUtc: new Date(Date.now() + 600e3).toISOString() }) });
    const fast = ev('25', new Date(Date.now() + 480e3));
    const r = await scan(key, [fast]);
    expect(r.body.data.results[0].result).toBe('marked');

    // A minute off is left alone; days off are not "corrected" (the date was set wrong later).
    await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ clockUtc: new Date(Date.now() - 60e3).toISOString() }) });
    const near = ev('17', yesterdayAt('09:00'));
    await scan(key, [near]);
    expect(db.store.biometricPunch.find((x) => x.eventId === near.eventId).punchTime).toEqual(yesterdayAt('09:00'));
  });

  it('a scan kept while offline is corrected by the clock offset the connector knew then (1.4.0), not by its latest hello', async () => {
    // Taken an hour ago on a computer 5 h fast; the clock was set right before the internet came back.
    await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ clockUtc: new Date().toISOString() }) });
    const trueAt = Date.now() - 3600e3;
    const kept = ev('17', new Date(trueAt + 5 * 3600e3), { clockOffsetSec: -5 * 3600 });
    const r = await scan(key, [kept]);
    expect(r.body.data.results[0].result).toBe('marked');
    const punch = db.store.biometricPunch.find((x) => x.eventId === kept.eventId);
    expect(Math.abs(punch.punchTime.getTime() - trueAt)).toBeLessThan(5000);

    // Sent as an older connector sends it (no offset of its own): the latest hello's, as before.
    const old = ev('25', new Date(trueAt + 5 * 3600e3));
    expect((await scan(key, [old])).body.data.results[0]).toMatchObject({ result: 'refused', message: expect.stringMatching(/ahead/) });
  });

  it("a scan's own offset wins over the hello's, within the same limits; missing or null falls back to the hello", async () => {
    // The last hello found the clock ten minutes slow.
    await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ clockUtc: new Date(Date.now() - 600e3).toISOString() }) });
    // The scan's own offset is under two minutes: left alone, not moved by the hello's ten minutes.
    const near = ev('17', yesterdayAt('07:30'), { clockOffsetSec: 30 });
    // Days off: not corrected (the date was set wrong), as for a hello.
    const days = ev('25', yesterdayAt('08:05'), { clockOffsetSec: 3 * 86400 });
    // No offset of its own (null, or not a number): the hello's ten minutes.
    const none = ev('25', yesterdayAt('14:00'), { clockOffsetSec: null });
    const text = ev('17', yesterdayAt('15:00'), { clockOffsetSec: '-900' });
    const r = await scan(key, [near, days, none, text]);
    expect(r.body.data.results.map((x) => x.result)).toEqual(['marked', 'marked', 'marked', 'marked']);
    const at = (e) => db.store.biometricPunch.find((x) => x.eventId === e.eventId).punchTime.getTime();
    expect(at(near)).toBe(yesterdayAt('07:30').getTime());
    expect(at(days)).toBe(yesterdayAt('08:05').getTime());
    expect(Math.abs(at(none) - yesterdayAt('14:10').getTime())).toBeLessThan(5000);
    expect(Math.abs(at(text) - yesterdayAt('15:10').getTime())).toBeLessThan(5000);
  });

  it('at most 200 at a time', async () => {
    const many = Array.from({ length: 201 }, () => ev('17', yesterdayAt('07:30')));
    expect((await scan(key, many)).status).toBe(413);
  });

  it("another school's connector cannot mark this school's people", async () => {
    const other = await pairAs(2);
    const r = await scan(other.key, [ev('17', yesterdayAt('07:40'))]);
    expect(r.body.data.results[0].result).toBe('unlinked');
    expect(db.store.attendance).toHaveLength(0);
    expect(db.store.biometricPunch.every((p) => p.schoolId === 2)).toBe(true);
  });
});

describe('people who left', () => {
  it('their fingerprints are counted and can be deleted', async () => {
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    await enrolAs({ personType: 'staff', personId: 5, finger: 5, consent: { confirmed: true } });
    db.store.student.find((s) => s.id === 7).status = 'inactive';
    const o = await call(biometric, { url: '/connector/overview', user: admin });
    expect(o.body.data).toMatchObject({ enrolledPeople: 2, leftWithFingers: 1, encryption: { sealed: false } });
    const p = await call(biometric, { method: 'POST', url: '/connector/purge-left', user: admin });
    expect(p.body.data).toEqual({ removed: 1, people: 1 });
    expect(db.store.biometricTemplate.map((t) => t.pin)).toEqual(['25']);
  });
});

describe('set-up', () => {
  it('the school and its branches', async () => {
    const r = await call(biometric, { url: '/connector/setup', user: admin });
    expect(r.body.data.school).toMatchObject({ id: 1, name: 'Future Foundation School' });
    expect(r.body.data.campuses.map((c) => c.name)).toEqual(['Main', 'Girls branch']);
    expect(r.body.data.formats).toEqual(['reader']);
    expect(C.FINGER[6]).toBe('right index');
  });
});

describe('the update offered to a connector', () => {
  const offer = async (key, appVersion) => (await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({ appVersion }) })).body.data.update;

  it('only to one older than the release: 1.0.0 yes, 1.1.0 and a newer 1.2.0 no', async () => {
    process.env.CONNECTOR_LATEST_VERSION = '1.1.0';
    const { key } = await pairAs();
    const dl = C.download();
    expect(dl).toMatchObject({ version: '1.1.0', url: expect.stringMatching(/^https:\/\//) });
    expect(await offer(key, '1.0.0')).toEqual({ version: '1.1.0', url: dl.url });
    expect(await offer(key, '1.1.0')).toBeNull();
    expect(await offer(key, '1.2.0')).toBeNull();
  });

  it('the release published with the server when nothing is set', () => {
    const before = [process.env.CONNECTOR_LATEST_VERSION, process.env.CONNECTOR_DOWNLOAD_URL];
    delete process.env.CONNECTOR_LATEST_VERSION;
    delete process.env.CONNECTOR_DOWNLOAD_URL;
    try {
      const dl = C.download();
      expect(dl).toMatchObject({ version: '1.4.0', url: expect.stringMatching(/^https:\/\/.+\.exe$/) });
      // The file and the page are the same release as the version.
      expect(dl.url).toContain(`/connector-v${dl.version}/`);
      expect(dl.page).toMatch(new RegExp(`/tag/connector-v${dl.version.replace(/\./g, '\\.')}$`));
    } finally {
      if (before[0] !== undefined) process.env.CONNECTOR_LATEST_VERSION = before[0];
      if (before[1] !== undefined) process.env.CONNECTOR_DOWNLOAD_URL = before[1];
    }
  });
});

describe('what the connector downloads, and when it downloads again', () => {
  beforeEach(async () => {
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    await enrolAs({ personType: 'student', personId: 8, finger: 6, consent, template: TMPL2 });
  });
  const sig = () => C._test.signature(1);

  it('after a download, the data of only what changed is read from the database', async () => {
    const { key } = await pairAs();
    const first = await dev(key, { url: '/connector/v1/templates', query: {} });
    for (const t of db.store.biometricTemplate) t.updatedAt = new Date(Date.now() - 60e3);
    const changed = db.store.biometricTemplate.find((t) => t.pin === '18');
    changed.updatedAt = new Date(Date.now() + 1000);
    db.calls.length = 0;
    const next = await dev(key, { url: '/connector/v1/templates', query: { since: first.body.data.serverTime } });
    expect(next.body.data.templates.map((t) => [t.pin, !!t.data])).toEqual([['17', false], ['18', true]]);
    const reads = db.calls.filter((c) => c.model === 'biometricTemplate' && c.op === 'findMany');
    // The list is read without the fingerprint data; the data of the changed one only.
    const list = reads.find((c) => c.args.where?.format === 'reader');
    expect(list.args.select.data).toBeUndefined();
    const withData = reads.filter((c) => c.args.select?.data);
    expect(withData).toHaveLength(1);
    expect(withData[0].args.where.id.in).toEqual([changed.id]);
  });

  it('one that cannot be unsealed is listed without data after a download too', async () => {
    process.env.BIOMETRIC_TEMPLATE_KEY = crypto.randomBytes(32).toString('hex');
    await enrolAs({ personType: 'student', personId: 7, finger: 6, consent, replace: true });
    const { key } = await pairAs();
    const since = new Date(Date.now() - 1000).toISOString();
    db.store.biometricTemplate.find((t) => t.pin === '17').updatedAt = new Date(); // re-enrolled after the last download
    delete process.env.BIOMETRIC_TEMPLATE_KEY;
    const r = await dev(key, { url: '/connector/v1/templates', query: { since } });
    const t17 = r.body.data.templates.find((t) => t.pin === '17');
    expect(t17).toBeTruthy();
    expect(t17).not.toHaveProperty('data');
    expect(r.body.data.unreadable).toBe(1);
  });

  it('a punch from an unknown number does not make connectors download again', async () => {
    // The machine users' own rows change with every unknown punch (as the database's updatedAt would).
    const realAggregate = prisma.biometricUser.aggregate;
    prisma.biometricUser.aggregate = async () => ({ _max: { updatedAt: db.store.biometricUser.reduce((m, u) => (u.updatedAt > m ? u.updatedAt : m), new Date(0)) } });
    try {
      const before = await sig();
      await M.keepUnmatched({ schoolId: 1, deviceId: null, pin: '999', at: yesterdayAt('07:50'), method: 'fingerprint' });
      for (const u of db.store.biometricUser) u.updatedAt = new Date(Date.now() + 5000);
      expect(await sig()).toBe(before);
    } finally { prisma.biometricUser.aggregate = realAggregate; }
  });

  it('a student who leaves, moves branch or is renamed does', async () => {
    const before = await sig();
    const ali = db.store.student.find((s) => s.id === 7);
    Object.assign(ali, { status: 'inactive', updatedAt: new Date(Date.now() + 1000) });
    const left = await sig();
    expect(left).not.toBe(before);
    Object.assign(db.store.student.find((s) => s.id === 8), { name: 'Hina Bibi', updatedAt: new Date(Date.now() + 2000) });
    expect(await sig()).not.toBe(left);
  });

  it('so does a finger linked to someone else', async () => {
    const before = await sig();
    db.store.biometricUser.find((u) => u.pin === '18').personId = 9;
    expect(await sig()).not.toBe(before);
  });
});

describe('a person whose number on a wall machine looks like a visitor\'s ("V12")', () => {
  it('is enrolled on a connector under their Device ID instead', async () => {
    db.store.biometricUser.push({ id: 90, schoolId: 1, pin: 'V12', personType: 'student', personId: 7, linkHow: 'manual', linkedAt: new Date() });
    const r = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
    expect(r.status).toBe(201);
    expect(r.body.data.pin).toBe('17');
    expect(db.store.biometricTemplate).toEqual([expect.objectContaining({ pin: '17', slot: 106, format: 'reader' })]);
    const s = await call(biometric, { url: '/connector/enrolment/student/7', user: admin });
    expect(s.body.data.pin).toBe('17');
  });

  it('a reader fingerprint kept under such a number earlier is not sent to connectors', async () => {
    db.store.biometricUser.push({ id: 90, schoolId: 1, pin: 'V12', personType: 'student', personId: 7, linkHow: 'manual', linkedAt: new Date() });
    db.store.biometricTemplate.push({ id: 91, schoolId: 1, pin: 'V12', kind: 'finger', slot: 106, format: 'reader', data: TMPL, valid: 1, updatedAt: new Date() });
    const { key } = await pairAs();
    const r = await dev(key, { url: '/connector/v1/templates', query: {} });
    expect(r.body.data.templates).toEqual([]);
    expect(r.body.data.people).toEqual([]);
  });
});

describe('two computers enrolling the same person at once', () => {
  it('the link made by the other one a moment ago: tried once more, and saved', async () => {
    const real = prisma.biometricUser.upsert;
    let tries = 0;
    prisma.biometricUser.upsert = async (a) => { tries += 1; if (tries === 1) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }); return real(a); };
    try {
      const r = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
      expect(r.status).toBe(201);
      expect(tries).toBe(2);
    } finally { prisma.biometricUser.upsert = real; }
  });

  it('the finger saved by the other one a moment ago: not overwritten, the office is told', async () => {
    const real = prisma.biometricTemplate.upsert;
    prisma.biometricTemplate.upsert = async () => { throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }); };
    try {
      const r = await enrolAs({ personType: 'student', personId: 7, finger: 6, consent });
      expect(r.status).toBe(409);
      expect(r.body.message).toBe("Ali Raza's fingerprint was just saved from another computer: refresh and try again.");
    } finally { prisma.biometricTemplate.upsert = real; }
  });
});

describe('pairing with a code made on the website (no password on the connector)', () => {
  const connectorRoutes = require('../../src/routes/connectorDevice.routes.js');
  const office = (extra = {}) => ({ id: 1, schoolId: 1, role: 'admin', email: 'office@school.pk', isActive: true, deletedAt: null, school: { id: 1, name: 'Future Foundation School', slug: 'ffs', status: 'active' }, ...extra });
  const makeCode = async (user = admin, schoolId = 1) => {
    const r = await call(biometric, { method: 'POST', url: '/connector/pair-code', user, schoolId });
    return r;
  };
  const check = (code) => call(machine, { method: 'POST', url: '/connector/pair/check', body: json({ code }) });
  const claim = (body) => call(machine, { method: 'POST', url: '/connector/pair/claim', body: json({ name: 'Gate PC', computer: 'GATE-1', appVersion: '1.3.0', ...body }) });
  beforeEach(() => { db.store.user.push(office()); connectorRoutes.resetPairTries(); });

  it('the administrator gets a one-use code for 15 minutes; only its hash is kept', async () => {
    const r = await makeCode();
    expect(r.status).toBe(201);
    expect(r.body.data.code).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
    expect(r.body.data.minutes).toBe(15);
    const row = db.store.otpToken.at(-1);
    expect(row).toMatchObject({ userId: 1, type: 'connector_pair', isUsed: false });
    expect(row.otpHash).toBe(C._test.pairCodeHash(r.body.data.code.replace('-', '')));
    expect(JSON.stringify(db.store)).not.toContain(r.body.data.code.replace('-', ''));
    expect((await makeCode(teacher)).status).toBe(403);
  });

  it('a new code ends the earlier one', async () => {
    const first = (await makeCode()).body.data.code;
    const second = (await makeCode()).body.data.code;
    expect((await check(first)).body.code).toBe('bad_code');
    expect((await check(second)).status).toBe(200);
  });

  it('check shows the school and its branches, typed any way, and keeps the code usable', async () => {
    const code = (await makeCode()).body.data.code;
    const r = await check(` ${code.toLowerCase().replace('-', ' ')} `);
    expect(r.status).toBe(200);
    expect(r.body.data.school).toMatchObject({ id: 1, name: 'Future Foundation School', slug: 'ffs' });
    expect(r.body.data.campuses.map((c) => c.name)).toEqual(['Main', 'Girls branch']);
    expect(r.body.data.formats).toContain('reader');
    expect(db.store.otpToken.at(-1).isUsed).toBe(false);
  });

  it('claim pairs the computer for the school, once', async () => {
    const code = (await makeCode()).body.data.code;
    const r = await claim({ code, campusId: 2 });
    expect(r.status).toBe(200);
    const { key, device, school, setup } = r.body.data;
    expect(key).toMatch(/^ifc_/);
    expect(school).toMatchObject({ id: 1, name: 'Future Foundation School' });
    expect(setup.rules).toMatchObject({ lateAfter: '08:00' });
    expect(db.store.biometricDevice.find((d) => d.id === device.id)).toMatchObject({ schoolId: 1, campusId: 2, kind: 'connector', keyHash: sha(key) });
    expect(JSON.parse(db.store.biometricDevice[0].infoJson)).toMatchObject({ computer: 'GATE-1', pairedBy: 1, pairedVia: 'code' });
    expect(db.store.auditLog.some((a) => a.action === 'BIOMETRIC_CONNECTOR_PAIRED' && a.details.includes('"via":"code"'))).toBe(true);
    expect((await dev(key, { method: 'POST', url: '/connector/v1/hello', body: json({}) })).status).toBe(200);
    const again = await claim({ code });
    expect([again.status, again.body.code]).toEqual([404, 'bad_code']);
    expect(db.store.biometricDevice).toHaveLength(1);
  });

  it("another school's branch is refused and the code stays usable", async () => {
    const code = (await makeCode()).body.data.code;
    expect((await claim({ code, campusId: 9 })).status).toBe(404);
    expect((await claim({ code })).status).toBe(200);
  });

  it('pairs the same computer again in place (replaceId), never a connector of another school', async () => {
    const { device } = await pairAs();
    const code = (await makeCode()).body.data.code;
    const r = await claim({ code, replaceId: device.id });
    expect(r.body.data.device.id).toBe(device.id);
    const other = await pairAs(2);
    const code2 = (await makeCode()).body.data.code;
    expect((await claim({ code: code2, replaceId: other.device.id })).status).toBe(404);
  });

  it('an expired code, a removed administrator or an inactive school cannot pair', async () => {
    let code = (await makeCode()).body.data.code;
    db.store.otpToken.at(-1).expiresAt = new Date(Date.now() - 1000);
    expect((await check(code)).body.code).toBe('bad_code');
    code = (await makeCode()).body.data.code;
    db.store.user[0].isActive = false;
    expect((await check(code)).status).toBe(403);
    db.store.user[0].isActive = true;
    db.store.user[0].school.status = 'inactive';
    const r = await claim({ code });
    expect([r.status, r.body.code]).toEqual([403, 'school_inactive']);
    expect(db.store.biometricDevice).toHaveLength(0);
  });

  it('wrong codes are limited per address; a right one is not counted', async () => {
    for (let i = 0; i < 20; i += 1) expect((await check('AAAA-AAAA')).status).toBe(404);
    const r = await check('AAAA-AAAA');
    expect([r.status, r.body.code]).toEqual([429, 'too_many']);
    connectorRoutes.resetPairTries();
    const code = (await makeCode()).body.data.code;
    for (let i = 0; i < 25; i += 1) expect((await check(code)).status).toBe(200);
  });
});
