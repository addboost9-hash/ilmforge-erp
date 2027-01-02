/**
 * IlmForge — the IlmForge Biometric Connector: a Windows program on a school
 * computer with a USB fingerprint reader plugged in, for schools that use
 * IlmForge online. A browser cannot reach a USB reader, and the online server
 * is not next to it; IlmForge Desktop has its own reader (usbReader.service).
 *
 * The connector is one of the school's machines (BiometricDevice, kind
 * "connector"). The school's administrator signs in from the connector, or
 * types a pairing code made on the website, and pairs it: it gets a key of
 * its own, shown once; only the key's SHA-256 is
 * kept, and removing the machine in IlmForge ends the key at once. With the
 * key the connector may only say it is alive, download the school's reader
 * fingerprints (to find whose finger was pressed, also with no internet) and
 * send scans. Enrolling and removing fingerprints needs the administrator's
 * own sign-in (routes/biometricConnector.routes.js).
 *
 * Nothing new is decided here: a scan is marked by markPass, exactly as a
 * punch on a wall machine is (present / late, check-in / check-out, the gap,
 * staff shifts), at the time of the scan. Each scan carries the connector's
 * own id (eventId), so a scan sent again after the internet came back is
 * received once (BiometricPunch @@unique([schoolId, eventId])).
 *
 * Fingerprints are BiometricTemplate rows of format "reader", slot 100 +
 * finger: the same as IlmForge Desktop's USB reader (the same ZKTeco
 * algorithm), never sent to a wall machine, sealed when the server has
 * BIOMETRIC_TEMPLATE_KEY (utils/templateCrypto). No normal IlmForge page or
 * API returns them: only a paired connector, with its key.
 */
const crypto = require('crypto');
const prisma = require('../config/prisma');
const M = require('./biometricMachines.service');
const { markPass, devicePin, deviceSettings, personView, STUDENT_SELECT, STAFF_SELECT } = require('./attendanceDevice.service');
const { cleanPin } = require('./punchFormats');
const { readSettings } = require('../utils/schoolSettings');
const T = require('../utils/templateCrypto');
const VF = require('./visitorFingerprint.service');

const KIND = 'connector';
// Fingerprint formats a connector may keep: "reader" is ZKTeco's ZKFinger
// 10.0 template (libzkfp.dll: Live20R, SLK20R, ZK9500). A reader of
// another make has another algorithm and needs its own format here.
const FORMATS = ['reader'];
const SLOT = 100; // + finger 0-9, as usbReader.service
const FINGER = ['left little', 'left ring', 'left middle', 'left index', 'left thumb', 'right thumb', 'right index', 'right middle', 'right ring', 'right little'];
const KEY_PREFIX = 'ifc_';
const MAX_EVENTS = 200;
const ID_RE = /^[A-Za-z0-9-]{8,64}$/;
const B64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const DAY = 864e5;
const RELATIONS = ['father', 'mother', 'guardian'];
// The connector's simulated reader (testing only) starts every template with this.
const SIMULATED_MARK = 'ILMFORGE-SIMULATED-FINGERPRINT-TESTING-ONLY';
const allowSimulated = () => process.env.BIOMETRIC_ALLOW_SIMULATED === '1';
// A connector computer's clock this far off (by its last hello, or by the
// offset the connector knew when it took the scan) is corrected for.
const CLOCK_FIX_MIN_SEC = 120;
const CLOCK_FIX_MAX_SEC = 2 * 86400;
/* The correction for a clock offset (server minus computer, seconds), in ms:
   0 when it is small, unknown, or days off (a date set wrong later). */
const clockFix = (off) => (Number.isFinite(off) && Math.abs(off) >= CLOCK_FIX_MIN_SEC && Math.abs(off) <= CLOCK_FIX_MAX_SEC ? off * 1000 : 0);

const text = (v, n) => String(v ?? '').trim().replace(/\s+/g, ' ').slice(0, n);
const fail = (error, status = 400, extra = {}) => ({ error, status, ...extra });
const hashKey = (key) => crypto.createHash('sha256').update(String(key)).digest('hex');
const newKey = () => KEY_PREFIX + crypto.randomBytes(32).toString('base64url');

/* What the connector shows of a person: never more than the scan needs. */
const brief = (v) => (v ? { kind: v.kind, id: v.id, name: v.name, code: v.rollNo || '', className: v.className || '', sectionName: v.sectionName || '' } : null);

function audit({ schoolId, user, action, kind, personId, resourceId, details, ip, ua }) {
  return prisma.auditLog.create({
    data: {
      schoolId, userId: user?.id || null, action, resource: kind ? `biometric_${kind}` : 'biometric_connector', resourceId: personId || resourceId || null,
      details: JSON.stringify({ ...details, by: user?.email || null }).slice(0, 2000), ipAddress: ip ? String(ip).slice(0, 64) : null, userAgent: ua ? String(ua).slice(0, 200) : null,
    },
  }).catch(() => null);
}

const infoOf = (d) => { try { return JSON.parse(d?.infoJson || '{}') || {}; } catch { return {}; } };

/* ══ Pairing (the administrator, signed in from the connector or with a code) ══ */

/** The school, its branches and how fingerprints are kept: the connector's set-up wizard. */
async function setup(schoolId) {
  const [school, campuses, rules] = await Promise.all([
    prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, slug: true } }),
    prisma.campus.findMany({ where: { schoolId }, select: { id: true, name: true, isMain: true }, orderBy: { id: 'asc' } }).catch(() => []),
    rulesOf(schoolId),
  ]);
  return { school, campuses, formats: FORMATS, encryption: T.status(), rules };
}

