/**
 * IlmForge Desktop: a USB fingerprint reader plugged into this computer —
 * ZKTeco Live20R / SLK20R, ZK9500 (the small ones without a screen).
 *
 * Such a reader keeps nothing itself: IlmForge keeps the fingerprints. A
 * student or staff member is enrolled once (the same finger three times,
 * from the Machines page), and from then on a press on the reader marks
 * their attendance, exactly as a punch on a wall machine does (markPass),
 * whichever IlmForge page is open.
 *
 * The reader is driven through ZKTeco's own library (libzkfp.dll), which
 * ZKTeco's driver package (ZKFinger SDK) installs: a small helper
 * (usbReader/ZkReader.cs) runs it inside Windows PowerShell and talks to this
 * service one line at a time. Nothing has to be set up in IlmForge: the
 * reader is found when it is plugged in, and again after it was unplugged.
 *
 * Desktop edition with one school only (a browser cannot reach a USB reader,
 * and an online server is not next to it). The fingerprints are saved as
 * BiometricTemplate rows with format "reader" and slot 100 + finger, so they
 * never collide with a wall machine's own copy of a finger (slots 0-9) and
 * are never sent to a wall machine (another algorithm, not checked).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const prisma = require('../config/prisma');
const M = require('./biometricMachines.service');
const { markPass, devicePin } = require('./attendanceDevice.service');
const T = require('../utils/templateCrypto');

const CS = path.join(__dirname, 'usbReader', 'ZkReader.cs');
const FORMAT = 'reader';
const SLOT = 100; // + finger number 0-9
const FINGER = ['left little', 'left ring', 'left middle', 'left index', 'left thumb', 'right thumb', 'right index', 'right middle', 'right ring', 'right little'];
const ENROL_WAIT = 90e3;

const isDesktop = () => process.env.ILMFORGE_DESKTOP === '1';
const fakeMode = () => process.env.ILMFORGE_READER_FAKE === '1';

const blank = () => ({
  phase: 'off', // off | unsupported | nolib | starting | ready | failed
  lib: null, // { path, bits }
  error: null, // { where, code, msg, at }
  bits: null,
  reader: null, // { serial, width, height, dpi, at } while plugged in
  devices: 0,
  lostAt: null,
  schoolId: null,
  deviceId: null,
  templates: 0,
  unfit: 0,
  locked: 0, // sealed online with a key this computer does not have
  enrol: null,
  recent: [],
  usb: null, // what Windows sees plugged in (ZKTeco's USB id 1B55)
  starts: 0,
});

let state = blank();
let child = null;
let buf = '';
let started = false;
let timer = null;
let restartAt = 0;
let lastLibCheck = 0;
let loadedSig = null;
let fidPin = new Map();
let queue = Promise.resolve();
let enrolTimer = null;
let usbAt = 0;
let usbBusy = false;
let connecting = null;
// The helper's own start: PowerShell blocked (antivirus, a Windows policy)
// never gets as far as a word from the helper.
const GIVE_UP_AFTER = 3;
let failedStarts = 0;
let lastStderr = '';
let runReady = false;
let runSaidError = false;
const waiters = new Set();
const log = (...a) => { if (!process.env.VITEST) console.log('[reader]', ...a); };

/* ── ZKTeco's library on this computer ───────────────────────────── */

/* 64 or 32 for a Windows DLL, 0 for anything else. */
function peBits(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const b = Buffer.alloc(1024);
    fs.readSync(fd, b, 0, b.length, 0);
    if (b.readUInt16LE(0) !== 0x5a4d) return 0;
    const pe = b.readUInt32LE(0x3c);
    if (pe + 6 > b.length || b.readUInt32LE(pe) !== 0x4550) return 0;
    const machine = b.readUInt16LE(pe + 4);
    return machine === 0x8664 ? 64 : machine === 0x14c ? 32 : 0;
  } catch { return 0; } finally { if (fd !== undefined) try { fs.closeSync(fd); } catch { /* closed */ } }
}

function findLib() {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const list = [process.env.ILMFORGE_ZKFP_DLL, path.join(root, 'System32', 'libzkfp.dll'), path.join(root, 'SysWOW64', 'libzkfp.dll')].filter(Boolean);
  for (const file of list) {
    const bits = peBits(file);
    if (bits) return { path: file, bits };
  }
  return null;
}

