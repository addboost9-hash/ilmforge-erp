const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const crypto = require('crypto');
const { v4: uuidv4 } = require('uuid');
const prisma = require('../config/prisma');
const phoneUtil = require('../utils/phone');
const slugUtil = require('../utils/slug');
const { equals: ciEquals } = require('../utils/search');
const { sendSMS } = require('./sms.service');
const { sendEmail, sendWelcomeEmail, sendOTPEmail, sendSchoolReadyEmail } = require('./email.service');

// The refresh tokens' key. The Windows installer (Setup.ps1) and
// START_LOCAL.bat never set JWT_REFRESH_SECRET, and signing with no key threw,
// so sign-in failed there. Without one, a key derived from JWT_SECRET is used
// (never the access key itself, so an access token is no refresh token).
const refreshSecret = () => process.env.JWT_REFRESH_SECRET
  || (process.env.JWT_SECRET && crypto.createHmac('sha256', process.env.JWT_SECRET).update('ilmforge-refresh-token').digest('hex'));

const FRONTEND_URL = process.env.FRONTEND_URL || (process.env.NODE_ENV === 'production' ? 'https://ilmforge-erp.vercel.app' : 'http://localhost:3000');

const normalizeBaseUrl = (url) => String(url || '').trim().replace(/\/$/, '');

const resolveFrontendUrl = (requestOrigin) => {
  const origin = normalizeBaseUrl(requestOrigin);
  const envBase = normalizeBaseUrl(FRONTEND_URL);
  const isLocalOrigin = /^http:\/\/localhost:\d+$/i.test(origin);

  // In non-production, prefer caller origin so generated onboarding links match the running frontend.
  if (process.env.NODE_ENV !== 'production' && isLocalOrigin) {
    return origin;
  }

  return envBase || 'http://localhost:3000';
};

// Generate a 6-digit OTP
const generateOTP = () => Math.floor(100000 + Math.random() * 900000).toString();

/**
 * Generate a strong random password  e.g.  Sch#7mK9pL
 * Format: "Sch" + 3 random digits + "#" + 4 random alphanumeric
 */
const generatePassword = () => {
  const chars    = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz';
  const digits   = '23456789';
  const specials = '#@!$';
  const rand = (s) => s[crypto.randomInt(s.length)];
  return (
    'Sch' +
    rand(digits) + rand(digits) + rand(digits) +
    rand(specials) +
    rand(chars) + rand(chars) + rand(chars) + rand(chars)
  );
};

