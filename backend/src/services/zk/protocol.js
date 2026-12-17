/**
 * ZKTeco's own network protocol (port 4370, the "standalone SDK" protocol
 * ZKTeco's software uses), without the network: building and reading its
 * packets, its time format and its records.
 *
 * Most ZKTeco and eSSL machines speak it, including the many models with no
 * Cloud Server (ADMS) menu at all (K40, K50, F18, U160, MB160, uFace…), so the
 * desktop edition can read a machine on the school network by itself.
 *
 * A packet: command (2 bytes), checksum (2), session (2), reply number (2),
 * then its data, all little-endian. Over TCP each packet is preceded by
 * 50 50 82 7D and the packet's length (4 bytes). The layouts and the quirks
 * (the checksum taken before the reply number moves on, the size inside the
 * buffer answer at byte 1) follow the open implementations that work with
 * these machines in the field (pyzk, node-zklib).
 */

const CMD = {
  CONNECT: 1000, EXIT: 1001, ENABLE_DEVICE: 1002, DISABLE_DEVICE: 1003, RESTART: 1004,
  ACK_OK: 2000, ACK_ERROR: 2001, ACK_DATA: 2002, ACK_RETRY: 2003, ACK_REPEAT: 2004, ACK_UNAUTH: 2005,
  AUTH: 1102, GET_VERSION: 1100,
  USERTEMP_RRQ: 9, OPTIONS_RRQ: 11, ATTLOG_RRQ: 13, GET_FREE_SIZES: 50,
  GET_TIME: 201, SET_TIME: 202, REFRESH_DATA: 1013,
  PREPARE_DATA: 1500, DATA: 1501, FREE_DATA: 1502, PREPARE_BUFFER: 1503, READ_BUFFER: 1504,
};
const FCT_USER = 5;
const USHRT_MAX = 65535;
const TCP_MAGIC = Buffer.from([0x50, 0x50, 0x82, 0x7d]);
const PORT = 4370;

function checksum(buf) {
  let sum = 0;
  for (let i = 0; i < buf.length; i += 2) {
    sum += i === buf.length - 1 ? buf[i] : buf.readUInt16LE(i);
    sum %= USHRT_MAX;
  }
  return USHRT_MAX - sum - 1;
}

/* One packet. reply is the last reply number the machine sent back (or
   USHRT_MAX - 1 before the first): the packet carries the next one. */
function packet(cmd, session, reply, data = Buffer.alloc(0)) {
  const buf = Buffer.alloc(8 + data.length);
  buf.writeUInt16LE(cmd, 0);
  buf.writeUInt16LE(0, 2);
  buf.writeUInt16LE(session & 0xffff, 4);
  buf.writeUInt16LE(reply & 0xffff, 6);
  data.copy(buf, 8);
  buf.writeUInt16LE(checksum(buf), 2);
  buf.writeUInt16LE((reply + 1) % USHRT_MAX, 6);
  return buf;
}

function readPacket(buf) {
  if (!buf || buf.length < 8) return null;
  return { cmd: buf.readUInt16LE(0), checksum: buf.readUInt16LE(2), session: buf.readUInt16LE(4), reply: buf.readUInt16LE(6), data: buf.subarray(8) };
}

function tcpFrame(pkt) {
  const head = Buffer.alloc(8);
  TCP_MAGIC.copy(head, 0);
  head.writeUInt32LE(pkt.length, 4);
  return Buffer.concat([head, pkt]);
}

/* TCP is a stream: the machine's packets arrive cut and joined anywhere.
   push() takes what arrived and hands on each whole packet. Bytes that do
   not start a packet are skipped up to the next 50 50 82 7D. */
class FrameReader {
  constructor(onPacket, { maxLength = 4 * 1024 * 1024 } = {}) {
    this.onPacket = onPacket;
    this.maxLength = maxLength;
    this.buf = Buffer.alloc(0);
  }

  push(chunk) {
    this.buf = this.buf.length ? Buffer.concat([this.buf, chunk]) : chunk;
    for (;;) {
      if (this.buf.length < 8) return;
      if (!this.buf.subarray(0, 4).equals(TCP_MAGIC)) {
        const at = this.buf.indexOf(TCP_MAGIC, 1);
        this.buf = at < 0 ? this.buf.subarray(Math.max(0, this.buf.length - 3)) : this.buf.subarray(at);
        continue;
      }
      const len = this.buf.readUInt32LE(4);
      if (len < 8 || len > this.maxLength) { this.buf = this.buf.subarray(4); continue; }
      if (this.buf.length < 8 + len) return;
      const pkt = Buffer.from(this.buf.subarray(8, 8 + len));
      this.buf = this.buf.subarray(8 + len);
      this.onPacket(pkt);
    }
  }
}

