/**
 * The Visitor Desk: CNICs, slips, the kiosk's phone check, Pakistan's day,
 * and what a visit must have.
 */
import { describe, it, expect } from 'vitest';
import vd from '../../src/services/visitorDesk.service.js';

const { isRealCnic, formatCnic, maskCnic, parseSlip, lastFourMatches, pkDayStart, pkDayRange, checkVisit } = vd;

describe('a CNIC', () => {
  it('is 13 digits, however it is written', () => {
    expect(isRealCnic('35202-1234567-1')).toBe(true);
    expect(isRealCnic('3520212345671')).toBe(true);
    expect(formatCnic('3520212345671')).toBe('35202-1234567-1');
    expect(isRealCnic('35202-123456')).toBe(false);
  });
  it('a stand-in is not a CNIC: 11111-1111111-1 from Students from Photos', () => {
    expect(isRealCnic('11111-1111111-1')).toBe(false);
    expect(isRealCnic('1111111111111')).toBe(false);
    expect(isRealCnic('0000000000000')).toBe(false);
    expect(isRealCnic('1234567890123')).toBe(false);
  });
  it('is shown in part on lists and the live feed', () => {
    expect(maskCnic('35202-1234567-1')).toBe('35202-•••••••-1');
    expect(maskCnic('')).toBe('');
  });
});

describe('the slip', () => {
  it('its number typed, or its QR code scanned', () => {
    expect(parseSlip('V-1042')).toEqual({ id: 1042, code: null });
    expect(parseSlip('1042')).toEqual({ id: 1042, code: null });
    expect(parseSlip(' v 1042 ')).toEqual({ id: 1042, code: null });
    expect(parseSlip('IFV-12-AB12CD')).toEqual({ id: 12, code: 'AB12CD' });
    expect(parseSlip('hello')).toBeNull();
    expect(parseSlip('')).toBeNull();
  });
});

describe('the kiosk opens a parent\'s children with the last 4 digits of the mobile', () => {
  it('of a real number on the record, in any form', () => {
    expect(lastFourMatches(['0300 1234567'], '4567')).toBe(true);
    expect(lastFourMatches(['+923001234567', null], '4567')).toBe(true);
    expect(lastFourMatches(['03001234567'], '1234')).toBe(false);
  });
  it('never a stand-in number (111111) or a short guess', () => {
    expect(lastFourMatches(['111111'], '1111')).toBe(false);
    expect(lastFourMatches(['03001234567'], '567')).toBe(false);
    expect(lastFourMatches([], '4567')).toBe(false);
  });
});

describe('a day in Pakistan (UTC+5), whatever the server\'s clock', () => {
  it('starts at 19:00 UTC the day before', () => {
    expect(pkDayStart(new Date('2026-11-26T10:00:00Z')).toISOString()).toBe('2026-11-25T19:00:00.000Z');
    // 1 am in Pakistan on the 27th
    expect(pkDayStart(new Date('2026-11-26T20:00:00Z')).toISOString()).toBe('2026-11-26T19:00:00.000Z');
  });
  it('a chosen date', () => {
    const r = pkDayRange('2026-11-26');
    expect(r.start.toISOString()).toBe('2026-11-25T19:00:00.000Z');
    expect(r.end.toISOString()).toBe('2026-11-26T19:00:00.000Z');
    expect(pkDayRange('26/11/2026')).toBeNull();
  });
});

