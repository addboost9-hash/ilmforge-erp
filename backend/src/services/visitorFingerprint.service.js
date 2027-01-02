/**
 * IlmForge — visitors' fingerprints at the Visitor Desk.
 *
 * A browser cannot reach a USB fingerprint reader, so the desk asks an
 * IlmForge Biometric Connector (version 1.1.0 or later) to read the finger:
 *
 *   1. The desk, with the visitor's agreement, asks a connector of the school
 *      (POST /visitor-desk/fingerprint): a FingerprintRequest, "waiting".
 *   2. The connector collects it (GET /machine/connector/v1/jobs: it keeps one
 *      request open and is answered as soon as there is work), "taken".
 *   3. The visitor presses a finger. The connector matches it on the computer
 *      against the visitors' fingerprints it downloaded: found → the visitor
 *      (their details fill the desk's form); not found → two more presses of
 *      the same finger, joined into a new fingerprint. It says how far it got
 *      and ends the request (POST /machine/connector/v1/jobs/:id), "done".
 *   4. The desk saves the visit with the request's token: a new fingerprint
 *      is kept for the visitor (VisitorFingerprint, one per visitor), "used".
 *
 * The desk can cancel; a request nobody collects in 45 s, or that runs
 * longer than 3 minutes, ends by itself. One request runs per connector: the
 * same desk asking again replaces its own, another desk is asked to wait. A
 * new fingerprint never replaces one a visitor already has (keep()).
 *
 * A visitor's fingerprint never marks attendance: the connector downloads it
 * (only when it asks for visitors) under the user number "V<visitorId>",
 * which no student or staff member has on a connector (enrol() never uses
 * such a number for them), and a template id above VISITOR_ID_BASE, which no
 * BiometricTemplate reaches.
 */
const crypto = require('crypto');
const { EventEmitter } = require('events');
const prisma = require('../config/prisma');
const T = require('../utils/templateCrypto');

const KIND = 'connector';
const FORMAT = 'reader';
const FINGER = 6; // right index, for the connector's list
const VISITOR_ID_BASE = 1_000_000_000;
const PIN_PREFIX = 'V';
const MIN_VERSION = '1.1.0';
const TAKE_MS = 45e3; // a connector collects a request within this
const RUN_MS = 3 * 60e3; // and finishes it within this
const KEEP_MS = 30 * 60e3; // a fingerprint read waits this long for the visit to be saved
const ONLINE_MS = 3 * 60e3;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const SIMULATED_MARK = 'ILMFORGE-SIMULATED-FINGERPRINT-TESTING-ONLY';
const allowSimulated = () => process.env.BIOMETRIC_ALLOW_SIMULATED === '1';

const text = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const fail = (error, status = 400, extra = {}) => ({ error, status, ...extra });
const infoOf = (d) => { try { return JSON.parse(d?.infoJson || '{}') || {}; } catch { return {}; } };
const pinOf = (visitorId) => `${PIN_PREFIX}${visitorId}`;
/** A visitor's user number on a connector: "V" and the visitor's id. */
const isVisitorPin = (pin) => /^V\d+$/.test(String(pin ?? '').trim());
const ACTIVE = ['waiting', 'taken'];

/** "1.1.0" ≥ "1.0.9"? Missing parts count as 0; anything unreadable is old. */
function versionAtLeast(version, min = MIN_VERSION) {
  const parse = (v) => (/^\d+(\.\d+){0,3}/.exec(String(v || ''))?.[0] || '').split('.').filter(Boolean).map(Number);
  const a = parse(version);
  const b = parse(min);
  if (!a.length) return false;
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d) return d > 0;
  }
  return true;
}

/* Connectors waiting for work, woken when a desk asks one (this server;
   another server instance finds the request at its next look). */
const bell = new EventEmitter();
bell.setMaxListeners(0);
const ring = (deviceId) => bell.emit(`d${deviceId}`);