/**
 * Pair a connector (or pair the same computer again: replaceId, the old key
 * stops). Returns the key once; it is never shown again.
 */
async function pair({ schoolId, user, body, ip, ua, via = 'sign-in' }) {
  const name = text(body?.name, 60) || 'Fingerprint connector';
  const computer = text(body?.computer, 60);
  const appVersion = text(body?.appVersion, 20);
  let campusId = parseInt(body?.campusId, 10) || null;
  if (campusId) {
    const c = await prisma.campus.findFirst({ where: { id: campusId, schoolId }, select: { id: true } }).catch(() => null);
    if (!c) return fail('That branch is not in this school.', 404);
  }
  const key = newKey();
  const info = { computer, appVersion, pairedAt: new Date(), pairedBy: user?.id || null, pairedVia: via };
  const replaceId = parseInt(body?.replaceId, 10) || null;
  let device = replaceId ? await prisma.biometricDevice.findFirst({ where: { id: replaceId, schoolId, kind: KIND } }) : null;
  if (replaceId && !device) return fail('The connector to replace was not found: pair it as a new one.', 404);
  if (device) {
    device = await prisma.biometricDevice.update({
      where: { id: device.id },
      data: { keyHash: hashKey(key), name, campusId, isActive: true, infoJson: JSON.stringify({ ...infoOf(device), ...info }), infoAt: new Date() },
    });
  } else {
    device = await prisma.biometricDevice.create({
      data: { schoolId, kind: KIND, name, deviceType: 'thumb', isActive: true, keyHash: hashKey(key), campusId, infoJson: JSON.stringify(info), infoAt: new Date() },
    });
  }
  await audit({ schoolId, user, action: replaceId ? 'BIOMETRIC_CONNECTOR_REPAIRED' : 'BIOMETRIC_CONNECTOR_PAIRED', resourceId: device.id, details: { deviceId: device.id, name, computer, campusId, via }, ip, ua });
  const school = await prisma.school.findUnique({ where: { id: schoolId }, select: { id: true, name: true, slug: true } });
  return { data: { key, device: { id: device.id, name: device.name, campusId: device.campusId || null }, school } };
}

/* ══ Pairing with a code: no password typed on the connector ══
 *
 * The administrator, already signed in on the IlmForge website, asks for a
 * code (Attendance Tracker → Fingerprint Machines → Add a machine or reader →
 * Small USB fingerprint reader → Get a pairing code) and types it into the
 * connector's set-up. The code stands in for the sign-in, for pairing only:
 * 8 letters and digits (none that look alike), one use, 15 minutes. Only its
 * SHA-256 is kept, as an OtpToken of type "connector_pair" belonging to the
 * administrator who asked; asking again ends their earlier code. A code
 * works only while that administrator and the school are active.
 */
const PAIR_CODE_TYPE = 'connector_pair';
const PAIR_CODE_MINUTES = 15;
const PAIR_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, no 1/I
const PAIR_ROLES = ['super_admin', 'admin', 'principal']; // as routes/biometricConnector.routes.js
const PAIR_PAGE = 'Attendance Tracker → Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader → Get a pairing code';

