/**
 * IlmForge Desktop — a machine's USB stick, read by itself.
 *
 * On the machine: Menu → USB Manager (Pen Drive Mng.) → Download → Attendance
 * (AttLog). Put the stick into this computer: within a few seconds its
 * attendance file (1_attlog.dat, <serial>_attlog.dat, AttLog.txt…) is read
 * and marked like any machine's punches. Nothing to click, nothing to upload.
 *
 *   - the machine is known from the serial number in the file's name; else
 *     the school's only machine; else a "USB stick" machine is made for it;
 *   - the same file twice is read once (and the same punch twice counts once);
 *   - only the stick's top folder and the folders just inside it are looked at,
 *     and only files with "attlog" in their name: nothing else is opened.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const prisma = require('../config/prisma');
const registry = require('./deviceRegistry');
const M = require('./biometricMachines.service');
const I = require('./punchIntake.service');
const { cleanPin } = require('./punchFormats');
const { readSettings, mergeSettings } = require('../utils/schoolSettings');

const EVERY = 4000;
const MAX_BYTES = 40 * 1024 * 1024;
const NAME = /attlog/i;
const EXT = /\.(dat|txt|csv|log)$/i;
const SKIP_DIR = /^(\$recycle\.bin|system volume information|windows|program files.*|users|\.trash.*)$/i;

let roots = () => (process.platform === 'win32' ? 'DEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `${l}:\\`) : []);
let present = new Set();
let started = false; // the first look: only sticks and cards already in
let timer = null;
let busy = false;
const seenHashes = new Set();
let last = null; // { at, drive, files: [...] }
let notify = () => {};

const slow = new Map(); // drive -> not asked again before (a network drive that hangs)
async function exists(p) {
  if ((slow.get(p) || 0) > Date.now()) return false;
  const t0 = Date.now();
  const ok = await Promise.race([fs.promises.access(p).then(() => true, () => false), new Promise((r) => { setTimeout(() => r(null), 1500).unref?.(); })]);
  if (ok === null || Date.now() - t0 > 1000) { slow.set(p, Date.now() + 60e3); return false; }
  return ok;
}

/* Windows' kind of each drive: 2 removable (a stick, a card), 3 fixed,
   4 network, 5 CD. Asked only when a drive appears. */
let driveTypes = () => new Promise((resolve) => {
  if (process.platform !== 'win32') { resolve({}); return; }
  require('child_process').execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_LogicalDisk | ForEach-Object { "$($_.DeviceID)=$($_.DriveType)" }'],
    { timeout: 10000, windowsHide: true }, (err, out) => {
      const map = {};
      String(out || '').split(/\r?\n/).forEach((l) => { const m = /^([A-Z]):=(\d)/.exec(l.trim()); if (m) map[`${m[1]}:\\`] = Number(m[2]); });
      resolve(map);
    });
});

/* A machine's file as text: UTF-8 or UTF-16. */
function textOf(buf) {
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.subarray(2).toString('utf16le');
  if (buf.length > 3 && buf.subarray(0, 200).filter((b, i) => i % 2 === 1 && b === 0).length > 40) return buf.toString('utf16le');
  return buf.toString('utf8').replace(/^﻿/, '');
}

/* "    1843<TAB>2026-10-16 07:52:10<TAB>1<TAB>0<TAB>1<TAB>0" (some machines: spaces). */
function readLines(text) {
  const out = [];
  let bad = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const m = /^\s*([A-Za-z0-9]{1,24})[\t ,;]+(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})[ T,;\t]+(\d{1,2}):(\d{2})(?::(\d{2}))?(.*)$/.exec(line);
    if (!m) { bad++; continue; }
    const pin = cleanPin(m[1]);
    if (!pin) { bad++; continue; }
    const p2 = (n) => String(n).padStart(2, '0');
    const rest = m[8].split(/[\t ,;]+/).filter(Boolean);
    out.push({ pin, stamp: `${m[2]}-${p2(m[3])}-${p2(m[4])} ${p2(m[5])}:${m[6]}:${m[7] || '00'}`, method: rest.slice(0, 3).includes('15') ? 'face' : 'fingerprint' });
  }
  return { punches: out, bad };
}

async function filesOn(root) {
  const out = [];
  const look = async (dir, depth) => {
    let list = [];
    try { list = await fs.promises.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const e of list.slice(0, 400)) {
      const full = path.join(dir, e.name);
      if (e.isFile() && NAME.test(e.name) && EXT.test(e.name)) out.push(full);
      else if (e.isDirectory() && depth < 1 && !SKIP_DIR.test(e.name) && !e.name.startsWith('.')) await look(full, depth + 1);
    }
  };
  await look(root, 0);
  return out.slice(0, 20);
}

/* Which machine a file is from. */
async function machineFor(schoolId, file) {
  const sn = /^([A-Za-z0-9]{6,40})[_-]attlog/i.exec(path.basename(file))?.[1];
  if (sn) {
    const hit = await registry.lookupSerial(sn);
    if (hit && hit.schoolId === schoolId) {
      const d = await prisma.biometricDevice.findFirst({ where: { id: hit.deviceId, schoolId } });
      if (d) return d;
    }
  }
  const all = await prisma.biometricDevice.findMany({ where: { schoolId, isActive: true }, orderBy: { createdAt: 'asc' } });
  const own = all.filter((d) => ['zkteco', 'file'].includes(d.kind || 'zkteco'));
  if (own.length === 1) return own[0];
  const stick = all.find((d) => d.kind === 'file');
  if (stick) return stick;
  return prisma.biometricDevice.create({ data: { schoolId, name: 'USB stick (machine files)', kind: 'file', deviceType: 'thumb', isActive: true } });
}