function audit({ schoolId, user, action, resourceId, details }) {
  return prisma.auditLog.create({
    data: { schoolId, userId: user?.id || null, action, resource: 'visitor', resourceId: resourceId || null, details: details ? JSON.stringify(details).slice(0, 2000) : null },
  }).catch(() => null);
}

/* ══ The desk ══ */

/** The school's connectors, for the desk to choose the one next to the visitor. */
async function readers(schoolId) {
  const rows = await prisma.biometricDevice.findMany({ where: { schoolId, kind: KIND, isActive: true }, orderBy: { id: 'asc' } });
  return rows.map((d) => {
    const i = infoOf(d);
    return {
      id: d.id,
      name: d.name,
      computer: i.computer || '',
      version: i.appVersion || '',
      supports: versionAtLeast(i.appVersion),
      online: !!(d.lastSyncAt && Date.now() - new Date(d.lastSyncAt).getTime() < ONLINE_MS),
      readerConnected: i.reader?.connected === true,
      simulated: i.reader?.simulated === true,
      lastSeen: d.lastSyncAt || null,
    };
  });
}

/** Ask a connector to read a visitor's finger: { data: { token, device } } or { error }. */
async function request({ schoolId, user, body = {} }) {
  if (body.agreed !== true) return fail('Ask the visitor first: tick that they agree to give their fingerprint.', 400, { code: 'consent' });
  const id = parseInt(body.deviceId, 10) || 0;
  const d = id ? await prisma.biometricDevice.findFirst({ where: { id, schoolId, kind: KIND } }) : null;
  if (!d) return fail('Choose the fingerprint connector the visitor will press on.', 404);
  const [r] = (await readers(schoolId)).filter((x) => x.id === d.id);
  if (!r) return fail(`${d.name} is switched off in Daffodils ERP: switch it on in Attendance Tracker → Fingerprint Machines → Machines.`, 409);
  if (!r.supports) {
    return fail(`${d.name} runs connector version ${r.version || 'unknown'}: install version ${MIN_VERSION} or later on ${r.computer || 'that computer'} to read visitors' fingerprints.`, 409, { code: 'version' });
  }
  if (!r.online) return fail(`${d.name} is offline: open the Daffodils Biometric Connector on ${r.computer || 'its computer'} and check its internet.`, 409, { code: 'offline' });
  const now = new Date();
  // One request at a time per connector. The same desk asking again (the
  // visitor pressed too soon, or another visitor came) replaces its own; a
  // request another person's desk started is not cancelled under them while
  // it is still running (a finished or expired one is no obstacle).
  const mine = (row) => (row.createdBy || null) === (user?.id || null);
  const active = await prisma.fingerprintRequest.findMany({ where: { schoolId, deviceId: d.id, status: { in: ACTIVE } }, orderBy: { id: 'desc' } });
  for (const row of active) {
    if (mine(row)) continue;
    const still = await expire(row);
    if (ACTIVE.includes(still?.status)) {
      const secs = Math.max(1, Math.round((now.getTime() - new Date(row.createdAt).getTime()) / 1000));
      return fail(`${d.name} is reading another visitor's finger now (started ${secs} second${secs === 1 ? '' : 's'} ago). Wait a moment, or cancel it on that desk.`, 409, { code: 'busy' });
    }
  }
  if (active.some(mine)) {
    await prisma.fingerprintRequest.updateMany({
      where: { id: { in: active.filter(mine).map((x) => x.id) }, status: { in: ACTIVE } },
      data: { status: 'cancelled', message: 'Stopped: a newer fingerprint request was made on this connector.', endedAt: now, data: null },
    });
  }
  await prisma.fingerprintRequest.deleteMany({ where: { schoolId, createdAt: { lt: new Date(now.getTime() - 864e5) } } }).catch(() => null);
  const token = crypto.randomBytes(18).toString('base64url');
  await prisma.fingerprintRequest.create({
    data: { schoolId, deviceId: d.id, token, status: 'waiting', step: 0, of: 3, message: `Waiting for ${d.name}…`, createdBy: user?.id || null },
  });
  ring(d.id);
  await audit({ schoolId, user, action: 'VISITOR_FINGERPRINT_REQUESTED', resourceId: d.id, details: { deviceId: d.id, agreed: true } });
  return { data: { token, device: { id: d.id, name: d.name, computer: r.computer } } };
}

