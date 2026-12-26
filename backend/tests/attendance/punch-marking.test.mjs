/**
 * Who a machine's user number is (and one that is both a roll number and an
 * employee code), an earlier arrival that comes in late, a student marked on
 * the register who scans later, and a batch where one punch cannot be saved
 * (attendanceDevice / punchIntake services), against an in-memory database.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, yesterdayAt, prisma } from './fakeDb.mjs';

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

describe('a student marked on the register, then scanning', () => {
  const { dayStart } = require('../../src/services/attendanceMark.service.js');
  const s9 = () => db.store.student.find((s) => s.id === 9);
  const pass = (hhmm, extra = {}) => markPass({ schoolId: 1, kind: 'student', person: s9(), at: yesterdayAt(hhmm), method: 'fingerprint', deviceId: 10, ...extra });
  const onRegister = (status = 'present') => db.store.attendance.push({
    id: 1, schoolId: 1, studentId: 9, date: dayStart(yesterdayAt('08:00')), status, method: 'manual', createdAt: yesterdayAt('07:45'),
  });

  it('arrives (not "left"), and the register\'s present stays', async () => {
    onRegister();
    const r = await pass('08:40'); // after the late time and after the gap from the register
    expect(r).toMatchObject({ action: 'in', status: 'present', already: false });
    expect(r.message).toBe('Student 9 arrived at 08:40 (already marked present on the register).');
    expect(db.store.attendance).toHaveLength(1);
    expect(db.store.attendance[0].status).toBe('present');
    expect(db.store.biometricPunch).toEqual([expect.objectContaining({ personId: 9, direction: 'in' })]);
    // Then the usual rules from that arrival: again within the gap, left after it.
    expect(await pass('08:50')).toMatchObject({ action: 'again' });
    expect(await pass('14:00')).toMatchObject({ action: 'out' });
  });

  it('marked late on the register stays late', async () => {
    onRegister('late');
    expect(await pass('08:05')).toMatchObject({ action: 'in', status: 'late', message: expect.stringMatching(/already marked late on the register/) });
  });

  it('a scan the gate says is "out" still means leaving', async () => {
    onRegister();
    expect(await pass('13:30', { direction: 'out' })).toMatchObject({ action: 'out' });
  });
});

describe('a machine number that is both a roll number and an employee code', () => {
  const I = require('../../src/services/punchIntake.service.js');
  // 40: no Device ID (it does not start with 1 or 2); student 10's roll number and staff 6's code.
  beforeEach(() => {
    db.store.student.push(student(10, '40'));
    db.store.staff.push(staffer(6, '40'));
  });

  it('is not guessed: refused with what to do, and not remembered', async () => {
    const r = await findPerson(1, '40', { machine: true });
    expect(r).toMatchObject({ status: 409, ambiguous: true });
    expect(r.error).toBe("User number 40 is both a student's roll number and a staff member's code: link it once in Attendance Tracker → Fingerprint Machines → People & fingers → Users on the machines.");
    const p = await M.personForPin(1, '40');
    expect(p).toMatchObject({ ambiguous: true });
    expect(db.store.biometricUser).toEqual([]);
  });

  it('its punches wait like an unknown number\'s, and are marked once the office links it', async () => {
    const r = await I.takePunches({ schoolId: 1, deviceId: 10, punches: [{ pin: '40', at: yesterdayAt('07:55') }] });
    expect(r).toMatchObject({ marked: 0, notLinked: 1, ambiguous: ['40'] });
    expect(I.summaryText(r)).toMatch(/user number 40 is both a student's roll number and a staff member's code: link it once/);
    expect(db.store.biometricPunch).toEqual([expect.objectContaining({ pin: '40', matched: false, personType: 'unknown' })]);
    expect(db.store.attendance).toHaveLength(0);
    const linked = await M.linkPin({ schoolId: 1, pin: '40', kind: 'staff', personId: 6, userId: 1 });
    expect(linked.marked).toBe(1);
    expect(db.store.staffAttendance).toEqual([expect.objectContaining({ staffId: 6 })]);
    // Linked now: the next punch goes to staff 6 at once.
    const next = await I.takePunches({ schoolId: 1, deviceId: 10, punches: [{ pin: '40', at: yesterdayAt('14:00') }] });
    expect(next.marked).toBe(1);
  });

  it('a card printing 40 still means the roll number (only machine numbers are refused)', async () => {
    expect(await findPerson(1, '40')).toMatchObject({ kind: 'student', person: { id: 10 } });
  });

  it('a Device ID is still remembered at once', async () => {
    await M.personForPin(1, '25');
    expect(db.store.biometricUser).toEqual([expect.objectContaining({ pin: '25', personType: 'staff', personId: 5, linkHow: 'auto' })]);
  });
});

describe('a batch of punches where one cannot be saved', () => {
  const I = require('../../src/services/punchIntake.service.js');
  const at = (hhmm) => yesterdayAt(hhmm);
  const batch = [{ pin: '25', at: at('07:50') }, { pin: '17', at: at('07:52') }, { pin: '25', at: at('14:10') }];

  it('the others are saved, the one is counted, and sending the batch again saves it once', async () => {
    const real = prisma.biometricPunch.findFirst;
    // The database drops the connection for staff #5's 14:10 punch only.
    prisma.biometricPunch.findFirst = async (a) => {
      if (a?.where?.personType === 'staff' && a?.where?.punchTime?.getTime?.() === at('14:10').getTime()) throw new Error('Connection lost');
      return real(a);
    };
    let r;
    try {
      r = await I.takePunches({ schoolId: 1, deviceId: 10, punches: batch });
    } finally { prisma.biometricPunch.findFirst = real; }
    expect(r).toMatchObject({ marked: 2, failed: 1 });
    expect(I.summaryText(r, { again: 'upload the file again; punches already saved are not counted twice' }))
      .toBe('2 marked, 1 could not be saved now: upload the file again; punches already saved are not counted twice');
    expect(db.store.biometricPunch).toHaveLength(2);

    const again = await I.takePunches({ schoolId: 1, deviceId: 10, punches: batch });
    expect(again).toMatchObject({ marked: 1, again: 2, failed: 0 });
    expect(db.store.biometricPunch).toHaveLength(3);
    expect(db.store.staffAttendance[0].checkOut).toEqual(at('14:10'));
  });
});
