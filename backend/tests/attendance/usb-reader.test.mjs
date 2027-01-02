/**
 * IlmForge Desktop and a USB fingerprint reader (ZKTeco Live20R…): found
 * when plugged in, a finger enrolled with three presses, and a press marks
 * attendance. The real helper (usbReader/ZkReader.cs, compiled by Windows
 * PowerShell) runs with a pretend reader in place of ZKTeco's library, so
 * everything but that library is what a school runs. Windows only.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createRequire } from 'module';
import crypto from 'crypto';
import { installFakeDb, call, prisma } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const R = require('../../src/services/usbReader.service.js');
const M = require('../../src/services/biometricMachines.service.js');
const biometric = require('../../src/routes/biometric.routes.js');
const T = require('../../src/utils/templateCrypto.js');
const { lockedFingers } = require('../../src/services/transfer.service.js');
// Every describe below uses the in-memory database: given back at the very end.
afterAll(() => db.restore());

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
    if (Date.now() > end) {
      const { phase, starts, error, schoolId, deviceId } = R._test.state();
      throw new Error(`waited for ${what} (reader: ${JSON.stringify({ phase, starts, error, schoolId, deviceId })})`);
    }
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
// Windows' own folder, found whatever case its name has here (the test
// runner may hold it as SYSTEMROOT). Only ever set back, never deleted:
// PowerShell does not start without it.
const rootKey = Object.keys(process.env).find((k) => k.toLowerCase() === 'systemroot');
const systemRoot = rootKey ? process.env[rootKey] : undefined;
const restoreRoot = () => { if (systemRoot !== undefined) process.env.SystemRoot = systemRoot; };
const restoreEnv = () => {
  for (const k of ['ILMFORGE_DESKTOP', 'ILMFORGE_READER_FAKE', 'BIOMETRIC_TEMPLATE_KEY']) { if (env[k] === undefined) delete process.env[k]; else process.env[k] = env[k]; }
  restoreRoot();
};
describe.skipIf(process.platform !== 'win32')('a USB fingerprint reader on Daffodils ERP Desktop', () => {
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
    restoreEnv();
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

  it('a press the database cannot take at once (busy) is saved on the second try', async () => {
    const real = prisma.attendance.findUnique;
    let fails = 1;
    prisma.attendance.findUnique = async (a) => { if (fails-- > 0) throw new Error('SQLITE_BUSY: database is locked'); return real(a); };
    try {
      const p = await pressed('ali-index#20');
      expect(p.result).not.toBe('failed');
      expect(p.name).toBe('Ali Raza');
      expect(fails).toBeLessThan(0); // it was asked twice
    } finally { prisma.attendance.findUnique = real; }
  });

  it('a press that still cannot be saved says "Not saved — press again" (the reader flashed green)', async () => {
    const real = prisma.attendance.findUnique;
    let asked = 0;
    prisma.attendance.findUnique = async () => { asked += 1; throw new Error('SQLITE_BUSY: database is locked'); };
    try {
      const p = await pressed('ali-index#21');
      expect(p).toMatchObject({ result: 'failed', name: 'Ali Raza', pin: '17', message: 'Not saved — press again.' });
      expect(asked).toBe(2);
      expect((await reader()).recent[0].result).toBe('failed');
    } finally { prisma.attendance.findUnique = real; }
    // The helper took the "red" light and goes on working.
    expect((await pressed('ali-index#22')).result).not.toBe('failed');
  });

  it("says whether this computer's time zone is Pakistan's", async () => {
    const s = await reader();
    expect(s.timezoneOk).toBe(new Date().getTimezoneOffset() === -300);
    expect(typeof s.timezone).toBe('string');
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

  it('fingerprints sealed by Daffodils ERP online (a key this computer does not have) are counted, not loaded', async () => {
    delete process.env.BIOMETRIC_TEMPLATE_KEY;
    try {
      db.store.biometricTemplate = [
        { id: 60, schoolId: 1, pin: '17', kind: 'finger', slot: 106, format: 'reader', data: Buffer.from('ali-index#saved').toString('base64'), size: 15, valid: 1, deviceId: st().deviceId, updatedAt: new Date() },
        { id: 61, schoolId: 1, pin: '18', kind: 'finger', slot: 103, format: 'reader', data: `enc1:${crypto.randomBytes(48).toString('base64')}`, size: 48, valid: 1, deviceId: st().deviceId, updatedAt: new Date() },
        { id: 62, schoolId: 1, pin: '18', kind: 'finger', slot: 104, format: 'reader', data: `enc1:${crypto.randomBytes(48).toString('base64')}`, size: 48, valid: 1, deviceId: st().deviceId, updatedAt: new Date() },
      ];
      await until(() => st().locked === 2 && st().templates === 1, 10000, 'the count');
      expect(await reader()).toMatchObject({ locked: 2, fingers: 1 });
      expect((await pressed('ali-index#30')).name).toBe('Ali Raza');
    } finally { restoreEnv(); process.env.ILMFORGE_DESKTOP = '1'; process.env.ILMFORGE_READER_FAKE = '1'; }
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

/* First run of the desktop app: the reader is plugged in, the server and
   the reader start, and only then is the school set up. */