// Register new school — password is auto-generated and sent via email
const register = async ({ schoolName, name, email, phone, password: userPassword, plan = 'free', logoUrl = '', requestOrigin = '' }) => {
  const frontendBase = resolveFrontendUrl(requestOrigin);
  const normalizedEmail = String(email || '').trim().toLowerCase();

  const [existingSchools, existingUsers] = await Promise.all([
    prisma.school.findMany({ where: { email: normalizedEmail, deletedAt: null } }),
    prisma.user.findMany({ where: { email: normalizedEmail, deletedAt: null } }),
  ]);

  if (existingSchools.length || existingUsers.length) {
    if (process.env.NODE_ENV !== 'production') {
      // Local/dev convenience: allow re-registering with same test email by archiving old active rows.
      for (const u of existingUsers) {
        await prisma.user.update({
          where: { id: u.id },
          data: {
            email: `archived+${u.id}+${Date.now()}@example.local`,
            isActive: false,
            deletedAt: new Date(),
          },
        });
      }
      for (const s of existingSchools) {
        await prisma.school.update({
          where: { id: s.id },
          data: {
            email: `archived-school+${s.id}+${Date.now()}@example.local`,
            status: 'inactive',
            deletedAt: new Date(),
          },
        });
      }
    } else {
    throw {
      status: 409,
      message: 'This email is already registered. Use another email or ask admin to resend credentials.',
      code: 'EMAIL_ALREADY_EXISTS',
    };
    }
  }

  // If user provided a password use it; otherwise generate one
  const plainPassword = userPassword && userPassword.length >= 8
    ? userPassword
    : generatePassword();
  const passwordHash = await bcrypt.hash(plainPassword, 12);

  // The school's web name, used in all its public links. A clean name
  // ("future-foundation-school", "-2" if taken) for the first attempt; the
  // random form is only a fallback if another school takes it in the same
  // instant.
  const baseSlug = slugUtil.slugify(schoolName) || 'school';
  const cleanSlug = await slugUtil.freeSlug(prisma, schoolName);
  const buildUniqueSlug = () => `${baseSlug.slice(0, 24)}-${Date.now().toString(36)}-${uuidv4().slice(0, 6)}`;
  const safeLogoUrl = typeof logoUrl === 'string' && logoUrl.length > 10 && logoUrl.length <= 1_500_000
    ? logoUrl
    : null;

  // Create school + campus + admin user; in dev retry once if a race caused unique conflict.
  const createSchoolGraph = async (uniqueSlug) => {
    return prisma.$transaction(async (tx) => {
      const school = await tx.school.create({
        data: {
          name: schoolName,
          slug: uniqueSlug,
          logoUrl: safeLogoUrl,
          email: normalizedEmail,
          plan,
          trialEndsAt: plan !== 'free' ? new Date(Date.now() + 3 * 24 * 60 * 60 * 1000) : null,
        }
      });

      const campus = await tx.campus.create({
        data: { schoolId: school.id, name: 'Main Campus', isMain: true }
      });

      const user = await tx.user.create({
        data: {
          schoolId: school.id,
          campusId: campus.id,
          name,
          email: normalizedEmail,
          phone,
          role: 'admin',
          passwordHash,
          mustChangePassword: false,
        }
      });

      return { school, campus, user };
    });
  };

  let result;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      result = await createSchoolGraph(attempt === 0 ? cleanSlug : buildUniqueSlug());
      break;
    } catch (err) {
      // Another school took the same name a moment ago: retry with the
      // fallback form. Safe in production too; nothing was written.
      if (err?.code === 'P2002' && String(err?.meta?.target || '').includes('slug') && attempt === 0) continue;
      const canRetry = process.env.NODE_ENV !== 'production' && err?.code === 'P2002' && attempt === 0;
      if (!canRetry) throw err;

      const retryUsers = await prisma.user.findMany({ where: { email: normalizedEmail, deletedAt: null } });
      const retrySchools = await prisma.school.findMany({ where: { email: normalizedEmail, deletedAt: null } });
      for (const u of retryUsers) {
        await prisma.user.update({
          where: { id: u.id },
          data: {
            email: `archived+${u.id}+${Date.now()}@example.local`,
            isActive: false,
            deletedAt: new Date(),
          },
        });
      }
      for (const s of retrySchools) {
        await prisma.school.update({
          where: { id: s.id },
          data: {
            email: `archived-school+${s.id}+${Date.now()}@example.local`,
            status: 'inactive',
            deletedAt: new Date(),
          },
        });
      }
    }
  }

  if (!result) throw { status: 500, message: 'Registration could not be completed. Please retry.' };

  // Generate OTP and save to DB
  const otp = generateOTP();
  const otpHash = await bcrypt.hash(otp, 10);
  const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

  await prisma.otpToken.create({
    data: {
      userId: result.user.id,
      phone,
      otpHash,
      type: 'phone',
      expiresAt,
    }
  });

  // 1. Send OTP via EMAIL (Office365) — primary verification method
  const otpEmailResult = await sendOTPEmail({
    to: email,
    name,
    otp,
    schoolName,
    password: plainPassword,
    loginUrl: `${frontendBase}/login`,
  });

  // Also send via SMS as backup if phone provided
  if (phone) {
    await sendSMS(phone, `Daffodils ERP OTP: ${otp}. Valid 10 mins.`);
  }

  // 2. Send branded welcome email with login credentials via Office365
  const loginUrl  = frontendBase;
  const welcomeEmailResult = await sendWelcomeEmail({
    to:         email,
    name,
    schoolName,
    email,
    schoolSlug: result.school.slug,
    password:   plainPassword,  // ← the generated (or user-provided) password
    loginUrl,
  });

  console.log(`School registered: ${schoolName} (${email})`);
  // Always log OTP to server console (visible in Render logs) for support purposes
  console.log(`[OTP] Registration OTP for ${email} (userId=${result.user.id}): ${otp} — valid 10 mins`);
  if (!otpEmailResult?.success) {
    console.error(`[OTP] Email delivery FAILED for ${email}. Error: ${otpEmailResult?.error}`);
  }

  // Unique branded school link (slug-based)
  const schoolLink = `${frontendBase}/login?slug=${result.school.slug}`;
  const emailDelivery = {
    otpEmailSent: Boolean(otpEmailResult?.success),
    welcomeEmailSent: Boolean(welcomeEmailResult?.success),
  };

  return {
    userId:      result.user.id,
    schoolId:    result.school.id,
    phoneMasked: phone ? phone.replace(/(\d{4})\d{4}(\d{2})/, '$1****$2') : null,
    message:     emailDelivery.otpEmailSent || emailDelivery.welcomeEmailSent
      ? 'Registration successful! Check your email for login credentials.'
      : 'Registration successful, but email delivery failed. Please use resend credentials.',
    // ═══ Credentials payload for onboarding success popup ═══
    onboarding: {
      schoolName,
      schoolSlug:  result.school.slug,
      schoolLink,                    // unique login link for THIS school only
      schoolPage: `${frontendBase}/s/${result.school.slug}`, // public page: apply, fee slip, sign-in
      schoolLogoUrl: safeLogoUrl,
      adminEmail:  email,
      adminPassword: plainPassword,  // shown once in popup — user must save it
      loginUrl,
      emailSentTo: email,
      emailDelivery,
    },
    // Return devOtp when email delivery fails so user can proceed
    // This is safe because the OTP is short-lived (10 min) and tied to userId
    devOtp: !otpEmailResult?.success ? otp : undefined,
    emailFailed: !otpEmailResult?.success,
  };
};

