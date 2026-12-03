/**
 * Secrets a school saves (its AI keys) kept encrypted in School.settingsJson:
 * AES-256-GCM with a key made from the server's SETTINGS_SECRET (or, when
 * that is not set, JWT_SECRET). The settings blob is sent to the school's
 * admins by the general settings page, so it must never hold a key in the
 * clear.
 *
 *   seal('sk-…')   -> 'v1:<base64 of iv | tag | ciphertext>'
 *   open(sealed)   -> 'sk-…', or null when it cannot be read (the server's
 *                     secret changed): the key is then entered again
 *   hint('sk-…')   -> '…abcd', the last four characters, to show
 */
const crypto = require('crypto');

const keyOf = () => crypto.createHash('sha256')
  .update(`ilmforge-settings:${process.env.SETTINGS_SECRET || process.env.JWT_SECRET || 'ilmforge-local'}`)
  .digest();

function seal(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', keyOf(), iv);
  const body = Buffer.concat([c.update(String(plain), 'utf8'), c.final()]);
  return `v1:${Buffer.concat([iv, c.getAuthTag(), body]).toString('base64')}`;
}

function open(sealed) {
  try {
    const m = /^v1:([A-Za-z0-9+/=]+)$/.exec(String(sealed || ''));
    if (!m) return null;
    const raw = Buffer.from(m[1], 'base64');
    if (raw.length < 29) return null;
    const d = crypto.createDecipheriv('aes-256-gcm', keyOf(), raw.subarray(0, 12));
    d.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
  } catch {
    return null;
  }
}

const hint = (plain) => {
  const s = String(plain || '').trim();
  return s.length >= 8 ? `…${s.slice(-4)}` : '…';
};

module.exports = { seal, open, hint };
