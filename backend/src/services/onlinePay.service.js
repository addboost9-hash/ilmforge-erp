/**
 * Fees paid from outside the school office.
 *
 * 1  Sent by the parent ("claims"): the parent pays into the school's
 *    JazzCash or Easypaisa wallet, its Raast ID or its bank account, then
 *    sends the transaction ID from the parent portal. An accountant checks
 *    it in the school's own app or statement and approves it (the fee is
 *    paid, oldest month first, with a receipt) or rejects it with a reason
 *    the parent sees.
 *
 * 2  Online connections ("gateways"), online IlmForge only:
 *      jazzcash, easypaisa  the parent pays on JazzCash's / Easypaisa's page;
 *                           their signed answer (or Easypaisa's inquiry) pays
 *                           the fee by itself.
 *      biller               1Bill / Kuickpay: the parent pays the challan's
 *                           consumer number from any bank app, ATM or wallet;
 *                           the network asks IlmForge what is due and tells it
 *                           when it is paid.
 *    A connection starts in Test mode: a test payment (Rs 10, not a fee)
 *    must go through before it can be switched to Live, and only Live
 *    connections are offered to parents.
 *
 * Every outside reference (transaction ID, order, authorisation) is written
 * to PaymentRef in the same transaction as the fee payment: the same one can
 * never pay twice. Credentials are sealed (secretBox) and never sent back.
 * Records are PaymentTransaction rows (amountPaisa exact; amount in rupees as
 * the Payment Transactions page has always read it).
 */
const crypto = require('crypto');
const prisma = require('../config/prisma');
const { readSettings, mergeSettings } = require('../utils/schoolSettings');
const { seal, open, hint } = require('../utils/secretBox');
const { pastDate } = require('../utils/pastDate');
const { oldestFirst, applyPayments, bankFor, rs, bad, pkDayOf } = require('./feeCollect.service');
const ways = require('./payWays');
const jazzcash = require('./gateways/jazzcash');
const easypaisa = require('./gateways/easypaisa');
const biller = require('./gateways/biller');

const desktop = () => process.env.ILMFORGE_DESKTOP === '1';
const FINANCE = new Set(['super_admin', 'admin', 'accountant']);

const CLAIMS = {
  claim_jazzcash: { label: 'JazzCash', method: 'jazzcash', wallet: 'jazzcash' },
  claim_easypaisa: { label: 'Easypaisa', method: 'easypaisa', wallet: 'easypaisa' },
  claim_raast: { label: 'Raast', method: 'bank', wallet: 'raast' },
  claim_bank: { label: 'Bank transfer', method: 'bank', wallet: null },
};
const GATEWAYS = {
  jazzcash: { channel: 'gw_jazzcash', label: 'JazzCash', method: 'jazzcash', mod: jazzcash, checkout: true },
  easypaisa: { channel: 'gw_easypaisa', label: 'Easypaisa', method: 'easypaisa', mod: easypaisa, checkout: true },
  biller: { channel: 'gw_biller', label: '1Bill / Kuickpay', method: 'online', mod: biller, checkout: false },
};
const GATEWAY_BY_CHANNEL = Object.fromEntries(Object.entries(GATEWAYS).map(([k, g]) => [g.channel, k]));
const CHANNELS = [...Object.keys(CLAIMS), ...Object.values(GATEWAYS).map((g) => g.channel)];
const channelLabel = (c) => CLAIMS[c]?.label || GATEWAYS[GATEWAY_BY_CHANNEL[c]]?.label || c;

const meta = (t) => { try { return JSON.parse(t?.metadata || '{}') || {}; } catch { return {}; } };
const receiptNo = () => `RCP-${Date.now()}-${crypto.randomInt(1000)}`;
const owedOf = (invoices) => invoices.reduce((t, i) => t + i.dueAmount, 0);
const paisaOf = (t) => (Number.isInteger(t.amountPaisa) ? t.amountPaisa : t.amount * 100);
const dup = (e) => e?.code === 'P2002';

async function duesOf(db, schoolId, studentId) {
  const unpaid = await db.feeInvoice.findMany({ where: { schoolId, studentId, dueAmount: { gt: 0 } } });
  return unpaid.sort(oldestFirst);
}

async function audit(db, schoolId, userId, action, resourceId, details) {
  try {
    await db.auditLog.create({ data: { schoolId, userId: userId || null, action, resource: 'payment_transaction', resourceId: resourceId || null, details: JSON.stringify(details) } });
  } catch { /* the audit never stops a payment */ }
}

/* ── Who may see which student ──────────────────────────────────────── */
async function studentFor(req, studentId) {
  const sid = parseInt(studentId, 10);
  if (!Number.isInteger(sid) || sid <= 0) throw bad('Choose the student.');
  const student = await prisma.student.findFirst({
    where: { id: sid, schoolId: req.schoolId, deletedAt: null },
    select: { id: true, name: true, rollNo: true, fatherName: true, campusId: true, userId: true, emergencyPhone: true, class: { select: { name: true } }, section: { select: { name: true } } },
  });
  if (!student) throw bad('Student not found.', 404);
  const role = req.user?.role;
  if (role === 'parent') {
    const parent = await prisma.parent.findFirst({ where: { schoolId: req.schoolId, userId: req.user.id }, select: { id: true } });
    const link = parent && await prisma.parentStudent.findFirst({ where: { schoolId: req.schoolId, parentId: parent.id, studentId: sid } });
    if (!link) throw bad('This student is not linked to your account.', 403);
  } else if (role === 'student') {
    if (student.userId !== req.user.id) throw bad('You can only see your own fees.', 403);
  } else if (!FINANCE.has(role)) {
    throw bad('Only the parent or the school office can do this.', 403);
  }
  return student;
}

