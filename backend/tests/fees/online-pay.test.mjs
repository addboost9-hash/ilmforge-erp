/**
 * Online fee payments (services/onlinePay.service.js) against an in-memory
 * database: a parent's wallet claim and its approval, JazzCash's signed
 * result, the Rs 10 test that unlocks Live, Easypaisa's inquiry, and the
 * 1Bill / Kuickpay calls. Nothing here reaches a database or the internet.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'module';

const require = createRequire(import.meta.url);
const prisma = require('../../src/config/prisma.js');

// WhatsApp is never sent from a test: the service's lazy require gets this.
const sent = [];
const waPath = require.resolve('../../src/services/whatsapp.service.js');
require.cache[waPath] = { id: waPath, filename: waPath, loaded: true, exports: { sendFeePaidNotification: async (m) => { sent.push(m); } } };

const svc = require('../../src/services/onlinePay.service.js');
const jazzcash = require('../../src/services/gateways/jazzcash.js');
const { seal } = require('../../src/utils/secretBox.js');

/* ── A small in-memory Prisma ─────────────────────────────────────────── */
const MODELS = ['school', 'student', 'parent', 'parentStudent', 'feeInvoice', 'feePayment', 'feeChallan', 'paymentTransaction', 'paymentRef', 'auditLog'];
let store;
const clone = (v) => JSON.parse(JSON.stringify(v), (k, x) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(x) ? new Date(x) : x));

function matches(row, where = {}) {
  return Object.entries(where).every(([k, cond]) => {
    if (k === 'NOT') return !matches(row, cond);
    const v = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond) return cond.in.includes(v);
      if ('gt' in cond) return v > cond.gt;
      return matches(v || {}, cond);
    }
    return (v instanceof Date && cond instanceof Date) ? v.getTime() === cond.getTime() : v === cond;
  });
}
function applyData(row, data) {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in v) row[k] = (row[k] || 0) + v.increment;
    else row[k] = v;
  }
  return row;
}
const p2002 = () => Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });

function delegate(name) {
  const rows = () => store[name];
  return {
    findFirst: async ({ where } = {}) => clone(rows().find((r) => matches(r, where)) || null),
    findUnique: async ({ where }) => clone(rows().find((r) => matches(r, where)) || null),
    findMany: async ({ where, orderBy, take } = {}) => {
      let out = rows().filter((r) => matches(r, where));
      if (orderBy?.createdAt) out = out.sort((a, b) => (orderBy.createdAt === 'asc' ? 1 : -1) * (a.createdAt - b.createdAt || a.id - b.id));
      return clone(take ? out.slice(0, take) : out);
    },
    count: async ({ where } = {}) => rows().filter((r) => matches(r, where)).length,
    create: async ({ data }) => {
      if (name === 'paymentRef' && rows().some((r) => r.schoolId === data.schoolId && r.channel === data.channel && r.ref === data.ref)) throw p2002();
      if (name === 'paymentTransaction' && rows().some((r) => r.transactionNo === data.transactionNo)) throw p2002();
      const row = { id: rows().length + 1, createdAt: new Date(Date.now() + rows().length), ...data };
      rows().push(row);
      return clone(row);
    },
    update: async ({ where, data }) => {
      const row = rows().find((r) => matches(r, where));
      if (!row) throw Object.assign(new Error('not found'), { code: 'P2025' });
      return clone(applyData(row, data));
    },
    updateMany: async ({ where, data }) => {
      const hit = rows().filter((r) => matches(r, where));
      hit.forEach((r) => applyData(r, data));
      return { count: hit.length };
    },
    groupBy: async ({ where }) => {
      const sums = {};
      rows().filter((r) => matches(r, where)).forEach((r) => { sums[r.studentId] = (sums[r.studentId] || 0) + r.dueAmount; });
      return Object.entries(sums).map(([studentId, due]) => ({ studentId: Number(studentId), _sum: { dueAmount: due } }));
    },
  };
}
const originals = {};
for (const m of [...MODELS, '$transaction']) originals[m] = prisma[m];
for (const m of MODELS) prisma[m] = delegate(m);
prisma.$transaction = async (fn) => {
  const before = clone(store);
  try { return await fn(prisma); } catch (e) { store = before; throw e; }
};
afterAll(() => { for (const m of Object.keys(originals)) prisma[m] = originals[m]; delete require.cache[waPath]; });