/* The machine's communication key (Comm. → Comm Key, 0 when not set) mixed
   with the session, as the machine expects after it answers "unauthorised". */
function commKey(key, session, ticks = 50) {
  const k0 = Number(key) >>> 0;
  let k = 0;
  for (let i = 0; i < 32; i++) k = ((k * 2) + ((k0 >>> i) & 1)) >>> 0;
  k = (k + (Number(session) >>> 0)) >>> 0;
  const b = Buffer.alloc(4);
  b.writeUInt32LE(k, 0);
  b[0] ^= 0x5a; b[1] ^= 0x4b; b[2] ^= 0x53; b[3] ^= 0x4f; // Z K S O
  const swapped = Buffer.from([b[2], b[3], b[0], b[1]]);
  const B = ticks & 0xff;
  return Buffer.from([swapped[0] ^ B, swapped[1] ^ B, B, swapped[3] ^ B]);
}

/* The machine's time: seconds counted with 31-day months from 2000. */
function decodeTime(n) {
  let t = Number(n) >>> 0;
  const second = t % 60; t = Math.floor(t / 60);
  const minute = t % 60; t = Math.floor(t / 60);
  const hour = t % 24; t = Math.floor(t / 24);
  const day = (t % 31) + 1; t = Math.floor(t / 31);
  const month = (t % 12) + 1; t = Math.floor(t / 12);
  return { year: t + 2000, month, day, hour, minute, second };
}
function encodeTime({ year, month, day, hour, minute, second }) {
  return ((((year % 100) * 12 * 31) + ((month - 1) * 31) + day - 1) * 86400 + ((hour * 60) + minute) * 60 + second) >>> 0;
}
const pad = (n) => String(n).padStart(2, '0');
const stampOf = (t) => `${t.year}-${pad(t.month)}-${pad(t.day)} ${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}`;

/* The wall clock at a UTC offset ("+05:00"), as the machine's clock should show it. */
function clockAt(date, tz = '+05:00') {
  const m = /^([+-])(\d{2}):(\d{2})$/.exec(tz) || ['', '+', '05', '00'];
  const mins = (m[1] === '-' ? -1 : 1) * (parseInt(m[2], 10) * 60 + parseInt(m[3], 10));
  const d = new Date(date.getTime() + mins * 60e3);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), minute: d.getUTCMinutes(), second: d.getUTCSeconds() };
}
/* A machine clock reading as a moment, at the school's offset. */
function momentOf(t, tz = '+05:00') {
  const d = new Date(`${t.year}-${pad(t.month)}-${pad(t.day)}T${pad(t.hour)}:${pad(t.minute)}:${pad(t.second)}${tz}`);
  return Number.isNaN(d.getTime()) ? null : d;
}

const cstr = (buf) => {
  const end = buf.indexOf(0);
  return buf.subarray(0, end < 0 ? buf.length : end).toString('latin1').trim();
};

/* What CMD_GET_FREE_SIZES answers: how many users, fingers, punches, faces. */
function readSizes(data) {
  const out = {};
  if (data.length >= 80) {
    const f = (i) => data.readInt32LE(i * 4);
    Object.assign(out, {
      users: f(4), fingers: f(6), records: f(8), cards: f(12),
      fingersCap: f(14), usersCap: f(15), recordsCap: f(16),
    });
    if (data.length >= 92) Object.assign(out, { faces: data.readInt32LE(80), facesCap: data.readInt32LE(88) });
  }
  return out;
}

/* An answer to CMD_OPTIONS_RRQ: "~SerialNumber=CQZ7224460123\0". */
function optionValue(data) {
  const s = cstr(data);
  const i = s.indexOf('=');
  return i < 0 ? '' : s.slice(i + 1).trim();
}

/* The size of one record from the buffer's own size and the count the
   machine reported, or from what divides the size when the count is off. */
function recordSize(total, count, sizes) {
  if (count > 0 && total % count === 0 && sizes.includes(total / count)) return total / count;
  return sizes.find((s) => total % s === 0) || null;
}

