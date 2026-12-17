/**
 * IlmForge Desktop finds and reads fingerprint machines by itself: a
 * machine on the network (a pretend ZKTeco on port 4370's protocol) is read
 * every few seconds, only its new punches travel, its clock is set, a
 * machine that got a new address is found again, another machine at its
 * address is never read as it; a machine that calls in Cloud Server mode is
 * added by itself; a machine's USB stick is read when it is put in.
 */
import { describe, it, expect, beforeEach, afterEach, afterAll, beforeAll } from 'vitest';
import { createRequire } from 'module';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { installFakeDb, call } from './fakeDb.mjs';
import { startMachine } from './fakeZk.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const L = require('../../src/services/lanMachines.service.js');
const registry = require('../../src/services/deviceRegistry.js');
const { autoAdd } = require('../../src/services/machineAutoAdd.js');
const usb = require('../../src/services/usbImport.service.js');
const biometric = require('../../src/routes/biometric.routes.js');
const iclock = require('../../src/routes/iclock.routes.js');

const before = process.env.ILMFORGE_DESKTOP;
beforeAll(() => { process.env.ILMFORGE_DESKTOP = '1'; L._test.setWait(900); });
afterAll(() => { db.restore(); if (before === undefined) delete process.env.ILMFORGE_DESKTOP; else process.env.ILMFORGE_DESKTOP = before; L._test.setWait(5000); L._test.setScanner(null); });

let machines = [];
afterEach(async () => { await Promise.all(machines.map((m) => m.stop())); machines = []; L._test.reset(); L._test.setScanner(null); });
const machine = async (o) => { const m = await startMachine(o); machines.push(m); return m; };