const pairCodeHash = (code) => hashKey(`connector-pair:${code}`);
/** As typed: any case, with or without the dash and spaces. */
const tidyPairCode = (v) => String(v ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const showPairCode = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;

function newPairCode() {
  let c = '';
  for (let i = 0; i < 8; i += 1) c += PAIR_ALPHABET[crypto.randomInt(PAIR_ALPHABET.length)];
  return c;
}

/** A new code for the administrator signed in on the website. */
async function makePairCode({ schoolId, user, ip, ua }) {
  if (!user?.id) return fail('Sign in again, then get a code.', 401);
  await prisma.otpToken.updateMany({ where: { userId: user.id, type: PAIR_CODE_TYPE, isUsed: false }, data: { isUsed: true } });
  const code = newPairCode();
  const expiresAt = new Date(Date.now() + PAIR_CODE_MINUTES * 60e3);
  await prisma.otpToken.create({ data: { userId: user.id, otpHash: pairCodeHash(code), type: PAIR_CODE_TYPE, expiresAt, isUsed: false } });
  await audit({ schoolId, user, action: 'BIOMETRIC_CONNECTOR_CODE', details: { expiresAt }, ip, ua });
  return { data: { code: showPairCode(code), expiresAt, minutes: PAIR_CODE_MINUTES } };
}

/** The code a connector typed, if it can still pair: { token, user, schoolId } or a failure. */
async function liveCode(raw) {
  const code = tidyPairCode(raw);
  const bad = fail(`That pairing code is not right, or it has expired (a code works for ${PAIR_CODE_MINUTES} minutes, once). Get a new one on the Daffodils ERP website: ${PAIR_PAGE}.`, 404, { code: 'bad_code' });
  if (code.length !== 8) return bad;
  const token = await prisma.otpToken.findFirst({ where: { otpHash: pairCodeHash(code), type: PAIR_CODE_TYPE, isUsed: false, expiresAt: { gt: new Date() } } });
  if (!token) return bad;
  const user = await prisma.user.findFirst({ where: { id: token.userId, deletedAt: null }, include: { school: true } });
  if (!user || !user.isActive || !PAIR_ROLES.includes(user.role)) {
    return fail("The account that made this code cannot pair connectors any more. Ask the school's administrator for a new code.", 403, { code: 'bad_code' });
  }
  if (!user.school || user.school.status !== 'active') {
    return fail("The school's Daffodils ERP account is not active (expired or switched off), so it cannot pair a connector. Renew it first.", 403, { code: 'school_inactive' });
  }
  return { token, user, schoolId: user.schoolId };
}

/** The school a code belongs to, its branches and rules: shown before pairing. The code is not used up. */
async function checkPairCode(raw) {
  const r = await liveCode(raw);
  if (r.error) return r;
  return { data: { ...(await setup(r.schoolId)), expiresAt: r.token.expiresAt } };
}

/** Pair with a code: the same as pair() by the administrator who made it. The code is used up. */
async function claimPairCode(body = {}, { ip, ua } = {}) {
  const r = await liveCode(body.code);
  if (r.error) return r;
  // A wrong branch is refused before the code is used up, so it can be typed again.
  const campusId = parseInt(body.campusId, 10) || null;
  if (campusId) {
    const c = await prisma.campus.findFirst({ where: { id: campusId, schoolId: r.schoolId }, select: { id: true } }).catch(() => null);
    if (!c) return fail('That branch is not in this school.', 404);
  }
  // One use: of two computers typing it at the same moment, one pairs.
  const took = await prisma.otpToken.updateMany({ where: { id: r.token.id, isUsed: false }, data: { isUsed: true } });
  if (!took.count) return liveCode('');
  const paired = await pair({ schoolId: r.schoolId, user: r.user, body, ip, ua, via: 'code' });
  if (paired.error) {
    await prisma.otpToken.updateMany({ where: { id: r.token.id }, data: { isUsed: false } }).catch(() => null);
    return paired;
  }
  return { data: { ...paired.data, setup: await setup(r.schoolId) } };
}

/* ══ The connector, with its key ══ */

/** The connector a request comes from: { device } or { error, status }. */
async function deviceForKey(header) {
  const m = /^Bearer\s+(\S+)$/i.exec(String(header || '').trim());
  const key = m?.[1] || '';
  if (!key.startsWith(KEY_PREFIX) || key.length < 20 || key.length > 100) return fail('This connector is not paired: sign in on it to pair it.', 401, { code: 'unpaired' });
  const device = await prisma.biometricDevice.findUnique({ where: { keyHash: hashKey(key) } });
  if (!device || device.kind !== KIND) return fail('This connector was removed in Daffodils ERP: sign in on it to pair it again.', 401, { code: 'revoked' });
  if (!device.isActive) return fail('This connector is switched off in Daffodils ERP: switch it on in Attendance Tracker → Fingerprint Machines → Machines.', 403, { code: 'off' });
  return { device };
}

async function rulesOf(schoolId) {
  const r = await deviceSettings(schoolId);
  const tz = (await readSettings(schoolId)).attendanceDevices?.timeZone;
  return {
    lateAfter: r.lateAfter, staffLateAfter: r.staffLateAfter, gapMinutes: r.gapMinutes,
    shifts: r.shifts.map((s) => ({ id: s.id, name: s.name, start: s.start, graceIn: s.graceIn })),
    // markPass works in Pakistan time; the connector shows times in it too.
    timeZone: /^[+-]\d{2}:\d{2}$/.test(tz || '') ? tz : '+05:00',
  };
}

/* A short fingerprint of what the connector would download now: it asks for
   the fingerprints again when this changes. Made of what templates() reads:
   the reader fingerprints, who each of their numbers is linked to, and when
   those students and staff last changed (left, moved branch, renamed). Not
   the machine users' own rows: those change with every punch from a number
   nobody is linked to (keepUnmatched counts it), which sent every connector
   to download again for nothing. Small columns only, no fingerprint data. */
async function signature(schoolId) {
  const [rows, visitors] = await Promise.all([
    prisma.biometricTemplate.findMany({ where: { schoolId, kind: 'finger', format: { in: FORMATS } }, select: { id: true, pin: true, updatedAt: true } }),
    // Visitors' fingerprints too (a connector that downloads them notices a new one).
    VF.signaturePart(schoolId),
  ]);
  const pins = [...new Set(rows.map((r) => r.pin))];
  const links = pins.length ? await prisma.biometricUser.findMany({ where: { schoolId, pin: { in: pins } }, select: { pin: true, personType: true, personId: true } }) : [];
  const idsOf = (k) => [...new Set(links.filter((l) => l.personType === k && l.personId).map((l) => l.personId))];
  const [sIds, tIds] = [idsOf('student'), idsOf('staff')];
  const [students, staff] = await Promise.all([
    sIds.length ? prisma.student.findMany({ where: { schoolId, id: { in: sIds } }, select: { updatedAt: true } }) : [],
    tIds.length ? prisma.staff.findMany({ where: { schoolId, id: { in: tIds } }, select: { updatedAt: true } }) : [],
  ]);
  const ms = (d) => new Date(d || 0).getTime() || 0;
  let ids = 0;
  let newest = 0;
  for (const r of rows) { ids += r.id; newest = Math.max(newest, ms(r.updatedAt)); }
  let people = 0;
  for (const p of [...students, ...staff]) people = Math.max(people, ms(p.updatedAt));
  const who = crypto.createHash('sha1').update(links.map((l) => `${l.pin}:${l.personType || ''}:${l.personId || ''}`).sort().join('|')).digest('base64url').slice(0, 12);
  return `${rows.length}.${ids}.${newest}.${who}.${people}.${visitors}`;
}

/**
 * "I am here": what the connector is and has (version, reader, scans waiting),
 * answered with the school, the rules and whether its fingerprints changed.
 */
async function hello(device, body = {}) {
  const now = new Date();
  const s = (v, n) => (typeof v === 'string' ? text(v, n) : undefined);
  const reader = body.reader && typeof body.reader === 'object'
    ? { vendor: s(body.reader.vendor, 40), model: s(body.reader.model, 60), serial: s(body.reader.serial, 60), sdk: s(body.reader.sdk, 60), connected: body.reader.connected === true, simulated: body.reader.simulated === true }
    : undefined;
  const num = (v) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Math.min(Math.floor(Number(v)), 1e7) : undefined);
  const info = {
    ...infoOf(device),
    computer: s(body.computer, 60) ?? infoOf(device).computer,
    appVersion: s(body.appVersion, 20) ?? infoOf(device).appVersion,
    os: s(body.os, 80),
    reader,
    pending: num(body.pending),
    rejected: num(body.rejected),
    fingers: num(body.fingers),
    lastError: s(body.lastError, 200) || null,
  };
  let clockOffsetSec = null;
  const theirs = body.clockUtc ? new Date(body.clockUtc).getTime() : NaN;
  if (!Number.isNaN(theirs)) clockOffsetSec = Math.round((now.getTime() - theirs) / 1000);
  info.clockOffsetSec = clockOffsetSec;
  await prisma.biometricDevice.update({ where: { id: device.id }, data: { lastSyncAt: now, infoJson: JSON.stringify(info), infoAt: now } }).catch(() => null);
  const [school, rules, sig] = await Promise.all([
    prisma.school.findUnique({ where: { id: device.schoolId }, select: { id: true, name: true } }),
    rulesOf(device.schoolId),
    signature(device.schoolId),
  ]);
  // A newer connector, offered only when it is newer than this one (an older
  // connector's dashboard showed any version offered as "available").
  const dl = download();
  const newer = info.appVersion && dl.version !== info.appVersion && VF.versionAtLeast(dl.version, info.appVersion);
  return {
    serverTime: now, school, device: { id: device.id, name: device.name, campusId: device.campusId || null },
    rules, templates: { signature: sig, formats: FORMATS }, encryption: T.status().sealed, clockOffsetSec,
    update: newer ? { version: dl.version, url: dl.url } : null,
  };
}