describe.skipIf(process.platform !== 'win32')('the reader plugged in before the school is set up', () => {
  beforeAll(async () => {
    R._test.reset();
    process.env.ILMFORGE_DESKTOP = '1';
    process.env.ILMFORGE_READER_FAKE = '1';
    db.reset({ school: [], student: students });
    R.start();
    await until(() => st().reader, 30000, 'the reader');
  }, 40000);
  afterAll(() => { R._test.reset(); restoreEnv(); });

  it('takes the school as soon as there is one, with no restart', async () => {
    expect(st().schoolId).toBe(null);
    expect(st().deviceId).toBe(null);
    db.store.school.push({ id: 1, settingsJson: settings });
    // Enrolling right away works too (it looks the school up itself).
    const r = await enrol(7, 6);
    expect(r.status).toBe(200);
    expect(st()).toMatchObject({ schoolId: 1 });
    expect(st().deviceId).toBeTruthy();
    expect(db.store.biometricDevice).toHaveLength(1);
    await call(biometric, { method: 'POST', url: '/reader/cancel', user: admin });
  });

  it('and by itself, without anyone enrolling', async () => {
    R._test.reset();
    db.reset({ school: [], student: students });
    R.start();
    await until(() => st().reader, 30000, 'the reader');
    expect(st().schoolId).toBe(null);
    db.store.school.push({ id: 1, settingsJson: settings });
    await until(() => st().deviceId, 10000, 'the school');
    expect((await reader())).toMatchObject({ connected: true, ownSchool: true });
  }, 45000);
});

/* PowerShell blocked (antivirus, a Windows policy): the helper never starts.
   Made here by a Windows folder that does not exist. */
describe.skipIf(process.platform !== 'win32')("a reader's helper that cannot start", () => {
  beforeAll(() => {
    R._test.reset();
    process.env.ILMFORGE_DESKTOP = '1';
    process.env.ILMFORGE_READER_FAKE = '1';
    db.reset({ school: [{ id: 1, settingsJson: settings }], student: students });
  });
  afterAll(() => { R._test.reset(); restoreEnv(); });

  it('says so after three tries, with what Windows said, instead of "Starting…" for ever', async () => {
    process.env.SystemRoot = 'C:\\NoSuchWindowsFolder';
    R.start();
    // Tried again at once each time (not after 3 s, 6 s…).
    await until(() => { R._test.restartNow(); return st().phase === 'failed'; }, 20000, 'the failed state');
    expect(st().starts).toBe(3);
    const s = await reader();
    expect(s).toMatchObject({ phase: 'failed', connected: false });
    expect(s.error.where).toBe('start');
    expect(s.error.msg).toMatch(/ENOENT|NoSuchWindowsFolder/);
    // Still tried (every minute), without going back to "Starting…".
    R._test.restartNow();
    await until(() => st().starts >= 4, 5000, 'another try');
    expect(st().phase).toBe('failed');
  }, 30000);

  it('and starts when it is allowed again', async () => {
    restoreRoot();
    expect(R.restart()).toBe(true);
    await until(() => st().reader, 30000, 'the reader');
    expect(st().phase).toBe('ready');
    expect(st().error).toBe(null);
  }, 40000);
});

describe('a school brought from Daffodils ERP online', () => {
  it('counts the USB-reader fingerprints this computer cannot open', () => {
    const key = crypto.randomBytes(32).toString('hex');
    try {
      process.env.BIOMETRIC_TEMPLATE_KEY = key;
      const sealed = T.seal('ali-index#saved');
      expect(T.isSealed(sealed)).toBe(true);
      const rows = [
        { format: 'reader', data: sealed },
        { format: 'reader', data: Buffer.from('plain').toString('base64') },
        { format: 'fp', data: 'enc1:AAAA' }, // a wall machine's: not the reader's
      ];
      expect(lockedFingers(rows)).toBe(0); // the key is here
      delete process.env.BIOMETRIC_TEMPLATE_KEY;
      expect(lockedFingers(rows)).toBe(1); // online's key is not
      expect(lockedFingers(undefined)).toBe(0);
    } finally { restoreEnv(); }
  });
});
