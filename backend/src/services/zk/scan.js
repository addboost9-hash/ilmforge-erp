/**
 * Finding ZKTeco machines on the school network by themselves: every
 * address next to this computer's (its /24, e.g. 192.168.1.1–254) is tried
 * on port 4370, over TCP and, for older machines, UDP; whatever answers as a
 * machine is asked who it is (serial number, model, counts).
 *
 * A few seconds for a whole network. Nothing on the machines is changed.
 */
const os = require('os');
const net = require('net');
const dgram = require('dgram');
const P = require('./protocol');
const { withMachine } = require('./client');

const isPrivate = (ip) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
// Virtual adapters (VirtualBox host-only, Hyper-V / WSL, VPNs) hold no machines.
const VIRTUAL = /virtualbox|vmware|vethernet|hyper-v|wsl|docker|loopback|tailscale|zerotier|hamachi|vpn|tap-|tun/i;

/* This computer's networks: the first three parts of each private address. */
function localNetworks(ifaces = os.networkInterfaces()) {
  const out = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const a of list || []) {
      if (a.family !== 'IPv4' && a.family !== 4) continue;
      if (a.internal || !isPrivate(a.address) || VIRTUAL.test(name)) continue;
      const base = a.address.split('.').slice(0, 3).join('.');
      if (!out.some((n) => n.base === base)) out.push({ base, self: a.address, name });
    }
  }
  const rank = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return out.sort((x, y) => rank(x.self) - rank(y.self)).slice(0, 4);
}

function hostsOf(networks) {
  const out = [];
  for (const n of networks) for (let i = 1; i < 255; i++) { const ip = `${n.base}.${i}`; if (ip !== n.self) out.push(ip); }
  return out;
}

/* "192.168.1.5" or "192.168.1.5:4371" */
function target(h, port) {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?::(\d{1,5}))?$/.exec(String(h).trim());
  return m ? { ip: m[1], port: m[2] ? parseInt(m[2], 10) : port } : null;
}

const tcpOpen = (ip, port, ms) => new Promise((resolve) => {
  const s = net.createConnection({ host: ip, port });
  const done = (v) => { clearTimeout(t); s.destroy(); resolve(v); };
  const t = setTimeout(() => done(false), ms);
  s.once('connect', () => done(true));
  s.once('error', () => done(false));
});

async function pool(items, n, fn) {
  const out = [];
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

/* UDP: "connect" to every address at once and see who answers. */
function udpAnswers(targets, ms) {
  return new Promise((resolve) => {
    const s = dgram.createSocket('udp4');
    const found = new Map();
    s.on('message', (msg, r) => {
      const p = P.readPacket(msg);
      if (p && (p.cmd === P.CMD.ACK_OK || p.cmd === P.CMD.ACK_UNAUTH)) {
        found.set(`${r.address}:${r.port}`, { ip: r.address, port: r.port });
        // Close the session that answer opened.
        try { s.send(P.packet(P.CMD.EXIT, p.session, p.reply), r.port, r.address); } catch { /* fine */ }
      }
    });
    s.on('error', () => { try { s.close(); } catch { /* closed */ } resolve([...found.values()]); });
    s.bind(0, async () => {
      const hello = P.packet(P.CMD.CONNECT, 0, P.USHRT_MAX - 1);
      for (const t of targets) {
        try { s.send(hello, t.port, t.ip); } catch { /* skip */ }
        // A short breath every few: some switches drop a burst.
        if (Math.random() < 0.05) await new Promise((r) => setTimeout(r, 2));
      }
      setTimeout(() => { try { s.close(); } catch { /* closed */ } resolve([...found.values()]); }, ms);
    });
  });
}

/**
 * hosts: addresses to try ("ip" or "ip:port"); by default every address on
 * this computer's networks. key: the machines' communication password.
 * Gives [{ ip, port, udp, serial, model, platform, firmware, mac, users,
 * fingers, records, faces }] and, for a machine with a password not given,
 * { ip, port, needsKey: true }.
 */
async function scan({ hosts = null, port = P.PORT, key = 0, tcpWait = 600, udpWait = 1500, udp = true, networks = null } = {}) {
  const list = (hosts || hostsOf(networks || localNetworks())).map((h) => target(h, port)).filter(Boolean);
  const open = (await pool(list, 64, async (t) => ((await tcpOpen(t.ip, t.port, tcpWait)) ? t : null))).filter(Boolean);
  const seen = new Set(open.map((t) => `${t.ip}:${t.port}`));
  const viaUdp = udp ? (await udpAnswers(list.filter((t) => !seen.has(`${t.ip}:${t.port}`)), udpWait)) : [];
  const hits = [...open.map((t) => ({ ...t, udp: false })), ...viaUdp.map((t) => ({ ...t, udp: true }))];
  const found = await pool(hits, 4, async (t) => {
    try {
      const who = await withMachine({ ip: t.ip, port: t.port, key, udp: t.udp, noUdp: !t.udp, timeout: 4000 }, async (c) => ({ ...(await c.identify()), udp: c.udp }));
      return { ip: t.ip, port: t.port, ...who };
    } catch (e) {
      if (e.code === 'key') return { ip: t.ip, port: t.port, udp: t.udp, needsKey: true };
      // Port 4370 open but not a machine (or busy): left out.
      return null;
    }
  });
  return found.filter(Boolean);
}

module.exports = { scan, localNetworks, hostsOf, target, isPrivate };