describe('what a visit must have', () => {
  const base = { visitor: { name: 'Ahmed Raza', cnic: '35202-1234567-1', phone: '0300 1234567' }, reason: 'meet_principal' };

  it('at the desk only the name: no CNIC, mobile, address or reason needed', () => {
    expect(checkVisit(base).errors).toEqual({});
    expect(checkVisit({ ...base, visitor: { ...base.visitor, name: '' } }).errors.name).toBeTruthy();
    expect(checkVisit({ ...base, visitor: { ...base.visitor, name: '1234' } }).errors.name).toBeTruthy();
    const only = checkVisit({ visitor: { name: 'Arshad' } });
    expect(only.errors).toEqual({});
    expect(only.data).toMatchObject({ name: 'Arshad', cnic: '', phone: '', address: '', reason: 'other' });
    expect(checkVisit({ visitor: { name: 'Ahmed' }, noCnic: true }).errors).toEqual({});
  });

  it('fun fair is a reason of its own, with only the name needed and no child asked for', () => {
    expect(vd.REASONS.fun_fair).toBe('Fun fair');
    expect(vd.CHILD_REASONS).not.toContain('fun_fair');
    const fair = checkVisit({ visitor: { name: 'Sana Bibi' }, reason: 'fun_fair' });
    expect(fair.errors).toEqual({});
    expect(fair.data.reason).toBe('fun_fair');
    expect(checkVisit({ ...base, reason: 'fun_fair' }, { kiosk: true }).errors).toEqual({});
  });

  it('what is typed must still be right, and a reason typed must be one of the list', () => {
    expect(checkVisit({ visitor: { name: 'Ahmed', cnic: '35202-12345' } }).errors.cnic).toBeTruthy();
    expect(checkVisit({ visitor: { name: 'Ahmed', phone: '0300 12' } }).errors.phone).toBeTruthy();
    expect(checkVisit({ ...base, reason: 'shopping' }).errors.reason).toBeTruthy();
  });

  it('the CNIC and mobile are tidied', () => {
    const { data } = checkVisit({ ...base, visitor: { ...base.visitor, cnic: '3520212345671', phone: '0300-1234567' } });
    expect(data.cnic).toBe('35202-1234567-1');
    expect(data.phone).toBe('+923001234567');
  });

  it('a stand-in CNIC is refused', () => {
    expect(checkVisit({ ...base, visitor: { ...base.visitor, cnic: '11111-1111111-1' } }).errors.cnic).toBeTruthy();
  });

  it('a complaint with no topic is "Other"; a topic typed must be one of the list', () => {
    const none = checkVisit({ ...base, reason: 'complaint' });
    expect(none.errors).toEqual({});
    expect(none.data.detail).toBe('other');
    expect(checkVisit({ ...base, reason: 'complaint', detail: 'weather' }).errors.detail).toBeTruthy();
    const ok = checkVisit({ ...base, reason: 'complaint', detail: 'transport', remarks: 'Van roz late aati hai' });
    expect(ok.errors).toEqual({});
    expect(ok.data.remarks).toBe('Van roz late aati hai');
  });

  it('at the desk the child and the relation may be left out; a relation typed must be one of the list', () => {
    expect(checkVisit({ ...base, reason: 'fee' }).errors).toEqual({});
    const noRel = checkVisit({ ...base, reason: 'fee', studentIds: [7] });
    expect(noRel.errors).toEqual({});
    expect(noRel.data.relation).toBe('');
    expect(checkVisit({ ...base, reason: 'fee', studentIds: [7], relation: 'neighbour' }).errors.relation).toBeTruthy();
    expect(checkVisit({ ...base, reason: 'fee', studentIds: [7, 7, 'x'], relation: 'mother' }).data.studentIds).toEqual([7]);
  });

  it('children are kept only for visits about a child', () => {
    expect(checkVisit({ ...base, reason: 'interview', studentIds: [7], relation: 'father' }).data.studentIds).toEqual([]);
  });

  it('admission keeps the child and class; the mobile is written when given', () => {
    const v = { visitor: { name: 'Farhan Ali', cnic: '35202-7654321-9' }, reason: 'admission', childName: 'Ali', detail: 'Class 3' };
    expect(checkVisit(v).errors).toEqual({});
    const ok = checkVisit({ ...v, visitor: { ...v.visitor, phone: '03211234567' } });
    expect(ok.errors).toEqual({});
    expect(ok.data).toMatchObject({ childName: 'Ali', detail: 'Class 3', phone: '+923211234567' });
  });

  it('the kiosk needs the CNIC, mobile, reason and child, and has no office notes or record updates', () => {
    const k = checkVisit({ visitor: { name: 'Ahmed' }, reason: 'meet_teacher', staffNotes: 'x', noCnic: true }, { kiosk: true });
    expect(k.errors.cnic).toBeTruthy();
    expect(k.errors.phone).toBeTruthy();
    expect(k.data.staffNotes).toBe('');
    const kv = { visitor: { name: 'Ahmed', cnic: '35202-1234567-1', phone: '03001234567' } };
    expect(checkVisit(kv, { kiosk: true }).errors.reason).toBeTruthy();
    expect(checkVisit({ ...kv, reason: 'complaint' }, { kiosk: true }).errors.detail).toBeTruthy();
    expect(checkVisit({ ...kv, reason: 'fee' }, { kiosk: true }).errors.studentIds).toBeTruthy();
    expect(checkVisit({ ...kv, reason: 'fee', studentIds: [7] }, { kiosk: true }).errors.relation).toBeTruthy();
    const r = checkVisit({ ...base, reason: 'fee', studentIds: [7], relation: 'father', recordUpdates: [{ studentId: 7, fatherCnic: '35202-1234567-1' }] }, { kiosk: true });
    expect(r.data.recordUpdates).toEqual([]);
  });

  it('a parent\'s details for the record: only for the children chosen, and real ones', () => {
    const v = { ...base, reason: 'fee', studentIds: [7], relation: 'father' };
    const { data } = checkVisit({ ...v, recordUpdates: [{ studentId: 7, fatherName: 'Ahmed Raza', fatherCnic: '3520212345671', phone: '03001234567' }, { studentId: 9, fatherName: 'X' }] });
    expect(data.recordUpdates).toEqual([{ studentId: 7, fatherName: 'Ahmed Raza', fatherCnic: '35202-1234567-1', phone: '+923001234567' }]);
    expect(checkVisit({ ...v, recordUpdates: [{ studentId: 7, fatherCnic: '11111-1111111-1' }] }).errors['recordUpdates.7']).toBeTruthy();
  });

  it('written later from the paper register, the CNIC is not required', () => {
    expect(checkVisit({ visitor: { name: 'Ahmed' }, reason: 'other' }, { late: true }).errors).toEqual({});
  });
});