/* ── Settings (admin) ───────────────────────────────────────────────── */
function credsOf(payment, name) {
  const g = payment?.gateways?.[name] || {};
  const out = {};
  for (const f of GATEWAYS[name].mod.CREDENTIALS) out[f.key] = f.secret ? (g[`${f.key}Enc`] ? open(g[`${f.key}Enc`]) : null) : (g[f.key] || '');
  return out;
}
function missingOf(g, name) {
  return GATEWAYS[name].mod.CREDENTIALS
    .filter((f) => (f.secret ? !(g?.[`${f.key}Enc`] && open(g[`${f.key}Enc`]) !== null) : !g?.[f.key]))
    .map((f) => f.label);
}

/* The addresses to give JazzCash, Easypaisa or the bill network. */
function apiBase(req) {
  const env = process.env.PUBLIC_API_URL || process.env.RENDER_EXTERNAL_URL;
  return env ? env.replace(/\/+$/, '') : `${req.protocol}://${req.get('host')}`;
}
function endpoints(base, schoolId) {
  const p = `${base}/api/v1/pay`;
  return {
    jazzcash: { returnUrl: `${p}/jazzcash/${schoolId}/return`, ipnUrl: `${p}/jazzcash/${schoolId}/ipn` },
    // Easypaisa's return address goes with each payment; only the IPN is set with Easypaisa.
    easypaisa: { returnUrl: `${p}/easypaisa/${schoolId}/return`, ipnUrl: `${p}/easypaisa/${schoolId}/ipn` },
    biller: { inquiryUrl: `${p}/biller/${schoolId}/inquiry`, paymentUrl: `${p}/biller/${schoolId}/payment` },
  };
}

async function settingsFor(schoolId, base) {
  const payment = (await readSettings(schoolId)).payment || {};
  const urls = endpoints(base, schoolId);
  const gateways = {};
  for (const [name, G] of Object.entries(GATEWAYS)) {
    const g = payment.gateways?.[name] || {};
    gateways[name] = {
      label: G.label,
      on: !!g.on,
      mode: g.mode === 'live' ? 'live' : 'sandbox',
      network: name === 'biller' ? (g.network || '1bill') : undefined,
      credentials: G.mod.CREDENTIALS.map(({ key, label, secret }) => ({
        key, label, secret,
        value: secret ? undefined : (g[key] || ''),
        set: secret ? !!g[`${key}Enc`] : undefined,
        hint: secret ? (g[`${key}Hint`] || '') : undefined,
        unreadable: secret && g[`${key}Enc`] ? open(g[`${key}Enc`]) === null : undefined,
      })),
      missing: missingOf(g, name),
      tested: g.tested || {},
      urls: name === 'easypaisa' ? { ipnUrl: urls.easypaisa.ipnUrl } : urls[name],
    };
  }
  return {
    wallets: ways.cleanWallets(payment.wallets || {}).wallets,
    bank: bankFor(payment, null),
    gateways,
    networks: ways.NETWORKS,
    desktop: desktop(),
  };
}

async function saveGateway({ schoolId, userId, name, body, base }) {
  const G = GATEWAYS[name];
  if (!G) throw bad('Unknown connection.', 404);
  if (desktop()) throw bad('Online connections work in Daffodils ERP online only: JazzCash, Easypaisa and the bill networks cannot reach a school computer.');
  const s = await readSettings(schoolId);
  const payment = s.payment || {};
  const prev = payment.gateways?.[name] || {};
  const next = { ...prev };
  const changed = [];
  for (const f of G.mod.CREDENTIALS) {
    const v = body?.[f.key];
    if (v === undefined || v === null) continue;
    const t = String(v).trim();
    if (f.secret) {
      if (t) { next[`${f.key}Enc`] = seal(t); next[`${f.key}Hint`] = hint(t); changed.push(f.key); }
    } else if (t.slice(0, 80) !== (prev[f.key] || '')) {
      next[f.key] = t.slice(0, 80);
      changed.push(f.key);
    }
  }
  if (name === 'biller') {
    if (body?.network !== undefined) next.network = ways.NETWORKS[body.network] ? body.network : '1bill';
    if (next.prefix && !/^\d{1,10}$/.test(next.prefix)) throw bad('The biller prefix is the digits the network gave the school (up to 10 digits).');
  }
  if (name === 'easypaisa' && body?.hashKey && ![16, 24, 32].includes(String(body.hashKey).trim().length)) {
    throw bad('The Easypaisa Hash Key must be 16, 24 or 32 characters long, exactly as Easypaisa gave it.');
  }
  if (body?.on !== undefined) next.on = !!body.on;
  if (body?.mode === 'live' && prev.mode !== 'live') {
    if (!next.tested?.sandbox && !next.tested?.live) {
      throw bad(name === 'biller'
        ? 'Live is allowed after the network\'s test payment has reached Daffodils ERP (see "Tested" above).'
        : 'Make a test payment first (Rs 10, Test mode). Live is allowed once one has gone through.');
    }
    next.mode = 'live';
  } else if (body?.mode === 'sandbox') next.mode = 'sandbox';
  next.mode = next.mode === 'live' ? 'live' : 'sandbox';
  const miss = missingOf(next, name);
  if (next.on && miss.length) throw bad(`Fill in ${miss.join(', ')} first.`);
  next.updatedAt = new Date().toISOString();
  next.updatedBy = userId || null;
  await mergeSettings(schoolId, { payment: { ...payment, gateways: { ...(payment.gateways || {}), [name]: next } } });
  await audit(prisma, schoolId, userId, 'PAYMENT_GATEWAY_SAVED', null, { gateway: name, on: !!next.on, mode: next.mode, changed });
  return (await settingsFor(schoolId, base)).gateways[name];
}

