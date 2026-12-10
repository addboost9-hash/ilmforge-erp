/**
 * The message formats of the payment companies: JazzCash's secure hash,
 * Easypaisa's sealed order, and the 1Bill/Kuickpay biller amounts. (Each
 * school's connection also has to pass a sandbox payment before it can go
 * live; these tests keep the formats from changing by accident.)
 */
import { describe, it, expect } from 'vitest';
import crypto from 'crypto';
import jazzMod from '../../src/services/gateways/jazzcash.js';
import easyMod from '../../src/services/gateways/easypaisa.js';
import billerMod from '../../src/services/gateways/biller.js';

const creds = { merchantId: 'MC12345', password: 'pa55', integritySalt: 's4lt' };

describe('JazzCash', () => {
  it('signs the non-empty pp_ fields in name order, salt first', () => {
    const f = { pp_B: '2', pp_A: '1', pp_C: '', other: 'x', ppmpf_1: 'm' };
    const want = crypto.createHmac('sha256', 's4lt').update('s4lt&1&2&m').digest('hex').toUpperCase();
    expect(jazzMod.secureHash(f, 's4lt')).toBe(want);
  });

  it('builds a checkout whose hash checks out, amount in paisa, Pakistan time', () => {
    const now = new Date('2026-12-10T19:30:00Z'); // 00:30 on the 11th in Pakistan
    const c = jazzMod.checkout(creds, { ref: 'IF7X3K2', amountPaisa: 350000, description: 'Fee: Dec 2026!', billRef: 'CH-0012', returnUrl: 'https://x/r', now });
    expect(c.action).toContain('sandbox.jazzcash.com.pk');
    expect(c.fields.pp_Amount).toBe('350000');
    expect(c.fields.pp_TxnDateTime).toBe('20261211003000');
    expect(c.fields.pp_BillReference).toBe('CH0012');
    expect(c.fields.pp_SecureHash).toBe(jazzMod.secureHash(c.fields, 's4lt'));
    expect(jazzMod.checkout(creds, { ref: 'r', amountPaisa: 1, returnUrl: 'u' }, 'live').action).toContain('payments.jazzcash.com.pk');
  });

  it('reads a result: paid, waiting for a voucher, failed, forged', () => {
    const answer = (extra) => { const b = { pp_TxnRefNo: 'IF7X3K2', pp_Amount: '350000', pp_RetreivalReferenceNo: '991', ...extra }; b.pp_SecureHash = jazzMod.secureHash(b, 's4lt'); return b; };
    expect(jazzMod.readResult(answer({ pp_ResponseCode: '000' }), creds)).toMatchObject({ valid: true, outcome: 'paid', amountPaisa: 350000, providerRef: '991', ref: 'IF7X3K2' });
    expect(jazzMod.readResult(answer({ pp_ResponseCode: '124' }), creds).outcome).toBe('waiting');
    expect(jazzMod.readResult(answer({ pp_ResponseCode: '199' }), creds).outcome).toBe('failed');
    const forged = { ...answer({ pp_ResponseCode: '199' }), pp_ResponseCode: '000' };
    expect(jazzMod.readResult(forged, creds)).toMatchObject({ valid: false, outcome: 'invalid' });
    expect(jazzMod.readResult({ pp_ResponseCode: '000' }, creds).outcome).toBe('invalid');
  });
});