/* A request that waited or ran too long ends now (looked at lazily). */
async function expire(row) {
  const now = Date.now();
  let message = null;
  if (row.status === 'waiting' && now - new Date(row.createdAt).getTime() > TAKE_MS) {
    message = 'The connector did not answer. Check that the Daffodils Biometric Connector is open on that computer and online, then try again.';
  } else if (row.status === 'taken' && now - new Date(row.takenAt || row.createdAt).getTime() > RUN_MS) {
    message = 'Reading the finger took too long: try again.';
  }
  if (!message) return row;
  const { count } = await prisma.fingerprintRequest.updateMany({ where: { id: row.id, status: row.status }, data: { status: 'failed', message, endedAt: new Date(now), data: null } });
  return count ? { ...row, status: 'failed', message, data: null } : prisma.fingerprintRequest.findUnique({ where: { id: row.id } });
}

/** How far a request got: { data: { status, step, of, message, visitorId, fingerprint } } or { error }. */
async function status({ schoolId, token }) {
  let row = await prisma.fingerprintRequest.findFirst({ where: { schoolId, token: String(token || '') } });
  if (!row) return fail('This fingerprint request was not found: read the finger again.', 404);
  row = await expire(row);
  return {
    data: {
      status: row.status,
      step: row.step,
      of: row.of,
      message: row.message || '',
      visitorId: row.status === 'done' ? row.visitorId || null : null,
      fingerprint: row.status === 'done' && !row.visitorId && !!row.data,
    },
  };
}

/** The desk cancels (Clear, or the visitor changed their mind). */
async function cancel({ schoolId, token }) {
  const { count } = await prisma.fingerprintRequest.updateMany({
    where: { schoolId, token: String(token || ''), status: { in: [...ACTIVE, 'done'] } },
    data: { status: 'cancelled', message: 'Cancelled at the desk.', endedAt: new Date(), data: null },
  });
  return { data: { cancelled: count > 0 } };
}

/**
 * What a request read, for saving the visit: { visitorId } (found), { data }
 * (a new fingerprint), or { error }. Does not use it up: see keep().
 */
async function peek(schoolId, token) {
  const row = await prisma.fingerprintRequest.findFirst({ where: { schoolId, token: String(token || '') } });
  if (!row || row.status !== 'done' || (!row.visitorId && !row.data)) return { error: 'The fingerprint was not read, or was already saved: read it again, or check in without it.' };
  if (Date.now() - new Date(row.endedAt || row.createdAt).getTime() > KEEP_MS) return { error: 'The fingerprint was read more than 30 minutes ago: read it again.' };
  return { row, visitorId: row.visitorId || null };
}

/**
 * What the desk is told when a new fingerprint is for a visitor (found by
 * their CNIC or mobile) who already has one kept: the finger did not match
 * it, so it may be someone else using their number.
 */
const alreadyKept = (name) => `${name || 'This visitor'} already has a fingerprint kept, and this finger did not match it. If this is someone else, clear the mobile number and CNIC. If it is the same person, check them in without the fingerprint (clear it), or ask an admin to remove the old one first (Visitors by day → open the visit → Remove fingerprint).`;

/* An error for the desk's fingerprint box (errors.fingerprint), thrown inside the visit's transaction. */
const fingerError = (message) => Object.assign(new Error(message), { status: 409, expose: true, field: 'fingerprint' });

/**
 * Inside the visit's transaction: keep a new fingerprint for the visitor (one
 * per visitor) and use the request up. One already kept is never replaced
 * here: the new finger did not match it (else the connector had said
 * "found"), so it may be another person's; the admin removes the old one
 * first if it really is the same visitor.
 * Returns 'new' | 'found'.
 */