async function markTested(schoolId, name, mode) {
  const s = await readSettings(schoolId);
  const payment = s.payment || {};
  const g = payment.gateways?.[name] || {};
  const tested = { ...(g.tested || {}), [mode === 'live' ? 'live' : 'sandbox']: new Date().toISOString() };
  await mergeSettings(schoolId, { payment: { ...payment, gateways: { ...(payment.gateways || {}), [name]: { ...g, tested } } } });
}

/* What the school takes, for the office (no credentials). */
async function statusFor(schoolId) {
  const payment = (await readSettings(schoolId)).payment || {};
  return {
    bank: !!bankFor(payment, null) || Object.keys(payment.campusBanks || {}).length > 0,
    wallets: ways.walletsOn(payment).map((w) => ({ kind: w.kind, label: w.label, number: w.number })),
    gateways: Object.entries(GATEWAYS).map(([name, G]) => {
      const g = payment.gateways?.[name] || {};
      return { name, label: G.label, on: !!g.on && !missingOf(g, name).length, mode: g.mode === 'live' ? 'live' : 'sandbox' };
    }),
    desktop: desktop(),
  };
}

/* ── What a parent can use ──────────────────────────────────────────── */
function claimView(t, student) {
  const m = meta(t);
  return {
    id: t.id, channel: t.channel, label: channelLabel(t.channel), kind: CLAIMS[t.channel] ? 'claim' : 'online',
    amount: paisaOf(t), ref: t.providerRef || t.transactionNo, status: t.status,
    paidOn: m.paidOn || (t.paidAt ? pkDayOf(t.paidAt) : null), sender: m.sender || '', note: t.notes || '',
    reason: t.failureReason || '', problem: m.problem || '', excess: m.excess || 0, receiptNo: m.receiptNo || '',
    test: !!m.test, sentAt: t.createdAt, decidedAt: t.paidAt || t.failedAt || null,
    student: student ? { id: student.id, name: student.name, rollNo: student.rollNo || '', className: [student.class?.name, student.section?.name].filter(Boolean).join(' - '), fatherName: student.fatherName || '' } : undefined,
  };
}

async function waysFor(schoolId, student) {
  const payment = (await readSettings(schoolId)).payment || {};
  const invoices = await duesOf(prisma, schoolId, student.id);
  const wallets = ways.walletsOn(payment);
  const bank = bankFor(payment, student.campusId);
  const online = desktop() ? [] : ['jazzcash', 'easypaisa']
    .filter((n) => { const g = payment.gateways?.[n]; return g?.on && g.mode === 'live' && !missingOf(g, n).length; })
    .map((n) => ({ gateway: n, label: GATEWAYS[n].label }));
  let network = null;
  const b = ways.billerOn(payment);
  if (b) {
    const ch = await prisma.feeChallan.findFirst({ where: { schoolId, studentId: student.id, status: { in: ['open', 'part_paid'] } }, orderBy: { createdAt: 'desc' } });
    network = {
      ...b,
      consumer: ch ? ways.consumerNumber(b.prefix, ch.challanNo) : null,
      challanNo: ch?.challanNo || null,
      amount: ch ? ch.amount - ch.paidAmount : null,
      lateFee: ch?.lateFee || 0,
      dueDate: ch ? pkDayOf(ch.dueDate) : null,
    };
  }
  const recent = await prisma.paymentTransaction.findMany({
    where: { schoolId, studentId: student.id, channel: { in: CHANNELS }, NOT: { purpose: 'test' } },
    orderBy: { createdAt: 'desc' }, take: 10,
  });
  const claimChannels = [
    ...wallets.map((w) => ({ channel: `claim_${w.kind}`, label: w.label })),
    ...(bank ? [{ channel: 'claim_bank', label: 'Bank transfer' }] : []),
  ];
  return {
    student: { id: student.id, name: student.name, className: [student.class?.name, student.section?.name].filter(Boolean).join(' - ') },
    due: owedOf(invoices),
    invoices: invoices.map((i) => ({ id: i.id, feeTitle: i.feeTitle, month: i.month, year: i.year, due: i.dueAmount })),
    bank, wallets, online, network, claimChannels,
    payments: recent.filter((t) => !(GATEWAY_BY_CHANNEL[t.channel] && t.status === 'pending' && Date.now() - t.createdAt.getTime() > 864e5)).map((t) => claimView(t)),
  };
}