/**
 * Where a school downloads the connector: the website's Add machine → USB
 * reader, the Visitor Desk, and the update offered to older connectors.
 * CONNECTOR_LATEST_VERSION and CONNECTOR_DOWNLOAD_URL (HTTPS) override the
 * release published with this server.
 */
const RELEASE = {
  version: '1.4.0',
  url: 'https://github.com/addboost9-hash/ilmforge-erp/releases/download/connector-v1.4.0/DaffodilsBiometricConnectorSetup.exe',
  page: 'https://github.com/addboost9-hash/ilmforge-erp/releases/tag/connector-v1.4.0',
};
function download() {
  const version = text(process.env.CONNECTOR_LATEST_VERSION, 20);
  const url = text(process.env.CONNECTOR_DOWNLOAD_URL, 300);
  if (!version && !url) return { ...RELEASE };
  const https = /^https:\/\/[^\s]+$/i.test(url || '');
  return {
    version: /^\d+(\.\d+){1,3}$/.test(version || '') ? version : RELEASE.version,
    url: https ? url : RELEASE.url,
    page: https ? url : RELEASE.page,
  };
}

/**
 * The school's reader fingerprints, with who each belongs to, for finding
 * whose finger was pressed on the connector (also with no internet).
 * Every fingerprint is listed; its data only when changed after `since`
 * (the serverTime of the connector's last download). A fingerprint not
 * listed is to be forgotten by the connector (removed, or the person left);
 * one the server cannot unseal is listed without data and counted in
 * `unreadable`, so the connector keeps its copy.
 * Students of another branch are left out of a branch's connector; staff are
 * not (they may work at several branches). With visitors (connector 1.1.0
 * and later asks), the Visitor Desk's visitors' fingerprints too, as people
 * of kind "visitor": an older connector would take them for attendance.
 */
async function templates(device, { format = 'reader', since = null, visitors = false } = {}) {
  if (!FORMATS.includes(format)) return fail(`Fingerprints of the format "${text(format, 20)}" are not kept by Daffodils ERP.`, 400);
  const { schoolId } = device;
  const serverTime = new Date();
  // The list without the fingerprint data: after a download, only what
  // changed since is read with its data (below), not every fingerprint each
  // time. A number like "V12" is a visitor's on a connector: a student's or
  // staff member's fingerprint kept under one (from before enrol() refused
  // them) would clash with that visitor, so it is left out.
  const rows = (await prisma.biometricTemplate.findMany({
    where: { schoolId, kind: 'finger', format }, select: { id: true, pin: true, slot: true, updatedAt: true, valid: true }, orderBy: { id: 'asc' },
  })).filter((r) => r.valid !== 0 && r.slot >= SLOT && r.slot <= SLOT + 9 && !VF.isVisitorPin(r.pin));
  const pins = [...new Set(rows.map((r) => r.pin))];
  const links = pins.length ? await prisma.biometricUser.findMany({ where: { schoolId, pin: { in: pins } }, select: { pin: true, personType: true, personId: true } }) : [];
  const L = new Map(links.filter((l) => l.personType && l.personId).map((l) => [l.pin, l]));
  const sIds = [...L.values()].filter((l) => l.personType === 'student').map((l) => l.personId);
  const tIds = [...L.values()].filter((l) => l.personType === 'staff').map((l) => l.personId);
  const [students, staff] = await Promise.all([
    sIds.length ? prisma.student.findMany({ where: { schoolId, id: { in: sIds }, deletedAt: null }, select: STUDENT_SELECT }) : [],
    tIds.length ? prisma.staff.findMany({ where: { schoolId, id: { in: tIds }, deletedAt: null }, select: STAFF_SELECT }) : [],
  ]);
  const S = new Map(students.filter((p) => p.status === 'active' && (!device.campusId || !p.campusId || p.campusId === device.campusId)).map((p) => [p.id, p]));
  const F = new Map(staff.filter((p) => p.isActive !== false).map((p) => [p.id, p]));
  const people = [];
  const known = new Set();
  for (const pin of pins) {
    const l = L.get(pin);
    const p = l && (l.personType === 'student' ? S.get(l.personId) : F.get(l.personId));
    if (!p) continue;
    known.add(pin);
    people.push({ pin, ...brief(personView(l.personType, p)) });
  }
  const after = since ? new Date(since).getTime() : NaN;
  const changed = (r) => Number.isNaN(after) || new Date(r.updatedAt).getTime() > after;
  const data = new Map();
  const wanted = rows.filter((r) => known.has(r.pin) && changed(r)).map((r) => r.id);
  for (let i = 0; i < wanted.length; i += 500) {
    const part = await prisma.biometricTemplate.findMany({ where: { schoolId, id: { in: wanted.slice(i, i + 500) } }, select: { id: true, data: true } });
    for (const d of part) data.set(d.id, d.data);
  }
  let unreadable = 0;
  const list = [];
  for (const r of rows) {
    if (!known.has(r.pin)) continue;
    const item = { id: r.id, pin: r.pin, finger: r.slot - SLOT, updatedAt: r.updatedAt };
    if (changed(r)) {
      if (!data.has(r.id)) continue; // removed while this was read
      // One that cannot be unsealed (the server's key was changed or lost) is
      // listed without data, as an unchanged one is: the connector keeps the
      // copy it has instead of forgetting it (not listed means "forget").
      try { item.data = T.open(data.get(r.id)); } catch { unreadable++; }
    }
    list.push(item);
  }
  if (visitors) {
    const v = await VF.forConnector(schoolId, { since });
    people.push(...v.people);
    list.push(...v.templates);
    unreadable += v.unreadable;
  }
  return { serverTime, format, signature: await signature(schoolId), people, templates: list, unreadable };
}

