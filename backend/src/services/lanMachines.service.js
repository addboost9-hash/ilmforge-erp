/**
 * IlmForge Desktop — ZKTeco machines read straight over the school network
 * (port 4370), with nothing to set on the machine:
 *
 *   - every machine with an IP address is asked every 15 seconds; only new
 *     punches travel, and they are marked like any machine's
 *     (punchIntake.takePunches, the same punch twice counts once);
 *   - the users on it come in with their names, for linking;
 *   - its clock is checked, and set when it is more than a minute off;
 *   - when it stops answering at its address (the router gave it another),
 *     the network is searched for its serial number and the new address kept;
 *   - a different machine at its address is never read as this one.
 *
 * Works with machines in Cloud Server (ADMS) mode too: both ways at once are
 * fine. Runs in the desktop server only: an online server cannot reach a
 * school's network.
 */
const net = require('net');
const prisma = require('../config/prisma');
const registry = require('./deviceRegistry');
const M = require('./biometricMachines.service');
const I = require('./punchIntake.service');
const ZP = require('./zk/protocol');
const { withMachine } = require('./zk/client');
const zkScan = require('./zk/scan');
const { readSettings, mergeSettings } = require('../utils/schoolSettings');
const { dayStart } = require('./attendanceMark.service');

const EVERY = 15e3;
let WAIT = 5000; // how long a machine may take to answer
const LIST_EVERY = 30e3;
const MAX_AT_ONCE = 3;
// Verify modes the machine reports: 1 finger, 15 face, 2/4 card, 0/3 password.
const METHOD = { 0: 'password', 1: 'fingerprint', 2: 'card', 3: 'password', 4: 'card', 15: 'face', 25: 'face' };

const state = new Map(); // deviceId -> what is known about talking to it
let devices = [];
let listedAt = 0;
let timer = null;
let scanner = zkScan.scan;
let lastScan = null; // { at, found }
let scanning = null;

const isDesktop = () => process.env.ILMFORGE_DESKTOP === '1';
const lanAddress = (d) => !!(d && (d.kind || 'zkteco') === 'zkteco' && d.ipAddress && net.isIPv4(String(d.ipAddress).trim()));
const stateOf = (id) => {
  if (!state.has(id)) state.set(id, { fails: 0, nextAt: 0, busy: null });
  return state.get(id);
};
const recKey = (r) => (r ? `${r.pin}|${r.raw}` : null);

async function schoolTz(schoolId) {
  const s = (await readSettings(schoolId)).attendanceDevices || {};
  return /^[+-]\d{2}:\d{2}$/.test(s.timeZone || '') ? s.timeZone : '+05:00';
}
async function choices(schoolId) {
  const s = await readSettings(schoolId);
  const a = s.attendanceDevices || {};
  return { autoClock: a.autoClock !== false, lanSearch: a.lanSearch !== false, keys: s.biometricLanKeys || {} };
}
async function keyOf(schoolId, deviceId) {
  return Number((await choices(schoolId)).keys[deviceId]) || 0;
}
async function setKey(schoolId, deviceId, key) {
  const keys = { ...((await readSettings(schoolId)).biometricLanKeys || {}) };
  if (Number(key) > 0) keys[deviceId] = Number(key); else delete keys[deviceId];
  await mergeSettings(schoolId, { biometricLanKeys: keys });
}

/* Words for the office: what went wrong and what to do. */
function reasonOf(e, d) {
  if (e.code === 'other') return e.message;
  if (e.code === 'key') return `${d.name} asks for a communication password (Comm Key). Enter it on the machine's card (Edit).`;
  if (e.code === 'address') return e.message;
  return `${d.name} does not answer at ${d.ipAddress}. Check it is switched on and its network cable or Wi-Fi is connected. If its address changed, Daffodils ERP finds it again by itself.`;
}

