/**
 * The fingerprint / face / scanner routes against an in-memory database:
 * who sees a machine's serial number, who may mark staff and with what time,
 * a ZKTeco upload with old, future and unreadable lines, the old face
 * enrolment, changing a serial number, and unlinked punches on the kiosk.
 * Also: an upload where a punch cannot be saved, fingerprints a machine may
 * not write, a machine's clock set right by itself, and a silent Biometric
 * Connector on the dashboard bell.
 */
import { describe, it, expect, beforeEach, afterAll, vi } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, call, pkStamp, prisma } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const biometric = require('../../src/routes/biometric.routes.js');
const attendance = require('../../src/routes/attendance.routes.js');
const face = require('../../src/routes/face.routes.js');
const iclock = require('../../src/routes/iclock.routes.js');
const registry = require('../../src/services/deviceRegistry.js');
const M = require('../../src/services/biometricMachines.service.js');
const dashboard = require('../../src/routes/dashboard.routes.js');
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

describe('a ZKTeco upload where one punch cannot be saved now', () => {
  const upload = (lines) => call(iclock, { method: 'POST', url: '/cdata', query: { SN, table: 'ATTLOG' }, body: lines.join('\n') });
  const at = (min) => new Date(Date.now() - min * 60e3);

  it('is not answered OK, so the machine sends the batch again; the rest is saved once', async () => {
    const lines = [`25\t${pkStamp(at(30))}\t0\t1`, `25\t${pkStamp(at(3))}\t0\t1`];
    const real = prisma.biometricPunch.findFirst;
    const failAt = Math.floor(at(3).getTime() / 1000) * 1000;
    prisma.biometricPunch.findFirst = async (a) => {
      if (a?.where?.personType === 'staff' && a?.where?.punchTime?.getTime?.() === failAt) throw new Error('Connection lost');
      return real(a);
    };
    let r;
    try { r = await upload(lines); } finally { prisma.biometricPunch.findFirst = real; }
    expect(r.status).toBe(503);
    expect(r.body).toMatch(/^ERROR: /);
    expect(registry.logOf(SN)[0].note).toMatch(/1 could not be saved now: the machine sends them again/);
    expect(db.store.biometricPunch).toHaveLength(1);
    const again = await upload(lines);
    expect(again).toMatchObject({ status: 200, body: 'OK: 2' });
    expect(db.store.biometricPunch).toHaveLength(2);
  });
});

describe('fingerprints a machine uploads', () => {
  const TMP = 'TU9TUzIxAAAD9vsECAUHCc7QAAAb9mkBAAAAgx8Z';
  const bio = (pin, no, index) => `BIODATA Pin=${pin}\tNo=${no}\tIndex=${index}\tValid=1\tDuress=0\tType=1\tMajorVer=10\tMinorVer=0\tFormat=0\tTmp=${TMP}`;

  it("a finger with an index above 0 never overwrites the USB reader's finger (slot 100)", async () => {
    db.store.biometricTemplate.push({ id: 1, schoolId: 1, pin: '17', kind: 'finger', slot: 100, format: 'reader', data: 'READER-TEMPLATE', valid: 1 });
    const r = await call(iclock, { method: 'POST', url: '/cdata', query: { SN, table: 'BIODATA' }, body: [bio('17', 0, 10), bio('17', 6, 0)].join('\n') });
    expect(r.status).toBe(200);
    expect(db.store.biometricTemplate.find((t) => t.slot === 100)).toMatchObject({ format: 'reader', data: 'READER-TEMPLATE' });
    expect(db.store.biometricTemplate.find((t) => t.slot === 6)).toMatchObject({ pin: '17', format: 'bio' });
    expect(db.store.biometricTemplate).toHaveLength(2);
  });

  it('one upload adds at most so many new ones; the next adds the rest', async () => {
    const lines = ['31', '32', '33', '34', '35'].map((pin) => `FP PIN=${pin}\tFID=1\tSize=30\tValid=1\tTMP=${TMP}`);
    const first = await M.ingestRecords(1, 10, lines, {}, { maxNew: 3 });
    expect(first).toMatchObject({ templates: 5, capped: 2 });
    expect(db.store.biometricTemplate).toHaveLength(3);
    const second = await M.ingestRecords(1, 10, lines, {}, { maxNew: 3 });
    expect(second.capped).toBe(0);
    expect(db.store.biometricTemplate).toHaveLength(5);
  });
});

