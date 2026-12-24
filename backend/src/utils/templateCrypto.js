/**
 * IlmForge — fingerprints made by a USB reader (format "reader": the
 * IlmForge Biometric Connector and IlmForge Desktop), sealed in the database.
 *
 * With BIOMETRIC_TEMPLATE_KEY set (32 bytes, as 64 hex digits or base64) a
 * fingerprint is kept as "enc1:" + base64(iv | tag | AES-256-GCM ciphertext),
 * so a copy of the database (a backup, a leaked dump) holds no usable
 * fingerprint. Without the key it is kept as before (plain base64), and
 * status() says so, for the administrator to see.
 *
 * Wall machines' own fingerprints (formats fp / bio) are not sealed: they are
 * copied back to the machines as they are.
 *
 * Changing or losing the key makes every sealed fingerprint unreadable: the
 * people must then be enrolled again. Keep it with the other server secrets.
 */
const crypto = require('crypto');

const PREFIX = 'enc1:';
let warned = false;

function keyOf() {
  const raw = String(process.env.BIOMETRIC_TEMPLATE_KEY || '').trim();
  if (!raw) return { key: null, problem: null };
  const buf = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64');
  if (buf.length !== 32) return { key: null, problem: 'BIOMETRIC_TEMPLATE_KEY must be 32 bytes (64 hex digits or base64): fingerprints are kept unsealed until it is fixed.' };
  return { key: buf, problem: null };
}

/** { sealed: boolean, problem: string|null } for the administrator. */
function status() {
  const { key, problem } = keyOf();
  return { sealed: !!key, problem };
}

/** A fingerprint (base64) as it is to be stored. */
function seal(plain) {
  const { key, problem } = keyOf();
  if (!key) {
    if (problem && !warned) { warned = true; console.warn(`[biometric] ${problem}`); }
    return plain;
  }
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  const body = Buffer.concat([c.update(Buffer.from(String(plain), 'utf8')), c.final()]);
  return PREFIX + Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
}

const isSealed = (data) => typeof data === 'string' && data.startsWith(PREFIX);

/** The fingerprint (base64) from what is stored; throws if it cannot be read. */
function open(data) {
  if (!isSealed(data)) return data;
  const { key } = keyOf();
  if (!key) throw new Error('This fingerprint is sealed and BIOMETRIC_TEMPLATE_KEY is not set on the server.');
  const all = Buffer.from(data.slice(PREFIX.length), 'base64');
  if (all.length < 29) throw new Error('A sealed fingerprint is damaged.');
  const d = crypto.createDecipheriv('aes-256-gcm', key, all.subarray(0, 12));
  d.setAuthTag(all.subarray(12, 28));
  return Buffer.concat([d.update(all.subarray(28)), d.final()]).toString('utf8');
}

module.exports = { seal, open, status, isSealed, PREFIX };