/* Read what is new on the machine since the last read. */
async function readNew(c, st, sizes, { full }) {
  const from = !full && st.size && st.count > 0 && st.lastKey ? st.count - 1 : 0;
  let r = from > 0 ? await c.attendance({ from, size: st.size }) : await c.attendance({ count: sizes.records });
  let records = r.records;
  if (from > 0 && records[0]?.index !== 0) {
    if (records[0]?.index === from && recKey(records[0]) === st.lastKey) records = records.slice(1);
    else if (records.length || r.total < st.count) {
      // The machine's log changed (cleared or replaced): all of it, once.
      r = await c.attendance({ count: sizes.records });
      records = r.records;
    }
  }
  const last = r.records.length ? r.records[r.records.length - 1] : null;
  return { records, size: r.size || st.size, total: r.total, lastKey: last ? recKey(last) : (r.total ? st.lastKey : null) };
}

/* Users on the machine, as Cloud Server machines report them. */
const userLines = (users) => users
  .filter((u) => /^[A-Za-z0-9]{1,24}$/.test(String(u.userId || '')))
  .map((u) => `USER PIN=${u.userId}\tName=${String(u.name || '').replace(/[\t\r\n=]/g, ' ')}\tPri=${u.privilege || 0}\tPasswd=\tCard=${u.card ? u.card : ''}\tGrp=1\tTZ=`);

/**
 * Talk to one machine now. since/until: punches of those days again (the
 * office asked); full: read everything it holds.
 */
function pull(device, opts = {}) {
  const st = stateOf(device.id);
  // Already being read: the same read serves a plain request; one that asks
  // for more (days again, users) runs right after it.
  if (st.busy) return Object.keys(opts).length ? st.busy.then(() => pull(device, opts), () => pull(device, opts)) : st.busy;
  st.busy = pullOnce(device, st, opts).finally(() => { st.busy = null; });
  return st.busy;
}

