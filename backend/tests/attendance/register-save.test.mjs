/**
 * The class register and the staff register against a fingerprint scan:
 * a register marked at 7:55 (kept offline) and sent at 9:00 must not make
 * Ali absent after he scanned in at 8:10, nor text his parents. The teacher
 * can still choose "mark absent anyway" (override), but not over a scan made
 * after the register was marked (savedAt). The absent SMS count is the
 * server's own.
 */
import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'module';
import { installFakeDb, call, yesterdayAt } from './fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
// No message leaves the test: the absent alert is recorded instead. Replaced
// before the routes are loaded (they keep the function they find then).
const whatsapp = require('../../src/services/whatsapp.service.js');
const texted = [];
const realAbsent = whatsapp.sendAbsentNotification;
whatsapp.sendAbsentNotification = async (msg) => { texted.push(msg); return { success: true }; };
const attendance = require('../../src/routes/attendance.routes.js');
const { markPass } = require('../../src/services/attendanceDevice.service.js');
afterAll(() => { whatsapp.sendAbsentNotification = realAbsent; db.restore(); });

const admin = { id: 1, role: 'admin' };
const settings = JSON.stringify({ attendanceDevices: { lateAfter: '08:30', staffLateAfter: '08:30' } });
const ali = { id: 7, schoolId: 1, name: 'Ali Raza', rollNo: '25', status: 'active', deletedAt: null, classId: 3, emergencyPhone: '03001111111', fatherName: 'Raza', class: { name: 'Class 5' } };
const sara = { id: 8, schoolId: 1, name: 'Sara Khan', rollNo: '26', status: 'active', deletedAt: null, classId: 3, emergencyPhone: '03002222222', fatherName: 'Khan', class: { name: 'Class 5' } };
const bilal = { id: 9, schoolId: 1, name: 'Bilal Ahmed', rollNo: '27', status: 'active', deletedAt: null, classId: 3, emergencyPhone: null, fatherName: 'Ahmed', class: { name: 'Class 5' } };
const sana = { id: 5, schoolId: 1, name: 'Sana Bibi', empCode: 'T5', designation: 'Teacher', isActive: true, deletedAt: null };

// Yesterday (Pakistan calendar): every time of it is in the past.
const at = (hhmm) => yesterdayAt(hhmm);
const day = new Date(at('12:00').getTime() + 5 * 3600e3).toISOString().slice(0, 10);
// The day as the register stores it (local midnight), whatever this computer's time zone.
const dayKey = () => { const d = new Date(day); d.setHours(0, 0, 0, 0); return d; };
const recordOf = (studentId) => db.store.attendance.find((a) => a.studentId === studentId);
const save = (body) => call(attendance, { method: 'POST', url: '/save', user: admin, body: { classId: 3, date: day, ...body } });
const scan = (person, hhmm, kind = 'student') => markPass({ schoolId: 1, kind, person, at: at(hhmm), method: 'fingerprint', deviceId: 10 });

beforeEach(() => {
  texted.length = 0;
  db.reset({ school: [{ id: 1, name: 'Daffodils School', settingsJson: settings }], student: [ali, sara, bilal], staff: [sana] });
});