const resendCredentialsForUser = async ({ userId, requestOrigin = '' }) => {
  const frontendBase = resolveFrontendUrl(requestOrigin);
  const user = await prisma.user.findUnique({ where: { id: parseInt(userId) }, include: { school: true } });
  if (!user) throw { status: 404, message: 'User not found.' };

  const tempPassword = generatePassword();
  const passwordHash = await bcrypt.hash(tempPassword, 12);
  await prisma.user.update({ where: { id: user.id }, data: { passwordHash, mustChangePassword: true, tokenVersion: { increment: 1 } } });

  const loginUrl = frontendBase;
  const mail = await sendSchoolReadyEmail({
    to: user.email,
    name: user.name,
    schoolName: user.school?.name || 'Your School',
    schoolSlug: user.school?.slug || '',
    loginUrl,
    email: user.email,
    password: tempPassword,
  });

  // DEV-ONLY: log temp password to server console — never expose in API response.
  if (process.env.NODE_ENV !== 'production') {
    console.log(`[DEV-ONLY] Temp password for userId=${user.id}: ${tempPassword}`);
  }

  return {
    message: mail?.success ? 'Credentials email sent.' : 'Could not send email. Check SMTP settings.',
    emailSent: Boolean(mail?.success),
    // tempPassword intentionally omitted from response — logged server-side above.
  };
};

