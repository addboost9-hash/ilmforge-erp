/**
 * The ways a school takes fees besides its counter, as kept in
 * settingsJson.payment:
 *
 *   wallets.jazzcash  { on, number, title }   the school's JazzCash wallet
 *   wallets.easypaisa { on, number, title }   the school's Easypaisa wallet
 *   wallets.raast     { on, id, title }       its Raast ID (a mobile number or IBAN)
 *   gateways.jazzcash | easypaisa | biller     online connections (onlinePay.service)
 *
 * A parent pays into a wallet or Raast and sends the transaction ID; the
 * school checks it in its own app and approves it. These are printed on the
 * challan; a bill network (1Bill/Kuickpay) adds a consumer number to it.
 */
const WALLETS = {
  jazzcash: { label: 'JazzCash', field: 'number' },
  easypaisa: { label: 'Easypaisa', field: 'number' },
  raast: { label: 'Raast', field: 'id' },
};
const NETWORKS = { '1bill': '1Bill (1Link)', kuickpay: 'Kuickpay' };

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const isMobile = (v) => /^03\d{9}$/.test(v);
const isIban = (v) => /^PK\d{2}[A-Z0-9]{4}\d{16}$/.test(v);

/* Settings as typed -> { wallets, errors } (errors only for wallets turned on). */
function cleanWallets(input = {}) {
  const wallets = {};
  const errors = [];
  for (const [kind, w] of Object.entries(WALLETS)) {
    const x = input?.[kind] || {};
    const title = String(x.title || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    if (w.field === 'id') {
      const raw = String(x.id || '').replace(/[\s-]/g, '').toUpperCase();
      const id = /^PK/.test(raw) ? raw : digits(raw);
      wallets[kind] = { on: !!x.on, id, title };
      if (x.on && !isMobile(id) && !isIban(id)) errors.push(`${w.label}: enter the Raast ID as a mobile number (03XXXXXXXXX) or an IBAN (PK.. 24 characters).`);
    } else {
      const number = digits(x.number);
      wallets[kind] = { on: !!x.on, number, title };
      if (x.on && !isMobile(number)) errors.push(`${w.label}: enter the wallet's mobile number, 11 digits starting 03.`);
    }
    if (x.on && !title) errors.push(`${w.label}: enter the account title as the app shows it.`);
  }
  return { wallets, errors };
}

/* The wallets a parent may pay into. */
function walletsOn(payment) {
  const out = [];
  for (const [kind, w] of Object.entries(WALLETS)) {
    const x = payment?.wallets?.[kind];
    const value = x?.[w.field];
    if (!x?.on || !value) continue;
    if (w.field === 'id' ? !(isMobile(value) || isIban(value)) : !isMobile(value)) continue;
    out.push({ kind, label: w.label, number: value, title: x.title || '' });
  }
  return out;
}

/* The bill network, when it is live (in Test mode no one is told to use it). */
function billerOn(payment) {
  // A network calls the server from the internet: the desktop app cannot be reached.
  if (process.env.ILMFORGE_DESKTOP === '1') return null;
  const b = payment?.gateways?.biller;
  if (!b?.on || b.mode !== 'live' || !b.prefix) return null;
  return { network: b.network || '1bill', label: NETWORKS[b.network] || NETWORKS['1bill'], prefix: String(b.prefix) };
}

const consumerNumber = (prefix, challanNo) => `${prefix}${challanNo}`;

/* What a challan prints besides the bank account. */
const payByFor = (payment) => ({ wallets: walletsOn(payment), biller: billerOn(payment) });

module.exports = { WALLETS, NETWORKS, cleanWallets, walletsOn, billerOn, consumerNumber, payByFor, isMobile, isIban, digits };