/**
 * Scans from the connector: [{ eventId, pin, at, direction?, clockOffsetSec? }].
 * clockOffsetSec (connector 1.4.0 and later) is the clock offset the connector
 * knew when it took the scan; without it, the one of its last hello is used.
 * Each is answered by its eventId:
 *   marked     marked by markPass (action in / out / again, status, message)
 *   duplicate  received before (this scan, sent again)
 *   unlinked   its user number is linked to nobody now: kept, and marked
 *              when the office links it (as a wall machine's punch is)
 *   refused    not marked, and sending it again changes nothing (the
 *              student has left, the scan is older than 30 days, the
 *              computer's clock is ahead)
 *   invalid    not a scan
 *   retry      the server could not mark it now: send it again later
 */
async function takeEvents(device, events) {
  if (!Array.isArray(events)) return fail('Send the scans as a list.', 400);
  if (events.length > MAX_EVENTS) return fail(`Send at most ${MAX_EVENTS} scans at a time.`, 413);
  const { schoolId } = device;
  const floor = Date.now() - 30 * DAY;
  const ceil = Date.now() + 4 * 60e3;
  // The computer's clock, as its last hello found it (server minus computer):
  // a clock minutes off would make arrivals late or early, or (ahead) every
  // scan refused. Corrected when clearly off, but not by days (a date set
  // wrong after the scans were taken).
  const helloFix = clockFix(Number(infoOf(device).clockOffsetSec));
  const results = new Map();
  const list = [];
  for (const e of events) {
    const raw = typeof e?.eventId === 'string' ? e.eventId.slice(0, 100) : null;
    if (!raw) continue;
    if (!ID_RE.test(raw)) { results.set(raw, { eventId: raw, result: 'invalid', message: 'The scan has no proper id.' }); continue; }
    // A visitor's fingerprint (Visitor Desk) never marks attendance.
    if (VF.isVisitorPin(e.pin)) { results.set(raw, { eventId: raw, result: 'refused', message: "This is a visitor's fingerprint (Visitor Desk): it does not mark attendance." }); continue; }
    const pin = cleanPin(e.pin);
    const sent = e.at ? new Date(e.at) : null;
    // A scan kept while offline is corrected by the clock as it was then, not
    // by the latest hello: the clock may have been set right meanwhile (a
    // clock 5 h fast, fixed before the internet came back, made every waiting
    // scan look 5 h ahead, refused for good).
    const own = typeof e.clockOffsetSec === 'number' && Number.isFinite(e.clockOffsetSec) ? Math.round(e.clockOffsetSec) : null;
    const fix = own === null ? helloFix : clockFix(own);
    const at = sent && fix ? new Date(sent.getTime() + fix) : sent;
    if (!pin || !at || Number.isNaN(at.getTime())) { results.set(raw, { eventId: raw, result: 'invalid', message: 'The scan has no user number or no time.' }); continue; }
    if (at.getTime() < floor) { results.set(raw, { eventId: raw, result: 'refused', message: 'This scan is older than 30 days, so it was not marked. Ask the office to mark that day by hand.' }); continue; }
    if (at.getTime() > ceil) { results.set(raw, { eventId: raw, result: 'refused', message: "This scan's time is ahead of the server's: set the date and time on the connector's computer." }); continue; }
    list.push({ eventId: raw, pin, at, direction: ['in', 'out'].includes(e.direction) ? e.direction : undefined });
  }
  if (list.length) {
    const seen = await prisma.biometricPunch.findMany({ where: { schoolId, eventId: { in: list.map((x) => x.eventId) } }, select: { eventId: true } });
    for (const s of seen) results.set(s.eventId, { eventId: s.eventId, result: 'duplicate', message: 'Already received.' });
  }
  // In time order: the first scan of a day is the arrival.
  list.sort((a, b) => a.at - b.at);
  const people = new Map();
  for (const p of list) {
    if (results.has(p.eventId)) continue;
    try {
      if (!people.has(p.pin)) people.set(p.pin, await M.personForPin(schoolId, p.pin));
      const found = people.get(p.pin);
      if (found.error) {
        await M.keepUnmatched({ schoolId, deviceId: device.id, pin: p.pin, at: p.at, method: 'fingerprint' });
        await prisma.biometricPunch.updateMany({ where: { schoolId, pin: p.pin, punchTime: p.at, matched: false, eventId: null }, data: { eventId: p.eventId } });
        results.set(p.eventId, {
          eventId: p.eventId,
          result: 'unlinked',
          message: found.ambiguous
            ? `${found.error} The scan is kept and marked once it is linked.`
            : `User number ${p.pin} is not linked to anyone now: the scan is kept and marked when the office links it.`,
        });
        continue;
      }
      const r = await markPass({
        schoolId, kind: found.kind, person: found.person, at: p.at, method: 'fingerprint', deviceId: device.id, eventId: p.eventId, ...(p.direction && { direction: p.direction }),
      });
      if (r.error) results.set(p.eventId, { eventId: p.eventId, result: 'refused', message: r.error, person: brief(r.person) });
      else if (r.duplicate) results.set(p.eventId, { eventId: p.eventId, result: 'duplicate', message: r.message, person: brief(r.person) });
      else {
        results.set(p.eventId, {
          eventId: p.eventId, result: 'marked', action: r.action, status: r.status, markedAt: r.markedAt, message: r.message, person: brief(r.person),
        });
      }
    } catch (err) {
      if (err?.code === 'P2002') results.set(p.eventId, { eventId: p.eventId, result: 'duplicate', message: 'Already received.' });
      else {
        console.error('[connector] scan not marked:', err?.message);
        results.set(p.eventId, { eventId: p.eventId, result: 'retry', message: 'The server could not mark this scan now: it is sent again.' });
      }
    }
  }
  await prisma.biometricDevice.update({ where: { id: device.id }, data: { lastSyncAt: new Date() } }).catch(() => null);
  const out = [];
  const done = new Set();
  for (const e of events) {
    const id = typeof e?.eventId === 'string' ? e.eventId.slice(0, 100) : null;
    if (id && results.has(id) && !done.has(id)) { done.add(id); out.push(results.get(id)); }
  }
  return { results: out };
}