/* ── 1  Sent by the parent ──────────────────────────────────────────── */
const cleanRef = (v) => String(v || '').replace(/[\s-]/g, '').toUpperCase();

async function createClaim({ schoolId, user, student, channel, amount, ref, paidOn, sender, note }) {
  const C = CLAIMS[channel];
  if (!C) throw bad('Choose how you paid.');
  const payment = (await readSettings(schoolId)).payment || {};
  if (C.wallet && !ways.walletsOn(payment).some((w) => w.kind === C.wallet)) throw bad(`The school does not take fees by ${C.label}.`);
  if (!C.wallet && !bankFor(payment, student.campusId)) throw bad('The school has no bank account for transfers.');
  const tid = cleanRef(ref);
  if (!/^[A-Z0-9]{6,40}$/.test(tid)) throw bad('Enter the transaction ID exactly as your app or bank shows it (letters and digits).');
  const amt = Number(amount);
  if (!Number.isInteger(amt) || amt < 100) throw bad('Enter the amount you sent.');
  const when = pastDate(paidOn, { label: 'Payment date' });
  if (when.error) throw bad(when.error);
  if (Date.now() - when.date.getTime() > 90 * 864e5) throw bad('Payments older than 90 days are recorded by the school office.');
  const owed = owedOf(await duesOf(prisma, schoolId, student.id));
  if (owed <= 0) throw bad(`${student.name} has no fee due.`);
  if (amt > owed) throw bad(`${rs(amt)} is more than ${student.name} owes (${rs(owed)}).`);
  const used = await prisma.paymentRef.findFirst({ where: { schoolId, channel, ref: tid } });
  if (used) throw bad('This transaction ID has already paid a fee.', 409);
  const waiting = await prisma.paymentTransaction.findFirst({ where: { schoolId, channel, providerRef: tid, status: 'pending' } });
  if (waiting) throw bad('This transaction ID was already sent and is waiting for the school to check it.', 409);
  const pending = await prisma.paymentTransaction.count({ where: { schoolId, studentId: student.id, channel: { in: Object.keys(CLAIMS) }, status: 'pending' } });
  if (pending >= 5) throw bad('Five payments are already waiting for the school to check. Wait for those first.', 429);
  const t = await prisma.paymentTransaction.create({
    data: {
      schoolId, campusId: student.campusId ?? null, studentId: student.id,
      transactionNo: `CLM-${schoolId}-${Date.now().toString(36).toUpperCase()}${crypto.randomInt(36 ** 3).toString(36).toUpperCase()}`,
      amount: Math.round(amt / 100), amountPaisa: amt, status: 'pending',
      paymentMethod: C.method, provider: 'parent', providerRef: tid, channel, purpose: 'fee_payment',
      notes: note ? String(note).replace(/\s+/g, ' ').trim().slice(0, 200) : null,
      metadata: JSON.stringify({ kind: 'claim', paidOn: pkDayOf(when.date), sender: String(sender || '').replace(/[^\d+]/g, '').slice(0, 15) }),
      initiatedBy: user?.id || null,
    },
  });
  await audit(prisma, schoolId, user?.id, 'PAYMENT_CLAIM_SENT', t.id, { channel, ref: tid, amount: amt, studentId: student.id });
  return claimView(t);
}

async function queue({ schoolId, status = 'pending' }) {
  const where = { schoolId, channel: { in: CHANNELS }, NOT: { purpose: 'test' } };
  if (status === 'pending') where.status = 'pending';
  else where.status = { in: ['paid', 'failed', 'refunded'] };
  const found = await prisma.paymentTransaction.findMany({ where, orderBy: { createdAt: status === 'pending' ? 'asc' : 'desc' }, take: 300 });
  // An online payment the parent opened and left is not work for anyone:
  // only one the gateway answered "waiting", or whose amount differed, is shown.
  const rows = found.filter((r) => status !== 'pending' || CLAIMS[r.channel] || meta(r).problem || meta(r).lastMessage).slice(0, 200);
  const ids = [...new Set(rows.map((r) => r.studentId).filter(Boolean))];
  const [students, owed] = await Promise.all([
    prisma.student.findMany({ where: { schoolId, id: { in: ids } }, select: { id: true, name: true, rollNo: true, fatherName: true, class: { select: { name: true } }, section: { select: { name: true } } } }),
    prisma.feeInvoice.groupBy({ by: ['studentId'], where: { schoolId, studentId: { in: ids }, dueAmount: { gt: 0 } }, _sum: { dueAmount: true } }),
  ]);
  const sById = new Map(students.map((s) => [s.id, s]));
  const oById = new Map(owed.map((o) => [o.studentId, o._sum.dueAmount || 0]));
  return rows.map((r) => ({ ...claimView(r, sById.get(r.studentId)), owed: oById.get(r.studentId) || 0, gateway: GATEWAY_BY_CHANNEL[r.channel] || null }));
}

