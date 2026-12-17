/**
 * A pretend ZKTeco machine on port 4370's protocol (TCP and UDP), for the
 * tests: it holds users and punches in the machine's own record layouts,
 * gets its tables ready and sends them in parts the way a real machine
 * does, and over TCP cuts its answers into odd pieces, as a network may.
 */
import net from 'net';
import dgram from 'dgram';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const P = require('../../src/services/zk/protocol.js');

const { CMD } = P;

function raw(cmd, session, reply, data = Buffer.alloc(0)) {
  const b = Buffer.alloc(8 + data.length);
  b.writeUInt16LE(cmd, 0);
  b.writeUInt16LE(session, 4);
  b.writeUInt16LE(reply, 6);
  data.copy(b, 8);
  b.writeUInt16LE(P.checksum(b), 2);
  return b;
}

export function makeMachine(opts = {}) {
  const m = {
    serial: 'CQZ7224460123', model: 'K40', platform: 'ZMM220_TFT', mac: '00:17:61:12:34:56', firmware: 'Ver 6.60 Apr 28 2016', fpVersion: '10',
    key: 0, recordSize: 40, userSize: 72, tz: '+05:00', clockOffsetSec: 0, inlineLimit: 1024, udpPart: 1024,
    users: [], records: [], silent: false, dropChunks: 0, fragment: true,
    stats: { commands: [], dataBytes: 0, connects: 0, timeSet: null, restarted: 0 },
    ...opts,
  };
  m.clock = () => P.clockAt(new Date(Date.now() + m.clockOffsetSec * 1000), m.tz);
  m.addPunch = (userId, when, verify = 1) => {
    const at = when instanceof Date ? when : new Date(when);
    const t = P.encodeTime(P.clockAt(new Date(at.getTime() + m.clockOffsetSec * 1000), m.tz));
    const u = m.users.find((x) => String(x.userId) === String(userId));
    m.records.push({ uid: u?.uid ?? Number(userId), userId, verify, time: t, state: 0 });
  };
  m.table = (command) => {
    const body = command === CMD.ATTLOG_RRQ
      ? Buffer.concat(m.records.map((r) => P.attendanceRecord(r, m.recordSize)))
      : Buffer.concat(m.users.map((u) => P.userRecord(u, m.userSize)));
    const head = Buffer.alloc(4);
    head.writeUInt32LE(body.length, 0);
    return Buffer.concat([head, body]);
  };
  return m;
}