describe("a ZKTeco machine's clock", () => {
  const poll = () => call(iclock, { method: 'GET', url: '/getrequest', query: { SN } });
  const clockJobs = () => db.store.deviceCommand.filter((c) => c.job === 'clock');
  beforeEach(async () => {
    await poll(); // known to the registry
    registry.patch(SN, { clockFixAt: 0, lags: [], clockOffsetSec: null });
  });

  it('ten minutes fast: set right by itself, once', async () => {
    registry.clockSample(SN, -600);
    await poll();
    // Queued for the machine (it collects it at this poll or the next).
    expect(clockJobs()).toEqual([expect.objectContaining({ deviceId: 10, cmd: expect.stringMatching(/^SET OPTION DateTime=\d+$/) })]);
    expect(registry.statusOf(SN).clockOffsetSec).toBeNull(); // measured again from now on
    expect(registry.logOf(SN)[0].note).toMatch(/about 10 min fast: set to the right time/);
    // Still off by the next samples: not again within the hour…
    registry.clockSample(SN, -600);
    await poll();
    expect(clockJobs()).toHaveLength(1);
    // …nor after a restart of the server (the queued one is in the database).
    registry.patch(SN, { clockFixAt: 0 });
    await poll();
    expect(clockJobs()).toHaveLength(1);
  });

  it('right, or the school turned "Keep machines\' clocks right" off: left alone', async () => {
    await poll();
    expect(clockJobs()).toHaveLength(0);
    const school = db.store.school.find((x) => x.id === 1);
    school.settingsJson = JSON.stringify({ ...JSON.parse(school.settingsJson), attendanceDevices: { autoClock: false } });
    registry.clockSample(SN, -600);
    await poll();
    expect(clockJobs()).toHaveLength(0);
  });
});

describe('the dashboard bell and a Biometric Connector', () => {
  const at = (iso) => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date(iso)); };
  const connector = (id, minutesAgo, computer) => ({
    id, schoolId: 1, kind: 'connector', name: `Desk ${id}`, isActive: true, lastSyncAt: new Date(Date.now() - minutesAgo * 60e3),
    infoJson: JSON.stringify(computer ? { computer } : {}),
  });

  it('silent for more than 10 minutes in school hours: "not connected", with the computer to check', async () => {
    at('2026-12-28T05:00:00Z'); // a Monday, 10:00 in Pakistan
    try {
      db.store.biometricDevice.push(connector(30, 15, 'RECEPTION-1'), connector(31, 5, 'GATE-PC'), connector(32, 20, null));
      const items = await dashboard.machineAlerts(1);
      const off = items.filter((i) => /^machine-off-3\d-/.test(i.id));
      expect(off.map((i) => i.title)).toEqual(['Desk 30 is not connected', 'Desk 32 is not connected']);
      expect(off[0].body).toMatch(/^No contact since 09:45\. Check that RECEPTION-1 is switched on and the Daffodils Biometric Connector is open on it\.$/);
      expect(off[1].body).toMatch(/Check that the computer it runs on is switched on/);
    } finally { vi.useRealTimers(); }
  });

  it('not on a Sunday or after school', async () => {
    for (const iso of ['2026-12-27T05:00:00Z', '2026-12-28T13:00:00Z']) {
      at(iso);
      try {
        db.store.biometricDevice = db.store.biometricDevice.filter((d) => d.kind !== 'connector');
        db.store.biometricDevice.push(connector(30, 30, 'RECEPTION-1'));
        const items = await dashboard.machineAlerts(1);
        expect(items.filter((i) => i.id.startsWith('machine-off-30-'))).toEqual([]);
      } finally { vi.useRealTimers(); }
    }
  });
});