// Verify Phone OTP
const verifyPhone = async ({ userId, otp, requestOrigin = '' }) => {
  const frontendBase = resolveFrontendUrl(requestOrigin);
  const otpRecord = await prisma.otpToken.findFirst({
    where: { userId, type: 'phone', isUsed: false },
    orderBy: { createdAt: 'desc' }
  });

  if (!otpRecord) throw { status: 400, message: 'OTP not found or expired. Please request a new one.' };
  if (new Date() > otpRecord.expiresAt) throw { status: 400, message: 'OTP has expired. Please request a new one.' };

  // Check limit BEFORE comparing so the 5th bad guess locks the record — prevents 6-guess window.
  if (otpRecord.attempts >= 5) {
    await prisma.otpToken.update({ where: { id: otpRecord.id }, data: { isUsed: true } });
    throw { status: 429, message: 'Too many wrong attempts. Please request a new OTP.' };
  }

  // Increment attempt counter BEFORE comparing to close the off-by-one window.
  const updated = await prisma.otpToken.update({
    where: { id: otpRecord.id },
    data: { attempts: { increment: 1 } },
  });

  const isValid = await bcrypt.compare(otp, otpRecord.otpHash);

  if (!isValid) {
    const remaining = 5 - updated.attempts;
    throw { status: 400, message: `Invalid OTP. ${remaining} attempt(s) remaining.` };
  }

  // Mark OTP as used and verify email
  await prisma.$transaction([
    prisma.otpToken.update({ where: { id: otpRecord.id }, data: { isUsed: true } }),
    prisma.user.update({ where: { id: userId }, data: { phoneVerifiedAt: new Date() } }),
  ]);

  // Issue tokens
  const user  = await prisma.user.findUnique({ where: { id: userId }, include: { school: true } });
  const tokens = generateTokens(user);

  await prisma.auditLog.create({
    data: { schoolId: user.schoolId, userId: user.id, action: 'EMAIL_VERIFIED', resource: 'user', resourceId: user.id }
  });

  // ── Send "School is Ready" email with unique branded login link ──────
  const schoolSlug  = user.school?.slug || '';
  // Unique link: /login?slug=future-foundation-abc&ref=verified
  const uniqueLoginUrl = `${frontendBase}/login?slug=${schoolSlug}&ref=verified`;

  await sendSchoolReadyEmail({
    to:         user.email,
    name:       user.name,
    schoolName: user.school?.name || 'Your School',
    schoolSlug,
    loginUrl:   uniqueLoginUrl,
    email:      user.email,
    password:   '',
  });

  return { ...tokens, user: sanitizeUser(user), school: publicSchool(user.school) };
};

// Resend OTP — now sends via email (Office365) + SMS backup
const resendOTP = async ({ userId }) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw { status: 404, message: 'User not found.' };

  // Invalidate existing OTPs
  await prisma.otpToken.updateMany({ where: { userId, type: 'phone', isUsed: false }, data: { isUsed: true } });

  const otp     = generateOTP();
  const otpHash = await bcrypt.hash(otp, 10);

  await prisma.otpToken.create({
    data: { userId, phone: user.phone, otpHash, type: 'phone', expiresAt: new Date(Date.now() + 10 * 60 * 1000) }
  });

  // Send new OTP via email
  if (user.email) {
    await sendOTPEmail({ to: user.email, name: user.name, otp, schoolName: 'Daffodils ERP' });
  }

  // Backup: also send via SMS
  if (user.phone) {
    await sendSMS(user.phone, `Daffodils ERP OTP: ${otp}. Valid 10 mins.`);
  }

  // Always log OTP (visible in Render logs for admin support)
  console.log(`[OTP] Resend OTP for ${user.email} (userId=${userId}): ${otp}`);

  return {
    message: 'Verification code resent to your email.',
    // Return devOtp so frontend can show it when email delivery fails
    devOtp: process.env.NODE_ENV !== 'production' ? otp : undefined,
    // In production, hint to check Render logs
    hint: process.env.NODE_ENV === 'production' ? 'Check your email inbox and spam folder. If not received, contact support.' : undefined,
  };
};

// Roles that may set up the IlmForge Biometric Connector (/biometric/connector).
const CONNECTOR_ROLES = ['super_admin', 'admin'];

/*
 * Which of the accounts an email or phone fits is meant, once the password
 * has been checked against all of them. Neither is unique across schools: an
 * owner's phone is also a parent's in another school, an old school that
 * expired and a new one share the email. The first account used to win, so a
 * sign-in could land on the expired school ("School account is inactive") or
 * on a teacher's account while the person's own admin account was fine; on
 * the website the school's own link hid this (it sends the school), the
 * connector and the plain /login page do not.
 *
 * In order: the school whose link opened the sign-in (or whose code was
 * typed), for the connector an administrator's account, then an account that
 * can sign in at all (active, school active). Ties keep the order found.
 */
const usableAccount = (u) => Boolean(u.isActive && u.school && u.school.status === 'active');
const pickAccount = (fits, { linkSchoolId = null, wantRoles = null } = {}) => {
  const score = (u) => (linkSchoolId && u.schoolId === linkSchoolId ? 4 : 0)
    + (wantRoles && wantRoles.includes(u.role) ? 2 : 0)
    + (usableAccount(u) ? 1 : 0);
  return fits.reduce((best, u) => (score(u) > score(best) ? u : best), fits[0]);
};