async function notifyPaid(schoolId, studentId, amount, lines, receipt) {
  try {
    const { sendFeePaidNotification } = require('./whatsapp.service');
    const [student, school] = await Promise.all([
      prisma.student.findFirst({ where: { id: studentId, schoolId }, select: { name: true, fatherName: true, emergencyPhone: true, class: { select: { name: true } } } }),
      prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }),
    ]);
    if (!student?.emergencyPhone) return;
    const paid = (lines || []).filter((l) => l.paid > 0);
    await sendFeePaidNotification({
      schoolId, parentPhone: student.emergencyPhone, parentName: student.fatherName, studentName: student.name, className: student.class?.name,
      feeTitle: paid.length > 1 ? 'Fee' : paid[0]?.feeTitle || 'Fee', amount: amount / 100, month: paid.map((l) => l.period).join(', '),
      receiptNo: receipt, schoolName: school?.name || 'School',
    });
  } catch { /* a message that cannot be sent does not undo the payment */ }
}

async function approveClaim({ schoolId, userId, id, amount, paidOn }) {
  const claim = await prisma.paymentTransaction.findFirst({ where: { id, schoolId, channel: { in: Object.keys(CLAIMS) } } });
  if (!claim) throw bad('Payment not found.', 404);
  if (claim.status !== 'pending') throw bad(`This payment was already ${claim.status === 'paid' ? 'approved' : 'rejected'}.`, 409);
  const m = meta(claim);
  const amt = amount === undefined || amount === null || amount === '' ? paisaOf(claim) : Number(amount);
  if (!Number.isInteger(amt) || amt <= 0) throw bad('Enter the amount that reached the school.');
  const when = pastDate(paidOn || m.paidOn, { label: 'Payment date' });
  if (when.error) throw bad(when.error);
  const C = CLAIMS[claim.channel];
  const receipt = receiptNo();
  let lines;
  try {
    lines = await prisma.$transaction(async (tx) => {
      const { count } = await tx.paymentTransaction.updateMany({
        where: { id, schoolId, status: 'pending' },
        data: { status: 'paid', paidAt: when.date, processedBy: userId || null, amountPaisa: amt, amount: Math.round(amt / 100), metadata: JSON.stringify({ ...m, receiptNo: receipt, approvedAmount: amt }) },
      });
      if (count !== 1) throw bad('Someone else checked this payment just now.', 409);
      await tx.paymentRef.create({ data: { schoolId, channel: claim.channel, ref: claim.providerRef, transactionId: id } });
      const invoices = await duesOf(tx, schoolId, claim.studentId);
      const owed = owedOf(invoices);
      if (amt > owed) throw bad(`${rs(amt)} is more than the student owes now (${rs(owed)}). Approve ${rs(owed)} and return the rest to the parent.`);
      const out = await applyPayments(tx, {
        schoolId, studentId: claim.studentId, invoices, amount: amt,
        payment: {
          method: C.method, receivedBy: userId || null, notifiedVia: 'whatsapp', receiptNo: receipt, paymentDate: when.date,
          transactionRef: `${C.label} ${claim.providerRef}`.slice(0, 60), remarks: `${C.label} transaction ${claim.providerRef}, sent by the parent`,
        },
      });
      await tx.auditLog.create({ data: { schoolId, userId: userId || null, action: 'PAYMENT_CLAIM_APPROVED', resource: 'payment_transaction', resourceId: id, details: JSON.stringify({ channel: claim.channel, ref: claim.providerRef, amount: amt, receiptNo: receipt, paidOn: pkDayOf(when.date) }) } });
      return out;
    });
  } catch (e) {
    if (dup(e)) throw bad(`Transaction ID ${claim.providerRef} has already paid a fee. Reject this one.`, 409);
    throw e;
  }
  notifyPaid(schoolId, claim.studentId, amt, lines, receipt);
  return { receiptNo: receipt, amount: amt, lines: lines.filter((l) => l.paid > 0) };
}