/* Windows PowerShell of the library's kind (a 32-bit library needs the
   32-bit one). */
function powershell(bits) {
  const root = process.env.SystemRoot || 'C:\\Windows';
  return path.join(root, bits === 32 ? 'SysWOW64' : 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
}

/* ── The helper ───────────────────────────────────────────────────── */

const SCRIPT = "$ErrorActionPreference='Stop'; Add-Type -TypeDefinition ([IO.File]::ReadAllText($env:ILMFORGE_READER_CS)) -Language CSharp; exit [IlmForge.Reader]::Run($env:ILMFORGE_READER_DLL, $env:ILMFORGE_READER_FAKE -eq '1')";

function send(line) {
  if (child?.stdin?.writable) child.stdin.write(`${line}\n`);
}

/* The last line PowerShell wrote to stderr that says something (not its
   "At line:1" and "+ CategoryInfo" lines). */
function keepStderr(text) {
  const lines = String(text).split(/\r?\n/).map((l) => l.replace(/[\u0000-\u001f\u007f]/g, '').trim()).filter(Boolean);
  if (!lines.length) return;
  const useful = lines.filter((l) => !/^(\+|~|At line:|At char:)/.test(l));
  lastStderr = (useful.length ? useful[useful.length - 1] : lines[lines.length - 1]).slice(0, 300);
}

function launch() {
  const fake = fakeMode();
  const lib = fake ? { path: '', bits: 64 } : state.lib;
  // Once it has failed to start a few times it stays "failed" (no flicker
  // back to "Starting…") while it is still tried again every minute.
  if (failedStarts < GIVE_UP_AFTER) state.phase = 'starting';
  state.starts++;
  buf = '';
  lastStderr = '';
  runReady = false;
  runSaidError = false;
  const env = { ...process.env, ILMFORGE_READER_CS: CS, ILMFORGE_READER_DLL: lib.path, ILMFORGE_READER_FAKE: fake ? '1' : '0' };
  let c;
  try {
    c = spawn(powershell(lib.bits), ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT], { env, windowsHide: true });
  } catch (e) {
    state.error = { where: 'start', code: 0, msg: e.message, at: new Date() };
    lastStderr = e.message;
    helperEnded(null);
    return;
  }
  child = c;
  // Once only, from whichever comes: exit, close, or an error starting it
  // (PowerShell missing or blocked sends no "exit" at all).
  let ended = false;
  const end = (code) => {
    if (ended) return;
    ended = true;
    if (child !== c) return;
    child = null;
    helperEnded(code);
  };
  // The helper stopped while a line was being written to it: nothing to do
  // (unhandled, this error would stop the whole server).
  c.stdin?.on('error', () => {});
  c.stdout.setEncoding('utf8');
  c.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let e = null;
      try { e = JSON.parse(line); } catch { log(line.slice(0, 200)); }
      if (e?.ev) handle(e);
    }
  });
  c.stderr.on('data', (d) => { keepStderr(d); log(String(d).trim().slice(0, 300)); });
  c.on('error', (e) => {
    state.error = { where: 'start', code: 0, msg: e.message, at: new Date() };
    if (!lastStderr) lastStderr = e.message;
    if (c.pid === undefined) end(null);
  });
  c.on('exit', (code) => end(code));
  c.on('close', (code) => end(code));
}

/* The helper stopped (or never started). */
function helperEnded(code) {
  state.reader = null;
  if (state.enrol?.status === 'waiting') finishEnrol('failed', 'The fingerprint reader stopped: start again.');
  if (!started) { state.phase = 'off'; return; }
  // No library, or the wrong kind: looked for again in a minute (a driver
  // being installed now). Anything else: started again, waiting longer
  // each time.
  const libProblem = ['dll', 'bits', 'entry'].includes(state.error?.where);
  // Not a word from the helper: PowerShell could not run it at all. (A
  // helper that spoke, even to report a driver problem, did start.)
  if (runReady || runSaidError) failedStarts = 0;
  else failedStarts++;
  const blocked = !libProblem && failedStarts >= GIVE_UP_AFTER;
  if (blocked) {
    state.error = {
      where: 'start', code: code ?? 0,
      msg: lastStderr || `PowerShell stopped before the reader's helper started${code === null || code === undefined ? '' : ` (exit code ${code})`}.`,
      at: new Date(),
    };
  }
  state.phase = libProblem || blocked ? 'failed' : 'starting';
  const wait = libProblem || blocked ? 60e3 : Math.min(60e3, 3e3 * 2 ** Math.min(5, state.starts - 1));
  restartAt = Date.now() + wait;
  log(`helper stopped (${code}); again in ${Math.round(wait / 1000)} s`);
}