/* ── A school: one student with two unpaid months ─────────────────────── */
const SALT = 'TESTSALT123';
const day = (s) => new Date(`${s}T07:00:00.000Z`);
function settingsOf(payment) { store.school[0].settingsJson = JSON.stringify({ payment }); }
function paymentSettings() { return JSON.parse(store.school[0].settingsJson).payment; }

beforeEach(() => {
  sent.length = 0;
  store = Object.fromEntries(MODELS.map((m) => [m, []]));
  store.school.push({ id: 1, name: 'Al-Huda School', settingsJson: '{}' });
  store.student.push({ id: 7, schoolId: 1, name: 'Ali Raza', rollNo: '12', fatherName: 'Raza', campusId: 1, userId: 70, emergencyPhone: '03001234567', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' } });
  store.parent.push({ id: 3, schoolId: 1, userId: 30 });
  store.parentStudent.push({ id: 1, schoolId: 1, parentId: 3, studentId: 7 });
  store.feeInvoice.push(
    { id: 101, schoolId: 1, studentId: 7, feeTitle: 'Tuition', month: '8', year: 2026, dueAmount: 300000, paidAmount: 0, lateFee: 0, status: 'unpaid', dueDate: day('2026-08-10'), createdAt: day('2026-08-01') },
    { id: 100, schoolId: 1, studentId: 7, feeTitle: 'Tuition', month: '7', year: 2026, dueAmount: 300000, paidAmount: 0, lateFee: 0, status: 'unpaid', dueDate: day('2026-07-10'), createdAt: day('2026-07-01') },
  );
  settingsOf({
    bank: { bankName: 'Meezan Bank', accountTitle: 'Al-Huda School', accountNumber: 'PK36MEZN0001234567890123' },
    wallets: { jazzcash: { on: true, number: '03011112222', title: 'Al-Huda School' } },
    gateways: {
      jazzcash: { on: true, mode: 'sandbox', merchantId: 'MC123', passwordEnc: seal('pw'), integritySaltEnc: seal(SALT) },
      biller: { on: true, mode: 'sandbox', network: '1bill', prefix: '1234', username: 'onelink', passwordEnc: seal('s3cret') },
    },
  });
});

const parentReq = { schoolId: 1, user: { id: 30, role: 'parent' } };
const invoice = (id) => store.feeInvoice.find((i) => i.id === id);

/* ── 1  Claims ────────────────────────────────────────────────────────── */
describe('a parent sends a transaction ID', () => {
  it('is checked: the child must be theirs, the wallet on, the amount owed', async () => {
    await expect(svc.studentFor({ schoolId: 1, user: { id: 31, role: 'parent' } }, 7)).rejects.toMatchObject({ status: 403 });
    const student = await svc.studentFor(parentReq, 7);
    const base = { schoolId: 1, user: parentReq.user, student, amount: 300000, ref: 'TID 123-456-789', paidOn: '' };
    await expect(svc.createClaim({ ...base, channel: 'claim_easypaisa' })).rejects.toMatchObject({ status: 400 });
    await expect(svc.createClaim({ ...base, channel: 'claim_jazzcash', amount: 700000 })).rejects.toThrow(/more than/);
    const c = await svc.createClaim({ ...base, channel: 'claim_jazzcash' });
    expect(c).toMatchObject({ status: 'pending', ref: 'TID123456789', amount: 300000 });
    // The same ID again, typed differently, while the first waits.
    await expect(svc.createClaim({ ...base, channel: 'claim_jazzcash', ref: 'tid123456789' })).rejects.toMatchObject({ status: 409 });
  });

  it('approved: pays the oldest month first, once, with a receipt', async () => {
    const student = await svc.studentFor(parentReq, 7);
    const c = await svc.createClaim({ schoolId: 1, user: parentReq.user, student, channel: 'claim_jazzcash', amount: 450000, ref: 'AB12345678' });
    const r = await svc.approveClaim({ schoolId: 1, userId: 5, id: c.id });
    expect(r.receiptNo).toMatch(/^RCP-/);
    expect(invoice(100)).toMatchObject({ dueAmount: 0, status: 'paid' });
    expect(invoice(101)).toMatchObject({ dueAmount: 150000, status: 'partial' });
    expect(store.feePayment.map((p) => [p.invoiceId, p.amountPaid, p.method])).toEqual([[100, 300000, 'jazzcash'], [101, 150000, 'jazzcash']]);
    expect(store.paymentRef).toHaveLength(1);
    await expect(svc.approveClaim({ schoolId: 1, userId: 5, id: c.id })).rejects.toMatchObject({ status: 409 });
    expect(store.feePayment).toHaveLength(2);
  });

  it('a transaction ID that already paid a fee cannot pay again: nothing is written', async () => {
    const student = await svc.studentFor(parentReq, 7);
    const a = await svc.createClaim({ schoolId: 1, user: parentReq.user, student, channel: 'claim_jazzcash', amount: 100000, ref: 'SAME000001' });
    await svc.approveClaim({ schoolId: 1, userId: 5, id: a.id });
    // A second request with the same ID that got in before (another child, an old request).
    store.paymentTransaction.push({ ...store.paymentTransaction[0], id: 99, transactionNo: 'CLM-OTHER', status: 'pending', metadata: '{}' });
    await expect(svc.approveClaim({ schoolId: 1, userId: 5, id: 99 })).rejects.toMatchObject({ status: 409 });
    expect(store.paymentTransaction.find((t) => t.id === 99).status).toBe('pending');
    expect(store.feePayment).toHaveLength(1);
  });

  it('rejected: the parent sees the reason', async () => {
    const student = await svc.studentFor(parentReq, 7);
    const c = await svc.createClaim({ schoolId: 1, user: parentReq.user, student, channel: 'claim_jazzcash', amount: 100000, ref: 'NOTFOUND01' });
    await expect(svc.decline({ schoolId: 1, userId: 5, id: c.id, reason: ' ' })).rejects.toMatchObject({ status: 400 });
    await svc.decline({ schoolId: 1, userId: 5, id: c.id, reason: 'No such payment in our JazzCash account' });
    const ways = await svc.waysFor(1, student);
    expect(ways.payments[0]).toMatchObject({ status: 'failed', reason: 'No such payment in our JazzCash account' });
    expect(store.feePayment).toHaveLength(0);
  });
});

/* ── 2  Online connections ────────────────────────────────────────────── */
function jazzcashAnswer(ref, amountPaisa, code = '000') {
  const body = { pp_Amount: String(amountPaisa), pp_TxnRefNo: ref, pp_ResponseCode: code, pp_ResponseMessage: 'Thank you', pp_MerchantID: 'MC123', pp_RetreivalReferenceNo: '260810123456' };
  return { ...body, pp_SecureHash: jazzcash.secureHash(body, SALT) };
}

describe('JazzCash', () => {
  it('Live only after a test payment has gone through; the test is never a fee', async () => {
    await expect(svc.saveGateway({ schoolId: 1, userId: 5, name: 'jazzcash', body: { mode: 'live' }, base: 'https://api.test' })).rejects.toThrow(/test payment first/);
    const student = await svc.studentFor(parentReq, 7);
    await expect(svc.startCheckout({ schoolId: 1, base: 'https://api.test', name: 'jazzcash', student, user: parentReq.user, test: false })).rejects.toThrow(/does not take/);

    const t = await svc.startCheckout({ schoolId: 1, base: 'https://api.test', name: 'jazzcash', student: null, user: { id: 5 }, test: true });
    expect(t.form.action).toContain('sandbox.jazzcash.com.pk');
    expect(t.form.fields.pp_Amount).toBe('1000');
    expect(t.form.fields.pp_ReturnURL).toBe('https://api.test/api/v1/pay/jazzcash/1/return');
    const r = jazzcash.readResult(jazzcashAnswer(t.ref, 1000), { integritySalt: SALT });
    expect((await svc.settle({ schoolId: 1, name: 'jazzcash', ...r })).status).toBe('paid');
    expect(paymentSettings().gateways.jazzcash.tested.sandbox).toBeTruthy();
    expect(store.feePayment).toHaveLength(0);

    const g = await svc.saveGateway({ schoolId: 1, userId: 5, name: 'jazzcash', body: { mode: 'live' }, base: 'https://api.test' });
    expect(g.mode).toBe('live');
  });

  it('a parent\'s payment is recorded by itself, once; a forged or wrong-amount answer is not', async () => {
    settingsOf({ ...paymentSettings(), gateways: { ...paymentSettings().gateways, jazzcash: { ...paymentSettings().gateways.jazzcash, mode: 'live', tested: { sandbox: 'x' } } } });
    const student = await svc.studentFor(parentReq, 7);
    const t = await svc.startCheckout({ schoolId: 1, base: 'https://api.test', name: 'jazzcash', student, amount: 300000, user: parentReq.user, test: false });
    expect(t.form.action).toContain('payments.jazzcash.com.pk');

    const forged = { ...jazzcashAnswer(t.ref, 300000), pp_SecureHash: 'AB'.repeat(32) };
    expect((await svc.settle({ schoolId: 1, name: 'jazzcash', ...jazzcash.readResult(forged, { integritySalt: SALT }) })).status).toBe('pending');
    const short = jazzcash.readResult(jazzcashAnswer(t.ref, 100), { integritySalt: SALT });
    expect((await svc.settle({ schoolId: 1, name: 'jazzcash', ...short })).status).toBe('pending');
    expect(store.feePayment).toHaveLength(0);

    const ok = jazzcash.readResult(jazzcashAnswer(t.ref, 300000), { integritySalt: SALT });
    const first = await svc.settle({ schoolId: 1, name: 'jazzcash', ...ok });
    const again = await svc.settle({ schoolId: 1, name: 'jazzcash', ...ok }); // the IPN after the browser
    expect(first.status).toBe('paid');
    expect(again.status).toBe('paid');
    expect(store.feePayment).toHaveLength(1);
    expect(invoice(100).dueAmount).toBe(0);
    expect(invoice(101).dueAmount).toBe(300000);
    await new Promise((r) => setTimeout(r, 10)); // the receipt message is sent after the reply
    expect(sent).toHaveLength(1);
  });

  it('paid while the fee was settled another way: what is owed is paid, the rest is flagged', async () => {
    settingsOf({ ...paymentSettings(), gateways: { ...paymentSettings().gateways, jazzcash: { ...paymentSettings().gateways.jazzcash, mode: 'live', tested: { sandbox: 'x' } } } });
    const student = await svc.studentFor(parentReq, 7);
    const t = await svc.startCheckout({ schoolId: 1, base: 'https://api.test', name: 'jazzcash', student, amount: 600000, user: parentReq.user, test: false });
    invoice(101).dueAmount = 0; invoice(101).status = 'paid'; // collected at the counter meanwhile
    const out = await svc.settle({ schoolId: 1, name: 'jazzcash', ...jazzcash.readResult(jazzcashAnswer(t.ref, 600000), { integritySalt: SALT }) });
    expect(out.status).toBe('paid');
    expect(store.feePayment.reduce((s, p) => s + p.amountPaid, 0)).toBe(300000);
    expect(JSON.parse(store.paymentTransaction[0].metadata)).toMatchObject({ excess: 300000 });
  });
});

describe('Easypaisa', () => {
  it('is believed only after asking Easypaisa', async () => {
    settingsOf({ ...paymentSettings(), gateways: { ...paymentSettings().gateways, easypaisa: { on: true, mode: 'live', storeId: '555', accountNum: '654', hashKeyEnc: seal('0123456789ABCDEF'), apiUsername: 'u', apiPasswordEnc: seal('p'), tested: { sandbox: 'x' } } } });
    const student = await svc.studentFor(parentReq, 7);
    const t = await svc.startCheckout({ schoolId: 1, base: 'https://api.test', name: 'easypaisa', student, amount: 150000, user: parentReq.user, test: false });
    expect(t.form.fields.postBackURL).toBe(`https://api.test/api/v1/pay/easypaisa/1/return/${t.ref}`);
    const realFetch = globalThis.fetch;
    const asked = [];
    globalThis.fetch = async (url, init) => { asked.push([url, JSON.parse(init.body)]); return { ok: true, json: async () => ({ responseCode: '0000', transactionStatus: 'PAID', transactionAmount: '1500.0', transactionId: 'EP99' }) }; };
    try {
      const out = await svc.easypaisaCheck(1, t.ref);
      expect(out.status).toBe('paid');
    } finally { globalThis.fetch = realFetch; }
    expect(asked[0][0]).toBe('https://easypay.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction');
    expect(asked[0][1]).toMatchObject({ orderId: t.ref, storeId: '555' });
    expect(invoice(100).dueAmount).toBe(150000);
  });
});

/* ── 1Bill / Kuickpay ─────────────────────────────────────────────────── */
describe('1Bill / Kuickpay', () => {
  beforeEach(() => {
    store.feeChallan.push({ id: 1, schoolId: 1, campusId: 1, studentId: 7, challanNo: '260800000701', itemsJson: JSON.stringify([{ invoiceId: 100 }]), amount: 300000, lateFee: 50000, dueDate: day('2026-08-10'), status: 'open', paidAmount: 0, createdAt: day('2026-08-01') });
  });
  const call = (body, password = 's3cret') => ({ headers: { username: 'onelink', password }, body });
  const pay = (authId, amount = '+0000000300000', date = '20260805') => call({ consumer_number: '1234260800000701', tran_auth_id: authId, transaction_amount: amount, tran_date: date, tran_time: '101500', bank_mnemonic: 'MEZN' });

  it('refuses a caller without the password, and numbers it does not know', async () => {
    expect((await svc.billerInquiry(1, call({ consumer_number: '1234260800000701' }, 'wrong'))).body.response_Code).toBe('04');
    expect((await svc.billerInquiry(1, call({ consumer_number: '9999260800000701' }))).body.response_Code).toBe('01');
    const ok = await svc.billerInquiry(1, call({ consumer_number: '1234260800000701' }));
    expect(ok.body).toMatchObject({ response_Code: '00', bill_status: 'U', amount_within_dueDate: '+0000000300000', amount_after_dueDate: '+0000000350000', billing_month: '2608' });
  });

  it('Test mode: the network\'s payment is answered and noted, never a fee', async () => {
    expect((await svc.billerPayment(1, pay('AUTH1'))).body.response_Code).toBe('00');
    expect(store.feePayment).toHaveLength(0);
    expect(paymentSettings().gateways.biller.tested.sandbox).toBeTruthy();
    expect((await svc.billerPayment(1, pay('AUTH1'))).body.response_Code).toBe('03');
  });

  it('Live: pays the challan once; a repeat is 03, a wrong amount 04', async () => {
    settingsOf({ ...paymentSettings(), gateways: { ...paymentSettings().gateways, biller: { ...paymentSettings().gateways.biller, mode: 'live' } } });
    expect((await svc.billerPayment(1, pay('AUTH2', '+0000000100000'))).body.response_Code).toBe('04');
    const r = await svc.billerPayment(1, pay('AUTH3'));
    expect(r.body.response_Code).toBe('00');
    expect(invoice(100)).toMatchObject({ dueAmount: 0, status: 'paid' });
    expect(store.feePayment[0]).toMatchObject({ method: 'online', amountPaid: 300000 });
    expect(store.feeChallan[0].status).toBe('paid');
    expect((await svc.billerPayment(1, pay('AUTH3'))).body.response_Code).toBe('03');
    expect(store.feePayment).toHaveLength(1);
    expect((await svc.billerInquiry(1, call({ consumer_number: '1234260800000701' }))).body.bill_status).toBe('P');
  });
});

describe('settings', () => {
  it('never sends a secret back; an empty secret keeps the saved one', async () => {
    const s = await svc.settingsFor(1, 'https://api.test');
    expect(JSON.stringify(s)).not.toContain(SALT);
    expect(s.gateways.jazzcash.credentials.find((c) => c.key === 'integritySalt')).toMatchObject({ set: true, value: undefined });
    expect(s.gateways.biller.urls.paymentUrl).toBe('https://api.test/api/v1/pay/biller/1/payment');
    await svc.saveGateway({ schoolId: 1, userId: 5, name: 'jazzcash', body: { merchantId: 'MC999', integritySalt: '' }, base: 'x' });
    const g = paymentSettings().gateways.jazzcash;
    expect(g.merchantId).toBe('MC999');
    expect(svc.credsOf(paymentSettings(), 'jazzcash').integritySalt).toBe(SALT);
  });

  it('parents see only what is live', async () => {
    const student = await svc.studentFor(parentReq, 7);
    const w = await svc.waysFor(1, student);
    expect(w.online).toEqual([]);
    expect(w.network).toBeNull();
    expect(w.wallets.map((x) => x.kind)).toEqual(['jazzcash']);
    expect(w.claimChannels.map((c) => c.channel)).toEqual(['claim_jazzcash', 'claim_bank']);
    expect(w.due).toBe(600000);
  });
});

/* ── The public addresses, over HTTP (mounted as app.js mounts them) ───── */
describe('the addresses the gateways call', () => {
  const express = require('express');
  let server; let base;
  beforeEach(async () => {
    process.env.FRONTEND_URL = 'https://school.example';
    process.env.PUBLIC_API_URL = 'https://api.example';
    const app = express();
    app.use('/api/v1/pay', express.urlencoded({ extended: false }), express.json(), require('../../src/routes/payGateway.routes.js'));
    await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}/api/v1/pay`;
    return () => new Promise((r) => server.close(r));
  });

  it('JazzCash brings the parent back to the portal with the result', async () => {
    settingsOf({ ...paymentSettings(), gateways: { ...paymentSettings().gateways, jazzcash: { ...paymentSettings().gateways.jazzcash, mode: 'live', tested: { sandbox: 'x' } } } });
    const student = await svc.studentFor(parentReq, 7);
    const t = await svc.startCheckout({ schoolId: 1, base: 'https://api.example', name: 'jazzcash', student, amount: 300000, user: parentReq.user, test: false, back: 'https://school.example' });
    const res = await fetch(`${base}/jazzcash/1/return`, {
      method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded', origin: 'https://sandbox.jazzcash.com.pk' },
      body: new URLSearchParams(jazzcashAnswer(t.ref, 300000)).toString(),
    });
    expect(res.status).toBe(303);
    expect(res.headers.get('location')).toBe(`https://school.example/parent-portal?pay=${t.ref}&result=paid`);
    expect(invoice(100).dueAmount).toBe(0);
    // The same answer for another school finds nothing.
    const other = await fetch(`${base}/jazzcash/2/return`, { method: 'POST', redirect: 'manual', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(jazzcashAnswer(t.ref, 300000)).toString() });
    expect(other.headers.get('location')).toContain('result=unknown');
  });

  it('Easypaisa step 1 goes on to Confirm.jsf on a page that can post only there', async () => {
    settingsOf({ ...paymentSettings(), gateways: { ...paymentSettings().gateways, easypaisa: { on: true, mode: 'sandbox', storeId: '555', accountNum: '654', hashKeyEnc: seal('0123456789ABCDEF'), apiUsername: 'u', apiPasswordEnc: seal('p') } } });
    const t = await svc.startCheckout({ schoolId: 1, base: 'https://api.example', name: 'easypaisa', student: null, user: { id: 5 }, test: true });
    const res = await fetch(`${base}/easypaisa/1/return/${t.ref}?auth_token=TOK%22%3E%3Cscript%3E`);
    const html = await res.text();
    expect(res.headers.get('content-security-policy')).toMatch(/form-action https:\/\/easypaystg\.easypaisa\.com\.pk 'self'/);
    expect(html).toContain('action="https://easypaystg.easypaisa.com.pk/easypay/Confirm.jsf"');
    expect(html).toContain(`value="https://api.example/api/v1/pay/easypaisa/1/return/${t.ref}/done"`);
    expect(html).toContain('value="TOK&quot;&gt;&lt;script&gt;"');
  });

  it('1Bill gets JSON codes', async () => {
    store.feeChallan.push({ id: 1, schoolId: 1, campusId: 1, studentId: 7, challanNo: '260800000701', itemsJson: '[]', amount: 300000, lateFee: 0, dueDate: day('2026-08-10'), status: 'open', paidAmount: 0, createdAt: day('2026-08-01') });
    const res = await fetch(`${base}/biller/1/inquiry`, { method: 'POST', headers: { 'content-type': 'application/json', username: 'onelink', password: 's3cret' }, body: JSON.stringify({ consumer_number: '1234260800000701', bank_mnemonic: 'HBL' }) });
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ response_Code: '00', bill_status: 'U' });
    const bad = await fetch(`${base}/biller/abc/inquiry`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    expect(bad.status).toBe(404);
  });
});