async function keep(tx, { schoolId, row, visitorId, userId, visitorName = '' }) {
  // Used once, even when Check in is pressed twice: the second visit is not saved.
  const { count } = await tx.fingerprintRequest.updateMany({ where: { id: row.id, status: 'done' }, data: { status: 'used', data: null, visitorId } });
  if (!count) throw fingerError('This fingerprint was just saved with another visit: read the finger again, or check in without it.');
  if (!row.data) return 'found';
  const had = await tx.visitorFingerprint.findFirst({ where: { schoolId, visitorId }, select: { id: true } });
  if (had) throw fingerError(alreadyKept(visitorName));
  try {
    await tx.visitorFingerprint.create({ data: { schoolId, visitorId, format: FORMAT, data: row.data, size: row.size, deviceId: row.deviceId, createdBy: userId || null } });
  } catch (err) {
    // Kept for them from another desk at this very moment (one per visitor).
    if (err?.code === 'P2002') throw fingerError(alreadyKept(visitorName));
    throw err;
  }
  return 'new';
}

/** Does this visitor have a fingerprint kept? */
async function has(schoolId, visitorId) {
  if (!visitorId) return false;
  return (await prisma.visitorFingerprint.count({ where: { schoolId, visitorId } })) > 0;
}

/** The admin takes a visitor's fingerprint away (connectors forget it at their next sync). */
async function remove({ schoolId, user, visitorId }) {
  const id = parseInt(visitorId, 10) || 0;
  const { count } = await prisma.visitorFingerprint.deleteMany({ where: { schoolId, visitorId: id } });
  if (count) await audit({ schoolId, user, action: 'VISITOR_FINGERPRINT_REMOVED', resourceId: id });
  return { data: { removed: count } };
}

/* ══ The connector, with its key ══ */

const jobView = (row) => ({ id: row.token, kind: 'visitor-finger', of: row.of, at: row.createdAt });

/* The newest request waiting for this connector, now "taken" by it. */
async function take(device) {
  const row = await prisma.fingerprintRequest.findFirst({
    where: { schoolId: device.schoolId, deviceId: device.id, status: 'waiting', createdAt: { gte: new Date(Date.now() - TAKE_MS) } },
    orderBy: { id: 'desc' },
  });
  if (!row) return null;
  const { count } = await prisma.fingerprintRequest.updateMany({
    where: { id: row.id, status: 'waiting' },
    data: { status: 'taken', takenAt: new Date(), message: 'Ask the visitor to press a finger on the reader.' },
  });
  return count ? jobView(row) : null;
}

/**
 * A request this connector took but never received (it went away before
 * the answer reached it): back to waiting, so its next ask collects it.
 * Only while nothing was read for it yet (step 0).
 */
async function release(device, token) {
  const { count } = await prisma.fingerprintRequest.updateMany({
    where: { schoolId: device.schoolId, deviceId: device.id, token: String(token || ''), status: 'taken', step: 0 },
    data: { status: 'waiting', takenAt: null, message: `Waiting for ${device.name || 'the connector'}…` },
  });
  return count > 0;
}

/**
 * Work for this connector: answered at once when there is some, else held
 * open up to waitMs (woken when a desk asks it; looked for again every few
 * seconds, for a request made on another server instance). null: none.
 * A look still running when the wait ends (or the connector goes away) is
 * waited for, never left behind: it may already have marked a request
 * "taken", which would then be lost. Taken after the connector went away,
 * the request goes back to waiting (release).
 */