async function pullOnce(device, st, { since: askedSince = null, until = null, full = false, users: wantUsers = false } = {}) {
  const { schoolId } = device;
  st.triedAt = Date.now();
  st.ip = device.ipAddress;
  const serial = await registry.serialOf(schoolId, device.id);
  const { autoClock, lanSearch, keys } = await choices(schoolId);
  const key = Number(keys[device.id]) || 0;
  const tz = await schoolTz(schoolId);
  const saved = M.deviceInfo(device).lan || {};
  if (st.count === undefined) Object.assign(st, { count: saved.count || 0, size: saved.size || null, lastKey: saved.lastKey || null, udp: !!saved.udp });
  const t0 = Date.now();
  let res;
  try {
    res = await withMachine({ ip: device.ipAddress, port: device.port || ZP.PORT, key, udp: st.udp, timeout: WAIT }, async (c) => {
      st.udp = c.udp;
      const sn = (await c.serialNumber()).toUpperCase();
      if (serial && sn && sn !== serial) {
        throw Object.assign(new Error(`Another machine (serial ${sn}) now has the address ${device.ipAddress}, not ${device.name}. Daffodils ERP is looking for ${device.name} on the network.`), { code: 'other' });
      }
      const sizes = await c.sizes();
      const info = { users: sizes.users, fingers: sizes.fingers, punches: sizes.records, ...(sizes.faces !== undefined && { faces: sizes.faces }), ip: device.ipAddress };
      if (!st.detailsAt || Date.now() - st.detailsAt > 60 * 60e3) {
        st.details = { model: await c.option('~DeviceName') || undefined, firmware: await c.firmware() || undefined, fpVersion: await c.option('~ZKFPVersion') || undefined };
        st.detailsAt = Date.now();
      }
      // The clock: checked every 10 minutes, set when a minute or more off.
      if (!st.clockAt || Date.now() - st.clockAt > 10 * 60e3) {
        st.clockAt = Date.now();
        const mt = ZP.momentOf(await c.getTime(), tz);
        st.clockOffsetSec = mt ? Math.round((Date.now() - mt.getTime()) / 1000) : null; // more than 0: the machine is slow
        if (autoClock && st.clockOffsetSec !== null && Math.abs(st.clockOffsetSec) >= 60 && (!st.clockFixedAt || Date.now() - st.clockFixedAt > 60 * 60e3)) {
          await c.setTime(ZP.clockAt(new Date(), tz));
          st.clockFixed = { at: Date.now(), bySec: st.clockOffsetSec };
          st.clockFixedAt = Date.now();
          st.clockOffsetSec = 0;
        }
      }
      let batch = null;
      if (full || askedSince || sizes.records !== st.count || (sizes.records > 0 && !st.lastKey)) {
        batch = await readNew(c, st, sizes, { full: full || !!askedSince });
      }
      let users = null;
      if (wantUsers || sizes.users !== st.usersCount || !st.usersAt || Date.now() - st.usersAt > 30 * 60e3) {
        users = await c.users(sizes.users).catch(() => null);
        st.usersAt = Date.now();
        if (users) st.usersCount = sizes.users;
      }
      return { sizes, info, batch, users };
    });
  } catch (e) {
    st.fails += 1;
    st.error = reasonOf(e, device);
    st.errorCode = e.code || 'error';
    st.errorAt = Date.now();
    st.nextAt = Date.now() + Math.min(5 * 60e3, EVERY * (2 ** Math.min(st.fails, 4)));
    if (serial) registry.log(serial, { method: 'LAN', path: `read ${device.ipAddress}`, reply: String(e.message).slice(0, 160), note: st.error });
    // Not there (or someone else there) twice: look for it on the network.
    if (serial && lanSearch && e.code !== 'key' && e.code !== 'address' && st.fails >= 2) {
      const hit = await rediscover(device, serial, key).catch(() => null);
      // Read it at once at its new address (this same turn: it is still busy).
      if (hit) return pullOnce({ ...device, ipAddress: hit.ip, port: hit.port }, st, { since: askedSince, until, full, users: wantUsers });
    }
    return { ok: false, error: st.error, code: st.errorCode };
  }

  // The connection is closed: now the database work.
  st.readMs = Date.now() - t0;
  let marked = null;
  if (res.batch) {
    const monthAgo = Date.now() - 30 * 864e5;
    const since = askedSince || new Date(serial && registry.oldAllowed(serial) ? monthAgo : Math.max(dayStart(device.createdAt || new Date()).getTime(), monthAgo));
    const punches = res.batch.records.map((x) => ({ pin: x.pin, stamp: x.stamp, method: METHOD[x.verify] || 'fingerprint' }));
    if (punches.length) {
      marked = await I.takePunches({ schoolId, deviceId: device.id, punches, tz, since, ...(until && { until }) });
      st.lastBatch = { at: Date.now(), read: punches.length, marked: marked.marked, again: marked.again, notLinked: marked.notLinked, failed: marked.failed, summary: I.summaryText(marked, { again: 'they are read again in a minute' }) };
      if (serial) registry.log(serial, { method: 'LAN', path: `read ${device.ipAddress}`, table: 'ATTLOG', lines: punches.length, sample: `${punches[punches.length - 1].pin} ${punches[punches.length - 1].stamp}`, reply: 'OK', note: st.lastBatch.summary });
    }
    // Where reading got to moves on only when every punch was saved: some
    // not saved now are read again next time (those saved are not counted twice).
    if (!marked?.failed) Object.assign(st, { count: res.batch.total, size: res.batch.size, lastKey: res.batch.lastKey });
  }
  if (res.users) {
    const lines = userLines(res.users);
    const hash = lines.join('\n');
    if (lines.length && (hash !== st.usersHash || wantUsers)) {
      await M.ingestRecords(schoolId, device.id, lines, {}).catch(() => {});
      st.usersHash = hash;
    }
  }
  const info = { ...res.info, ...(st.details || {}) };
  Object.keys(info).forEach((k) => info[k] === undefined && delete info[k]);
  if (serial) {
    const prev = registry.statusOf(serial) || {};
    registry.patch(serial, {
      lastSeen: Date.now(), ip: device.ipAddress, via: prev.pushver ? 'both' : 'lan', info: { ...(prev.info || {}), ...info },
      ...(st.clockOffsetSec !== null && st.clockOffsetSec !== undefined && { clockOffsetSec: st.clockOffsetSec, clockAt: Date.now() }),
      ...(marked && { lastUpload: Date.now(), punches: (prev.punches || 0) + marked.marked, ...(marked.newest && { lastPunchAt: new Date(marked.newest).getTime() }) }),
    });
  }
  // On the machine's row: its details and where reading got to (at most once a minute).
  if (!st.savedAt || Date.now() - st.savedAt > 60e3 || res.batch) {
    st.savedAt = Date.now();
    const row = await prisma.biometricDevice.findUnique({ where: { id: device.id }, select: { infoJson: true } }).catch(() => null);
    const before = M.deviceInfo(row || {});
    await prisma.biometricDevice.update({
      where: { id: device.id },
      data: {
        lastSyncAt: new Date(), infoAt: new Date(),
        infoJson: JSON.stringify({ ...before, ...info, lan: { count: st.count, size: st.size, lastKey: st.lastKey, udp: st.udp } }),
      },
    }).catch(() => {});
  }
  st.fails = 0;
  st.error = null;
  st.errorCode = null;
  st.searchGap = 0;
  st.okAt = Date.now();
  st.nextAt = Date.now() + Math.max(EVERY, st.readMs * 4);
  return { ok: true, read: res.batch ? res.batch.records.length : 0, result: marked, info };
}