// Login. purpose: 'connector' from the IlmForge Biometric Connector (an
// administrator's account is preferred, and other schools the same email and
// password administer are named, so the right school can be chosen there).
const login = async ({ email, phone, password, schoolSlug, purpose }) => {
  const forConnector = purpose === 'connector';
  // Build OR conditions: support login by email (case-insensitive) or phone number
  const identifier = email || phone;
  const normalizedEmail = identifier ? identifier.trim().toLowerCase() : null;
  const normalizedPhone = identifier ? identifier.trim().replace(/[^0-9+]/g, '') : null;
  const orConditions = [];
  if (normalizedEmail) orConditions.push({ email: normalizedEmail });
  // Match every stored format of the same number. The previous version never
  // stripped a leading '+', so a parent saved as +923481200001 could only sign
  // in by typing that exact form — 03481200001 silently failed.
  if (normalizedPhone && phoneUtil.core(normalizedPhone).length === 10) {
    for (const v of phoneUtil.variants(normalizedPhone)) orConditions.push({ phone: v });
  }

  const where = orConditions.length > 1 ? { OR: orConditions } : (orConditions[0] || { email: '' });

  // The school whose link opened the sign-in page, if any. Neither email nor
  // phone is unique across schools (a parent with children in two schools,
  // a teacher who works at both), so it decides who is meant when the
  // password alone fits more than one account.
  const linkSchool = schoolSlug
    ? await prisma.school.findFirst({ where: { slug: String(schoolSlug).trim().toLowerCase() }, select: { id: true } })
    : null;
  const linkFirst = (rows, schoolOf) => (linkSchool
    ? [...rows.filter((r) => schoolOf(r) === linkSchool.id), ...rows.filter((r) => schoolOf(r) !== linkSchool.id)]
    : rows);

  const matches = linkFirst(
    await prisma.user.findMany({ where: { ...where, deletedAt: null }, include: { school: true }, take: 20 }),
    (u) => u.schoolId,
  );
  // The password is checked against every account the email/phone fits, and
  // only then is one chosen (pickAccount). An account's state (deactivated,
  // school inactive) is told only to someone who knows its password.
  const fits = [];
  for (const m of matches) {
    if (m.passwordHash && await bcrypt.compare(password, m.passwordHash)) fits.push(m);
  }
  let user = fits.length
    ? pickAccount(fits, { linkSchoolId: linkSchool?.id || null, wantRoles: forConnector ? CONNECTOR_ROLES : null })
    : null;

  // Fall back to the student's roll number. A student's stored email is a
  // synthetic address they never see (name.rollno@slug.student); the roll
  // number is the identifier the school actually issues them.
  //
  // Roll numbers are only unique WITHIN a school — 'ST-001' exists in most
  // of them — so this cannot just take the first match. It collects every
  // candidate and lets the password decide which school the person belongs
  // to; a wrong-tenant row simply fails bcrypt and is skipped.
  if (!user && !matches.length && identifier) {
    // Case does not matter to a person typing a roll number. Generated roll
    // numbers are upper case, so "nura-26-016" is also tried as "NURA-26-016";
    // on PostgreSQL the match is fully case-insensitive.
    const roll = identifier.trim();
    // Roll numbers repeat from school to school. Opened from a school's own
    // link, only that school's students are looked at; it used to look at
    // the first 20 across all schools, so a student could land in another
    // school's account, or miss their own once 20 schools shared the number.
    const rollWhere = {
      OR: [{ rollNo: ciEquals(roll) }, { rollNo: roll.toUpperCase() }],
      deletedAt: null, NOT: { userId: null },
      ...(linkSchool && { schoolId: linkSchool.id }),
    };
    const candidates = await prisma.student.findMany({
      where: rollWhere,
      select: { userId: true, schoolId: true },
      take: linkSchool ? 5 : 20,
    });
    for (const c of linkFirst(candidates, (r) => r.schoolId)) {
      const candidate = await prisma.user.findFirst({
        where: { id: c.userId, deletedAt: null },
        include: { school: true },
      });
      if (candidate && await bcrypt.compare(password, candidate.passwordHash)) {
        user = candidate;
        break;
      }
    }
  }

  if (!user) {
    // A wrong password is recorded against the likeliest account.
    const likeliest = matches[0];
    if (likeliest) {
      await prisma.auditLog.create({
        data: { schoolId: likeliest.schoolId, userId: likeliest.id, action: 'LOGIN_FAILED', resource: 'user', resourceId: likeliest.id }
      });
    }
    throw { status: 401, message: 'Invalid credentials.', code: 'INVALID_CREDENTIALS' };
  }
  // The codes let a program (the connector) say what to do in its own words.
  if (!user.isActive) throw { status: 403, message: 'Account is deactivated. Contact your admin.', code: 'ACCOUNT_DEACTIVATED' };
  if (!user.school || user.school.status !== 'active') throw { status: 403, message: 'School account is inactive.', code: 'SCHOOL_INACTIVE' };

  /* Student and parent accounts made before passwords were random still have
     the password worked out from the roll number or the phone ("roll + 123",
     "last 5 digits + 123"), which anyone can work out. Signing in with it
     now asks for a new password before anything else. */
  if (!user.mustChangePassword && await isGuessablePassword(user, password)) {
    await prisma.user.update({ where: { id: user.id }, data: { mustChangePassword: true } });
    user.mustChangePassword = true;
  }

  if (!user.phoneVerifiedAt) {
    /* Staff added by the school are vouched for by the school, exactly as
       students and parents are at admission. The Add Staff form never set
       phoneVerifiedAt, so every teacher, accountant and gatekeeper it
       created was turned away here with "Phone not verified" - and the SMS
       code that would unlock them depends on SMS being configured.
       A Staff record means an admin created this account, so it is
       verified now (once), which also unlocks accounts created before this
       fix without a data migration. Self-registered school owners have no
       Staff record and still go through phone verification. */
    const createdBySchool = await prisma.staff.findFirst({ where: { userId: user.id }, select: { id: true } });
    if (!createdBySchool) {
      throw { status: 403, message: 'Phone not verified. Please verify your phone number.', code: 'PHONE_UNVERIFIED', userId: user.id };
    }
    await prisma.user.update({ where: { id: user.id }, data: { phoneVerifiedAt: new Date() } });
  }

  // Update last login
  await prisma.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });

  const tokens = generateTokens(user);

  await prisma.auditLog.create({
    data: { schoolId: user.schoolId, userId: user.id, action: 'LOGIN_SUCCESS', resource: 'user', resourceId: user.id }
  });

  // The connector names the other schools this email and password administer,
  // so a person with more than one school can choose (its school code box).
  const alsoIn = [];
  if (forConnector) {
    for (const f of fits) {
      if (f.schoolId === user.schoolId || !CONNECTOR_ROLES.includes(f.role) || !usableAccount(f)) continue;
      if (!alsoIn.some((s) => s.slug === f.school.slug)) alsoIn.push({ name: f.school.name, slug: f.school.slug });
    }
  }

  return {
    ...tokens, user: sanitizeUser(user), school: publicSchool(user.school), mustChangePassword: user.mustChangePassword,
    ...(alsoIn.length && { alsoIn }),
  };
};

