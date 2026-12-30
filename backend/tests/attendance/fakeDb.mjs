/**
 * A small in-memory Prisma for the attendance-device tests (the same idea as
 * tests/fees/online-pay.test.mjs): the real client's models are swapped for
 * arrays, so nothing reaches a database. Also a way to call an Express
 * router without a server.
 */
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
export const prisma = require('../../src/config/prisma.js');

const MODELS = [
  'school', 'student', 'staff', 'attendance', 'staffAttendance', 'biometricPunch', 'biometricUser',
  'biometricDevice', 'biometricTemplate', 'deviceCommand', 'faceEnrollment', 'auditLog', 'campus',
  // The Visitor Desk (tests/visitors)
  'visitor', 'visitorLog', 'visitorFingerprint', 'fingerprintRequest', 'visitorRecordUpdate', 'admissionLead',
  'parentComplaint', 'parent', 'parentStudent', 'gatePass', 'feeInvoice', 'user',
  // Pairing codes (tests/attendance/connector), sign-in (tests/auth)
  'otpToken',
];
// Unique keys, so a second row is refused as the database would (P2002).
const UNIQUE = {
  attendance: ['studentId', 'date'], staffAttendance: ['staffId', 'date'], biometricUser: ['schoolId', 'pin'],
  faceEnrollment: ['schoolId', 'personType', 'personId'],
  biometricTemplate: ['schoolId', 'pin', 'kind', 'slot'], biometricPunch: ['schoolId', 'eventId'], biometricDevice: ['keyHash'],
  visitor: ['schoolId', 'cnic'], visitorFingerprint: ['schoolId', 'visitorId'], fingerprintRequest: ['token'],
};

const val = (x) => (x instanceof Date ? x.getTime() : x);
const isOp = (c) => c !== null && typeof c === 'object' && !(c instanceof Date);
function test(v, cond) {
  if (!isOp(cond)) return cond === null ? v == null : val(v) === val(cond);
  return Object.entries(cond).every(([op, x]) => {
    switch (op) {
      case 'in': return x.map(val).includes(val(v));
      case 'gt': return val(v) > val(x);
      case 'gte': return val(v) >= val(x);
      case 'lt': return val(v) < val(x);
      case 'lte': return val(v) <= val(x);
      case 'not': return !test(v, x);
      case 'contains': return String(v ?? '').includes(x);
      case 'equals': return val(v) === val(x);
      default: return matches(v || {}, { [op]: x });
    }
  });
}
function matches(row, where = {}) {
  return Object.entries(where || {}).every(([k, cond]) => {
    if (cond === undefined) return true;
    if (k === 'AND') return [].concat(cond).every((c) => matches(row, c));
    if (k === 'OR') return cond.some((c) => matches(row, c));
    if (k === 'NOT') return !matches(row, cond);
    // A compound unique key: { studentId_date: { studentId, date } }
    if (!(k in row) && k.includes('_') && isOp(cond)) return matches(row, cond);
    return test(row[k], cond);
  });
}
const cmp = (a, b) => (a > b) - (a < b);
function sorted(list, orderBy) {
  const keys = [].concat(orderBy || []).flatMap((o) => Object.entries(o));
  return keys.length ? [...list].sort((a, b) => {
    for (const [k, dir] of keys) { const d = cmp(val(a[k]), val(b[k])); if (d) return dir === 'desc' ? -d : d; }
    return 0;
  }) : list;
}
function apply(row, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v === undefined) continue;
    row[k] = isOp(v) && 'increment' in v ? (row[k] || 0) + v.increment : v;
  }
  return row;
}
const copy = (r) => (r ? structuredClone(r) : null);

