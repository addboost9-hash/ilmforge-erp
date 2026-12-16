/**
 * Who a machine's user number is, and an earlier arrival that comes in late
 * (services/attendanceDevice.service.js), against an in-memory database.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, yesterdayAt } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const { findPerson, markPass, refuseCaller } = require('../../src/services/attendanceDevice.service.js');
const M = require('../../src/services/biometricMachines.service.js');
afterAll(() => db.restore());

const settings = { attendanceDevices: { lateAfter: '08:00', staffLateAfter: '08:00' } };
const student = (id, rollNo, more = {}) => ({ id, schoolId: 1, name: `Student ${id}`, rollNo, status: 'active', deletedAt: null, class: { name: 'Class 5' }, section: { name: 'A' }, ...more });
const staffer = (id, empCode, more = {}) => ({ id, schoolId: 1, name: `Teacher ${id}`, empCode, designation: 'Teacher', isActive: true, deletedAt: null, ...more });

beforeEach(() => db.reset({
  school: [{ id: 1, settingsJson: JSON.stringify(settings) }],
  // Student 7 has roll number 25, which is also staff #5's Device ID.
  student: [student(7, '25'), student(8, '1999'), student(9, '17')],
  staff: [staffer(5, 'T5')],
}));

describe("a machine's user number", () => {
  it('is its Device ID first: 25 is staff #5, not the student with roll number 25', async () => {
    const r = await findPerson(1, '25', { machine: true });
    expect(r).toMatchObject({ kind: 'staff', person: { id: 5 } });
  });

  it('a scanned card still means the roll number printed on it', async () => {
    expect(await findPerson(1, '25')).toMatchObject({ kind: 'student', person: { id: 7 } });
  });

  it('is linked automatically to the Device ID\'s person', async () => {
    const r = await M.personForPin(1, '25');
    expect(r).toMatchObject({ kind: 'staff', person: { id: 5 } });
    expect(db.store.biometricUser).toEqual([expect.objectContaining({ pin: '25', personType: 'staff', personId: 5, linkHow: 'auto' })]);
  });

  it('a Device ID that is a real person wins over a roll number; one that is nobody falls back to it', async () => {
    // 17: student #7 (Device ID), though student 9's roll number is 17.
    expect(await findPerson(1, '17', { machine: true })).toMatchObject({ kind: 'student', person: { id: 7 } });
    // 1999: no student #999, so the roll number.
    expect(await findPerson(1, '1999', { machine: true })).toMatchObject({ kind: 'student', person: { id: 8 } });
  });
});

describe('an earlier arrival uploaded late', () => {
  const s7 = () => db.store.student.find((s) => s.id === 7);
  const t5 = () => db.store.staff.find((s) => s.id === 5);
  const pass = (kind, person, hhmm) => markPass({ schoolId: 1, kind, person, at: yesterdayAt(hhmm), method: 'fingerprint', deviceId: 10 });

  it('a student marked late becomes present', async () => {
    expect((await pass('student', s7(), '08:20')).status).toBe('late');
    const r = await pass('student', s7(), '07:50');
    expect(r).toMatchObject({ action: 'in', status: 'present', already: false });
    expect(db.store.attendance).toHaveLength(1);
    expect(db.store.attendance[0].status).toBe('present');
    // A later pass within the gap counts from the new arrival.
    const again = await pass('student', s7(), '08:00');
    expect(again).toMatchObject({ action: 'again', status: 'present' });
    expect(again.markedAt.getTime()).toBe(yesterdayAt('07:50').getTime());
  });

  it('an earlier arrival that is still after the late time stays late', async () => {
    await pass('student', s7(), '08:30');
    expect((await pass('student', s7(), '08:10')).status).toBe('late');
    expect(db.store.attendance[0].status).toBe('late');
  });

  it('a staff member\'s check-in moves back and late is undone', async () => {
    expect((await pass('staff', t5(), '08:20')).status).toBe('late');
    const r = await pass('staff', t5(), '07:55');
    expect(r.status).toBe('present');
    expect(db.store.staffAttendance).toHaveLength(1);
    expect(db.store.staffAttendance[0]).toMatchObject({ status: 'present', checkIn: yesterdayAt('07:55') });
  });
});

describe('who may mark from a scanner or the face kiosk', () => {
  const hoursAgo = (h) => new Date(Date.now() - h * 3600e3).toISOString();
  it('a teacher marks no staff, themselves included', () => {
    expect(refuseCaller({ role: 'teacher' }, 'staff')).toMatchObject({ status: 403 });
    expect(refuseCaller({ role: 'gatekeeper' }, 'staff')).toBeNull();
    expect(refuseCaller({ role: 'admin' }, 'staff')).toBeNull();
    expect(refuseCaller({ role: 'teacher' }, 'student')).toBeNull();
  });

  it('a time more than a day old or ahead of now is refused, except from the office', () => {
    expect(refuseCaller({ role: 'teacher' }, 'student', hoursAgo(2))).toBeNull();
    expect(refuseCaller({ role: 'teacher' }, 'student', hoursAgo(25))).toMatchObject({ status: 400, error: expect.stringMatching(/more than 24 hours old/) });
    expect(refuseCaller({ role: 'gatekeeper' }, 'staff', hoursAgo(25))).toMatchObject({ status: 400 });
    expect(refuseCaller({ role: 'gatekeeper' }, 'student', hoursAgo(-1))).toMatchObject({ status: 400, error: expect.stringMatching(/ahead of now/) });
    expect(refuseCaller({ role: 'gatekeeper' }, 'student', hoursAgo(-0.05))).toBeNull(); // 3 minutes: a clock a little fast
    expect(refuseCaller({ role: 'principal' }, 'staff', hoursAgo(72))).toBeNull();
    expect(refuseCaller({ role: 'teacher' }, 'student', 'not a time')).toBeNull(); // marked now
  });
});