/* The old default passwords, worked out from the roll number or the phone. */
const isGuessablePassword = async (user, password) => {
  if (user.role === 'student') {
    const st = await prisma.student.findFirst({ where: { userId: user.id }, select: { rollNo: true } });
    return !!st?.rollNo && password === `${String(st.rollNo).replace(/[^a-zA-Z0-9]/g, '')}123`;
  }
  if (user.role === 'parent') {
    const digits = String(user.phone || '').replace(/[^0-9]/g, '');
    return digits.length >= 5 && password === `${digits.slice(-5)}123`;
  }
  return false;
};

// Refresh token
const refreshToken = async ({ refreshToken: token }) => {
  // Step 1: Verify JWT signature — real token errors
  let decoded;
  try {
    decoded = jwt.verify(token, refreshSecret());
  } catch {
    throw { status: 401, message: 'Invalid or expired refresh token.' };
  }

  // Step 2: Load user — DB errors are NOT token errors (retry once on connection drop)
  let user;
  try {
    user = await prisma.user.findUnique({ where: { id: decoded.id }, include: { school: true } });
  } catch (dbErr) {
    // Neon connection dropped (happens on Render spin-up) — wait and retry once
    await new Promise(r => setTimeout(r, 2500));
    try {
      user = await prisma.user.findUnique({ where: { id: decoded.id }, include: { school: true } });
    } catch {
      throw { status: 503, message: 'Server restarting — please try again in a moment.' };
    }
  }

  if (!user || !user.isActive) throw { status: 401, message: 'Account not found or deactivated.' };
  // A password change or reset since this token was issued signs it out.
  if ((decoded.v || 0) !== (user.tokenVersion || 0)) throw { status: 401, message: 'Your password was changed. Please sign in again.' };
  return generateTokens(user);
};