const admin = { id: 1, role: 'admin' };
const settings = (more = {}) => JSON.stringify({ attendanceDevices: { lateAfter: '08:00', staffLateAfter: '08:00' }, ...more });
const students = [
  { id: 7, schoolId: 1, name: 'Ali Raza', rollNo: '25', status: 'active', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' } },
  { id: 8, schoolId: 1, name: 'Sara Khan', rollNo: '26', status: 'active', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' } },
];
const daysAgo = (n) => new Date(Date.now() - n * 864e5);
let n = 0;
const newSerial = () => `LAN${Date.now() % 1e6}${(n += 1)}`;

function seed({ serial, port, ip = '127.0.0.1', more = {}, device = {} }) {
  db.reset({
    school: [{ id: 1, settingsJson: settings({ biometricSerials: { [serial]: 10 }, ...more }) }],
    student: students,
    biometricDevice: [{ id: 10, schoolId: 1, name: 'Main gate', kind: 'zkteco', isActive: true, ipAddress: ip, port, createdAt: daysAgo(3), ...device }],
  });
}
const punchesOf = (id) => db.store.biometricPunch.filter((p) => p.personId === id && p.matched !== false);

describe('a machine read over the network', () => {
  it('reads today\'s punches once, then only the new ones, and keeps where it got to', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN, inlineLimit: 0, users: [{ uid: 1, userId: '17', name: 'ALI RAZA' }, { uid: 2, userId: '18', name: 'SARA' }] });
    m.addPunch('17', daysAgo(10)); // before the machine was added: not marked
    m.addPunch('17', new Date(Date.now() - 2 * 3600e3));
    m.addPunch('18', new Date(Date.now() - 3600e3));
    seed({ serial: SN, port: m.port });

    const r1 = await L.pullNow(10);
    expect(r1).toMatchObject({ ok: true, read: 3 });
    expect(r1.result).toMatchObject({ marked: 2, old: 1 });
    expect(punchesOf(7)).toHaveLength(1);
    expect(punchesOf(8)).toHaveLength(1);
    // Its users came in with their names, linked by Device ID.
    expect(db.store.biometricUser.map((u) => [u.pin, u.machineName, u.personId])).toEqual(expect.arrayContaining([['17', 'ALI RAZA', 7], ['18', 'SARA', 8]]));
    // Connected, and its details on its row.
    expect(registry.statusOf(SN)).toMatchObject({ via: 'lan', info: expect.objectContaining({ users: 2, punches: 3, model: 'K40' }) });
    const saved = JSON.parse(db.store.biometricDevice[0].infoJson);
    expect(saved.lan).toMatchObject({ count: 3, size: 40 });

    // Nothing new: nothing travels.
    const bytes = m.stats.dataBytes;
    expect(await L.pullNow(10)).toMatchObject({ ok: true, read: 0 });
    expect(m.stats.dataBytes).toBe(bytes);

    // One new punch: it alone (and the last one read, to check the log is the same).
    m.addPunch('17', new Date(Date.now() - 60e3));
    const r3 = await L.pullNow(10);
    expect(r3).toMatchObject({ ok: true, read: 1 });
    // Switched off: not connected at the next try, not two minutes later.
    expect((await call(biometric, { url: '/devices', user: admin })).body.data[0].online).toBe(true);
    await m.stop();
    expect(await L.pullNow(10)).toMatchObject({ ok: false });
    expect((await call(biometric, { url: '/devices', user: admin })).body.data[0]).toMatchObject({ online: false, lan: { error: expect.stringMatching(/does not answer/) } });
    expect(m.stats.dataBytes - bytes).toBe(2 * 40);
    expect(punchesOf(7)).toHaveLength(2);
  }, 20000);

  it('starts from where it got to after a restart (the server, not the machine)', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN });
    for (let i = 0; i < 500; i++) m.addPunch('17', new Date(Date.now() - 5 * 3600e3 + i * 1000));
    seed({ serial: SN, port: m.port });
    await L.pullNow(10);
    L._test.reset(); // the server restarted: only the row remembers
    m.addPunch('18', new Date(Date.now() - 30e3));
    const bytes = m.stats.dataBytes;
    expect(await L.pullNow(10)).toMatchObject({ ok: true, read: 1 });
    expect(m.stats.dataBytes - bytes).toBe(2 * 40);
  });

  it('sets a wrong clock (more than a minute off), once', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN, clockOffsetSec: -15 * 60 });
    seed({ serial: SN, port: m.port });
    await L.pullNow(10);
    expect(Math.abs(m.clockOffsetSec)).toBeLessThanOrEqual(2);
    const row = (await call(biometric, { url: '/devices', user: admin })).body.data[0];
    expect(row.lan).toMatchObject({ working: true, clockFixed: { bySec: expect.any(Number) } });
    expect(row.lan.clockFixed.bySec).toBeGreaterThan(14 * 60);
  });

  it('leaves the clock alone when the school turned that off', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN, clockOffsetSec: -15 * 60 });
    seed({ serial: SN, port: m.port, more: { attendanceDevices: { lateAfter: '08:00', autoClock: false } } });
    await L.pullNow(10);
    expect(m.clockOffsetSec).toBe(-900);
  });

  it('never reads another machine that now has its address', async () => {
    const SN = newSerial();
    const other = await machine({ serial: 'SOMEONEELSE1' });
    other.addPunch('17', new Date(Date.now() - 60e3));
    seed({ serial: SN, port: other.port });
    L._test.setScanner(async () => []);
    const r = await L.pullNow(10);
    expect(r).toMatchObject({ ok: false, code: 'other' });
    expect(r.error).toMatch(/Another machine \(serial SOMEONEELSE1\)/);
    expect(db.store.biometricPunch).toHaveLength(0);
  });

  it('finds the machine again when its address changed, and keeps the new one', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN });
    m.addPunch('17', new Date(Date.now() - 60e3));
    const gone = await machine();
    await gone.stop();
    seed({ serial: SN, port: gone.port });
    L._test.setScanner(async () => [{ ip: '127.0.0.1', port: m.port, serial: SN, udp: false }]);
    expect(await L.pullNow(10)).toMatchObject({ ok: false });
    const r = await L.pullNow(10); // second miss: it is looked for
    expect(r).toMatchObject({ ok: true, read: 1 });
    expect(db.store.biometricDevice[0].port).toBe(m.port);
    expect(punchesOf(7)).toHaveLength(1);
    const row = (await call(biometric, { url: '/devices', user: admin })).body.data[0];
    expect(row.lan.moved).toMatchObject({ to: '127.0.0.1' });
  });

  it('a machine switched off is looked for less and less often, and not at all when the school says so', async () => {
    const SN = newSerial();
    const gone = await machine();
    await gone.stop();
    seed({ serial: SN, port: gone.port });
    const asked = [];
    L._test.setScanner(async (o) => { asked.push(o.hosts); return []; });
    for (let i = 0; i < 4; i++) await L.pullNow(10);
    expect(asked).toHaveLength(1); // once, then not again within 5 minutes
    expect(asked[0]).toHaveLength(254);
    expect(asked[0][0]).toBe('127.0.0.1'); // only the machine's own network (here 127.0.0.x)
    const st = L._test.state.get(10);
    expect(st.searchGap).toBe(10 * 60e3); // the next search waits longer
    st.searchedAt = Date.now() - 11 * 60e3;
    await L.pullNow(10);
    expect(asked).toHaveLength(2);
    expect(st.searchGap).toBe(20 * 60e3);

    L._test.reset();
    seed({ serial: SN, port: gone.port, more: { attendanceDevices: { lanSearch: false } } });
    for (let i = 0; i < 3; i++) await L.pullNow(10);
    expect(asked).toHaveLength(2);
  }, 30000);

  it('a machine with a password: a clear message, then read once the password is saved', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN, key: 4242 });
    m.addPunch('18', new Date(Date.now() - 60e3));
    seed({ serial: SN, port: m.port });
    expect(await L.pullNow(10)).toMatchObject({ ok: false, code: 'key', error: expect.stringMatching(/communication password/) });
    const down = (await call(biometric, { url: '/devices', user: admin })).body.data[0];
    expect(down).toMatchObject({ online: false, lan: { working: false, error: expect.stringMatching(/Comm Key/) } });
    const put = await call(biometric, { method: 'PUT', url: '/devices/10', user: admin, body: { commKey: '4242' } });
    expect(put.status).toBe(200);
    expect(put.body.data.lan).toMatchObject({ working: true });
    expect(punchesOf(8)).toHaveLength(1);
  });
});