/* What the machine answers to one packet: a list of packets. */
function answer(m, conn, pkt) {
  const p = P.readPacket(pkt);
  if (!p) return [];
  m.stats.commands.push(p.cmd);
  if (m.silent) return [];
  const ok = (data) => raw(CMD.ACK_OK, conn.session, p.reply, data);
  if (p.cmd === CMD.CONNECT) {
    m.stats.connects += 1;
    conn.session = 1 + Math.floor(Math.random() * 60000);
    conn.authed = !m.key;
    return [raw(m.key ? CMD.ACK_UNAUTH : CMD.ACK_OK, conn.session, p.reply)];
  }
  if (p.cmd === CMD.AUTH) {
    conn.authed = p.data.equals(P.commKey(m.key, conn.session));
    return [raw(conn.authed ? CMD.ACK_OK : CMD.ACK_UNAUTH, conn.session, p.reply)];
  }
  if (!conn.authed) return [raw(CMD.ACK_UNAUTH, conn.session, p.reply)];
  switch (p.cmd) {
    case CMD.EXIT: conn.exit = true; return [ok()];
    case CMD.OPTIONS_RRQ: {
      const name = P.cstr(p.data);
      const v = { '~SerialNumber': m.serial, '~DeviceName': m.model, '~Platform': m.platform, MAC: m.mac, '~ZKFPVersion': m.fpVersion }[name];
      return [v === undefined ? raw(CMD.ACK_ERROR, conn.session, p.reply) : ok(Buffer.from(`${name}=${v}\0`, 'latin1'))];
    }
    case CMD.GET_VERSION: return [ok(Buffer.from(`${m.firmware}\0`, 'latin1'))];
    case CMD.GET_FREE_SIZES: {
      const d = Buffer.alloc(92);
      d.writeInt32LE(m.users.length, 16); d.writeInt32LE(m.users.length * 2, 24); d.writeInt32LE(m.records.length, 32);
      d.writeInt32LE(3000, 60); d.writeInt32LE(100000, 64);
      d.writeInt32LE(m.faces || 0, 80); d.writeInt32LE(400, 88);
      return [ok(d)];
    }
    case CMD.GET_TIME: { const d = Buffer.alloc(4); d.writeUInt32LE(P.encodeTime(m.clock()), 0); return [ok(d)]; }
    case CMD.SET_TIME: {
      const t = P.decodeTime(p.data.readUInt32LE(0));
      const meant = P.momentOf(t, m.tz);
      m.clockOffsetSec = Math.round((meant.getTime() - Date.now()) / 1000);
      m.stats.timeSet = P.stampOf(t);
      return [ok()];
    }
    case CMD.RESTART: m.stats.restarted += 1; return [ok()];
    case CMD.FREE_DATA: conn.table = null; return [ok()];
    case CMD.PREPARE_BUFFER: {
      const command = p.data.readUInt16LE(1);
      conn.table = m.table(command);
      if (conn.table.length <= m.inlineLimit) return [raw(CMD.DATA, conn.session, p.reply, conn.table)];
      const d = Buffer.alloc(9);
      d.writeUInt32LE(conn.table.length, 1);
      return [ok(d)];
    }
    case CMD.READ_BUFFER: {
      if (!conn.table) return [raw(CMD.ACK_ERROR, conn.session, p.reply)];
      const start = p.data.readInt32LE(0);
      const size = p.data.readInt32LE(4);
      const part = conn.table.subarray(start, start + size);
      if (m.dropChunks > 0) { m.dropChunks -= 1; return []; }
      const head = Buffer.alloc(8);
      head.writeUInt32LE(part.length, 0);
      const out = [raw(CMD.PREPARE_DATA, conn.session, p.reply, head)];
      const step = conn.udp ? m.udpPart : Math.max(1, Math.ceil(part.length / 3));
      for (let at = 0; at < part.length; at += step) out.push(raw(CMD.DATA, conn.session, p.reply, part.subarray(at, at + step)));
      out.push(ok());
      m.stats.dataBytes += part.length;
      return out;
    }
    default: return [raw(CMD.ACK_ERROR, conn.session, p.reply)];
  }
}

/* Start the machine on TCP and UDP (the same port number). */
export async function startMachine(opts = {}) {
  const m = makeMachine(opts);
  const sockets = new Set();
  const tcp = net.createServer((s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
    s.on('error', () => {});
    const conn = { udp: false };
    const reader = new P.FrameReader((pkt) => {
      const bytes = Buffer.concat(answer(m, conn, pkt).map((x) => P.tcpFrame(x)));
      if (!bytes.length) return;
      if (!m.fragment) s.write(bytes);
      else {
        // Cut anywhere: the client must put the packets back together.
        let at = 0;
        while (at < bytes.length) {
          const n = 1 + Math.floor(Math.random() * 700);
          s.write(bytes.subarray(at, at + n));
          at += n;
        }
      }
      if (conn.exit) s.end();
    });
    s.on('data', (d) => reader.push(d));
  });
  await new Promise((r) => tcp.listen(opts.port || 0, '127.0.0.1', r));
  const port = tcp.address().port;
  const udp = dgram.createSocket('udp4');
  const udpConns = new Map();
  udp.on('message', (msg, rinfo) => {
    const k = `${rinfo.address}:${rinfo.port}`;
    if (!udpConns.has(k)) udpConns.set(k, { udp: true });
    for (const x of answer(m, udpConns.get(k), msg)) udp.send(x, rinfo.port, rinfo.address);
  });
  let udpUp = true;
  await new Promise((r, j) => { udp.once('error', () => { udpUp = false; r(); }); udp.bind(port, '127.0.0.1', r); });
  m.port = port;
  m.udpUp = udpUp;
  m.stopTcp = () => new Promise((r) => { sockets.forEach((s) => s.destroy()); tcp.close(() => r()); });
  m.stop = async () => {
    await m.stopTcp().catch(() => {});
    try { udp.close(); } catch { /* closed */ }
  };
  return m;
}