/* Users: 72 bytes each on most machines, 28 on old black-and-white ones. */
function readUsers(buf, count = 0) {
  if (!buf || buf.length < 4) return [];
  const total = Math.min(buf.readUInt32LE(0), buf.length - 4);
  const size = recordSize(total, count, [72, 28]);
  if (!size) return [];
  const out = [];
  for (let at = 4; at + size <= 4 + total; at += size) {
    const r = buf.subarray(at, at + size);
    if (size === 72) {
      out.push({ uid: r.readUInt16LE(0), privilege: r[2], name: cstr(r.subarray(11, 35)), card: r.readUInt32LE(35), userId: cstr(r.subarray(48, 72)) || String(r.readUInt16LE(0)) });
    } else {
      out.push({ uid: r.readUInt16LE(0), privilege: r[2], name: cstr(r.subarray(8, 16)), card: r.readUInt32LE(16), userId: String(r.readUInt32LE(24) || r.readUInt16LE(0)) });
    }
  }
  return out;
}

/* Punches: 40 bytes each on most machines, 16 or 8 on older ones (8 holds
   the machine's internal number, turned into the user number with users).
   verify: 1 finger, 15 face, 2/4 card, 0/3 password; state: the in/out key. */
function readAttendance(buf, { count = 0, users = null, size: known = null, from = 0 } = {}) {
  if (!buf || buf.length < 4) return { size: known, records: [] };
  const total = Math.min(buf.readUInt32LE(0), buf.length - 4);
  const size = known || recordSize(total, count, [40, 16, 8]);
  if (!size) return { size: null, records: [] };
  return { size, records: readRecords(buf.subarray(4, 4 + total), size, users, from) };
}
function readRecords(data, size, users = null, from = 0) {
  const byUid = new Map((users || []).map((u) => [u.uid, u.userId]));
  const out = [];
  for (let at = 0, i = from; at + size <= data.length; at += size, i++) {
    const r = data.subarray(at, at + size);
    let rec;
    if (size === 40) rec = { uid: r.readUInt16LE(0), userId: cstr(r.subarray(2, 26)), verify: r[26], time: r.readUInt32LE(27), state: r[31] };
    else if (size === 16) rec = { userId: String(r.readUInt32LE(0)), time: r.readUInt32LE(4), verify: r[8], state: r[9] };
    else { const uid = r.readUInt16LE(0); rec = { uid, userId: byUid.get(uid) || String(uid), verify: r[2], time: r.readUInt32LE(3), state: r[7] }; }
    const t = decodeTime(rec.time);
    out.push({ index: i, pin: rec.userId, verify: rec.verify, state: rec.state, stamp: stampOf(t), raw: rec.time });
  }
  return out;
}

/* Records the way the fake machine in the tests (and a real one) lays them out. */
function attendanceRecord({ uid = 1, userId, verify = 1, time, state = 0 }, size = 40) {
  const r = Buffer.alloc(size);
  if (size === 40) {
    r.writeUInt16LE(uid, 0); Buffer.from(String(userId), 'latin1').copy(r, 2, 0, 24);
    r[26] = verify; r.writeUInt32LE(time >>> 0, 27); r[31] = state;
  } else if (size === 16) {
    r.writeUInt32LE(Number(userId) >>> 0, 0); r.writeUInt32LE(time >>> 0, 4); r[8] = verify; r[9] = state;
  } else {
    r.writeUInt16LE(uid, 0); r[2] = verify; r.writeUInt32LE(time >>> 0, 3); r[7] = state;
  }
  return r;
}
function userRecord({ uid, privilege = 0, name = '', card = 0, userId }, size = 72) {
  const r = Buffer.alloc(size);
  r.writeUInt16LE(uid, 0); r[2] = privilege;
  if (size === 72) {
    Buffer.from(name, 'latin1').copy(r, 11, 0, 24); r.writeUInt32LE(card >>> 0, 35); Buffer.from(String(userId), 'latin1').copy(r, 48, 0, 24);
  } else {
    Buffer.from(name, 'latin1').copy(r, 8, 0, 8); r.writeUInt32LE(card >>> 0, 16); r.writeUInt32LE(Number(userId) >>> 0, 24);
  }
  return r;
}

module.exports = {
  CMD, FCT_USER, USHRT_MAX, PORT, TCP_MAGIC,
  checksum, packet, readPacket, tcpFrame, FrameReader, commKey,
  decodeTime, encodeTime, stampOf, clockAt, momentOf, cstr,
  readSizes, optionValue, recordSize, readUsers, readAttendance, readRecords,
  attendanceRecord, userRecord,
};