/* Events from the helper, one after another. */
function handle(e) {
  // Kept at once: the helper may stop right after saying why.
  if (e.ev === 'error') { state.error = { where: e.where, code: e.code, msg: e.msg, at: new Date() }; runSaidError = true; }
  if (e.ev === 'ready') { runReady = true; failedStarts = 0; }
  for (const w of [...waiters]) if (w.test(e)) { waiters.delete(w); w.done(e); }
  queue = queue.then(() => onEvent(e)).catch((err) => log('event', e.ev, err.message));
}

/* The next event like this one (tests, and the answer to "add"). */
function next(test, ms = 15e3) {
  return new Promise((resolve, reject) => {
    const w = { test, done: (e) => { clearTimeout(t); resolve(e); } };
    const t = setTimeout(() => { waiters.delete(w); reject(new Error('The fingerprint reader did not answer.')); }, ms);
    waiters.add(w);
  });
}

async function onEvent(e) {
  switch (e.ev) {
    case 'ready':
      state.phase = 'ready';
      state.bits = e.bits;
      state.error = null;
      break;
    case 'error':
      log(`${e.where}: ${e.msg}`);
      break;
    case 'devices':
      state.devices = e.count;
      break;
    case 'open':
      state.reader = { serial: e.serial || '', width: e.width, height: e.height, dpi: e.dpi, at: new Date() };
      state.lostAt = null;
      state.starts = 0;
      log(`reader connected${e.serial ? ` (${e.serial})` : ''}`);
      await connected();
      break;
    case 'lost':
      state.reader = null;
      state.lostAt = new Date();
      log('reader unplugged');
      break;
    case 'db':
      state.templates = e.count;
      state.unfit = (e.failed || []).length;
      break;
    case 'match':
      await matched(e);
      break;
    case 'nomatch':
      remember({ result: 'unknown', message: e.why === 'empty' ? 'No fingerprint is saved for this reader yet: enrol people first.' : 'Not recognised: press again, flat and still, or enrol this finger.' });
      break;
    case 'enrol':
      if (state.enrol?.token === e.token && state.enrol.status === 'waiting') {
        state.enrol.step = e.step;
        state.enrol.message = e.again === 'different'
          ? `That was another finger: press ${state.enrol.name}'s ${FINGER[state.enrol.finger]} again.`
          : e.step === 0 ? `Press ${state.enrol.name}'s ${FINGER[state.enrol.finger]} on the reader.`
            : `Good. Lift the finger and press it again (${e.step} of 3 done).`;
        state.enrol.retry = e.again === 'different';
      }
      break;
    case 'enrolled':
      if (state.enrol?.token === e.token) await saveEnrolled(e);
      break;
    case 'enrolFail':
      if (state.enrol?.token === e.token) await enrolFailed(e);
      break;
    default:
  }
}

/* ── The school and its reader ────────────────────────────────────── */

async function schoolOf() {
  const schools = await prisma.school.findMany({ select: { id: true }, take: 2 });
  return schools.length === 1 ? schools[0].id : null;
}

/* The reader as one of the school's machines, so its punches say where
   they came from. Added by itself the first time it is plugged in. */
async function readerDevice() {
  const info = JSON.stringify({ model: 'USB fingerprint reader', serial: state.reader?.serial || '', dpi: state.reader?.dpi || null });
  const d = await prisma.biometricDevice.findFirst({ where: { schoolId: state.schoolId, kind: 'reader' }, orderBy: { id: 'asc' } });
  if (d) {
    await prisma.biometricDevice.update({ where: { id: d.id }, data: { infoJson: info, infoAt: new Date() } }).catch(() => {});
    return d;
  }
  return prisma.biometricDevice.create({
    data: { schoolId: state.schoolId, kind: 'reader', name: 'Fingerprint reader (USB)', deviceType: 'thumb', isActive: true, infoJson: info, infoAt: new Date() },
  });
}

