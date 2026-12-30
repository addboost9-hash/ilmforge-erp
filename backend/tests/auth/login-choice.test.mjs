/**
 * Signing in when one email or phone fits more than one account (an owner's
 * phone is also a parent's elsewhere, an expired school and a new one share
 * the email): the password is checked against all of them, then the account
 * meant is chosen: the school asked for, an administrator's for the
 * connector, an account that can sign in. What is wrong with an account
 * (deactivated, school inactive) is told only after its password, with a
 * code a program can read.
 */
import { describe, it, expect, beforeAll, beforeEach, afterAll } from 'vitest';
import { createRequire } from 'module';
import bcrypt from 'bcryptjs';
import { installFakeDb } from '../attendance/fakeDb.mjs';

const require = createRequire(import.meta.url);
const db = installFakeDb();
const auth = require('../../src/services/auth.service.js');
afterAll(() => db.restore());

const PHONE = '03001234567';
let hash;
let other;
beforeAll(async () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-secret-for-login-choice';
  hash = await bcrypt.hash('Right#123', 4);
  other = await bcrypt.hash('Other#456', 4);
});

const school = (id, name, slug, status = 'active') => ({ id, name, slug, status });
const OLD = school(1, 'Old Test School', 'old-test', 'inactive');
const NEW = school(2, 'Future Foundation School', 'ffs');
const THIRD = school(3, 'City Grammar', 'city-grammar');
const user = (id, s, role, extra = {}) => ({
  id, schoolId: s.id, school: s, role, name: `User ${id}`, email: extra.email ?? null, phone: PHONE,
  passwordHash: extra.passwordHash ?? hash, isActive: extra.isActive ?? true, deletedAt: null,
  phoneVerifiedAt: new Date(), mustChangePassword: false, campusId: null,
});

const seed = (users) => db.reset({ school: [OLD, NEW, THIRD], user: users, staff: [], student: [] });
const login = (extra = {}) => auth.login({ phone: PHONE, password: 'Right#123', ...extra });
const refusal = (p) => p.then(() => null, (e) => e);

describe('one phone, several accounts', () => {
  beforeEach(() => seed([user(10, OLD, 'admin'), user(11, NEW, 'admin')]));

  it('signs in to the school that is active, not the expired one found first', async () => {
    const r = await login();
    expect(r.user).toMatchObject({ id: 11, schoolId: 2 });
    expect(r.school).toMatchObject({ name: 'Future Foundation School', slug: 'ffs' });
  });

  it('the school asked for (its link, or the code typed on the connector) comes first', async () => {
    const e = await refusal(login({ schoolSlug: 'OLD-TEST ' }));
    expect(e).toMatchObject({ status: 403, code: 'SCHOOL_INACTIVE' });
  });

  it("for the connector an administrator's account is chosen over a teacher's", async () => {
    seed([user(20, NEW, 'teacher'), user(21, THIRD, 'admin')]);
    expect((await login()).user.id).toBe(20); // the website: as found
    const r = await login({ purpose: 'connector' });
    expect(r.user).toMatchObject({ id: 21, role: 'admin' });
  });

  it('names the other schools the same email and password administer, for the connector only', async () => {
    seed([user(30, NEW, 'admin'), user(31, THIRD, 'admin'), user(32, OLD, 'admin'), user(33, THIRD, 'parent', { passwordHash: other })]);
    const r = await login({ purpose: 'connector' });
    expect(r.user.id).toBe(30);
    expect(r.alsoIn).toEqual([{ name: 'City Grammar', slug: 'city-grammar' }]); // not the inactive school
    expect((await login()).alsoIn).toBeUndefined();
  });

  it('chooses only among accounts whose password is right', async () => {
    seed([user(40, NEW, 'admin', { passwordHash: other }), user(41, THIRD, 'teacher')]);
    expect((await login({ purpose: 'connector' })).user.id).toBe(41);
  });
});

describe('refusals', () => {
  it('a wrong password: 401 with a code, recorded against the likeliest account', async () => {
    seed([user(50, NEW, 'admin')]);
    const e = await refusal(login({ password: 'nope' }));
    expect(e).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(db.store.auditLog.at(-1)).toMatchObject({ action: 'LOGIN_FAILED', userId: 50 });
  });

  it("an account's state is told only to someone who knows its password", async () => {
    seed([user(60, OLD, 'admin')]);
    expect(await refusal(login({ password: 'nope' }))).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
    expect(await refusal(login())).toMatchObject({ status: 403, code: 'SCHOOL_INACTIVE' });
    seed([user(61, NEW, 'admin', { isActive: false })]);
    expect(await refusal(login({ password: 'nope' }))).toMatchObject({ status: 401 });
    expect(await refusal(login())).toMatchObject({ status: 403, code: 'ACCOUNT_DEACTIVATED' });
  });

  it('no account at all: 401', async () => {
    seed([]);
    expect(await refusal(login())).toMatchObject({ status: 401, code: 'INVALID_CREDENTIALS' });
  });
});
