/**
 * Talking to one ZKTeco machine on the school network (port 4370), over TCP
 * or, for older machines, UDP:
 *
 *   const c = await new ZkClient({ ip: '192.168.1.201' }).open();
 *   await c.identify();            // serial number, model, firmware, counts
 *   await c.attendance({ from });  // punches (only the new ones travel)
 *   await c.users();               // who is on it
 *   await c.getTime(); await c.setTime(clock);
 *   await c.close();
 *
 * One question at a time; every wait has a time limit, so a machine that
 * stops answering never holds anything up.
 */
const net = require('net');
const dgram = require('dgram');
const P = require('./protocol');

const { CMD } = P;

class ZkError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const where = (c) => `${c.ip}${c.port === P.PORT ? '' : `:${c.port}`}`;

class ZkClient {
  constructor({ ip, port = P.PORT, key = 0, udp = false, timeout = 5000 } = {}) {
    Object.assign(this, { ip: String(ip || '').trim(), port: Number(port) || P.PORT, key: Number(key) || 0, udp: !!udp, timeout });
    this.session = 0;
    this.reply = P.USHRT_MAX - 1;
    this.queue = [];
    this.waiter = null;
    this.closed = false;
    this.connected = false;
    this.sock = null;
  }

  async open() {
    if (!net.isIP(this.ip)) throw new ZkError('address', `"${this.ip}" is not a network address such as 192.168.1.201.`);
    await (this.udp ? this.openUdp() : this.openTcp());
    let r;
    try {
      r = await this.cmd(CMD.CONNECT);
    } catch (e) {
      this.end();
      throw e.code === 'timeout' ? new ZkError('silent', `Something is at ${where(this)} but it does not answer as a ZKTeco machine${this.udp ? '' : ' over TCP'}.`) : e;
    }
    this.session = r.session;
    if (r.cmd === CMD.ACK_UNAUTH) {
      const a = await this.cmd(CMD.AUTH, P.commKey(this.key, this.session)).catch((e) => { this.end(); throw e; });
      if (a.cmd !== CMD.ACK_OK) {
        this.end();
        throw new ZkError('key', `The machine at ${where(this)} has a communication password (Comm Key${this.key ? '' : ', none was given'}). Enter the number set on the machine: Menu → Comm. → Comm Key.`);
      }
    } else if (r.cmd !== CMD.ACK_OK) {
      this.end();
      throw new ZkError('refused', `The machine at ${where(this)} refused the connection (answer ${r.cmd}).`);
    }
    this.connected = true;
    return this;
  }

  openTcp() {
    return new Promise((resolve, reject) => {
      const s = net.createConnection({ host: this.ip, port: this.port });
      this.sock = s;
      const reader = new P.FrameReader((pkt) => this.take(pkt));
      let up = false;
      const t = setTimeout(() => {
        s.destroy();
        reject(new ZkError('unreachable', `Nothing answers at ${where(this)}. Check the machine is switched on and on the school network (cable or Wi-Fi), and that its IP address is right (Menu → Comm. → Ethernet / Wi-Fi).`));
      }, this.timeout);
      s.once('connect', () => { up = true; clearTimeout(t); s.setNoDelay(true); s.setKeepAlive(true, 10e3); resolve(); });
      s.on('data', (d) => reader.push(d));
      s.on('error', (e) => {
        clearTimeout(t);
        const err = new ZkError(up ? 'closed' : 'unreachable', up
          ? `The connection to ${where(this)} broke (${e.code || e.message}).`
          : `Nothing answers at ${where(this)} (${e.code === 'ECONNREFUSED' ? 'the address answers but not on this port' : e.code || e.message}). Check the machine is switched on and on the school network, and its IP address.`);
        err.cause = e;
        this.fail(err);
        if (!up) reject(err);
      });
      s.on('close', () => this.fail(new ZkError('closed', `The machine at ${where(this)} closed the connection.`)));
      this.send = (pkt) => s.write(P.tcpFrame(pkt));
    });
  }

  openUdp() {
    return new Promise((resolve, reject) => {
      const s = dgram.createSocket('udp4');
      this.sock = s;
      s.on('message', (msg) => this.take(msg));
      s.on('error', (e) => { const err = new ZkError('closed', `UDP to ${where(this)}: ${e.code || e.message}`); this.fail(err); reject(err); });
      // A connected UDP socket hears only this machine.
      s.connect(this.port, this.ip, () => resolve());
      this.send = (pkt) => s.send(pkt);
    });
  }