/* ══ Enrolling (the administrator's sign-in) ══ */

/** A connector of this school named by the X-Connector-Device header, or null. */
async function ownConnector(schoolId, id) {
  const n = parseInt(id, 10);
  if (!n) return null;
  return prisma.biometricDevice.findFirst({ where: { id: n, schoolId, kind: KIND }, select: { id: true, campusId: true } }).catch(() => null);
}

/**
 * Keep a fingerprint the connector enrolled (the same finger pressed three
 * times and joined by the reader's library, checked on the connector against
 * every fingerprint already kept). A student's needs a parent's or
 * guardian's agreement; a staff member's their own.
 */
async function enrol({ schoolId, user, body, deviceId = null, campusId = null, ip, ua }) {
  const kind = body?.personType === 'staff' ? 'staff' : body?.personType === 'student' ? 'student' : null;
  if (!kind) return fail('Choose a student or a staff member.');
  const finger = parseInt(body.finger, 10);
  if (!(finger >= 0 && finger <= 9)) return fail('Choose the finger.');
  const format = body.format || 'reader';
  if (!FORMATS.includes(format)) return fail(`Fingerprints of the format "${text(format, 20)}" are not kept by Daffodils ERP.`);
  const tmpl = String(body.template || '').replace(/\s+/g, '');
  if (tmpl.length < 64 || tmpl.length > 16384 || !B64_RE.test(tmpl)) return fail('The fingerprint could not be read: scan the finger again.');
  if (!allowSimulated() && Buffer.from(tmpl, 'base64').subarray(0, SIMULATED_MARK.length).toString('latin1') === SIMULATED_MARK) {
    return fail("This fingerprint comes from the connector's simulated reader (for testing only), so Daffodils ERP does not keep it for a real student or staff member. Plug in the fingerprint reader and enrol again.", 400, { code: 'simulated' });
  }
  const person = await M.personQuery(kind, schoolId, parseInt(body.personId, 10) || 0);
  if (!person) return fail('That person is not in this school.', 404);
  // A branch's connector loads only its branch's students (templates()).
  if (kind === 'student' && campusId && person.campusId && person.campusId !== campusId) {
    return fail(`${person.name} is in another branch than this connector serves, so the finger would not be loaded on it. Enrol them on their branch's connector, or set this connector to All branches.`, 409, { code: 'branch' });
  }
  if (kind === 'student' && person.status && person.status !== 'active') return fail(`${person.name} has left the school (status: ${person.status}).`, 409);
  if (kind === 'staff' && person.isActive === false) return fail(`${person.name} is not an active staff member.`, 409);

  const c = body.consent && typeof body.consent === 'object' ? body.consent : {};
  const rel = kind === 'staff' ? 'self' : RELATIONS.includes(c.relation) ? c.relation : null;
  const by = text(kind === 'staff' ? (c.by || person.name) : c.by, 80);
  if (c.confirmed !== true || !rel || by.length < 2) {
    return fail(kind === 'student'
      ? "A parent or guardian must agree before a student's fingerprint is kept: enter who agreed, and tick that they did."
      : 'The staff member must agree before their fingerprint is kept: tick that they did.', 400, { code: 'consent' });
  }

  // Their own number if they have one (an old machine's), else the Device ID.
  // Never a number like "V12" (a wall machine allows letters): on a
  // connector that is a visitor's number (Visitor Desk), whose scans mark no
  // attendance, so the Device ID is used instead.
  const links = await prisma.biometricUser.findMany({ where: { schoolId, personType: kind, personId: person.id }, orderBy: { linkedAt: 'desc' } });
  const link = links.find((l) => !VF.isVisitorPin(l.pin)) || null;
  const pin = link?.pin || devicePin(kind, person.id);
  if (!link) {
    const other = await prisma.biometricUser.findUnique({ where: { schoolId_pin: { schoolId, pin } } });
    if (other?.personId && !(other.personType === kind && other.personId === person.id)) {
      return fail(`User number ${pin} belongs to someone else on the machines. Link or remove that user first (Attendance Tracker → Fingerprint Machines → People & fingers → Users on the machines).`, 409);
    }
  }
  const slot = SLOT + finger;
  const key = { schoolId_pin_kind_slot: { schoolId, pin, kind: 'finger', slot } };
  const had = await prisma.biometricTemplate.findUnique({ where: key, select: { id: true } });
  if (had && body.replace !== true) {
    return fail(`${person.name}'s ${FINGER[finger]} is already enrolled. Choose Re-enrol to replace it.`, 409, { code: 'enrolled' });
  }
  const now = new Date();
  const consent = { consentBy: by, consentRel: rel, consentAt: now, consentUser: user?.id || null };
  // Two computers saving the same person at the same moment: an upsert finds
  // no row, then cannot create it (P2002, shown as "duplicate entry"). The
  // link is tried once more (it then finds the row); a finger saved meanwhile
  // is not overwritten without Re-enrol: the office is told instead.
  const busy = () => fail(`${person.name}'s fingerprint was just saved from another computer: refresh and try again.`, 409);
  const saveLink = () => prisma.biometricUser.upsert({
    where: { schoolId_pin: { schoolId, pin } },
    update: { personType: kind, personId: person.id, ...consent, ...(!link && { linkHow: 'sent', linkedBy: user?.id || null, linkedAt: now }) },
    create: { schoolId, pin, personType: kind, personId: person.id, linkHow: 'sent', linkedBy: user?.id || null, linkedAt: now, machineName: person.name.slice(0, 40), ...consent },
  });
  try {
    await saveLink().catch((e) => { if (e?.code === 'P2002') return saveLink(); throw e; });
  } catch (e) {
    if (e?.code === 'P2002') return busy();
    throw e;
  }
  const size = Buffer.from(tmpl, 'base64').length;
  const data = T.seal(tmpl);
  let t;
  try {
    t = await prisma.biometricTemplate.upsert({
      where: key,
      update: { data, size, format, valid: 1, deviceId, majorVer: null, minorVer: null, bioType: null },
      create: { schoolId, pin, kind: 'finger', slot, data, size, format, valid: 1, deviceId },
    });
  } catch (e) {
    if (e?.code === 'P2002') return busy();
    throw e;
  }
  await M.recount(schoolId, [pin]);
  await audit({ schoolId, user, action: had ? 'BIOMETRIC_REENROLLED' : 'BIOMETRIC_ENROLLED', kind, personId: person.id, details: { finger, fingerName: FINGER[finger], pin, deviceId, consentBy: by, consentRel: rel }, ip, ua });
  return { data: { templateId: t.id, pin, finger, fingerName: FINGER[finger], replaced: !!had, person: brief(personView(kind, person)) } };
}