/* Reject a claim, or close an online payment that was never finished. */
async function decline({ schoolId, userId, id, reason }) {
  const why = String(reason || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (!why) throw bad('Write the reason: the parent sees it.');
  const t = await prisma.paymentTransaction.findFirst({ where: { id, schoolId, channel: { in: CHANNELS } } });
  if (!t) throw bad('Payment not found.', 404);
  const { count } = await prisma.paymentTransaction.updateMany({ where: { id, schoolId, status: 'pending' }, data: { status: 'failed', failedAt: new Date(), failureReason: why, processedBy: userId || null } });
  if (count !== 1) throw bad('This payment was already decided.', 409);
  await audit(prisma, schoolId, userId, CLAIMS[t.channel] ? 'PAYMENT_CLAIM_REJECTED' : 'ONLINE_PAYMENT_CLOSED', id, { channel: t.channel, ref: t.providerRef || t.transactionNo, reason: why });
  return { ok: true };
}

/* ── 2  Online connections ──────────────────────────────────────────── */
const orderRef = (schoolId) => `IF${schoolId.toString(36)}${Date.now().toString(36)}${crypto.randomInt(36 ** 3).toString(36)}`.toUpperCase().slice(0, 20);

async function startCheckout({ schoolId, base, name, student, amount, user, test, back }) {
  const G = GATEWAYS[name];
  if (!G?.checkout) throw bad('Unknown payment method.', 404);
  if (desktop()) throw bad('Online payment works in Daffodils ERP online only.');
  const payment = (await readSettings(schoolId)).payment || {};
  const g = payment.gateways?.[name] || {};
  if (missingOf(g, name).length) throw bad(`${G.label} is not set up yet.`);
  if (!test && !(g.on && g.mode === 'live')) throw bad(`The school does not take ${G.label} online payments yet.`);
  let amt = 1000;
  if (!test) {
    const owed = owedOf(await duesOf(prisma, schoolId, student.id));
    if (owed <= 0) throw bad(`${student.name} has no fee due.`);
    amt = amount === undefined || amount === null || amount === '' ? owed : Number(amount);
    if (!Number.isInteger(amt) || amt < 1000) throw bad('The least that can be paid online is Rs 10.');
    if (amt > owed) throw bad(`${rs(amt)} is more than ${student.name} owes (${rs(owed)}).`);
  }
  const ref = orderRef(schoolId);
  const mode = g.mode === 'live' ? 'live' : 'sandbox';
  const t = await prisma.paymentTransaction.create({
    data: {
      schoolId, campusId: student?.campusId ?? null, studentId: student?.id ?? null, transactionNo: ref,
      amount: Math.round(amt / 100), amountPaisa: amt, status: 'pending', paymentMethod: G.method, provider: name, channel: G.channel,
      purpose: test ? 'test' : 'fee_payment', metadata: JSON.stringify({ kind: 'checkout', test: !!test, mode, back: back || '' }), initiatedBy: user?.id || null,
    },
  });
  const creds = credsOf(payment, name);
  const urls = endpoints(base, schoolId)[name];
  const form = name === 'jazzcash'
    ? jazzcash.checkout(creds, { ref, amountPaisa: amt, description: test ? 'Daffodils ERP test payment' : `School fee ${student.name}`, billRef: ref, returnUrl: urls.returnUrl, studentRef: student ? String(student.id) : 'TEST' }, mode)
    : easypaisa.checkout(creds, { ref, amountPaisa: amt, returnUrl: `${urls.returnUrl}/${ref}`, mobile: student?.emergencyPhone || '' }, mode);
  await audit(prisma, schoolId, user?.id, test ? 'ONLINE_PAYMENT_TEST_STARTED' : 'ONLINE_PAYMENT_STARTED', t.id, { gateway: name, ref, amount: amt, mode });
  return { ref, amount: amt, mode, form };
}

/*
 * The result of an online payment, from any source (the browser coming back,
 * a payment notification, an inquiry). Safe to call any number of times.
 */
async function settle({ schoolId, name, ref, outcome, amountPaisa, providerRef, message }) {
  const G = GATEWAYS[name];
  const t = await prisma.paymentTransaction.findFirst({ where: { schoolId, transactionNo: String(ref || ''), channel: G.channel } });
  if (!t) return { found: false, status: 'unknown' };
  const m = meta(t);
  if (t.status !== 'pending') return { found: true, status: t.status, t, meta: m };
  if (outcome === 'invalid') {
    await audit(prisma, schoolId, null, 'ONLINE_PAYMENT_BAD_SIGNATURE', t.id, { gateway: name, ref });
    return { found: true, status: 'pending', t, meta: m };
  }
  if (outcome === 'waiting' || outcome === 'unknown') {
    await prisma.paymentTransaction.updateMany({ where: { id: t.id, status: 'pending' }, data: { metadata: JSON.stringify({ ...m, lastMessage: String(message || 'Not paid yet').slice(0, 200) }) } });
    return { found: true, status: 'pending', t, meta: m };
  }
  if (outcome === 'failed') {
    await prisma.paymentTransaction.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'failed', failedAt: new Date(), failureReason: String(message || 'Not paid').slice(0, 200), providerRef: providerRef || t.providerRef } });
    return { found: true, status: 'failed', t, meta: m };
  }
  // Paid.
  const expected = paisaOf(t);
  if (amountPaisa !== expected) {
    const problem = `${G.label} reported ${rs(amountPaisa || 0)}, the order was for ${rs(expected)}. Check it in the ${G.label} merchant portal.`;
    await prisma.paymentTransaction.updateMany({ where: { id: t.id, status: 'pending' }, data: { metadata: JSON.stringify({ ...m, problem }) } });
    await audit(prisma, schoolId, null, 'ONLINE_PAYMENT_AMOUNT_DIFFERS', t.id, { gateway: name, ref, reported: amountPaisa, expected });
    return { found: true, status: 'pending', t, meta: { ...m, problem } };
  }
  if (m.test) {
    const { count } = await prisma.paymentTransaction.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'paid', paidAt: new Date(), providerRef: providerRef || null } });
    if (count === 1) {
      await markTested(schoolId, name, m.mode);
      await audit(prisma, schoolId, null, 'ONLINE_PAYMENT_TEST_PASSED', t.id, { gateway: name, ref, mode: m.mode });
    }
    return { found: true, status: 'paid', t, meta: m };
  }
  const receipt = receiptNo();
  let lines = [];
  let excess = 0;
  try {
    const done = await prisma.$transaction(async (tx) => {
      const { count } = await tx.paymentTransaction.updateMany({ where: { id: t.id, status: 'pending' }, data: { status: 'paid', paidAt: new Date(), providerRef: providerRef || null } });
      if (count !== 1) return null; // the other notice got here first
      await tx.paymentRef.create({ data: { schoolId, channel: G.channel, ref: t.transactionNo, transactionId: t.id } });
      const invoices = await duesOf(tx, schoolId, t.studentId);
      const pay = Math.min(expected, owedOf(invoices));
      const extra = expected - pay;
      const out = pay > 0 ? await applyPayments(tx, {
        schoolId, studentId: t.studentId, invoices, amount: pay,
        payment: {
          method: G.method, receivedBy: null, notifiedVia: 'whatsapp', receiptNo: receipt, paymentDate: new Date(),
          transactionRef: `${G.label} ${providerRef || t.transactionNo}`.slice(0, 60), remarks: `${G.label} online payment ${t.transactionNo}`,
        },
      }) : [];
      await tx.paymentTransaction.update({
        where: { id: t.id },
        data: { metadata: JSON.stringify({ ...m, receiptNo: receipt, ...(extra ? { excess: extra, problem: `${rs(extra)} more than the fee due was paid (the fee was paid another way meanwhile). Return it to the parent or keep it for next month.` } : {}) }) },
      });
      await tx.auditLog.create({ data: { schoolId, userId: null, action: 'ONLINE_FEE_PAID', resource: 'payment_transaction', resourceId: t.id, details: JSON.stringify({ gateway: name, ref: t.transactionNo, providerRef, amount: expected, applied: pay, excess: extra, receiptNo: receipt }) } });
      return { out, extra };
    });
    if (!done) return { found: true, status: 'paid', t, meta: m };
    lines = done.out;
    excess = done.extra;
  } catch (e) {
    if (dup(e)) return { found: true, status: 'paid', t, meta: m };
    throw e;
  }
  notifyPaid(schoolId, t.studentId, expected - excess, lines, receipt);
  return { found: true, status: 'paid', t, meta: { ...m, receiptNo: receipt }, receiptNo: receipt };
}

