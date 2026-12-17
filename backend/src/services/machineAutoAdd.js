/**
 * IlmForge Desktop: a ZKTeco machine that calls this computer (its Cloud
 * Server / ADMS setting points here) is the school's own, so it is added by
 * itself the first time it calls; its punches are saved from then on, and
 * the punches it kept until then arrive with its next upload.
 *
 * Only on the desktop edition with one school (an online server never adds a
 * machine by itself: it cannot know whose it is), only when the school has
 * not turned it off (Attendance settings: autoAdd false), and at most 30
 * machines. Its address is kept too, so it is also read over the network
 * (lanMachines.service.js) when it allows that.
 */
const net = require('net');
const prisma = require('../config/prisma');
const registry = require('./deviceRegistry');
const { readSettings } = require('../utils/schoolSettings');

const SN_RE = /^[A-Za-z0-9_-]{3,40}$/;
const running = new Map();
const isPrivate = (ip) => /^10\./.test(ip) || /^192\.168\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);

async function addNow(sn, { ip = '', model = '' } = {}) {
  const schools = await prisma.school.findMany({ select: { id: true }, take: 2 });
  if (schools.length !== 1) return null;
  const schoolId = schools[0].id;
  const settings = await readSettings(schoolId);
  if (settings.attendanceDevices?.autoAdd === false) return null;
  if (await prisma.biometricDevice.count({ where: { schoolId } }) >= 30) return null;
  const addr = String(ip || '').replace(/^::ffff:/, '');
  const d = await prisma.biometricDevice.create({
    data: {
      schoolId, kind: 'zkteco', deviceType: 'thumb', isActive: true,
      name: `${String(model || 'Fingerprint machine').slice(0, 40)} (…${sn.slice(-4)})`,
      ipAddress: net.isIPv4(addr) && isPrivate(addr) ? addr : null,
    },
  });
  const r = await registry.registerSerial(schoolId, sn, d.id);
  if (r.error) { await prisma.biometricDevice.delete({ where: { id: d.id } }).catch(() => {}); return null; }
  registry.log(sn, { method: 'AUTO', path: 'added', reply: 'OK', note: `Added by itself: it called this computer${addr ? ` from ${addr}` : ''}.` });
  return { schoolId, deviceId: d.id, added: true };
}

/* The machine for a serial number, added first when it is new. */
async function autoAdd(sn, opts = {}) {
  if (process.env.ILMFORGE_DESKTOP !== '1') return null;
  const key = registry.cleanSerial(sn);
  if (!SN_RE.test(key)) return null;
  if (running.has(key)) return running.get(key);
  const p = (async () => (await registry.lookupSerial(key)) || addNow(key, opts))()
    .catch((e) => { console.error('[machines] auto add', e.message); return null; })
    .finally(() => running.delete(key));
  running.set(key, p);
  return p;
}

module.exports = { autoAdd };