/**
 * Take a person's reader fingerprints away (one finger, or all of them). With
 * withdraw, the recorded agreement goes too (the parent took it back). Their
 * attendance stays; a wall machine's own copy of a finger is not touched.
 */
async function removeFingers({ schoolId, user, kind: rawKind, personId: rawId, finger: rawFinger, withdraw = false, ip, ua }) {
  const kind = rawKind === 'staff' ? 'staff' : rawKind === 'student' ? 'student' : null;
  const personId = parseInt(rawId, 10) || 0;
  if (!kind || !personId) return fail('Choose the person.');
  const finger = rawFinger === undefined || rawFinger === null || rawFinger === '' ? null : parseInt(rawFinger, 10);
  if (finger !== null && !(finger >= 0 && finger <= 9)) return fail('Choose the finger.');
  const links = await prisma.biometricUser.findMany({ where: { schoolId, personType: kind, personId }, select: { pin: true } });
  const pins = links.map((l) => l.pin);
  let removed = 0;
  if (pins.length) {
    removed = (await prisma.biometricTemplate.deleteMany({
      where: { schoolId, pin: { in: pins }, kind: 'finger', format: { in: FORMATS }, ...(finger !== null ? { slot: SLOT + finger } : {}) },
    })).count;
    await M.recount(schoolId, pins);
    if (withdraw) await prisma.biometricUser.updateMany({ where: { schoolId, pin: { in: pins } }, data: { consentBy: null, consentRel: null, consentAt: null, consentUser: null } });
  }
  await audit({ schoolId, user, action: withdraw ? 'BIOMETRIC_CONSENT_WITHDRAWN' : 'BIOMETRIC_DELETED', kind, personId, details: { finger, removed }, ip, ua });
  return { data: { removed, withdrawn: !!withdraw } };
}