/* The addresses next to the machine's own (its /24): a machine the router
   gave a new address stays on the same network. */
function around(ip) {
  const base = String(ip).split('.').slice(0, 3).join('.');
  return Array.from({ length: 254 }, (_, i) => `${base}.${i + 1}`);
}

/* The machine is not at its address: find it by its serial number. A
   machine that is simply switched off is looked for less and less often
   (5, 10, 20… minutes, at most hourly), so the network is not kept busy. */
async function rediscover(device, serial, key) {
  const st = stateOf(device.id);
  const gap = st.searchGap || 5 * 60e3;
  if (st.searchedAt && Date.now() - st.searchedAt < gap) return null;
  st.searchedAt = Date.now();
  st.searchGap = Math.min(gap * 2, 60 * 60e3);
  st.searching = true;
  console.log(`[machines] ${device.name} does not answer at ${device.ipAddress}: looking for serial ${serial} on the network`);
  try {
    const found = await scanNetwork({ key, port: device.port || ZP.PORT, hosts: around(device.ipAddress) });
    const hit = found.find((f) => f.serial && f.serial.toUpperCase() === serial);
    if (!hit || (hit.ip === device.ipAddress && hit.port === (device.port || ZP.PORT))) return null;
    await prisma.biometricDevice.update({ where: { id: device.id }, data: { ipAddress: hit.ip, port: hit.port } });
    st.moved = { from: device.ipAddress, to: hit.ip, at: Date.now() };
    st.udp = !!hit.udp;
    st.fails = 0;
    st.nextAt = 0;
    registry.log(serial, { method: 'LAN', path: 'search', reply: `found at ${hit.ip}`, note: `${device.name} moved from ${device.ipAddress} to ${hit.ip}: found by itself and kept.` });
    listedAt = 0;
    return hit;
  } finally {
    st.searching = false;
  }
}

/* Every machine on this computer's networks (a few seconds); kept a minute. */
async function scanNetwork({ key = 0, port = ZP.PORT, fresh = false, hosts = null } = {}) {
  if (!fresh && !hosts && lastScan && Date.now() - lastScan.at < 60e3) return lastScan.found;
  if (scanning && !hosts) return scanning;
  const run = scanner({ key, port, ...(hosts && { hosts }) }).then((found) => {
    if (!hosts) lastScan = { at: Date.now(), found };
    return found;
  });
  if (!hosts) scanning = run.finally(() => { scanning = null; });
  return run;
}
const lastScanned = () => lastScan;