describe('adding a machine found on the network', () => {
  it('one call: it says who it is, is added, connected and read', async () => {
    const SN = newSerial();
    const m = await machine({ serial: SN, model: 'MB160' });
    m.addPunch('17', new Date(Date.now() - 60e3));
    db.reset({ school: [{ id: 1, settingsJson: settings() }], student: students });
    const r = await call(biometric, { method: 'POST', url: '/lan/add', user: admin, body: { ip: '127.0.0.1', port: m.port, location: 'Gate' } });
    expect(r.status).toBe(201);
    expect(r.body.data).toMatchObject({ name: 'MB160', kind: 'zkteco', ipAddress: '127.0.0.1', port: m.port, serialNo: SN, online: true });
    expect(r.body.message).toMatch(/added and connected/);
    // Its punches are in (added today: today's punches count).
    expect(punchesOf(7)).toHaveLength(1);
    // Adding it again only updates it.
    const again = await call(biometric, { method: 'POST', url: '/lan/add', user: admin, body: { ip: '127.0.0.1', port: m.port } });
    expect(again.status).toBe(200);
    expect(db.store.biometricDevice).toHaveLength(1);
  });

  it('the scan lists machines and which are added', async () => {
    const SN = newSerial();
    seed({ serial: SN, port: 4370 });
    L._test.setScanner(async () => [{ ip: '192.168.1.201', port: 4370, serial: SN, model: 'K40' }, { ip: '192.168.1.202', port: 4370, serial: 'NEW999', model: 'F18' }]);
    const r = await call(biometric, { url: '/lan/scan', user: admin, query: { fresh: '1' } });
    expect(r.body.data.found).toEqual([
      expect.objectContaining({ serial: SN, added: expect.objectContaining({ id: 10, name: 'Main gate', sameAddress: false }) }),
      expect.objectContaining({ serial: 'NEW999', added: null }),
    ]);
  });

  it('a machine that only answers over the network is not sent names and fingers (it says why)', async () => {
    const SN = newSerial();
    seed({ serial: SN, port: 4370 });
    const r = await call(biometric, { method: 'POST', url: '/devices/10/send-people', user: admin, body: { type: 'all' } });
    expect(r.status).toBe(400);
    expect(r.body.message).toMatch(/read over the network/);
  });

  it('is only on the desktop edition', async () => {
    process.env.ILMFORGE_DESKTOP = '0';
    try {
      const r = await call(biometric, { url: '/lan/scan', user: admin });
      expect(r.status).toBe(404);
    } finally { process.env.ILMFORGE_DESKTOP = '1'; }
  });
});

describe('a machine that calls this computer (Cloud Server mode)', () => {
  it('is added by itself and its punches are taken', async () => {
    db.reset({ school: [{ id: 1, settingsJson: settings() }], student: students });
    const SN = newSerial();
    const hello = await call(iclock, { url: '/cdata', query: { SN, options: 'all', pushver: '2.4.1' } });
    expect(hello.status).toBe(200);
    expect(db.store.biometricDevice).toEqual([expect.objectContaining({ kind: 'zkteco', name: expect.stringContaining(SN.slice(-4)), ipAddress: '10.0.0.5' })]);
    const r = await call(iclock, { method: 'POST', url: '/cdata', query: { SN, table: 'ATTLOG' }, body: `17\t${new Date(Date.now() + 5 * 3600e3 - 60e3).toISOString().slice(0, 19).replace('T', ' ')}\t0\t1` });
    expect(r.status).toBe(200);
    expect(punchesOf(7)).toHaveLength(1);
  });

  it('not when the school turned that off, nor with more than one school, nor online', async () => {
    db.reset({ school: [{ id: 1, settingsJson: settings({ attendanceDevices: { autoAdd: false } }) }] });
    expect(await autoAdd(newSerial())).toBeNull();
    db.reset({ school: [{ id: 1, settingsJson: settings() }, { id: 2, settingsJson: settings() }] });
    expect(await autoAdd(newSerial())).toBeNull();
    db.reset({ school: [{ id: 1, settingsJson: settings() }] });
    process.env.ILMFORGE_DESKTOP = '0';
    try { expect(await autoAdd(newSerial())).toBeNull(); } finally { process.env.ILMFORGE_DESKTOP = '1'; }
    expect(db.store.biometricDevice).toHaveLength(0);
  });
});

