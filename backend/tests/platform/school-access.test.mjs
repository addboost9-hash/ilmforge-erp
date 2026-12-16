/**
 * When a school may sign in, and the end date a renewal gives it.
 */
import { describe, it, expect } from 'vitest';
import mod from '../../src/utils/schoolAccess.js';

const { accessOf, daysLeft, renewalEnd, pkDay, licenceEnded, trialEnded } = mod;
// 16 December 2026, 3 pm in Pakistan.
const now = new Date('2026-12-16T10:00:00Z');
const school = (extra = {}) => ({ status: 'active', plan: 'standard', licenseKey: null, licenseExpiry: null, trialEndsAt: null, ...extra });

describe('who may sign in', () => {
  it('a licence that ended locks the school, even though its status says active', () => {
    const s = school({ licenseKey: 'ILM-0010-STAN-0F550D401121', licenseExpiry: new Date('2026-12-11T18:59:59Z') });
    expect(licenceEnded(s, now)).toBe(true);
    expect(accessOf(s, now)).toBe('expired');
    expect(daysLeft(s, now)).toBe(-5); // ended on 11 Dec, five days ago
  });

  it('no licence means no end date', () => {
    expect(accessOf(school(), now)).toBe('active');
    expect(daysLeft(school(), now)).toBeNull();
  });

  it('suspension and inactivity come before dates', () => {
    const ended = { licenseKey: 'x', licenseExpiry: new Date('2026-01-01') };
    expect(accessOf(school({ status: 'suspended', ...ended }), now)).toBe('suspended');
    expect(accessOf(school({ status: 'inactive', ...ended }), now)).toBe('inactive');
  });

  it('only a free plan is held to its trial date', () => {
    const past = new Date('2026-12-01');
    expect(trialEnded(school({ plan: 'free', trialEndsAt: past }), now)).toBe(true);
    expect(accessOf(school({ plan: 'free', trialEndsAt: past }), now)).toBe('trial_ended');
    expect(accessOf(school({ plan: 'standard', trialEndsAt: past }), now)).toBe('active');
  });

  it('a licence ending later today still works', () => {
    const s = school({ licenseKey: 'x', licenseExpiry: new Date('2026-12-16T18:59:59.999Z') });
    expect(accessOf(s, now)).toBe('active');
    expect(daysLeft(s, now)).toBe(0); // ends today
  });
});

describe('renewal end dates (Pakistan days)', () => {
  it('3 months from today ends on 16 March, at the end of that day in Pakistan', () => {
    const end = renewalEnd({ from: now, months: 3 });
    expect(pkDay(end)).toBe('2027-03-16');
    expect(end.toISOString()).toBe('2027-03-16T18:59:59.999Z');
  });

  it('1 year, 12 months and 365 days agree', () => {
    expect(pkDay(renewalEnd({ from: now, months: 12 }))).toBe('2027-12-16');
    expect(pkDay(renewalEnd({ from: now, days: 365 }))).toBe('2027-12-16');
  });

  it('a month end stays a month end', () => {
    expect(pkDay(renewalEnd({ from: new Date('2027-01-31T07:00:00Z'), months: 1 }))).toBe('2027-02-28');
    expect(pkDay(renewalEnd({ from: new Date('2027-08-31T07:00:00Z'), months: 6 }))).toBe('2028-02-29');
  });

  it('late at night in Pakistan counts as the next day there', () => {
    // 20:00 UTC on 16 Dec is 01:00 on 17 Dec in Pakistan.
    expect(pkDay(renewalEnd({ from: new Date('2026-12-16T20:00:00Z'), months: 1 }))).toBe('2027-01-17');
  });

  it('renewing early adds to the days still left', () => {
    const current = renewalEnd({ from: now, days: 10 }); // ends 26 Dec
    expect(pkDay(renewalEnd({ from: current, months: 1 }))).toBe('2027-01-26');
  });

  it('a chosen date works to the end of that day', () => {
    expect(renewalEnd({ until: '2027-06-30' }).toISOString()).toBe('2027-06-30T18:59:59.999Z');
  });

  it('refuses what it cannot read', () => {
    expect(renewalEnd({ until: '2027-02-30' })).toBeNull();
    expect(renewalEnd({ until: '30/06/2027' })).toBeNull();
    expect(renewalEnd({ from: now, months: 0 })).toBeNull();
    expect(renewalEnd({ from: now, months: 1.5 })).toBeNull();
    expect(renewalEnd({ from: now, days: -3 })).toBeNull();
    expect(renewalEnd({ from: now })).toBeNull();
  });
});