/* Ask Easypaisa about an order (a notice, the browser coming back, or the office). */
async function easypaisaCheck(schoolId, ref) {
  const payment = (await readSettings(schoolId)).payment || {};
  const t = await prisma.paymentTransaction.findFirst({ where: { schoolId, transactionNo: String(ref || ''), channel: 'gw_easypaisa' } });
  if (!t) return { found: false, status: 'unknown' };
  const r = await easypaisa.inquire(credsOf(payment, 'easypaisa'), t.transactionNo, meta(t).mode);
  return settle({ schoolId, name: 'easypaisa', ref: t.transactionNo, ...r });
}

/* ── 1Bill / Kuickpay: the network's two calls ──────────────────────── */
async function billerSetup(schoolId) {
  const payment = (await readSettings(schoolId)).payment || {};
  const g = payment.gateways?.biller || {};
  return { g, creds: credsOf(payment, 'biller'), payment };
}

async function billerInquiry(schoolId, req) {
  const { g, creds } = await billerSetup(schoolId);
  if (!g.on || desktop()) return { http: 503, body: biller.inquiryAnswer({ code: biller.CODES.failed }) };
  if (!biller.signedIn(req, creds)) return { http: 401, body: biller.inquiryAnswer({ code: biller.CODES.invalid }) };
  const no = biller.challanOf(req.body?.consumer_number, g.prefix);
  const ch = no && await prisma.feeChallan.findFirst({ where: { schoolId, challanNo: no } });
  if (!ch) return { http: 200, body: biller.inquiryAnswer({ code: biller.CODES.notFound }) };
  if (['cancelled', 'replaced'].includes(ch.status)) return { http: 200, body: biller.inquiryAnswer({ code: biller.CODES.blocked }) };
  const student = await prisma.student.findFirst({ where: { id: ch.studentId, schoolId }, select: { name: true } });
  const due = pkDayOf(ch.dueDate);
  const month = `${due.slice(2, 4)}${due.slice(5, 7)}`;
  if (ch.status === 'paid') {
    return { http: 200, body: biller.inquiryAnswer({ name: student?.name, status: 'P', dueDate: due, amountWithin: 0, amountAfter: 0, billingMonth: month, paidOn: ch.paidOn ? pkDayOf(ch.paidOn) : '', amountPaid: ch.paidAmount, authId: ch.bankRef || '' }) };
  }
  const left = Math.max(0, ch.amount - ch.paidAmount);
  return { http: 200, body: biller.inquiryAnswer({ name: student?.name, status: 'U', dueDate: due, amountWithin: left, amountAfter: left + (ch.lateFee || 0), billingMonth: month }) };
}

