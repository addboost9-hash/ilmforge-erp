/**
 * The fingerprint / face / scanner routes against an in-memory database:
 * who sees a machine's serial number, who may mark staff and with what time,
 * a ZKTeco upload with old, future and unreadable lines, the old face
 * enrolment, changing a serial number, and unlinked punches on the kiosk.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, call, pkStamp } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const biometric = require('../../src/routes/biometric.routes.js');
const attendance = require('../../src/routes/attendance.routes.js');
const face = require('../../src/routes/face.routes.js');
const iclock = require('../../src/routes/iclock.routes.js');
const registry = require('../../src/services/deviceRegistry.js');
afterAll(() => db.restore());

const SN = 'ABC123';
const admin = { id: 1, role: 'admin' };
const teacher = { id: 2, role: 'teacher' };
const gatekeeper = { id: 3, role: 'gatekeeper' };
const settings = (serials) => JSON.stringify({ biometricSerials: serials, attendanceDevices: { lateAfter: '08:00', staffLateAfter: '08:00' } });
const daysAgo = (n) => new Date(Date.now() - n * 864e5);
const serialsOf = (schoolId = 1) => JSON.parse(db.store.school.find((s) => s.id === schoolId).settingsJson).biometricSerials;

beforeEach(() => db.reset({
  school: [{ id: 1, settingsJson: settings({ [SN]: 10 }) }, { id: 2, settingsJson: settings({ TAKEN9: 20 }) }],
  student: [{ id: 7, schoolId: 1, name: 'Ali Raza', rollNo: '25', status: 'active', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' } }],
  staff: [{ id: 5, schoolId: 1, name: 'Sana Bibi', empCode: 'T5', designation: 'Teacher', isActive: true, deletedAt: null }],
  biometricDevice: [
    { id: 10, schoolId: 1, name: 'Main gate', kind: 'zkteco', isActive: true, createdAt: daysAgo(5) },
    { id: 20, schoolId: 2, name: 'Other school', kind: 'zkteco', isActive: true, createdAt: daysAgo(5) },
  ],
}));

describe('a machine\'s serial number', () => {
  it('is shown whole to the administrator only', async () => {
    const asAdmin = await call(biometric, { url: '/devices', user: admin });
    expect(asAdmin.body.data[0].serialNo).toBe(SN);
    for (const user of [teacher, gatekeeper]) {
      const r = await call(biometric, { url: '/devices', user });
      expect(r.status).toBe(200);
      expect(r.body.data[0].serialNo).toBe('•••123');
      expect(JSON.stringify(r.body)).not.toContain(SN);
    }
  });

  it('a refused new serial leaves the machine with its old one', async () => {
    for (const bad of ['AB', 'TAKEN9']) {
      const r = await call(biometric, { method: 'PUT', url: '/devices/10', user: admin, body: { serialNo: bad } });
      expect(r.status).toBe(409);
      expect(serialsOf()).toEqual({ [SN]: 10 });
    }
    expect(serialsOf(2)).toEqual({ TAKEN9: 20 });
  });

  it('a good one replaces the old one', async () => {
    const r = await call(biometric, { method: 'PUT', url: '/devices/10', user: admin, body: { serialNo: ' new456 ' } });
    expect(r.status).toBe(200);
    expect(r.body.data.serialNo).toBe('NEW456');
    expect(serialsOf()).toEqual({ NEW456: 10 });
    expect(await registry.serialOf(1, 10)).toBe('NEW456');
    // Saved again unchanged: still there.
    await call(biometric, { method: 'PUT', url: '/devices/10', user: admin, body: { serialNo: 'NEW456' } });
    expect(serialsOf()).toEqual({ NEW456: 10 });
  });
});

describe('staff are not marked from a teacher\'s sign-in, and old times only by the office', () => {
  const scan = (user, body) => call(attendance, { method: 'POST', url: '/barcode-scan', user, body });
  const faceMark = (user, body) => call(face, { method: 'POST', url: '/recognize-mark', user, body });
  const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();

  it('a teacher scanning a staff card (their own too) is refused', async () => {
    const r = await scan(teacher, { barcode: 'STF-5' });
    expect(r.status).toBe(403);
    expect(r.body.message).toMatch(/gate or by the office/);
    expect(db.store.staffAttendance).toHaveLength(0);
    expect(db.store.biometricPunch).toHaveLength(0);
  });

  it('the gatekeeper\'s scanner still checks staff in', async () => {
    const r = await scan(gatekeeper, { barcode: 'T5' });
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ kind: 'staff', action: 'in' });
    expect(db.store.staffAttendance).toHaveLength(1);
  });

  it('a scan more than a day old, or ahead of now, is refused for a teacher; the office may', async () => {
    expect((await scan(teacher, { barcode: '25', scannedAt: hoursAgo(48) })).status).toBe(400);
    const ahead = await scan(teacher, { barcode: '25', scannedAt: hoursAgo(-2) });
    expect(ahead.status).toBe(400);
    expect(ahead.body.message).toMatch(/ahead of now/);
    expect(db.store.attendance).toHaveLength(0);
    expect((await scan(teacher, { barcode: '25', scannedAt: hoursAgo(1) })).status).toBe(200);
    expect((await scan(admin, { barcode: '25', scannedAt: hoursAgo(48) })).status).toBe(200);
    expect(db.store.attendance).toHaveLength(2); // today, and two days ago
  });

  it('the face kiosk: the same rules', async () => {
    const t = await faceMark(teacher, { personId: 5, personType: 'staff', at: new Date().toISOString() });
    expect(t.status).toBe(403);
    expect(t.body.data.person.name).toBe('Sana Bibi');
    const old = await faceMark(teacher, { personId: 7, personType: 'student', at: hoursAgo(30) });
    expect(old.status).toBe(400);
    expect(db.store.biometricPunch).toHaveLength(0);
    const g = await faceMark(gatekeeper, { personId: 5, personType: 'staff', at: new Date().toISOString() });
    expect(g.status).toBe(200);
    expect(g.body.data).toMatchObject({ kind: 'staff', action: 'in' });
  });

  it('the punch box: a teacher marks no staff', async () => {
    const r = await call(biometric, { method: 'POST', url: '/punch', user: teacher, body: { code: 'STF-5' } });
    expect(r.status).toBe(403);
    expect(db.store.staffAttendance).toHaveLength(0);
    expect((await call(biometric, { method: 'POST', url: '/punch', user: teacher, body: { rollNo: '25' } })).status).toBe(201);
  });
});

describe('a ZKTeco upload (ATTLOG)', () => {
  const upload = (lines) => call(iclock, { method: 'POST', url: '/cdata', query: { SN, table: 'ATTLOG' }, body: lines.join('\n') });
  const ago = (min) => pkStamp(new Date(Date.now() - min * 60e3));

  it('counts old, future and unreadable lines in the machine log, and marks no future punch as "now"', async () => {
    const lines = [
      `25\t${ago(3)}\t0\t1`, // staff #5 (Device ID)
      `25\t${ago(2)}\t0\t1`,
      `777\t${ago(2)}\t0\t1`, // nobody: kept for linking
      `25\t${pkStamp(daysAgo(10))}\t0\t1`, // before the machine was added
      `25\t${ago(-120)}\t0\t1`, // two hours ahead
      'rubbish',
    ];
    const r = await upload(lines);
    expect(r).toMatchObject({ status: 200, body: `OK: ${lines.length}` });
    const note = registry.logOf(SN)[0].note;
    expect(note).toMatch(/1 too old/);
    expect(note).toMatch(/1 in the future/);
    expect(note).toMatch(/1 not understood/);
    expect(note).toMatch(/not linked/);
    const staffPunches = () => db.store.biometricPunch.filter((p) => p.personType === 'staff');
    expect(staffPunches()).toHaveLength(2);
    expect(staffPunches().every((p) => p.punchTime < new Date())).toBe(true);

    // The same batch again (a machine retrying): nothing new.
    await upload(lines);
    expect(staffPunches()).toHaveLength(2);
    expect(db.store.biometricPunch.filter((p) => p.pin === '777')).toHaveLength(1);
    expect(registry.logOf(SN)[0].note).toMatch(/^0 marked/);
  });

  it('looks each user number up once per upload', async () => {
    await upload([1, 2, 3, 4].map((m) => `25\t${ago(m)}\t0\t1`));
    const lookups = db.calls.filter((c) => c.model === 'biometricUser' && c.op === 'findUnique');
    expect(lookups).toHaveLength(1);
    expect(db.store.biometricPunch).toHaveLength(4);
  });
});

describe('the old face enrolment', () => {
  it('is gone: a teacher cannot overwrite anyone\'s face', async () => {
    db.store.faceEnrollment.push({ id: 1, schoolId: 1, personType: 'staff', personId: 5, photoData: 'x', descriptor: 'kept' });
    const r = await call(face, { method: 'POST', url: '/enroll', user: teacher, body: { personType: 'staff', personId: 5, photoData: 'y', descriptor: [0] } });
    expect(r.unhandled).toBe(true);
    expect(db.store.faceEnrollment[0]).toMatchObject({ photoData: 'x', descriptor: 'kept' });
    expect(face.stack.some((l) => l.route?.path === '/enroll')).toBe(false);
  });

  it('faces are taught by the admin only, with a checked descriptor', async () => {
    expect((await call(face, { method: 'POST', url: '/learn', user: teacher, body: { items: [{ kind: 'staff', id: 5, descriptor: 'x' }] } })).status).toBe(403);
    const r = await call(face, { method: 'POST', url: '/learn', user: admin, body: { items: [{ kind: 'staff', id: 5, descriptor: 'x' }] } });
    expect(r.body.data).toMatchObject({ saved: 0, refused: [{ id: 5 }] });
  });
});

describe('the kiosk feed', () => {
  it('shows a punch from an unlinked machine user as that, not "Unknown … marked present"', async () => {
    db.store.biometricUser.push({ id: 1, schoolId: 1, pin: '1843', machineName: 'Imran' });
    db.store.biometricPunch.push(
      { id: 1, schoolId: 1, deviceId: 10, personType: 'unknown', personId: 0, method: 'fingerprint', direction: 'in', punchTime: new Date(), matched: false, pin: '1843' },
      { id: 2, schoolId: 1, deviceId: 10, personType: 'unknown', personId: 0, method: 'fingerprint', direction: 'in', punchTime: new Date(), matched: false, pin: '31' },
      { id: 3, schoolId: 1, deviceId: 10, personType: 'student', personId: 7, method: 'fingerprint', direction: 'in', punchTime: new Date() },
    );
    const r = await call(attendance, { url: '/kiosk/feed', user: gatekeeper, query: { after: '0' } });
    const [a, b, c] = r.body.data;
    expect(a).toMatchObject({ unlinked: true, kind: 'unknown', status: null, person: { name: 'Imran', devicePin: '1843' } });
    expect(a.message).toMatch(/Imran \(user 1843 on the machine\) is not linked/);
    expect(b.person.name).toBe('Machine user 31');
    for (const x of [a, b]) expect(x.message).not.toMatch(/Unknown|marked present/);
    expect(c).toMatchObject({ kind: 'student', person: { name: 'Ali Raza' } });
    expect(c.unlinked).toBeUndefined();
  });
});