async function connected() {
  state.schoolId = await schoolOf();
  if (!state.schoolId) return;
  state.deviceId = (await readerDevice()).id;
  await loadTemplates();
}

/* The reader is open but has no school yet: the desktop app starts the
   reader with the server, before the school is set up on first run (or
   the database was busy). Tried again, one at a time, after the events
   waiting now. */
function connectAgain() {
  if (!connecting) {
    connecting = queue
      .then(() => (state.reader && (!state.schoolId || !state.deviceId) ? connected() : null))
      .catch((err) => log('school', err.message))
      .finally(() => { connecting = null; });
    queue = connecting;
  }
  return connecting;
}

/* What is saved for the reader now, in a few characters: changed when a
   fingerprint is added, replaced or taken away anywhere. */
const sigOf = async (schoolId) => {
  const rows = await prisma.biometricTemplate.findMany({ where: { schoolId, kind: 'finger', format: FORMAT }, select: { id: true, updatedAt: true } });
  let ids = 0;
  let newest = 0;
  for (const r of rows) { ids += r.id; newest = Math.max(newest, new Date(r.updatedAt || 0).getTime() || 0); }
  return `${rows.length}:${ids}:${newest}`;
};

/* Every fingerprint saved for this reader, into the reader library's
   memory (again whenever the reader is plugged in). */
async function loadTemplates() {
  if (!state.schoolId) return;
  const rows = await prisma.biometricTemplate.findMany({ where: { schoolId: state.schoolId, kind: 'finger', format: FORMAT }, select: { id: true, pin: true, data: true } });
  fidPin = new Map(rows.map((r) => [r.id, r.pin]));
  loadedSig = await sigOf(state.schoolId);
  const done = next((e) => e.ev === 'db', 30e3).catch(() => null);
  send('clear');
  let locked = 0;
  for (const r of rows) {
    // Sealed when the server has BIOMETRIC_TEMPLATE_KEY (utils/templateCrypto);
    // one that cannot be opened is left out, as a damaged one would be.
    // Sealed ones from Daffodils ERP online (its key is not on this
    // computer) are counted, for the Machines page to say so.
    let data;
    try { data = T.open(String(r.data)); } catch (err) {
      if (T.isSealed(String(r.data))) locked++;
      log(`fingerprint ${r.id} not loaded: ${err.message}`);
      continue;
    }
    send(`load ${r.id} ${String(data).replace(/\s+/g, '')}`);
  }
  state.locked = locked;
  send('loaded');
  await done;
}

/* ── A press ──────────────────────────────────────────────────────── */

function remember(item) {
  state.recent.unshift({ at: new Date(), ...item });
  state.recent.length = Math.min(state.recent.length, 30);
}

/* Once more after a moment when it fails (the database busy with another
   write: SQLite takes one writer at a time). */
const RETRY_MS = 800;
async function twice(fn) {
  try { return await fn(); } catch (err) {
    log('press not saved, trying again:', err.message);
    await new Promise((resolve) => { setTimeout(resolve, RETRY_MS); });
    return fn();
  }
}

async function matched(e) {
  const pin = fidPin.get(e.fid);
  if (!pin || !state.schoolId) { remember({ result: 'unknown', message: 'Not recognised.' }); return; }
  // The reader already flashed green: if the attendance cannot be saved the
  // person must be told to press again, not walk away thinking it counted.
  const at = new Date(); // the same time on the second try: markPass then sees it once
  let found = null;
  let r;
  try {
    found = await twice(() => M.personForPin(state.schoolId, pin));
    if (found.error) {
      remember({ result: 'unknown', pin, message: `This finger is saved under user number ${pin}, which is not linked to anyone now.` });
      return;
    }
    r = await twice(() => markPass({ schoolId: state.schoolId, kind: found.kind, person: found.person, at, method: 'fingerprint', deviceId: state.deviceId }));
  } catch (err) {
    log('press not saved:', err.message);
    send('red'); // the reader's red light (a helper too old for it ignores this)
    remember({
      result: 'failed', pin, kind: found?.kind || null, personId: found?.person?.id || null, name: found?.person?.name || '',
      message: 'Not saved — press again.',
    });
    return;
  }
  const p = r.person || {};
  remember({
    result: r.error ? 'refused' : r.action, status: r.status || null, pin, kind: found.kind, personId: found.person.id,
    name: found.person.name, label: [p.className, p.sectionName].filter(Boolean).join(' — ') || p.designation || '',
    message: r.error || r.message, score: e.score,
  });
  prisma.biometricDevice.update({ where: { id: state.deviceId }, data: { lastSyncAt: new Date() } }).catch(() => {});
}