  take(buf) {
    const p = P.readPacket(buf);
    if (!p) return;
    if (this.waiter) { const w = this.waiter; this.waiter = null; w.resolve(p); return; }
    if (this.queue.length < 512) this.queue.push(p);
  }

  fail(err) {
    if (this.closed) return;
    this.closed = true;
    this.closedWhy = err;
    if (this.waiter) { const w = this.waiter; this.waiter = null; w.reject(err); }
  }

  next(ms = this.timeout) {
    if (this.queue.length) return Promise.resolve(this.queue.shift());
    if (this.closed) return Promise.reject(this.closedWhy || new ZkError('closed', 'The connection is closed.'));
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiter = null; reject(new ZkError('timeout', `The machine at ${where(this)} stopped answering.`)); }, ms);
      this.waiter = { resolve: (p) => { clearTimeout(t); resolve(p); }, reject: (e) => { clearTimeout(t); reject(e); } };
    });
  }

  /* Send a command and take its answer. */
  async cmd(c, data = Buffer.alloc(0), ms = this.timeout) {
    if (this.closed) throw this.closedWhy || new ZkError('closed', 'The connection is closed.');
    this.queue.length = 0;
    this.send(P.packet(c, this.session, this.reply, data));
    const p = await this.next(ms);
    this.reply = p.reply;
    return p;
  }

  async option(name) {
    const r = await this.cmd(CMD.OPTIONS_RRQ, Buffer.from(`${name}\0`, 'latin1'));
    return r.cmd === CMD.ACK_OK ? P.optionValue(r.data) : '';
  }

  serialNumber() { return this.option('~SerialNumber'); }

  async firmware() {
    const r = await this.cmd(CMD.GET_VERSION);
    return r.cmd === CMD.ACK_OK ? P.cstr(r.data) : '';
  }

  async sizes() {
    const r = await this.cmd(CMD.GET_FREE_SIZES);
    if (r.cmd !== CMD.ACK_OK) throw new ZkError('refused', 'The machine did not say how many records it holds.');
    return P.readSizes(r.data);
  }

  /* Who it is: what the office sees when it is found. */
  async identify() {
    const serial = (await this.serialNumber()).toUpperCase();
    const model = await this.option('~DeviceName');
    const platform = await this.option('~Platform');
    const firmware = await this.firmware();
    const mac = await this.option('MAC');
    const fpVersion = await this.option('~ZKFPVersion');
    const sizes = await this.sizes().catch(() => ({}));
    return { serial, model, platform, firmware, mac, fpVersion, ...sizes };
  }

  async getTime() {
    const r = await this.cmd(CMD.GET_TIME);
    if (r.cmd !== CMD.ACK_OK || r.data.length < 4) throw new ZkError('refused', 'The machine did not give its time.');
    return P.decodeTime(r.data.readUInt32LE(0));
  }

  async setTime(clock) {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(P.encodeTime(clock), 0);
    const r = await this.cmd(CMD.SET_TIME, b);
    if (r.cmd !== CMD.ACK_OK) throw new ZkError('refused', 'The machine did not take the new time.');
    return true;
  }

  /* Restart: the machine may go before it answers. */
  async restart() {
    try { await this.cmd(CMD.RESTART, Buffer.alloc(0), 2000); } catch { /* it went */ }
    this.connected = false;
    this.end();
  }

  /* A whole table (punches or users), or its end from byte `from`: the
     machine gets it ready, then sends it in parts. */
  async readBuffer(command, fct = 0, ext = 0, { from = 0 } = {}) {
    const req = Buffer.alloc(11);
    req[0] = 1;
    req.writeUInt16LE(command, 1);
    req.writeInt32LE(fct, 3);
    req.writeInt32LE(ext, 7);
    const r = await this.cmd(CMD.PREPARE_BUFFER, req, Math.max(this.timeout, 15000));
    if (r.cmd === CMD.DATA) return { buf: Buffer.from(r.data), size: r.data.length, from: 0, inline: true };
    if (r.cmd !== CMD.ACK_OK || r.data.length < 5) throw new ZkError('refused', `The machine did not get its records ready (answer ${r.cmd}).`);
    const size = r.data.readUInt32LE(1);
    const MAX = this.udp ? 16 * 1024 : 0xffc0;
    const start = Math.max(0, Math.min(Number(from) || 0, size));
    const parts = [];
    try {
      for (let at = start; at < size; at += MAX) parts.push(await this.readChunk(at, Math.min(MAX, size - at)));
    } finally {
      if (!this.closed) await this.cmd(CMD.FREE_DATA).catch(() => {});
    }
    return { buf: Buffer.concat(parts), size, from: start, inline: false };
  }

  async readChunk(start, size) {
    const ms = Math.max(this.timeout, 10000);
    let last = null;
    for (let tries = 0; tries < 3; tries++) {
      try {
        const req = Buffer.alloc(8);
        req.writeInt32LE(start, 0);
        req.writeInt32LE(size, 4);
        const r = await this.cmd(CMD.READ_BUFFER, req, ms);
        if (r.cmd === CMD.DATA) return Buffer.from(r.data);
        if (r.cmd !== CMD.PREPARE_DATA || r.data.length < 4) throw new ZkError('protocol', `Unexpected answer ${r.cmd} while reading.`);
        const want = r.data.readUInt32LE(0);
        const parts = [];
        let got = 0;
        let acked = false;
        while (got < want) {
          const p = await this.next(ms);
          if (p.cmd === CMD.DATA) { parts.push(Buffer.from(p.data)); got += p.data.length; } else if (p.cmd === CMD.ACK_OK) { acked = true; break; } else throw new ZkError('protocol', `Unexpected answer ${p.cmd} while reading.`);
        }
        if (got < want) throw new ZkError('short', 'Part of the records did not arrive.');
        if (!acked) {
          const a = await this.next(ms);
          if (a.cmd !== CMD.ACK_OK) throw new ZkError('protocol', `Unexpected answer ${a.cmd} after the records.`);
        }
        return Buffer.concat(parts).subarray(0, want);
      } catch (e) {
        last = e;
        if (this.closed) throw e;
      }
    }
    throw last;
  }

  async users(count = 0) {
    const r = await this.readBuffer(CMD.USERTEMP_RRQ, P.FCT_USER);
    return P.readUsers(r.buf, count);
  }

  /**
   * Punches, oldest first: { index, pin, stamp: "YYYY-MM-DD HH:mm:ss" (the
   * machine's clock), verify, state }. With from and size (from an earlier
   * read), only the records from number `from` on travel. total: how many
   * the machine holds now.
   */
  async attendance({ count = 0, from = 0, size = null, users = null } = {}) {
    let list = users;
    const named = async (out) => {
      if (out.size !== 8) return out;
      if (!list) list = await this.users().catch(() => []);
      const byUid = new Map(list.map((u) => [u.uid, u.userId]));
      out.records.forEach((r) => { const raw = r.pin; r.pin = byUid.get(Number(raw)) || raw; });
      return out;
    };
    if (from > 0 && size) {
      const r = await this.readBuffer(CMD.ATTLOG_RRQ, 0, 0, { from: 4 + from * size });
      if (r.inline) {
        const all = P.readAttendance(r.buf, { size });
        return named({ size, total: all.records.length, records: all.records.filter((x) => x.index >= from) });
      }
      if ((r.size - 4) % size === 0 && r.from === 4 + from * size) {
        return named({ size, total: (r.size - 4) / size, records: P.readRecords(r.buf, size, null, from) });
      }
      if ((r.size - 4) % size === 0 && r.size - 4 < from * size) {
        // Fewer records than before: the machine's log was cleared.
        return this.attendance({ count, users: list });
      }
    }
    const r = await this.readBuffer(CMD.ATTLOG_RRQ);
    const out = P.readAttendance(r.buf, { count });
    return named({ size: out.size, total: out.records.length, records: out.records });
  }

  end() {
    this.closed = true;
    try { if (this.udp) this.sock?.close(); else this.sock?.destroy(); } catch { /* gone */ }
  }

  async close() {
    if (this.connected && !this.closed) {
      try { await this.cmd(CMD.EXIT, Buffer.alloc(0), 1500); } catch { /* it is going anyway */ }
    }
    this.connected = false;
    this.end();
  }
}

/* Open, do the work, always close. TCP first; UDP for machines without it. */
async function withMachine(opts, work) {
  let c = new ZkClient(opts);
  try {
    await c.open();
  } catch (e) {
    // UDP only when the address answered but not on TCP (refused, or no
    // protocol answer): an address that does not answer at all will not on UDP.
    const tcpRefused = e.code === 'silent' || (e.code === 'unreachable' && e.cause?.code === 'ECONNREFUSED');
    if (opts.udp || !tcpRefused || opts.noUdp) throw e;
    c = new ZkClient({ ...opts, udp: true });
    try { await c.open(); } catch (e2) { throw ['key', 'refused'].includes(e2.code) ? e2 : e; }
  }
  try {
    return await work(c);
  } finally {
    await c.close();
  }
}

module.exports = { ZkClient, ZkError, withMachine };