/** A person's enrolment: their reader fingers, the agreement, and what was done. */
async function enrolment({ schoolId, kind: rawKind, personId: rawId }) {
  const kind = rawKind === 'staff' ? 'staff' : rawKind === 'student' ? 'student' : null;
  const personId = parseInt(rawId, 10) || 0;
  if (!kind || !personId) return fail('Choose the person.');
  const person = await M.personQuery(kind, schoolId, personId);
  if (!person) return fail('That person is not in this school.', 404);
  const links = await prisma.biometricUser.findMany({ where: { schoolId, personType: kind, personId } });
  const pins = links.map((l) => l.pin);
  const rows = pins.length ? await prisma.biometricTemplate.findMany({
    where: { schoolId, pin: { in: pins }, kind: 'finger', format: { in: FORMATS } }, select: { slot: true, createdAt: true, updatedAt: true }, orderBy: { slot: 'asc' },
  }) : [];
  const withConsent = links.filter((l) => l.consentAt).sort((a, b) => new Date(b.consentAt) - new Date(a.consentAt))[0];
  const history = await prisma.auditLog.findMany({
    where: { schoolId, resource: `biometric_${kind}`, resourceId: personId }, orderBy: { createdAt: 'desc' }, take: 30,
  }).catch(() => []);
  const view = personView(kind, person);
  return {
    data: {
      person: { ...brief(view), active: kind === 'student' ? person.status === 'active' : person.isActive !== false, devicePin: view.devicePin },
      // The number a connector enrols them under (never a visitor-like "V12": enrol()).
      pin: links.find((l) => !VF.isVisitorPin(l.pin))?.pin || devicePin(kind, person.id),
      fingers: rows.filter((r) => r.slot >= SLOT && r.slot <= SLOT + 9).map((r) => ({ finger: r.slot - SLOT, fingerName: FINGER[r.slot - SLOT], enrolledAt: r.createdAt, updatedAt: r.updatedAt })),
      consent: withConsent ? { by: withConsent.consentBy, relation: withConsent.consentRel, at: withConsent.consentAt } : null,
      history: history.map((h) => {
        let d = {};
        try { d = JSON.parse(h.details || '{}') || {}; } catch { d = {}; }
        return { action: h.action, at: h.createdAt, finger: d.finger ?? null, fingerName: d.fingerName || null, by: d.by || null, removed: d.removed ?? null };
      }),
    },
  };
}

/* Reader fingerprints of people who have left (or were deleted): their pins. */
async function leftPins(schoolId) {
  const rows = await prisma.biometricTemplate.findMany({ where: { schoolId, kind: 'finger', format: { in: FORMATS } }, select: { pin: true } });
  const pins = [...new Set(rows.map((r) => r.pin))];
  if (!pins.length) return { pins: [], total: 0 };
  const links = await prisma.biometricUser.findMany({ where: { schoolId, pin: { in: pins } }, select: { pin: true, personType: true, personId: true } });
  const sIds = links.filter((l) => l.personType === 'student' && l.personId).map((l) => l.personId);
  const tIds = links.filter((l) => l.personType === 'staff' && l.personId).map((l) => l.personId);
  const [students, staff] = await Promise.all([
    sIds.length ? prisma.student.findMany({ where: { schoolId, id: { in: sIds }, deletedAt: null, status: 'active' }, select: { id: true } }) : [],
    tIds.length ? prisma.staff.findMany({ where: { schoolId, id: { in: tIds }, deletedAt: null, isActive: true }, select: { id: true } }) : [],
  ]);
  const S = new Set(students.map((s) => s.id));
  const F = new Set(staff.map((s) => s.id));
  const L = new Map(links.map((l) => [l.pin, l]));
  const left = pins.filter((pin) => {
    const l = L.get(pin);
    if (!l?.personType || !l.personId) return false; // not linked: the office decides (People & fingers)
    return l.personType === 'student' ? !S.has(l.personId) : !F.has(l.personId);
  });
  return { pins: left, total: pins.length };
}

/** The connectors, how many are enrolled, and fingerprints of people who left. */
async function overview(schoolId) {
  const [devices, left] = await Promise.all([
    prisma.biometricDevice.findMany({ where: { schoolId, kind: KIND }, orderBy: { createdAt: 'asc' } }),
    leftPins(schoolId),
  ]);
  return {
    data: {
      connectors: devices.map((d) => {
        const i = infoOf(d);
        return {
          id: d.id, name: d.name, campusId: d.campusId || null, isActive: d.isActive, lastSeen: d.lastSyncAt,
          online: !!(d.lastSyncAt && Date.now() - new Date(d.lastSyncAt).getTime() < 3 * 60e3),
          computer: i.computer || null, appVersion: i.appVersion || null, reader: i.reader || null, pending: i.pending ?? null, rejected: i.rejected ?? null, clockOffsetSec: i.clockOffsetSec ?? null,
        };
      }),
      enrolledPeople: left.total, leftWithFingers: left.pins.length, encryption: T.status(),
    },
  };
}

/** Delete the reader fingerprints of everyone who has left the school. */
async function purgeLeft({ schoolId, user, ip, ua }) {
  const { pins } = await leftPins(schoolId);
  if (!pins.length) return { data: { removed: 0, people: 0 } };
  const removed = (await prisma.biometricTemplate.deleteMany({ where: { schoolId, pin: { in: pins }, kind: 'finger', format: { in: FORMATS } } })).count;
  await M.recount(schoolId, pins);
  await audit({ schoolId, user, action: 'BIOMETRIC_PURGED_LEFT', details: { people: pins.length, removed }, ip, ua });
  return { data: { removed, people: pins.length } };
}

module.exports = {
  KIND, FORMATS, SLOT, FINGER, MAX_EVENTS,
  setup, pair, deviceForKey, hello, download, templates, takeEvents, ownConnector, enrol, removeFingers, enrolment, overview, purgeLeft,
  makePairCode, checkPairCode, claimPairCode, PAIR_CODE_MINUTES,
  _test: { hashKey, newKey, signature, leftPins, pairCodeHash, tidyPairCode },
};