/* ── Enrolment ────────────────────────────────────────────────────── */

async function enrol({ schoolId, kind, personId, finger, userId = null }) {
  if (!isDesktop()) return { error: 'A USB fingerprint reader works with Daffodils ERP Desktop.', status: 404 };
  if (!state.reader) return { error: 'The fingerprint reader is not connected: plug it into this computer.', status: 409 };
  // Plugged in before the school was set up: the school is looked up now.
  if (!state.schoolId || !state.deviceId) await connectAgain();
  if (schoolId !== state.schoolId) return { error: 'The reader works for one school on this computer.', status: 409 };
  if (state.enrol?.status === 'waiting') return { error: `${state.enrol.name}'s enrolment is still waiting for the finger: finish or cancel it first.`, status: 409 };
  const k = kind === 'staff' ? 'staff' : 'student';
  const person = await M.personQuery(k, schoolId, parseInt(personId, 10) || 0);
  if (!person) return { error: 'Choose the person.', status: 404 };
  const f = parseInt(finger, 10);
  if (!(f >= 0 && f <= 9)) return { error: 'Choose the finger.', status: 400 };
  // Their own number if they have one (an old machine's), else the Device ID.
  const link = await prisma.biometricUser.findFirst({ where: { schoolId, personType: k, personId: person.id }, orderBy: { linkedAt: 'desc' } });
  const pin = link?.pin || devicePin(k, person.id);
  if (!link) {
    const other = await prisma.biometricUser.findUnique({ where: { schoolId_pin: { schoolId, pin } } });
    if (other?.personId && !(other.personType === k && other.personId === person.id)) {
      return { error: `User number ${pin} belongs to someone else on the machines. Link or remove that user first (Attendance Tracker → Fingerprint Machines → People & fingers → Users on the machines).`, status: 409 };
    }
  }
  const token = crypto.randomBytes(6).toString('hex');
  state.enrol = {
    token, pin, kind: k, personId: person.id, name: person.name, finger: f, step: 0, of: 3, status: 'waiting',
    message: `Press ${person.name}'s ${FINGER[f]} on the reader.`, at: new Date(), userId, linked: !!link,
  };
  clearTimeout(enrolTimer);
  enrolTimer = setTimeout(() => { if (state.enrol?.token === token && state.enrol.status === 'waiting') send('cancel'); }, ENROL_WAIT);
  enrolTimer.unref?.();
  send(`enrol ${token}`);
  return { token, pin, name: person.name, finger: FINGER[f] };
}

function cancelEnrol() {
  if (state.enrol?.status !== 'waiting') return false;
  state.enrol.cancelled = true;
  send('cancel');
  return true;
}

function finishEnrol(status, message, extra = {}) {
  clearTimeout(enrolTimer);
  if (!state.enrol) return;
  Object.assign(state.enrol, { status, message, endedAt: new Date(), ...extra });
}

async function saveEnrolled(e) {
  const en = state.enrol;
  const { schoolId, deviceId } = state;
  try {
    const now = new Date();
    await prisma.biometricUser.upsert({
      where: { schoolId_pin: { schoolId, pin: en.pin } },
      update: { personType: en.kind, personId: en.personId, ...(!en.linked && { linkHow: 'sent', linkedBy: en.userId, linkedAt: now }) },
      create: { schoolId, pin: en.pin, personType: en.kind, personId: en.personId, linkHow: 'sent', linkedBy: en.userId, linkedAt: now, machineName: en.name.slice(0, 40) },
    });
    const key = { schoolId_pin_kind_slot: { schoolId, pin: en.pin, kind: 'finger', slot: SLOT + en.finger } };
    const had = await prisma.biometricTemplate.findUnique({ where: key, select: { id: true } });
    const sealed = T.seal(e.tmpl);
    const t = await prisma.biometricTemplate.upsert({
      where: key,
      update: { data: sealed, size: e.size, format: FORMAT, valid: 1, deviceId, majorVer: null, minorVer: null, bioType: null },
      create: { schoolId, pin: en.pin, kind: 'finger', slot: SLOT + en.finger, data: sealed, size: e.size, format: FORMAT, valid: 1, deviceId },
    });
    await M.recount(schoolId, [en.pin]);
    if (deviceId) await M.setDevices(schoolId, en.pin, deviceId, true);
    if (had) send(`del ${t.id}`);
    const added = next((x) => x.ev === 'added' && x.fid === t.id).catch(() => ({ ok: false }));
    send(`add ${t.id} ${e.tmpl}`);
    const ok = (await added).ok;
    fidPin.set(t.id, en.pin);
    loadedSig = await sigOf(schoolId);
    if (!ok) {
      finishEnrol('failed', 'The fingerprint was saved, but the reader library did not take it: unplug the reader and plug it in again.');
      return;
    }
    state.templates = fidPin.size;
    finishEnrol('saved', `Saved: ${en.name}'s ${FINGER[en.finger]}. From now on a press on the reader marks attendance.`, { templateId: t.id });
  } catch (err) {
    finishEnrol('failed', `The fingerprint could not be saved: ${err.message}`);
  }
}