async function importFile(schoolId, file) {
  const stat = await fs.promises.stat(file);
  if (stat.size > MAX_BYTES) return { file, skipped: 'too big' };
  const buf = await fs.promises.readFile(file);
  const hash = crypto.createHash('sha1').update(buf).digest('hex');
  const settings = await readSettings(schoolId);
  const done = settings.usbImports || [];
  if (seenHashes.has(hash) || done.some((x) => x.hash === hash)) { seenHashes.add(hash); return { file, skipped: 'already read' }; }
  const { punches, bad } = readLines(textOf(buf));
  if (!punches.length) return { file, skipped: 'not understood', bad };
  const device = await machineFor(schoolId, file);
  const a = settings.attendanceDevices || {};
  const tz = /^[+-]\d{2}:\d{2}$/.test(a.timeZone || '') ? a.timeZone : '+05:00';
  const r = await I.takePunches({ schoolId, deviceId: device.id, punches, tz });
  r.bad += bad;
  const name = path.basename(file);
  const info = M.deviceInfo(device);
  const lastImport = {
    id: `usb-${hash.slice(0, 12)}`, file: name.slice(0, 80), at: new Date(), by: null, usb: true,
    received: r.received + bad, marked: r.marked, again: r.again, notLinked: r.notLinked, refused: r.refused, old: r.old, future: r.future, bad: r.bad, failed: r.failed, first: r.first, last: r.last,
  };
  await prisma.biometricDevice.update({ where: { id: device.id }, data: { infoJson: JSON.stringify({ ...info, lastImport }), ...(device.kind === 'file' && { lastSyncAt: new Date() }) } }).catch(() => {});
  // Some punches could not be saved now: the file is not noted as read, so
  // putting the stick in again reads it again (those saved count once).
  if (!r.failed) {
    seenHashes.add(hash);
    await mergeSettings(schoolId, { usbImports: [{ hash, file: name.slice(0, 80), at: new Date().toISOString(), marked: r.marked }, ...done].slice(0, 40) });
  }
  return { file, device: { id: device.id, name: device.name }, ...r, summary: I.summaryText(r, { again: 'take the stick out and put it in again' }) };
}

/* A stick (or any drive) that just appeared. */
async function readDrive(root) {
  const files = await filesOn(root);
  if (!files.length) return null;
  const schools = await prisma.school.findMany({ select: { id: true }, take: 2 });
  if (schools.length !== 1) return null;
  const out = [];
  for (const f of files) {
    try { out.push(await importFile(schools[0].id, f)); } catch (e) { out.push({ file: f, error: e.message }); }
  }
  const read = out.filter((x) => x.received !== undefined);
  if (!read.length && out.every((x) => x.skipped === 'already read')) return null;
  last = { at: new Date(), drive: root, files: out.map((x) => ({ ...x, file: path.basename(x.file) })) };
  const marked = read.reduce((n, x) => n + (x.marked || 0), 0);
  const total = read.reduce((n, x) => n + (x.received || 0), 0);
  const failed = read.reduce((n, x) => n + (x.failed || 0), 0);
  notify({
    type: 'notice',
    title: 'Attendance read from the USB stick',
    body: read.length
      ? `${marked} punch${marked === 1 ? '' : 'es'} marked (${total} in the file${read.length > 1 ? 's' : ''}). ${failed ? `${failed} could not be saved now: take the stick out and put it in again (punches already saved are not counted twice).` : 'You can take the stick out.'}`
      : 'The file on the stick could not be read. Upload it on the Fingerprint machines page.',
  });
  return last;
}

async function poll() {
  if (busy) return;
  busy = true;
  try {
    const now = new Set();
    for (const r of roots()) if (await exists(r)) now.add(r);
    const fresh = [...now].filter((r) => !present.has(r));
    present = now;
    const first = !started;
    started = true;
    if (!fresh.length) return;
    const types = await driveTypes().catch(() => ({}));
    for (const r of fresh) {
      // At start, only a stick or card already in (not the computer's own
      // disks); later, any drive put in except network drives and CDs.
      if (first ? types[r] !== 2 : (types[r] === 4 || types[r] === 5)) continue;
      await readDrive(r).catch((e) => console.error('[usb]', r, e.message));
    }
  } finally {
    busy = false;
  }
}

function start({ onNotice } = {}) {
  if (timer || process.env.ILMFORGE_DESKTOP !== '1') return;
  if (onNotice) notify = onNotice;
  // A stick already in at start is read too (a file read before is skipped).
  timer = setInterval(() => { poll().catch(() => {}); }, EVERY);
  timer.unref?.();
  setTimeout(() => poll().catch(() => {}), 3000).unref?.();
}
function stop() { if (timer) clearInterval(timer); timer = null; }
const status = () => last;

module.exports = {
  start, stop, status, poll, readLines, textOf,
  _test: {
    setRoots: (fn) => { roots = fn; present = new Set(); }, setTypes: (fn) => { driveTypes = fn; }, setNotify: (fn) => { notify = fn; },
    reset: () => { present = new Set(); started = false; seenHashes.clear(); slow.clear(); last = null; },
  },
};
