/**
 * ZKTeco's network protocol (port 4370): the packets match the open
 * implementations that work with real machines (values worked out with
 * pyzk's own formulas), and the client reads a pretend machine over TCP and
 * UDP, in every record layout, with its answers cut into pieces.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { createRequire } from 'module';
import { startMachine } from './fakeZk.mjs';

const require = createRequire(import.meta.url);
const P = require('../../src/services/zk/protocol.js');
const { ZkClient, withMachine } = require('../../src/services/zk/client.js');
const { scan, localNetworks, hostsOf } = require('../../src/services/zk/scan.js');

let machines = [];
afterEach(async () => { await Promise.all(machines.map((m) => m.stop())); machines = []; });
const machine = async (o) => { const m = await startMachine(o); machines.push(m); return m; };

describe('packets, as pyzk builds them', () => {
  it('the communication key', () => {
    expect(P.commKey(0, 1234).toString('hex')).toBe('617d327d');
    expect(P.commKey(123456, 54321).toString('hex')).toBe('297f322d');
    expect(P.commKey(999999, 1).toString('hex')).toBe('23813289');
    expect(P.commKey(4294967295, 65535).toString('hex')).toBe('617d3286');
  });

  it('headers, checksum and the reply number', () => {
    expect(P.packet(1000, 0, 65534).toString('hex')).toBe('e80317fc00000000');
    expect(P.packet(11, 4711, 3, Buffer.from('~SerialNumber\0', 'latin1')).toString('hex')).toBe('0b0086a4671204007e53657269616c4e756d62657200');
    const q = Buffer.alloc(11); q[0] = 1; q.writeUInt16LE(13, 1);
    expect(P.packet(1503, 300, 65533, q).toString('hex')).toBe('df05f4eb2c01feff010d000000000000000000');
  });

  it("the machine's time", () => {
    expect(P.encodeTime({ year: 2026, month: 12, day: 17, hour: 7, minute: 52, second: 10 })).toBe(866533930);
    expect(P.stampOf(P.decodeTime(866533930))).toBe('2026-12-17 07:52:10');
    const t = P.clockAt(new Date('2026-03-01T02:30:00Z'), '+05:00');
    expect(P.stampOf(t)).toBe('2026-03-01 07:30:00');
    expect(P.momentOf(t, '+05:00').toISOString()).toBe('2026-03-01T02:30:00.000Z');
  });

  it('TCP packets put back together from any pieces, skipping noise', () => {
    const got = [];
    const r = new P.FrameReader((p) => got.push(P.readPacket(p)));
    const bytes = Buffer.concat([Buffer.from('noise!'), P.tcpFrame(P.packet(2000, 7, 1)), P.tcpFrame(P.packet(1501, 7, 1, Buffer.alloc(3000, 9))), P.tcpFrame(P.packet(2000, 7, 1))]);
    for (let at = 0; at < bytes.length;) { const n = 1 + Math.floor(Math.random() * 50); r.push(bytes.subarray(at, at + n)); at += n; }
    expect(got.map((p) => p.cmd)).toEqual([2000, 1501, 2000]);
    expect(got[1].data.length).toBe(3000);
  });

  it('records in all three layouts, users in both', () => {
    for (const size of [40, 16, 8]) {
      const body = Buffer.concat([P.attendanceRecord({ uid: 3, userId: '1843', verify: 15, time: 866533930 }, size)]);
      const head = Buffer.alloc(4); head.writeUInt32LE(body.length, 0);
      const out = P.readAttendance(Buffer.concat([head, body]), { count: 1 });
      expect(out.size).toBe(size);
      expect(out.records[0]).toMatchObject({ pin: size === 8 ? '3' : '1843', stamp: '2026-12-17 07:52:10', verify: 15 });
    }
    for (const size of [72, 28]) {
      const body = P.userRecord({ uid: 3, name: 'Ali Raza', userId: '1843', card: 99 }, size);
      const head = Buffer.alloc(4); head.writeUInt32LE(body.length, 0);
      expect(P.readUsers(Buffer.concat([head, body]), 1)[0]).toMatchObject({ uid: 3, userId: '1843', card: 99, name: size === 72 ? 'Ali Raza' : 'Ali Raza'.slice(0, 8) });
    }
  });
});

const punches = (m, n, start = Date.now() - 3600e3) => { for (let i = 0; i < n; i++) m.addPunch(String(100 + (i % 50)), new Date(start + i * 1000)); };

describe('reading a machine', () => {
  it('over TCP: who it is, then every punch (sent in parts), then only the new ones', async () => {
    const m = await machine({ users: [{ uid: 1, userId: '100', name: 'Ali' }] });
    punches(m, 3500); // 140 KB: more than two parts
    const c = await new ZkClient({ ip: '127.0.0.1', port: m.port }).open();
    try {
      expect(await c.identify()).toMatchObject({ serial: 'CQZ7224460123', model: 'K40', firmware: 'Ver 6.60 Apr 28 2016', users: 1, records: 3500 });
      const all = await c.attendance({ count: 3500 });
      expect(all.size).toBe(40);
      expect(all.records).toHaveLength(3500);
      expect(all.records[3499]).toMatchObject({ index: 3499, pin: String(100 + (3499 % 50)) });
      punches(m, 3, Date.now() - 60e3);
      const before = m.stats.dataBytes;
      const tail = await c.attendance({ from: 3500, size: 40 });
      expect(tail.total).toBe(3503);
      expect(tail.records.map((r) => r.index)).toEqual([3500, 3501, 3502]);
      expect(m.stats.dataBytes - before).toBe(3 * 40); // only the new records travelled
      const none = await c.attendance({ from: 3503, size: 40 });
      expect(none.records).toEqual([]);
    } finally { await c.close(); }
  });

  it('a log cleared on the machine is read again from the start', async () => {
    const m = await machine();
    punches(m, 30);
    await withMachine({ ip: '127.0.0.1', port: m.port }, async (c) => {
      m.records.length = 0;
      punches(m, 40); // fewer than before would show as 40 < 50 below
      const r = await c.attendance({ from: 50, size: 40 });
      expect(r.records).toHaveLength(40);
      expect(r.records[0].index).toBe(0);
    });
  });

  it('a communication key: refused without it, works with it', async () => {
    const m = await machine({ key: 123456 });
    await expect(new ZkClient({ ip: '127.0.0.1', port: m.port }).open()).rejects.toMatchObject({ code: 'key' });
    const sn = await withMachine({ ip: '127.0.0.1', port: m.port, key: 123456 }, (c) => c.serialNumber());
    expect(sn).toBe('CQZ7224460123');
  });

  it("reads and sets the machine's clock", async () => {
    const m = await machine({ clockOffsetSec: -1800 });
    await withMachine({ ip: '127.0.0.1', port: m.port }, async (c) => {
      const t = await c.getTime();
      expect(Math.abs(P.momentOf(t, '+05:00').getTime() - (Date.now() - 1800e3))).toBeLessThan(3000);
      await c.setTime(P.clockAt(new Date(), '+05:00'));
    });
    expect(Math.abs(m.clockOffsetSec)).toBeLessThanOrEqual(2);
  });

  it('over UDP (older machines), 16-byte records', async () => {
    const m = await machine({ recordSize: 16, userSize: 28, users: [{ uid: 1, userId: '100', name: 'Ali' }] });
    if (!m.udpUp) return;
    await m.stopTcp(); // UDP only
    punches(m, 900);
    const r = await withMachine({ ip: '127.0.0.1', port: m.port, timeout: 1500 }, async (c) => ({ udp: c.udp, ...(await c.attendance({ count: 900 })), users: await c.users(1) }));
    expect(r.udp).toBe(true);
    expect(r.size).toBe(16);
    expect(r.records).toHaveLength(900);
    expect(r.users[0]).toMatchObject({ userId: '100', name: 'Ali' });
  });

  it('8-byte records get their user numbers from the users', async () => {
    const m = await machine({ recordSize: 8, users: [{ uid: 5, userId: '2041', name: 'Sara' }] });
    m.addPunch('2041', new Date(Date.now() - 1000));
    const r = await withMachine({ ip: '127.0.0.1', port: m.port }, (c) => c.attendance({ count: 1 }));
    expect(r.records[0].pin).toBe('2041');
  });

  it('a lost part is asked for again', async () => {
    const m = await machine({ dropChunks: 1 });
    punches(m, 2000);
    const r = await withMachine({ ip: '127.0.0.1', port: m.port, timeout: 1200 }, (c) => c.attendance({ count: 2000 }));
    expect(r.records).toHaveLength(2000);
  }, 20000);

  it('nothing there, or something that is not a machine: a clear reason, quickly', async () => {
    const m = await machine();
    await m.stop();
    await expect(withMachine({ ip: '127.0.0.1', port: m.port, timeout: 800 }, () => 1)).rejects.toMatchObject({ code: expect.stringMatching(/unreachable|silent/) });
    const quiet = await machine({ silent: true });
    await expect(withMachine({ ip: '127.0.0.1', port: quiet.port, timeout: 800, noUdp: true }, () => 1)).rejects.toMatchObject({ code: 'silent' });
    await expect(new ZkClient({ ip: 'not an address' }).open()).rejects.toMatchObject({ code: 'address' });
  });
});

describe('finding machines', () => {
  it('scans addresses and says who answered', async () => {
    const a = await machine({ serial: 'AAA111', model: 'F18' });
    const b = await machine({ serial: 'BBB222', key: 9 });
    const dead = await machine();
    await dead.stop();
    const found = await scan({ hosts: [`127.0.0.1:${a.port}`, `127.0.0.1:${b.port}`, `127.0.0.1:${dead.port}`], udpWait: 400 });
    expect(found).toEqual(expect.arrayContaining([
      expect.objectContaining({ ip: '127.0.0.1', port: a.port, serial: 'AAA111', model: 'F18' }),
      expect.objectContaining({ port: b.port, needsKey: true }),
    ]));
    expect(found).toHaveLength(2);
  });

  it("this computer's networks: private ones, not virtual adapters", () => {
    const nets = localNetworks({
      Ethernet: [{ family: 'IPv4', address: '192.168.1.20', internal: false }],
      'VirtualBox Host-Only Network': [{ family: 'IPv4', address: '192.168.56.1', internal: false }],
      'vEthernet (WSL)': [{ family: 'IPv4', address: '172.20.0.1', internal: false }],
      'Wi-Fi': [{ family: 'IPv4', address: '10.0.0.7', internal: false }, { family: 'IPv6', address: 'fe80::1', internal: false }],
      Public: [{ family: 'IPv4', address: '8.8.4.4', internal: false }],
    });
    expect(nets.map((n) => n.base)).toEqual(['192.168.1', '10.0.0']);
    const hosts = hostsOf(nets);
    expect(hosts).toHaveLength(2 * 253);
    expect(hosts).not.toContain('192.168.1.20');
  });
});