export function installFakeDb() {
  const db = { store: {}, calls: [] };
  const ids = {};
  const rows = (m) => db.store[m];
  const p2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
  const insert = (m, data) => {
    const key = UNIQUE[m];
    // As in SQL: a row with NULL in its unique key clashes with nothing.
    if (key && key.every((k) => data[k] != null) && rows(m).some((r) => key.every((k) => val(r[k]) === val(data[k])))) throw p2002();
    ids[m] = Math.max(ids[m] || 0, ...rows(m).map((r) => r.id || 0)) + 1;
    const row = { id: ids[m], createdAt: new Date(), ...data };
    rows(m).push(row);
    return row;
  };
  const delegate = (m) => {
    const log = (op, args) => db.calls.push({ model: m, op, args });
    return {
      findFirst: async (a = {}) => { log('findFirst', a); return copy(sorted(rows(m).filter((r) => matches(r, a.where)), a.orderBy)[0]); },
      findUnique: async (a = {}) => { log('findUnique', a); return copy(rows(m).find((r) => matches(r, a.where))); },
      findMany: async (a = {}) => {
        log('findMany', a);
        const list = sorted(rows(m).filter((r) => matches(r, a.where)), a.orderBy).slice(a.skip || 0);
        return (a.take ? list.slice(0, a.take) : list).map(copy);
      },
      count: async (a = {}) => rows(m).filter((r) => matches(r, a.where)).length,
      create: async ({ data }) => { log('create', data); return copy(insert(m, data)); },
      createMany: async ({ data }) => { data.forEach((d) => insert(m, d)); return { count: data.length }; },
      update: async ({ where, data }) => {
        log('update', { where, data });
        const row = rows(m).find((r) => matches(r, where));
        if (!row) throw Object.assign(new Error('not found'), { code: 'P2025' });
        return copy(apply(row, data));
      },
      updateMany: async ({ where, data }) => { const hit = rows(m).filter((r) => matches(r, where)); hit.forEach((r) => apply(r, data)); return { count: hit.length }; },
      upsert: async ({ where, create, update }) => {
        log('upsert', { where });
        const row = rows(m).find((r) => matches(r, where));
        return copy(row ? apply(row, update) : insert(m, create));
      },
      delete: async ({ where }) => { const i = rows(m).findIndex((r) => matches(r, where)); return copy(rows(m).splice(i, 1)[0]); },
      deleteMany: async ({ where } = {}) => { const keep = rows(m).filter((r) => !matches(r, where)); const count = rows(m).length - keep.length; db.store[m] = keep; return { count }; },
      groupBy: async () => [],
      aggregate: async () => ({ _sum: {} }),
    };
  };
  const originals = {};
  for (const m of [...MODELS, '$queryRaw', '$transaction']) originals[m] = prisma[m];
  for (const m of MODELS) prisma[m] = delegate(m);
  // A transaction runs on the same arrays (an error inside still reaches the caller).
  prisma.$transaction = async (fn) => (typeof fn === 'function' ? fn(prisma) : Promise.all(fn));
  // Roll number / employee code, any capitals (attendanceDevice idsByCode).
  prisma.$queryRaw = async (strings, schoolId, code) => {
    const [m, col] = strings.join('?').includes('"Student"') ? ['student', 'rollNo'] : ['staff', 'empCode'];
    return rows(m).filter((r) => r.schoolId === schoolId && r.deletedAt == null && String(r[col] ?? '').toLowerCase() === String(code).toLowerCase())
      .slice(0, 5).map((r) => ({ id: r.id }));
  };
  db.reset = (seed = {}) => {
    db.store = Object.fromEntries(MODELS.map((m) => [m, structuredClone(seed[m] || [])]));
    db.calls.length = 0;
  };
  db.restore = () => { for (const m of Object.keys(originals)) prisma[m] = originals[m]; };
  db.reset();
  return db;
}

/* One request through an Express router, without a server. */
export function call(router, { method = 'GET', url, user, body = {}, query = {}, schoolId = 1, headers = {} }) {
  return new Promise((resolve, reject) => {
    const h = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const req = { method, url, headers: h, body, query, user, schoolId, ip: '10.0.0.5', get: (k) => h[String(k).toLowerCase()] };
    let status = 200;
    const res = {
      status(c) { status = c; return res; },
      type() { return res; },
      setHeader() {},
      json(b) { resolve({ status, body: b }); return res; },
      send(b) { resolve({ status, body: b }); return res; },
    };
    router.handle(req, res, (err) => (err ? reject(err) : resolve({ status: 404, body: null, unhandled: true })));
  });
}

/* Pakistan time. */
const PK = 5 * 3600e3;
export const pkStamp = (d) => new Date(d.getTime() + PK).toISOString().slice(0, 19).replace('T', ' ');
/** Yesterday (Pakistan calendar) at HH:MM Pakistan time: always in the past. */
export const yesterdayAt = (hhmm) => {
  const ymd = new Date(Date.now() + PK - 864e5).toISOString().slice(0, 10);
  return new Date(`${ymd}T${hhmm}:00+05:00`);
};
