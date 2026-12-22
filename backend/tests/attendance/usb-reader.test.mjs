/**
 * IlmForge Desktop and a USB fingerprint reader (ZKTeco Live20R…): found
 * when plugged in, a finger enrolled with three presses, and a press marks
 * attendance. The real helper (usbReader/ZkReader.cs, compiled by Windows
 * PowerShell) runs with a pretend reader in place of ZKTeco's library, so
 * everything but that library is what a school runs. Windows only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, call } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const R = require('../../src/services/usbReader.service.js');
const M = require('../../src/services/biometricMachines.service.js');
const biometric = require('../../src/routes/biometric.routes.js');

const admin = { id: 1, role: 'admin' };
const settings = JSON.stringify({ attendanceDevices: { lateAfter: '08:00', staffLateAfter: '08:00' } });
const students = [
  { id: 7, schoolId: 1, name: 'Ali Raza', rollNo: '25', status: 'active', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' } },
  { id: 8, schoolId: 1, name: 'Sara Khan', rollNo: '26', status: 'active', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' } },
];

const until = async (fn, ms = 15000, what = 'it') => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error(`waited for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
};
const st = () => R._test.state();
const press = (t) => R._test.send(`fake-press ${t}`);
const reader = () => call(biometric, { url: '/reader', user: admin }).then((r) => r.body.data);
const enrol = (personId, finger, kind = 'student') => call(biometric, { method: 'POST', url: '/reader/enrol', user: admin, body: { kind, personId, finger } });
const enrolDone = () => until(() => (st().enrol && st().enrol.status !== 'waiting' ? st().enrol : null), 15000, 'the enrolment');
const pressed = async (t) => {
  const before = st().recent.length;
  press(t);
  await until(() => st().recent.length > before, 15000, 'the press');
  return st().recent[0];
};

const env = { ...process.env };
describe.skipIf(process.platform !== 'win32')('a USB fingerprint reader on IlmForge Desktop', () => {
  beforeAll(async () => {
    process.env.ILMFORGE_DESKTOP = '1';
    process.env.ILMFORGE_READER_FAKE = '1';
    db.reset({ school: [{ id: 1, settingsJson: settings }], student: students });
    R.start();
    await until(() => st().reader, 30000, 'the reader');
    await until(() => st().deviceId, 5000, 'its machine row');
  }, 40000);
  afterAll(() => {
    R._test.reset();
    db.restore();
    for (const k of ['ILMFORGE_DESKTOP', 'ILMFORGE_READER_FAKE']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  });

  it('is found when plugged in and added by itself', async () => {
    const s = await reader();
    expect(s).toMatchObject({ available: true, phase: 'ready', connected: true, fingers: 0, people: 0 });
    expect(s.reader.serial).toBe('FAKE20R0001');
    const dev = db.store.biometricDevice;
    expect(dev).toHaveLength(1);
    expect(dev[0]).toMatchObject({ kind: 'reader', name: 'Fingerprint reader (USB)', isActive: true });
    // Listed with the machines (the punch log can show its punches); the
    // Machines page gives it its own panel instead of a card.
    const list = await call(biometric, { url: '/devices', user: admin });
    expect(list.body.data.map((d) => [d.kind, d.kindName, d.online])).toEqual([['reader', 'USB reader', true]]);
  });

  it('a press before anyone is enrolled says so', async () => {
    const p = await pressed('ali-index#0');
    expect(p).toMatchObject({ result: 'unknown' });
    expect(p.message).toMatch(/No fingerprint is saved/);
  });

  it('enrols a finger with three presses of the same finger', async () => {
    const r = await enrol(7, 6);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ pin: '17', name: 'Ali Raza', finger: 'right index' });
    // A second enrolment waits for this one.
    expect((await enrol(8, 6)).status).toBe(409);
    await until(() => st().enrol.step === 0 && st().enrol.message.includes('Press'), 5000, 'the first prompt');
    press('ali-index#1');
    await until(() => st().enrol.step === 1, 5000, 'press 1');
    press('ali-thumb#1'); // another finger: asked again
    await until(() => st().enrol.retry, 5000, 'the retry');
    expect((await reader()).enrol.message).toMatch(/another finger/);
    press('ali-index#2');
    await until(() => st().enrol.step === 2, 5000, 'press 2');
    press('ali-index#3');
    const done = await enrolDone();
    expect(done.status).toBe('saved');
    expect(done.message).toMatch(/Saved: Ali Raza's right index/);
    const t = db.store.biometricTemplate;
    expect(t).toHaveLength(1);
    expect(t[0]).toMatchObject({ schoolId: 1, pin: '17', kind: 'finger', slot: 106, format: 'reader', deviceId: st().deviceId });
    expect(Buffer.from(t[0].data, 'base64').toString()).toBe('ali-index#saved');
    expect(db.store.biometricUser.find((u) => u.pin === '17')).toMatchObject({ personType: 'student', personId: 7, linkHow: 'sent' });
    expect(await reader()).toMatchObject({ fingers: 1, people: 1 });
  });

  it('a press marks attendance at once, from the reader', async () => {
    const p = await pressed('ali-index#7');
    expect(p).toMatchObject({ result: 'in', name: 'Ali Raza', pin: '17', label: 'Class 5 — A' });
    expect(p.message).toMatch(/Ali Raza marked (present|late)/);
    expect(db.store.attendance.filter((a) => a.studentId === 7)).toHaveLength(1);
    const punch = db.store.biometricPunch.find((x) => x.personId === 7);
    expect(punch).toMatchObject({ deviceId: st().deviceId, method: 'fingerprint', direction: 'in' });
    // Pressing again a moment later is not a second arrival.
    const again = await pressed('ali-index#8');
    expect(again.result).toBe('again');
    expect(db.store.attendance.filter((a) => a.studentId === 7)).toHaveLength(1);
    expect((await reader()).recent[0].name).toBe('Ali Raza');
  });

  it('an unknown finger is not marked', async () => {
    const p = await pressed('stranger#1');
    expect(p.result).toBe('unknown');
    expect(p.message).toMatch(/Not recognised/);
  });

  it('a finger saved for someone cannot be enrolled for another person', async () => {
    expect((await enrol(8, 3)).status).toBe(200);
    press('ali-index#9');
    const done = await enrolDone();
    expect(done.status).toBe('failed');
    expect(done.message).toMatch(/already saved for Ali Raza/);
    expect(db.store.biometricTemplate).toHaveLength(1);
  });

  it('cancelling an enrolment', async () => {
    expect((await enrol(8, 3)).status).toBe(200);
    const c = await call(biometric, { method: 'POST', url: '/reader/cancel', user: admin });
    expect(c.body.data.cancelled).toBe(true);
    const done = await enrolDone();
    expect(done).toMatchObject({ status: 'cancelled', message: 'Cancelled.' });
  });

  it('unplugged: shown, enrolling refused; plugged in again: the fingerprints are loaded again', async () => {
    expect((await enrol(8, 3)).status).toBe(200);
    press('sara-index#1'); press('sara-index#2'); press('sara-index#3');
    expect((await enrolDone()).status).toBe('saved');
    R._test.send('fake-plug 0');
    await until(() => !st().reader, 10000, 'the unplug');
    expect((await reader()).connected).toBe(false);
    expect((await call(biometric, { url: '/devices', user: admin })).body.data[0].online).toBe(false);
    const r = await enrol(7, 5);
    expect(r.status).toBe(409);
    expect(r.body.message).toMatch(/not connected/);
    R._test.send('fake-plug 1');
    await until(() => st().reader, 15000, 'the reader again');
    await until(() => st().templates === 2, 10000, 'the fingerprints loaded');
    const p = await pressed('sara-index#5');
    expect(p).toMatchObject({ result: 'in', name: 'Sara Khan' });
  });

  it('taking a person off the reader: their finger is no longer recognised', async () => {
    const r = await call(biometric, { method: 'POST', url: '/reader/remove', user: admin, body: { kind: 'student', personId: 8 } });
    expect(r.body.data.removed).toBe(1);
    expect(db.store.biometricTemplate.map((t) => t.pin)).toEqual(['17']);
    const p = await pressed('sara-index#6');
    expect(p.result).toBe('unknown');
  });

  it('a fingerprint taken away elsewhere is unloaded by itself', async () => {
    db.store.biometricTemplate = [];
    await until(() => st().templates === 0, 10000, 'the reload');
    expect((await pressed('ali-index#10')).result).toBe('unknown');
  });

  it("the reader's fingerprints are never copied to a wall machine", async () => {
    db.store.biometricTemplate = [
      { id: 50, schoolId: 1, pin: '17', kind: 'finger', slot: 106, format: 'reader', data: 'YWJj', size: 3, valid: 1, deviceId: st().deviceId },
      { id: 51, schoolId: 1, pin: '17', kind: 'finger', slot: 6, format: 'fp', data: 'ZGVm', size: 3, valid: 1, deviceId: 99, majorVer: '10' },
    ];
    db.store.biometricUser.find((u) => u.pin === '17').fingers = 2;
    const device = { id: 10, schoolId: 1, kind: 'zkteco', infoJson: JSON.stringify({ fpVersion: '10' }) };
    const r = await M.fingerCommands({ schoolId: 1, device, pushver: '2.4.1', people: [['student', students[0]]] });
    expect(r.fingers).toBe(1);
    expect(r.items.some((i) => i.cmd.includes('ZGVm'))).toBe(true);
    expect(r.items.some((i) => i.cmd.includes('YWJj'))).toBe(false);
  });

  it('only on the desktop edition', async () => {
    process.env.ILMFORGE_DESKTOP = '0';
    try {
      expect(await reader()).toEqual({ available: false });
      expect((await enrol(7, 6)).status).toBe(404);
      expect((await call(biometric, { method: 'POST', url: '/reader/fake', user: admin, body: { line: 'fake-plug 0' } })).status).toBe(404);
    } finally { process.env.ILMFORGE_DESKTOP = '1'; }
  });
});