// Change password
const changePassword = async ({ userId, currentPassword, newPassword }) => {
  const user = await prisma.user.findUnique({ where: { id: userId } });
  if (!user) throw { status: 404, message: 'User not found.' };

  const isValid = await bcrypt.compare(currentPassword, user.passwordHash);
  if (!isValid) throw { status: 400, message: 'Current password is incorrect.' };
  if (!newPassword || String(newPassword).length < 8) throw { status: 400, message: 'The new password must be at least 8 characters.' };
  if (newPassword === currentPassword) throw { status: 400, message: 'Choose a password different from the current one.' };

  const passwordHash = await bcrypt.hash(newPassword, 12);
  // Every other signed-in device is signed out; this one gets new tokens.
  const updated = await prisma.user.update({
    where: { id: userId },
    data: { passwordHash, mustChangePassword: false, tokenVersion: { increment: 1 } },
  });

  return { message: 'Password changed successfully.', ...generateTokens(updated) };
};

// Forgot password - send reset link
const forgotPassword = async ({ email }) => {
  email = String(email || '').trim().toLowerCase();
  if (!email) return { message: 'If that email exists, you will receive a reset link.' };
  const user = await prisma.user.findFirst({ where: { email, deletedAt: null } });
  if (!user) return { message: 'If that email exists, you will receive a reset link.' };

  const resetToken = uuidv4();
  const tokenHash = await bcrypt.hash(resetToken, 10);

  await prisma.otpToken.create({
    data: { userId: user.id, email, otpHash: tokenHash, type: 'reset', expiresAt: new Date(Date.now() + 60 * 60 * 1000) }
  });

  const resetUrl = `${process.env.FRONTEND_URL}/reset-password?token=${resetToken}&userId=${user.id}`;
  await sendEmail({
    to: email,
    subject: '🔑 Reset your Daffodils ERP password',
    html: `<p>Hello ${user.name},</p><p>Click the link below to reset your password. It expires in 1 hour.</p><p><a href="${resetUrl}" style="background:#2563EB;color:white;padding:12px 24px;border-radius:6px;text-decoration:none;">Reset Password</a></p><p>If you did not request this, ignore this email.</p>`
  });

  return { message: 'If that email exists, you will receive a reset link.' };
};

// Reset password with token
const resetPassword = async ({ userId, token, newPassword }) => {
  // The id comes from the link's address, as text: the database wants a number
  // (every reset used to fail on this).
  userId = parseInt(userId, 10);
  if (!Number.isInteger(userId) || !token) throw { status: 400, message: 'Reset link is invalid or expired.' };
  if (!newPassword || String(newPassword).length < 8) throw { status: 400, message: 'The new password must be at least 8 characters.' };
  const record = await prisma.otpToken.findFirst({
    where: { userId, type: 'reset', isUsed: false },
    orderBy: { createdAt: 'desc' }
  });

  if (!record || new Date() > record.expiresAt) throw { status: 400, message: 'Reset link is invalid or expired.' };

  const isValid = await bcrypt.compare(token, record.otpHash);
  if (!isValid) throw { status: 400, message: 'Invalid reset token.' };

  const passwordHash = await bcrypt.hash(newPassword, 12);
  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { passwordHash, mustChangePassword: false, tokenVersion: { increment: 1 } } }),
    prisma.otpToken.update({ where: { id: record.id }, data: { isUsed: true } }),
  ]);

  return { message: 'Password reset successfully. You can now log in.' };
};