async function billerPayment(schoolId, req) {
  const { g, creds } = await billerSetup(schoolId);
  const A = biller.paymentAnswer;
  if (!g.on || desktop()) return { http: 503, body: A(biller.CODES.failed) };
  if (!biller.signedIn(req, creds)) return { http: 401, body: A(biller.CODES.invalid) };
  const p = biller.readPayment(req.body);
  if (!p.ok) return { http: 200, body: A(biller.CODES.invalid) };
  const no = biller.challanOf(p.consumer, g.prefix);
  const ch = no && await prisma.feeChallan.findFirst({ where: { schoolId, challanNo: no } });
  if (!ch) return { http: 200, body: A(biller.CODES.notFound) };
  const seen = await prisma.paymentRef.findFirst({ where: { schoolId, channel: 'gw_biller', ref: p.authId } });
  if (seen) return { http: 200, body: A(biller.CODES.duplicate) };
  if (['cancelled', 'replaced'].includes(ch.status)) return { http: 200, body: A(biller.CODES.blocked) };
  if (ch.status === 'paid') return { http: 200, body: A(biller.CODES.duplicate) };
  const left = Math.max(0, ch.amount - ch.paidAmount);
  const late = p.day > pkDayOf(ch.dueDate) ? (ch.lateFee || 0) : 0;
  if (p.amountPaisa !== left + late && p.amountPaisa !== left) return { http: 200, body: A(biller.CODES.invalid) };
  const label = ways.NETWORKS[g.network] || '1Bill';
  const transactionNo = `BIL-${schoolId}-${p.authId}`.slice(0, 60);
  const data = {
    schoolId, studentId: ch.studentId, campusId: ch.campusId ?? null, transactionNo,
    amount: Math.round(p.amountPaisa / 100), amountPaisa: p.amountPaisa, status: 'pending', paymentMethod: 'online', provider: g.network || '1bill',
    providerRef: p.authId, channel: 'gw_biller', purpose: g.mode === 'live' ? 'fee_payment' : 'test',
    metadata: JSON.stringify({ kind: 'biller', test: g.mode !== 'live', mode: g.mode, challanNo: no, bank: p.bank, paidOn: p.day }),
    failedAt: null, failureReason: null,
  };
  let t = await prisma.paymentTransaction.create({ data }).catch((e) => { if (dup(e)) return null; throw e; });
  if (!t) {
    // The same authorisation came before and was refused (not recorded): try again.
    const { count } = await prisma.paymentTransaction.updateMany({ where: { transactionNo, schoolId, status: 'failed' }, data });
    if (count !== 1) return { http: 200, body: A(biller.CODES.duplicate) };
    t = await prisma.paymentTransaction.findFirst({ where: { transactionNo, schoolId } });
  }
  if (g.mode !== 'live') {
    // Test mode: the network's test payment is answered and noted, not paid.
    try { await prisma.paymentRef.create({ data: { schoolId, channel: 'gw_biller', ref: p.authId, transactionId: t.id } }); } catch (e) { if (dup(e)) return { http: 200, body: A(biller.CODES.duplicate) }; throw e; }
    await prisma.paymentTransaction.update({ where: { id: t.id }, data: { status: 'paid', paidAt: new Date() } });
    await markTested(schoolId, 'biller', 'sandbox');
    await audit(prisma, schoolId, null, 'ONLINE_PAYMENT_TEST_PASSED', t.id, { gateway: 'biller', ref: p.authId });
    return { http: 200, body: A(biller.CODES.ok, t.id) };
  }
  const { recordDeposit } = require('../routes/feeChallan.routes').helpers;
  try {
    const r = await recordDeposit({ schoolId, userId: null, challanNo: no, amount: p.amountPaisa, date: p.day, bankRef: p.authId, via: { channel: 'gw_biller', ref: p.authId, method: 'online', label, transactionId: t.id } });
    await prisma.paymentTransaction.update({ where: { id: t.id }, data: { status: 'paid', paidAt: new Date(), metadata: JSON.stringify({ ...meta(t), receiptNo: r.receiptNo }) } });
    if (g.tested?.live == null) await markTested(schoolId, 'biller', 'live');
    notifyPaid(schoolId, ch.studentId, p.amountPaisa, r.lines, r.receiptNo);
    return { http: 200, body: A(biller.CODES.ok, r.receiptNo) };
  } catch (e) {
    const duplicate = dup(e) || e.status === 409;
    await prisma.paymentTransaction.update({ where: { id: t.id }, data: { status: 'failed', failedAt: new Date(), failureReason: String(e.message || 'Not recorded').slice(0, 200) } }).catch(() => {});
    if (duplicate) return { http: 200, body: A(biller.CODES.duplicate) };
    if (e.status) return { http: 200, body: A(biller.CODES.invalid) };
    throw e;
  }
}

module.exports = {
  CLAIMS, GATEWAYS, CHANNELS, FINANCE,
  studentFor, settingsFor, statusFor, saveGateway, waysFor, createClaim, queue, approveClaim, decline,
  startCheckout, settle, easypaisaCheck, billerInquiry, billerPayment, credsOf, endpoints, apiBase, claimView, desktop,
};