/* Who is at an address the office typed. */
async function identifyAt({ ip, port = ZP.PORT, key = 0 }) {
  return withMachine({ ip, port, key, timeout: WAIT }, async (c) => ({ ip, port: Number(port) || ZP.PORT, ...(await c.identify()), udp: c.udp }));
}

/* Restart, or set the clock, now (a machine read over the network). */
async function act(device, what) {
  const key = await keyOf(device.schoolId, device.id);
  const tz = await schoolTz(device.schoolId);
  const st = stateOf(device.id);
  return withMachine({ ip: device.ipAddress, port: device.port || ZP.PORT, key, udp: st.udp, timeout: WAIT }, async (c) => {
    if (what === 'clock') {
      await c.setTime(ZP.clockAt(new Date(), tz));
      Object.assign(st, { clockOffsetSec: 0, clockAt: Date.now(), clockFixed: { at: Date.now(), bySec: st.clockOffsetSec || 0 } });
      return true;
    }
    if (what === 'reboot') { await c.restart(); st.nextAt = Date.now() + 60e3; return true; }
    if (what === 'info') { st.detailsAt = 0; st.nextAt = 0; return true; }
    return false;
  });
}

/* What the machine's card shows. */
function statusOf(device) {
  if (!isDesktop() || !lanAddress(device)) return null;
  const st = state.get(device.id) || {};
  return {
    ip: device.ipAddress, port: device.port || ZP.PORT, udp: !!st.udp,
    working: !!st.okAt && !st.error, okAt: st.okAt ? new Date(st.okAt) : null, triedAt: st.triedAt ? new Date(st.triedAt) : null,
    error: st.error || null, errorAt: st.errorAt ? new Date(st.errorAt) : null, searching: !!st.searching,
    moved: st.moved ? { ...st.moved, at: new Date(st.moved.at) } : null,
    clockFixed: st.clockFixed ? { at: new Date(st.clockFixed.at), bySec: st.clockFixed.bySec } : null,
    lastBatch: st.lastBatch ? { ...st.lastBatch, at: new Date(st.lastBatch.at) } : null,
    nextAt: st.nextAt ? new Date(st.nextAt) : null,
  };
}

async function refreshList() {
  devices = (await prisma.biometricDevice.findMany({ where: { isActive: true, ipAddress: { not: null } } }).catch(() => devices)).filter(lanAddress);
  listedAt = Date.now();
  const ids = new Set(devices.map((d) => d.id));
  for (const id of state.keys()) if (!ids.has(id) && !state.get(id).busy) state.delete(id);
}

async function tick() {
  if (Date.now() - listedAt > LIST_EVERY) await refreshList();
  let running = [...state.values()].filter((s) => s.busy).length;
  for (const d of devices) {
    if (running >= MAX_AT_ONCE) break;
    const st = stateOf(d.id);
    if (st.busy || Date.now() < st.nextAt) continue;
    running++;
    pull(d).catch((e) => console.error('[machines] read', d.id, e.message));
  }
}

function start() {
  if (timer || !isDesktop()) return;
  timer = setInterval(() => { tick().catch((e) => console.error('[machines]', e.message)); }, 5000);
  timer.unref?.();
  setTimeout(() => tick().catch(() => {}), 1500).unref?.();
}
function stop() { if (timer) clearInterval(timer); timer = null; }

/* Read now (a machine just added, the office asked, or "fetch again"). */
async function pullNow(deviceId, opts = {}) {
  const d = await prisma.biometricDevice.findUnique({ where: { id: deviceId } });
  if (!d || !lanAddress(d)) return { ok: false, error: 'This machine has no network address.' };
  listedAt = 0;
  return pull(d, opts);
}

module.exports = {
  start, stop, tick, pull, pullNow, statusOf, scanNetwork, lastScanned, identifyAt, act, setKey, keyOf, lanAddress, isDesktop,
  _test: { state, setWait: (ms) => { WAIT = ms; }, setScanner: (fn) => { scanner = fn || zkScan.scan; lastScan = null; }, reset: () => { state.clear(); devices = []; listedAt = 0; lastScan = null; } },
};