describe("a machine's USB stick", () => {
  let dir;
  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ilmforge-usb-'));
    usb._test.reset();
    usb._test.setTypes(async () => ({ [dir]: 2 })); // a USB stick
  });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));
  const today = (h) => new Date(Date.now() + 5 * 3600e3).toISOString().slice(0, 10) + ` ${h}`;

  it('is read when it is put in, once, with a notice', async () => {
    const SN = newSerial();
    seed({ serial: SN, port: 4370 });
    fs.writeFileSync(path.join(dir, `${SN}_attlog.dat`), `        17\t${today('07:40:00')}\t1\t0\t1\t0\r\n        18\t${today('07:41:10')}\t1\t0\t1\t0\r\n`);
    fs.writeFileSync(path.join(dir, 'holiday photos.jpg'), 'not a log');
    const notices = [];
    usb._test.setNotify((x) => notices.push(x));
    usb._test.setRoots(() => [dir]);
    await usb.poll();
    expect(punchesOf(7)).toHaveLength(1);
    expect(punchesOf(8)).toHaveLength(1);
    expect(notices).toEqual([expect.objectContaining({ type: 'notice', body: expect.stringMatching(/^2 punches marked/) })]);
    expect(usb.status().files[0]).toMatchObject({ file: `${SN}_attlog.dat`, device: { id: 10 }, marked: 2 });
    // Out and in again: the same file is not read twice.
    usb._test.setRoots(() => []);
    await usb.poll();
    usb._test.setRoots(() => [dir]);
    await usb.poll();
    expect(notices).toHaveLength(1);
    expect(db.store.biometricPunch).toHaveLength(2);
  });

  it('a file from an unknown machine goes to a "USB stick" machine', async () => {
    db.reset({
      school: [{ id: 1, settingsJson: settings() }], student: students,
      biometricDevice: [{ id: 1, schoolId: 1, name: 'A', kind: 'zkteco', isActive: true }, { id: 2, schoolId: 1, name: 'B', kind: 'zkteco', isActive: true }],
    });
    fs.mkdirSync(path.join(dir, 'Gate'));
    fs.writeFileSync(path.join(dir, 'Gate', '1_attlog.dat'), `17\t${today('07:40:00')}\t1\t0\t1\t0\n`);
    usb._test.setNotify(() => {});
    usb._test.setRoots(() => [dir]);
    await usb.poll();
    expect(db.store.biometricDevice.find((d) => d.kind === 'file')).toMatchObject({ name: 'USB stick (machine files)' });
    expect(punchesOf(7)).toHaveLength(1);
  });

  it("the computer's own disks are not read at start; a disk put in later is", async () => {
    seed({ serial: newSerial(), port: 4370 });
    fs.writeFileSync(path.join(dir, '1_attlog.dat'), `17\t${today('07:40:00')}\t1\t0\t1\t0\n`);
    usb._test.setNotify(() => {});
    usb._test.setTypes(async () => ({ [dir]: 3 }));
    usb._test.setRoots(() => [dir]);
    await usb.poll();
    expect(db.store.biometricPunch).toHaveLength(0);
    usb._test.setRoots(() => []);
    await usb.poll();
    usb._test.setRoots(() => [dir]); // a USB disk put in
    await usb.poll();
    expect(punchesOf(7)).toHaveLength(1);
  });

  it('network drives and CDs are not looked at', async () => {
    seed({ serial: newSerial(), port: 4370 });
    fs.writeFileSync(path.join(dir, '1_attlog.dat'), `17\t${today('07:40:00')}\t1\t0\t1\t0\n`);
    usb._test.setTypes(async () => ({ [dir]: 4 }));
    usb._test.setRoots(() => []);
    await usb.poll();
    usb._test.setRoots(() => [dir]);
    await usb.poll();
    expect(db.store.biometricPunch).toHaveLength(0);
  });
});