// Verify email
const verifyEmail = async ({ userId, token }) => {
  const record = await prisma.otpToken.findFirst({
    where: { userId, type: 'email', isUsed: false },
    orderBy: { createdAt: 'desc' }
  });

  if (!record || new Date() > record.expiresAt) throw { status: 400, message: 'Verification link expired.' };

  const isValid = await bcrypt.compare(token, record.otpHash);
  if (!isValid) throw { status: 400, message: 'Invalid verification link.' };

  await prisma.$transaction([
    prisma.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } }),
    prisma.otpToken.update({ where: { id: record.id }, data: { isUsed: true } }),
  ]);

  return { message: 'Email verified successfully.' };
};

// Helper: generate JWT tokens
const generateTokens = (user) => {
  const payload = { id: user.id, schoolId: user.schoolId, campusId: user.campusId, role: user.role, email: user.email };
  // Until a required password change is done, the access token says so and
  // the server refuses everything but the change itself (auth.middleware).
  if (user.mustChangePassword) payload.mcp = true;
  const accessToken = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '15m' });
  const refreshToken = jwt.sign({ id: user.id, v: user.tokenVersion || 0 }, refreshSecret(), { expiresIn: process.env.JWT_REFRESH_EXPIRES_IN || '7d' });
  return { accessToken, refreshToken };
};

/* What any signed-in person may know about their school. The full row also
   holds settingsJson (the WhatsApp gateway API token, payment settings) and
   the licence key, and it was sent to every login — parents and students
   included — and kept in their browser. */
const SCHOOL_PUBLIC_FIELDS = ['id', 'name', 'slug', 'logoUrl', 'address', 'city', 'phone', 'email', 'plan', 'status', 'trialEndsAt', 'maxStudents', 'subdomain', 'activatedAt', 'createdAt'];
const publicSchool = (school) => {
  if (!school) return null;
  const out = {};
  for (const k of SCHOOL_PUBLIC_FIELDS) if (school[k] !== undefined) out[k] = school[k];
  if (Array.isArray(school.campuses)) out.campuses = school.campuses;
  return out;
};

const sanitizeUser = (user) => ({ id: user.id, name: user.name, email: user.email, phone: user.phone, role: user.role, photoUrl: user.photoUrl, schoolId: user.schoolId, campusId: user.campusId });

const getWelcomeEmailHtml = ({ name, schoolName, verifyUrl }) => `
<!DOCTYPE html><html><body style="font-family:Arial,sans-serif;background:#f8fafc;padding:40px 0">
<div style="max-width:600px;margin:0 auto;background:#fff;border-radius:12px;overflow:hidden;box-shadow:0 4px 20px rgba(0,0,0,0.08)">
  <div style="background:#1E3A5F;padding:32px;text-align:center">
    <h1 style="color:#fff;margin:0;font-size:28px">Daffodils Foundation ERP</h1>
    <p style="color:#93C5FD;margin:8px 0 0">School Management Platform</p>
  </div>
  <div style="padding:40px">
    <h2 style="color:#1E3A5F">Welcome, ${name}! 🎉</h2>
    <p style="color:#475569;font-size:16px">Your school <strong>${schoolName}</strong> has been successfully registered on Daffodils ERP.</p>
    <p style="color:#475569">Please verify your email address to secure your account:</p>
    <div style="text-align:center;margin:32px 0">
      <a href="${verifyUrl}" style="background:#2563EB;color:#fff;padding:14px 32px;border-radius:8px;text-decoration:none;font-weight:bold;font-size:16px">✅ Verify My Email Address</a>
    </div>
    <p style="color:#64748B;font-size:14px">This link expires in 24 hours. If you didn't register, please ignore this email.</p>
  </div>
  <div style="background:#F1F5F9;padding:20px;text-align:center">
    <p style="color:#94A3B8;font-size:13px;margin:0">© Daffodils Foundation ERP • Islamabad, Pakistan</p>
  </div>
</div></body></html>`;

module.exports = { register, verifyPhone, resendOTP, login, refreshToken, changePassword, forgotPassword, resetPassword, verifyEmail, resendCredentialsForUser, publicSchool };