async function enrolFailed(e) {
  const en = state.enrol;
  let message;
  if (e.why === 'known') {
    const pin = fidPin.get(e.fid);
    const owner = pin && state.schoolId ? await M.personForPin(state.schoolId, pin, { remember: false }) : null;
    const who = owner?.person?.name;
    message = pin === en.pin
      ? `This finger is already saved for ${en.name}: nothing to do. (To enrol it again, remove ${en.name}'s fingers from the reader first.)`
      : `This finger is already saved${who ? ` for ${who}` : ''}: a finger can belong to one person only.`;
  } else if (e.why === 'cancelled') {
    message = en.cancelled ? 'Cancelled.' : 'Nobody pressed the finger for a minute and a half: start again.';
  } else if (e.why === 'lost' || e.why === 'noreader') {
    message = 'The fingerprint reader was unplugged: plug it in and start again.';
  } else if (e.why === 'merge') {
    message = 'The three presses could not be joined into one fingerprint: start again, pressing the finger flat and still.';
  } else message = 'It did not work: start again.';
  finishEnrol(e.why === 'cancelled' && en.cancelled ? 'cancelled' : 'failed', message);
}

/** Take a person's fingerprints off the reader (to enrol them again). */
async function removePerson({ schoolId, kind, personId }) {
  const k = kind === 'staff' ? 'staff' : 'student';
  const links = await prisma.biometricUser.findMany({ where: { schoolId, personType: k, personId: parseInt(personId, 10) || 0 }, select: { pin: true } });
  const pins = links.map((l) => l.pin);
  if (!pins.length) return { removed: 0 };
  const rows = await prisma.biometricTemplate.findMany({ where: { schoolId, pin: { in: pins }, kind: 'finger', format: FORMAT }, select: { id: true } });
  if (!rows.length) return { removed: 0 };
  await prisma.biometricTemplate.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
  await M.recount(schoolId, pins);
  for (const r of rows) { send(`del ${r.id}`); fidPin.delete(r.id); }
  state.templates = fidPin.size;
  if (state.schoolId === schoolId) loadedSig = await sigOf(schoolId);
  return { removed: rows.length };
}

/* ── What Windows sees plugged in ─────────────────────────────────── */

/* ZKTeco's readers use USB vendor id 1B55. Asked only while no reader is
   open (to say "plugged in, driver missing"), at most every 15 s. */
function checkUsb() {
  if (fakeMode() || process.platform !== 'win32' || usbBusy || Date.now() - usbAt < 15e3) return;
  usbBusy = true;
  usbAt = Date.now();
  const ps = "Get-CimInstance Win32_PnPEntity -Filter \"DeviceID LIKE 'USB\\\\VID_1B55%'\" | Select-Object Name, ConfigManagerErrorCode | ConvertTo-Json -Compress";
  execFile(powershell(64), ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, timeout: 15e3 }, (err, out) => {
    usbBusy = false;
    if (err) return;
    let list = [];
    try { const j = JSON.parse(String(out).trim() || '[]'); list = Array.isArray(j) ? j : [j]; } catch { list = []; }
    list = list.filter(Boolean);
    state.usb = { at: new Date(), present: list.length > 0, ok: list.some((x) => x.ConfigManagerErrorCode === 0), name: list[0]?.Name || '' };
  });
}