describe('a register saved late does not undo a fingerprint scan', () => {
  it('the 7:55 register sent at 9:00 keeps Ali present (scanned 8:10) and texts only Sara', async () => {
    const r0 = await scan(ali, '08:10');
    expect(r0.status).toBe('present');
    expect(recordOf(7)).toMatchObject({ status: 'present', method: 'biometric' });

    const r = await save({
      savedAt: at('07:55').toISOString(),
      records: [{ studentId: 7, status: 'absent' }, { studentId: 8, status: 'absent' }, { studentId: 9, status: 'present' }],
    });
    expect(r.status).toBe(200);
    expect(r.body.kept).toEqual([expect.objectContaining({ studentId: 7, name: 'Ali Raza', time: '08:10', status: 'present' })]);
    expect(new Date(r.body.kept[0].at).getTime()).toBe(at('08:10').getTime());
    expect(r.body.message).toContain('Ali Raza scanned in at 08:10: kept present.');
    expect(recordOf(7)).toMatchObject({ status: 'present', method: 'biometric' });
    expect(recordOf(7).notified).toBeFalsy();
    expect(recordOf(8)).toMatchObject({ status: 'absent', notified: true });
    expect(recordOf(9)).toMatchObject({ status: 'present' });
    // The server's own count: Sara only (Ali was kept, Bilal is present).
    expect(r.body.notified).toBe(1);
    expect(texted.map((t) => t.studentName)).toEqual(['Sara Khan']);
  });

  it('a register-marked present with a scan that day is kept too', async () => {
    db.store.attendance.push({ id: 1, schoolId: 1, studentId: 7, classId: 3, date: dayKey(), status: 'present', method: 'manual', notified: false });
    db.store.biometricPunch.push({ id: 1, schoolId: 1, personType: 'student', personId: 7, method: 'fingerprint', direction: 'in', punchTime: at('08:02') });
    const r = await save({ records: [{ studentId: 7, status: 'absent' }] });
    expect(r.body.kept).toHaveLength(1);
    expect(r.body.kept[0].time).toBe('08:02');
    expect(recordOf(7).status).toBe('present');
    expect(texted).toHaveLength(0);
  });

  it('present on the register only (no scan): the register may make them absent and text', async () => {
    db.store.attendance.push({ id: 1, schoolId: 1, studentId: 8, classId: 3, date: dayKey(), status: 'present', method: 'manual', notified: false });
    const r = await save({ records: [{ studentId: 8, status: 'absent' }] });
    expect(r.body.kept).toEqual([]);
    expect(recordOf(8)).toMatchObject({ status: 'absent', notified: true, method: 'manual' });
    expect(r.body.notified).toBe(1);
  });

  it('"mark absent anyway" (override) makes a scanned student absent and texts the parent', async () => {
    await scan(ali, '08:10');
    const r = await save({ override: true, records: [{ studentId: 7, status: 'absent' }] });
    expect(r.body.kept).toEqual([]);
    expect(recordOf(7)).toMatchObject({ status: 'absent', method: 'manual', notified: true });
    expect(r.body.notified).toBe(1);
    expect(texted.map((t) => t.studentName)).toEqual(['Ali Raza']);
  });

  it('but never over a scan made after the register was marked', async () => {
    await scan(ali, '08:10');
    const r = await save({ override: true, savedAt: at('07:55').toISOString(), records: [{ studentId: 7, status: 'absent' }] });
    expect(r.body.kept.map((k) => k.studentId)).toEqual([7]);
    expect(recordOf(7).status).toBe('present');
    expect(texted).toHaveLength(0);
  });

  it('a late scan is kept late', async () => {
    const r0 = await scan(ali, '08:45');
    expect(r0.status).toBe('late');
    const r = await save({ records: [{ studentId: 7, status: 'absent' }] });
    expect(r.body.kept[0]).toMatchObject({ studentId: 7, status: 'late', time: '08:45' });
    expect(r.body.message).toContain('kept late');
  });

  it('saved again unchanged: the mark still says it came from the fingerprint machine', async () => {
    await scan(ali, '08:10');
    const before = { ...recordOf(7) };
    const r = await save({ records: [{ studentId: 7, status: 'present' }, { studentId: 8, status: 'present' }] });
    expect(r.body.saved).toBe(2);
    expect(recordOf(7)).toMatchObject({ status: 'present', method: 'biometric', markedBy: before.markedBy });
    // Changing it is still the register's choice (late is not "absent").
    await save({ records: [{ studentId: 7, status: 'late' }] });
    expect(recordOf(7)).toMatchObject({ status: 'late', method: 'manual' });
  });

  it('ids sent as text find their records (and the kept list uses numbers)', async () => {
    await scan(ali, '08:10');
    const r = await save({ records: [{ studentId: '7', status: 'absent' }] });
    expect(r.body.kept.map((k) => k.studentId)).toEqual([7]);
    expect(db.store.attendance.filter((a) => a.studentId === 7)).toHaveLength(1);
  });

  it('a correction without notifying texts nobody; the count says 0', async () => {
    const r = await save({ notifyAbsent: false, records: [{ studentId: 8, status: 'absent' }, { studentId: 9, status: 'absent' }] });
    expect(r.body.notified).toBe(0);
    expect(texted).toHaveLength(0);
    expect(recordOf(8)).toMatchObject({ status: 'absent', notified: false });
  });

  it('the count is of parents actually texted (no phone number: not counted)', async () => {
    const r = await save({ records: [{ studentId: 8, status: 'absent' }, { studentId: 9, status: 'absent' }] });
    expect(r.body.notified).toBe(1);
    expect(texted.map((t) => t.parentPhone)).toEqual(['03002222222']);
    // Saved again: Sara's parents are not texted twice.
    const again = await save({ records: [{ studentId: 8, status: 'absent' }, { studentId: 9, status: 'absent' }] });
    expect(again.body.notified).toBe(0);
    expect(texted).toHaveLength(1);
  });
});

describe('the period register follows the same rule', () => {
  it('a student who scanned in is not made absent by period marks', async () => {
    await scan(ali, '08:10');
    const r = await call(attendance, {
      method: 'POST', url: '/period', user: admin,
      body: { classId: 3, date: day, records: [{ studentId: 7, period: 1, status: 'absent' }, { studentId: 8, period: 1, status: 'absent' }] },
    });
    expect(r.status).toBe(200);
    expect(r.body.kept.map((k) => k.studentId)).toEqual([7]);
    expect(recordOf(7).status).toBe('present');
    expect(recordOf(8).status).toBe('absent');
  });
});

describe('the staff register does not undo a fingerprint check-in', () => {
  const staffSave = (body) => call(attendance, { method: 'POST', url: '/staff', user: admin, body: { date: day, ...body } });
  const staffRecord = () => db.store.staffAttendance.find((s) => s.staffId === 5);

  it('Sana checked in at 08:05: a register saying absent keeps her present', async () => {
    const r0 = await scan(sana, '08:05', 'staff');
    expect(r0.status).toBe('present');
    const r = await staffSave({ savedAt: at('07:50').toISOString(), records: [{ staffId: 5, status: 'absent' }] });
    expect(r.status).toBe(200);
    expect(r.body.kept).toEqual([expect.objectContaining({ staffId: 5, name: 'Sana Bibi', time: '08:05', status: 'present' })]);
    expect(r.body.message).toContain('Sana Bibi checked in at 08:05: kept present.');
    expect(r.body.saved).toBe(0);
    expect(staffRecord()).toMatchObject({ status: 'present', method: 'biometric' });
  });

  it('the office can still mark her absent on purpose (override)', async () => {
    await scan(sana, '08:05', 'staff');
    const r = await staffSave({ override: true, records: [{ staffId: 5, status: 'absent' }] });
    expect(r.body.kept).toEqual([]);
    expect(staffRecord().status).toBe('absent');
  });

  it('present or leave from the register still saves as before', async () => {
    await scan(sana, '08:05', 'staff');
    const r = await staffSave({ records: [{ staffId: 5, status: 'leave' }] });
    expect(r.body.kept).toEqual([]);
    expect(staffRecord().status).toBe('leave');
  });
});