describe('Easypaisa', () => {
  it('seals the order with the hash key (AES-ECB, base64) and opens again', () => {
    const c = easyMod.checkout({ storeId: '4321', hashKey: '0123456789ABCDEF' }, { ref: 'IF9', amountPaisa: 350050, returnUrl: 'https://x/b', mobile: '0300-1234567', now: new Date('2026-12-10T10:00:00Z') });
    expect(c.fields.amount).toBe('3500.5');
    expect(c.fields.mobileNum).toBe('03001234567');
    expect(c.fields.expiryDate).toBe('20261211 150000');
    const d = crypto.createDecipheriv('aes-128-ecb', Buffer.from('0123456789ABCDEF'), null);
    const text = Buffer.concat([d.update(Buffer.from(c.fields.merchantHashedReq, 'base64')), d.final()]).toString();
    expect(text).toBe('amount=3500.5&autoRedirect=1&emailAddr=&expiryDate=20261211 150000&mobileNum=03001234567&orderRefNum=IF9&paymentMethod=MA_PAYMENT_METHOD&postBackURL=https://x/b&storeId=4321');
  });

  it('refuses a hash key of the wrong length', () => {
    expect(() => easyMod.checkout({ storeId: '1', hashKey: 'short' }, { ref: 'r', amountPaisa: 1, returnUrl: 'u' })).toThrow(/16, 24 or 32/);
  });

  it('counts a payment only when the inquiry says PAID', () => {
    expect(easyMod.readInquiry({ responseCode: '0000', transactionStatus: 'PAID', transactionAmount: 3500.5, transactionId: 'T1' })).toMatchObject({ outcome: 'paid', amountPaisa: 350050, providerRef: 'T1' });
    expect(easyMod.readInquiry({ responseCode: '0000', transactionStatus: 'PENDING' }).outcome).toBe('waiting');
    expect(easyMod.readInquiry({ responseCode: '0000', transactionStatus: 'FAILED' }).outcome).toBe('failed');
    expect(easyMod.readInquiry({ responseCode: '0001' }).outcome).toBe('unknown');
  });

  it('asks the inquiry with the API credentials', async () => {
    let seen;
    const fake = async (url, opts) => { seen = { url, opts }; return { ok: true, json: async () => ({ responseCode: '0000', transactionStatus: 'PAID', transactionAmount: 10 }) }; };
    const r = await easyMod.inquire({ storeId: '9', accountNum: '123', apiUsername: 'u', apiPassword: 'p' }, 'IF1', 'sandbox', fake);
    expect(r.outcome).toBe('paid');
    expect(seen.url).toBe('https://easypaystg.easypaisa.com.pk/easypay-service/rest/v4/inquire-transaction');
    expect(seen.opts.headers.Credentials).toBe(Buffer.from('u:p').toString('base64'));
    expect(JSON.parse(seen.opts.body)).toEqual({ orderId: 'IF1', storeId: '9', accountNum: '123' });
  });
});

describe('1Bill / Kuickpay biller', () => {
  it('writes and reads amounts', () => {
    expect(billerMod.amount14(350000)).toBe('+0000000350000');
    expect(billerMod.readAmount('0000000350000')).toBe(350000);
    expect(billerMod.readAmount('+0000000350000')).toBe(350000);
    expect(billerMod.readAmount('3500.50')).toBe(350050);
    expect(billerMod.readAmount('abc')).toBe(null);
  });

  it('finds the challan in a consumer number only with the school prefix', () => {
    expect(billerMod.challanOf('10234AF00012', '10234')).toBe('AF00012');
    expect(billerMod.challanOf('99999AF00012', '10234')).toBe(null);
    expect(billerMod.challanOf('10234', '10234')).toBe(null);
  });

  it('checks the network username and password', () => {
    const c = { username: 'net', password: 'pw' };
    expect(billerMod.signedIn({ headers: { username: 'net', password: 'pw' } }, c)).toBe(true);
    expect(billerMod.signedIn({ headers: { username: 'net', password: 'no' } }, c)).toBe(false);
    expect(billerMod.signedIn({ headers: {} }, { username: '', password: '' })).toBe(false);
  });

  it('answers an inquiry and reads a payment', () => {
    const a = billerMod.inquiryAnswer({ name: 'Ali Hassan s/o Hassan', status: 'U', dueDate: '2026-12-10', amountWithin: 350000, amountAfter: 360000, billingMonth: '2612' });
    expect(a).toMatchObject({ response_Code: '00', bill_status: 'U', due_date: '20261210', amount_within_dueDate: '+0000000350000', amount_after_dueDate: '+0000000360000' });
    expect(a.consumer_Detail).toHaveLength(30);
    expect(billerMod.inquiryAnswer({ code: '01' }).response_Code).toBe('01');
    expect(billerMod.readPayment({ consumer_number: '1AF1', tran_auth_id: 'A9', transaction_amount: '0000000350000', tran_date: '20261205' }))
      .toMatchObject({ ok: true, amountPaisa: 350000, day: '2026-12-05', authId: 'A9' });
    expect(billerMod.readPayment({ consumer_number: '1AF1', transaction_amount: '0000000350000', tran_date: '20261205' }).ok).toBe(false);
  });
});