/* ── Running ──────────────────────────────────────────────────────── */

async function tick() {
  if (!started) return;
  if (!child && Date.now() >= restartAt) {
    if (!fakeMode()) {
      if (Date.now() - lastLibCheck < 30e3 && !state.lib) return;
      lastLibCheck = Date.now();
      state.lib = findLib();
      if (!state.lib) { state.phase = 'nolib'; return; }
    }
    launch();
    return;
  }
  // Open but without a school (first run: the school was set up after the
  // reader was plugged in): looked up again until there is one.
  if (child && state.reader && (!state.schoolId || !state.deviceId)) {
    await connectAgain();
    return;
  }
  // Fingerprints added or taken away elsewhere: loaded again.
  if (child && state.reader && state.schoolId && state.enrol?.status !== 'waiting') {
    const sig = await sigOf(state.schoolId).catch(() => loadedSig);
    if (sig !== loadedSig) await loadTemplates().catch(() => {});
  }
}

function start() {
  if (started || !isDesktop()) return;
  if (process.platform !== 'win32' && !fakeMode()) { state.phase = 'unsupported'; return; }
  started = true;
  restartAt = 0;
  lastLibCheck = 0;
  tick().catch(() => {});
  timer = setInterval(() => { tick().catch(() => {}); }, fakeMode() ? 1000 : 5000);
  timer.unref?.();
}

/** Try the helper again now (say, after the antivirus was told to allow
    it), instead of at the next minute. For a "Try again" button. */
function restart() {
  if (!started) return false;
  failedStarts = 0;
  restartAt = 0;
  lastLibCheck = 0;
  if (!child) tick().catch(() => {});
  return true;
}

function stop() {
  started = false;
  clearInterval(timer);
  timer = null;
  clearTimeout(enrolTimer);
  const c = child;
  child = null;
  if (c) {
    try { c.stdin.write('quit\n'); } catch { /* gone */ }
    setTimeout(() => { try { c.kill(); } catch { /* gone */ } }, 2000).unref?.();
  }
}

const timeZoneName = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch { return ''; } };

/** For the Machines page. */
async function status(schoolId) {
  if (!isDesktop()) return { available: false };
  if (!state.reader) checkUsb();
  const people = state.schoolId === schoolId
    ? new Set((await prisma.biometricTemplate.findMany({ where: { schoolId, kind: 'finger', format: FORMAT }, select: { pin: true } })).map((r) => r.pin)).size
    : 0;
  const en = state.enrol;
  return {
    available: true,
    phase: state.phase,
    library: state.lib ? { path: state.lib.path, bits: state.lib.bits } : null,
    error: state.error ? { where: state.error.where, code: state.error.code, msg: state.error.msg, at: state.error.at } : null,
    connected: !!state.reader,
    reader: state.reader,
    lostAt: state.lostAt,
    usb: state.usb,
    ownSchool: !state.schoolId || state.schoolId === schoolId,
    fingers: state.templates,
    people,
    unfit: state.unfit,
    // Fingerprints from Daffodils ERP online that this computer cannot open.
    locked: state.schoolId === schoolId ? state.locked : 0,
    // Punches take this computer's clock: its time zone must be Pakistan's.
    timezoneOk: new Date().getTimezoneOffset() === -300,
    timezone: timeZoneName(),
    enrol: en ? { token: en.token, name: en.name, pin: en.pin, kind: en.kind, personId: en.personId, finger: en.finger, fingerName: FINGER[en.finger], step: en.step, of: en.of, status: en.status, message: en.message, retry: !!en.retry, at: en.at } : null,
    recent: state.schoolId === schoolId ? state.recent.slice(0, 15) : [],
  };
}

module.exports = {
  start, stop, restart, status, enrol, cancelEnrol, removePerson, isDesktop, FORMAT, SLOT,
  isConnected: () => !!state.reader,
  _test: {
    state: () => state,
    send,
    next,
    tick,
    reset() {
      stop(); state = blank(); fidPin = new Map(); loadedSig = null; queue = Promise.resolve(); waiters.clear(); restartAt = 0; usbAt = 0;
      connecting = null; failedStarts = 0; lastStderr = ''; runReady = false; runSaidError = false;
    },
    matched,
    restartNow() { restartAt = 0; },
    peBits,
    findLib,
  },
};