async function nextJob(device, { waitMs = 25e3, signal } = {}) {
  const first = await take(device);
  if (first || waitMs <= 0) return first;
  return new Promise((resolve) => {
    let done = false;
    let looking = null; // the take() now running
    const end = (job) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearInterval(poll);
      bell.off(`d${device.id}`, onRing);
      signal?.removeEventListener?.('abort', onAbort);
      resolve(job);
    };
    const deliver = async (job) => {
      if (!job) return;
      if (done || signal?.aborted) { await release(device, job.id).catch(() => null); return; }
      end(job);
    };
    const look = () => {
      if (done) return Promise.resolve();
      if (!looking) {
        looking = take(device).then(deliver, () => { /* looked again soon */ }).finally(() => { looking = null; });
      }
      return looking;
    };
    const onRing = () => { look(); };
    const onAbort = () => { (looking || Promise.resolve()).finally(() => end(null)); };
    const timer = setTimeout(() => { look().finally(() => end(null)); }, waitMs);
    const poll = setInterval(look, 5e3);
    bell.on(`d${device.id}`, onRing);
    signal?.addEventListener?.('abort', onAbort);
    if (signal?.aborted) onAbort();
  });
}

/** The fingerprint data a connector sent, checked: { tmpl } or { error }. */
function checkTemplate(body) {
  if ((body.format || FORMAT) !== FORMAT) return { error: `Fingerprints of the format "${text(body.format, 20)}" are not kept for visitors.` };
  const tmpl = String(body.template || '').replace(/\s+/g, '');
  if (tmpl.length < 64 || tmpl.length > 16384 || !B64_RE.test(tmpl)) return { error: 'The fingerprint could not be read: press the finger again.' };
  if (!allowSimulated() && Buffer.from(tmpl, 'base64').subarray(0, SIMULATED_MARK.length).toString('latin1') === SIMULATED_MARK) {
    return { error: "This fingerprint comes from the connector's simulated reader (for testing only), so Daffodils ERP does not keep it. Plug in the fingerprint reader and try again.", code: 'simulated' };
  }
  return { tmpl };
}

/**
 * The connector says how far a request got, or ends it:
 *   { state: 'progress', step, of, message }
 *   { state: 'found', visitorId }                 the finger is this visitor's
 *   { state: 'new', template, format }            a new fingerprint (three presses joined)
 *   { state: 'failed', message }                  why not (a staff member's finger, no reader…)
 * Answered with the request's status: anything but "taken" means stop.
 */
async function updateJob(device, token, body = {}) {
  let row = await prisma.fingerprintRequest.findFirst({ where: { schoolId: device.schoolId, deviceId: device.id, token: String(token || '') } });
  if (!row) return fail('This request was not found.', 404);
  row = await expire(row);
  if (!ACTIVE.includes(row.status)) return { data: { status: row.status, message: row.message || '' } };
  const now = new Date();
  const set = async (data) => {
    const { count } = await prisma.fingerprintRequest.updateMany({ where: { id: row.id, status: { in: ACTIVE } }, data });
    if (!count) {
      const again = await prisma.fingerprintRequest.findUnique({ where: { id: row.id } });
      return { data: { status: again?.status || 'cancelled', message: again?.message || '' } };
    }
    return { data: { status: data.status || 'taken', message: data.message ?? row.message ?? '' } };
  };
  const state = String(body.state || '');
  if (state === 'progress') {
    const of = Math.min(Math.max(parseInt(body.of, 10) || row.of || 3, 1), 10);
    const step = Math.min(Math.max(parseInt(body.step, 10) || 0, 0), of);
    return set({ status: 'taken', step, of, message: text(body.message, 200) || row.message });
  }
  if (state === 'failed') {
    return set({ status: 'failed', message: text(body.message, 300) || 'The finger could not be read: try again.', endedAt: now, data: null });
  }
  if (state === 'found') {
    const visitorId = parseInt(body.visitorId, 10) || 0;
    const [fp, visitor] = await Promise.all([
      visitorId ? prisma.visitorFingerprint.findFirst({ where: { schoolId: device.schoolId, visitorId }, select: { id: true } }) : null,
      visitorId ? prisma.visitor.findFirst({ where: { schoolId: device.schoolId, id: visitorId }, select: { id: true, name: true } }) : null,
    ]);
    if (!fp || !visitor) return set({ status: 'failed', message: "The finger matched a visitor whose fingerprint is no longer kept. Read it again (the connector updates in a minute).", endedAt: now, data: null });
    return set({ status: 'done', visitorId, step: row.of, message: `Came before: ${visitor.name}.`, endedAt: now, data: null });
  }
  if (state === 'new') {
    const t = checkTemplate(body);
    if (t.error) return set({ status: 'failed', message: t.error, endedAt: now, data: null });
    return set({
      status: 'done', visitorId: null, step: row.of, data: T.seal(t.tmpl), size: Buffer.from(t.tmpl, 'base64').length,
      message: 'Fingerprint read: it is kept with this visit when you check the visitor in.', endedAt: now,
    });
  }
  return fail('Unknown state.', 400);
}

/* ══ For the connector's fingerprint download ══ */

/** A short fingerprint of the visitors' fingerprints, part of the connector's signature. */
async function signaturePart(schoolId) {
  const rows = await prisma.visitorFingerprint.findMany({ where: { schoolId, format: FORMAT }, select: { id: true, updatedAt: true } }).catch(() => []);
  let ids = 0;
  let newest = 0;
  for (const r of rows) { ids += r.id; newest = Math.max(newest, new Date(r.updatedAt || 0).getTime() || 0); }
  return `v${rows.length}.${ids}.${newest}`;
}

/**
 * The visitors' fingerprints, as the connector's list has them: people of
 * kind "visitor" (pin V<id>) and templates (id VISITOR_ID_BASE + id). Data
 * only when changed after `since`.
 */
async function forConnector(schoolId, { since = null } = {}) {
  // The list without the data first; the data only of what changed since
  // the connector's last download (as the staff and students' fingerprints).
  const rows = await prisma.visitorFingerprint.findMany({ where: { schoolId, format: FORMAT }, select: { id: true, visitorId: true, updatedAt: true }, orderBy: { id: 'asc' } });
  if (!rows.length) return { people: [], templates: [], unreadable: 0 };
  const visitors = await prisma.visitor.findMany({ where: { schoolId, id: { in: rows.map((r) => r.visitorId) } }, select: { id: true, name: true } });
  const V = new Map(visitors.map((v) => [v.id, v]));
  const after = since ? new Date(since).getTime() : NaN;
  const changed = (r) => Number.isNaN(after) || new Date(r.updatedAt).getTime() > after;
  const wanted = rows.filter((r) => V.has(r.visitorId) && changed(r)).map((r) => r.id);
  const data = new Map();
  for (let i = 0; i < wanted.length; i += 500) {
    const part = await prisma.visitorFingerprint.findMany({ where: { schoolId, id: { in: wanted.slice(i, i + 500) } }, select: { id: true, data: true } });
    for (const d of part) data.set(d.id, d.data);
  }
  const people = [];
  const templates = [];
  let unreadable = 0;
  for (const r of rows) {
    const v = V.get(r.visitorId);
    if (!v) continue;
    const item = { id: VISITOR_ID_BASE + r.id, pin: pinOf(v.id), finger: FINGER, updatedAt: r.updatedAt };
    if (changed(r)) {
      if (!data.has(r.id)) continue; // removed while this was read
      // Cannot be unsealed: listed without data, so the connector keeps its copy.
      try { item.data = T.open(data.get(r.id)); } catch { unreadable++; }
    }
    people.push({ pin: pinOf(v.id), kind: 'visitor', id: v.id, name: v.name, code: '', className: '', sectionName: '' });
    templates.push(item);
  }
  return { people, templates, unreadable };
}

module.exports = {
  MIN_VERSION, VISITOR_ID_BASE, PIN_PREFIX, TAKE_MS, RUN_MS, KEEP_MS,
  versionAtLeast, isVisitorPin, readers, request, status, cancel, peek, keep, has, remove, alreadyKept,
  nextJob, release, updateJob, signaturePart, forConnector,
};
