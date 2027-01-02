/**
 * IlmForge — Platform Owner Control Panel
 *
 * ONLY accessible with PLATFORM_OWNER_KEY from .env
 * This gives you (Ghulam Mujtaba) full control over ALL schools
 *
 * Endpoints:
 *   GET  /platform/schools          — list all schools
 *   GET  /platform/schools/:id      — school details
 *   POST /platform/schools/:id/activate    — activate school
 *   POST /platform/schools/:id/suspend     — suspend school access
 *   POST /platform/schools/:id/renew       — renew the subscription (months, days or an end date)
 *   POST /platform/schools/:id/license     — generate offline license key
 *   DELETE /platform/schools/:id/license   — revoke offline license
 *   POST /platform/schools/:id/plan        — change plan
 *   GET  /platform/stats            — platform-wide stats
 */

const express   = require('express');
const router    = express.Router();
const prisma    = require('../config/prisma');
const { contains: ciContains, equals: ciEquals } = require('../utils/search');

const wrap = fn => (req, res, next) => fn(req, res, next).catch(next);

/* ── Platform Owner Authentication ──────────────────────────────
   Use a secret key from .env — NOT a school admin account
   Header: x-platform-key: YOUR_SECRET_KEY
────────────────────────────────────────────────────────────── */
const platformAuth = (req, res, next) => {
  const key = req.headers['x-platform-key'];
  const validKey = process.env.PLATFORM_OWNER_KEY;

  if (!validKey) {
    return res.status(503).json({ success: false, message: 'Platform control not configured. Set PLATFORM_OWNER_KEY in .env' });
  }
  if (!key || key !== validKey) {
    return res.status(403).json({ success: false, message: 'Invalid platform key. Access denied.' });
  }
  next();
};

/* ── License Key Generator / Validator (shared with license.routes.js) ── */
const { generateLicenseKey, validateLicenseKey } = require('../utils/license');
const { signLicense } = require('../utils/desktopLicense');
const { PLAN_LIMITS, PLANS, accessOf, daysLeft, pkDay, pkLongDate, renewalEnd } = require('../utils/schoolAccess');

const DAY_MS = 86400000;
/* Schools whose subscription has ended, or ends within 30 days. */
const licenceFilter = (licence, now) => {
  if (licence === 'expired') return { licenseKey: { not: null }, licenseExpiry: { lt: now } };
  if (licence === 'soon') return { licenseKey: { not: null }, licenseExpiry: { gte: now, lte: new Date(now.getTime() + 30 * DAY_MS) } };
  return {};
};
const crypto = require('crypto');

/* ── POST /platform/check-license (public — offline remote suspend check) ──
   Called by offline app on startup to check if platform owner suspended it
   No auth needed — just the license key.
   FIX: this and /validate-license used to sit AFTER `router.use(platformAuth)`
   below, so despite being commented "no auth needed" / "public", every call
   was rejected with 403 (no x-platform-key) before reaching the handler.
   A no-op middleware was added inline to "remove" the auth, but router.use()
   applies unconditionally to every route registered after it — it can't be
   un-applied per-route. The actual fix is registering these two routes
   BEFORE router.use(platformAuth) runs, so they never go through it at all.
   In practice this meant every offline school's startup suspend-check
   silently failed open (parsed the 403 body, saw no `suspended` field, and
   just continued) — the platform owner's remote-suspend kill switch never
   actually worked.
─────────────────────────────────────────────────────────────────── */
router.post('/check-license', wrap(async (req, res) => {
  const { key } = req.body;
  if (!key) return res.json({ valid: false, reason: 'No key' });

  const school = await prisma.school.findFirst({
    where: { licenseKey: key },
    select: { id: true, name: true, status: true, suspendReason: true, licenseExpiry: true },
  });

  if (!school) return res.json({ valid: true, suspended: false, note: 'Key not in cloud DB — offline only' });

  if (school.status === 'suspended') {
    return res.json({ valid: false, suspended: true, reason: school.suspendReason || 'Suspended by platform admin' });
  }

  if (school.licenseExpiry && new Date(school.licenseExpiry) < new Date()) {
    return res.json({ valid: false, suspended: true, reason: 'License expired in cloud — contact Daffodils ERP' });
  }

  res.json({ valid: true, suspended: false, schoolName: school.name });
}));

/* ── POST /platform/validate-license (public — for offline check) ── */
router.post('/validate-license', wrap(async (req, res) => {
  const { licenseKey, schoolId } = req.body;
  if (!licenseKey || !schoolId) {
    return res.status(400).json({ success: false, message: 'licenseKey and schoolId required' });
  }

  const school = await prisma.school.findFirst({
    where: { id: parseInt(schoolId), licenseKey },
    select: { id: true, name: true, plan: true, licenseKey: true, licenseExpiry: true, status: true },
  });

  if (!school) {
    return res.status(403).json({ success: false, valid: false, message: 'Invalid license key' });
  }

  if (school.status === 'suspended') {
    return res.status(403).json({ success: false, valid: false, message: 'School account suspended' });
  }

  const now = new Date();
  if (school.licenseExpiry && new Date(school.licenseExpiry) < now) {
    return res.status(403).json({ success: false, valid: false, message: 'License expired', expiredOn: school.licenseExpiry });
  }

  const daysLeft = school.licenseExpiry
    ? Math.ceil((new Date(school.licenseExpiry) - now) / (1000 * 60 * 60 * 24))
    : null;

  res.json({
    success: true,
    valid: true,
    data: {
      schoolName: school.name,
      plan: school.plan,
      daysLeft,
      expiryDate: school.licenseExpiry,
      message: daysLeft !== null ? `License valid — ${daysLeft} days remaining` : 'License valid (no expiry)',
    }
  });
}));

/* ═══ APPLY PLATFORM AUTH TO ALL ROUTES BELOW THIS LINE ═════════ */
router.use(platformAuth);

/* ── GET /platform/stats ─────────────────────────────────────── */
router.get('/stats', wrap(async (req, res) => {
  const now = new Date();
  const [totalSchools, activeSchools, suspendedSchools, freeSchools, paidSchools, totalStudents, expiredSchools, endingSoon, lockedByDate] = await Promise.all([
    prisma.school.count(),
    prisma.school.count({ where: { status: 'active' } }),
    prisma.school.count({ where: { status: { in: ['suspended', 'inactive'] } } }),
    prisma.school.count({ where: { plan: 'free' } }),
    prisma.school.count({ where: { plan: { not: 'free' } } }),
    prisma.student.count({ where: { status: 'active', deletedAt: null } }),
    prisma.school.count({ where: { status: 'active', ...licenceFilter('expired', now) } }),
    prisma.school.count({ where: { status: 'active', ...licenceFilter('soon', now) } }),
    // Status says active, but a date keeps them out (as the sign-in check does).
    prisma.school.count({ where: { status: 'active', OR: [
      licenceFilter('expired', now),
      { plan: 'free', trialEndsAt: { lt: now } },
    ] } }),
  ]);

  res.json({
    success: true,
    data: {
      totalSchools, activeSchools, suspendedSchools,
      freeSchools, paidSchools, totalStudents,
      expiredSchools, endingSoon, canSignIn: activeSchools - lockedByDate,
      // Desktop licences are signed with LICENSE_PRIVATE_KEY (Render → Environment).
      desktopLicensing: !!process.env.LICENSE_PRIVATE_KEY,
      revenue: { monthly: paidSchools * 2500, note: 'Estimated at Rs.2500 avg/school' },
    }
  });
}));

/* ── GET /platform/schools ───────────────────────────────────── */
router.get('/schools', wrap(async (req, res) => {
  const { status, plan, search, licence, page = 1, limit = 25 } = req.query;
  const skip = (parseInt(page) - 1) * parseInt(limit);
  const now = new Date();

  const where = {
    ...(status && { status }),
    ...(plan && { plan }),
    ...licenceFilter(licence, now),
    ...(search && {
      OR: [
        { name: ciContains(search) },
        { email: ciContains(search) },
        { slug: ciContains(search) },
        { city: ciContains(search) },
      ]
    }),
  };

  const [schools, total] = await Promise.all([
    prisma.school.findMany({
      where,
      skip,
      take: parseInt(limit),
      select: {
        id: true, name: true, slug: true, email: true, phone: true,
        city: true, plan: true, status: true, trialEndsAt: true,
        licenseKey: true, licenseExpiry: true,
        suspendedAt: true, suspendReason: true, maxStudents: true,
        activatedAt: true, lastSeenAt: true, createdAt: true,
        _count: { select: { users: true, campuses: true } },
      },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.school.count({ where }),
  ]);

  // Students who are studying now (the plan's limit counts these), not user accounts.
  const counts = schools.length
    ? await prisma.student.groupBy({
      by: ['schoolId'],
      where: { schoolId: { in: schools.map((s) => s.id) }, status: 'active', deletedAt: null },
      _count: { _all: true },
    })
    : [];
  const students = new Map(counts.map((c) => [c.schoolId, c._count._all]));
  const data = schools.map((s) => ({
    ...s,
    studentCount: students.get(s.id) || 0,
    access: accessOf(s, now),
    daysLeft: daysLeft(s, now),
    endsOn: s.licenseKey && s.licenseExpiry ? pkDay(s.licenseExpiry) : null,
  }));

  res.json({ success: true, data, total, page: parseInt(page), pages: Math.ceil(total / parseInt(limit)) });
}));

/* ── GET /platform/schools/:id ───────────────────────────────── */
router.get('/schools/:id', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const school = await prisma.school.findUnique({
    where: { id },
    include: {
      campuses: true,
      _count: { select: { users: true } },
    },
  });
  if (!school) return res.status(404).json({ success: false, message: 'School not found' });

  const studentCount = await prisma.student.count({ where: { schoolId: id, status: 'active', deletedAt: null } });
  res.json({ success: true, data: { ...school, studentCount } });
}));

/* ── POST /platform/schools/:id/activate ────────────────────── */
router.post('/schools/:id/activate', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const { plan, trialDays, maxStudents } = req.body;

  const trialEndsAt = trialDays
    ? new Date(Date.now() + parseInt(trialDays) * 24 * 60 * 60 * 1000)
    : null;

  const PLAN_LIMITS = { free: 100, starter: 300, standard: 800, premium: 999999 };

  const school = await prisma.school.update({
    where: { id },
    data: {
      status: 'active',
      plan: plan || 'free',
      trialEndsAt,
      activatedAt: new Date(),
      suspendedAt: null,
      suspendReason: null,
      maxStudents: maxStudents || PLAN_LIMITS[plan || 'free'] || 100,
    },
  });

  res.json({ success: true, message: `School "${school.name}" activated on ${plan || 'free'} plan.`, data: school });
}));

/* ── POST /platform/schools/:id/suspend ─────────────────────── */
router.post('/schools/:id/suspend', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const { reason = 'Suspended by platform admin' } = req.body;

  const school = await prisma.school.update({
    where: { id },
    data: {
      status: 'suspended',
      suspendedAt: new Date(),
      suspendReason: reason,
    },
  });

  res.json({
    success: true,
    message: `School "${school.name}" suspended.`,
    note: 'All users will see "Account Suspended" on next login.',
    data: { id: school.id, name: school.name, status: school.status, reason },
  });
}));

/* ── POST /platform/schools/:id/reactivate ──────────────────── */
router.post('/schools/:id/reactivate', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const school = await prisma.school.update({
    where: { id },
    data: { status: 'active', suspendedAt: null, suspendReason: null },
  });
  res.json({ success: true, message: `School "${school.name}" reactivated.`, data: school });
}));

/* ── POST /platform/schools/:id/license ─────────────────────── */
router.post('/schools/:id/license', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const { days = 365, plan = 'standard' } = req.body;

  const school = await prisma.school.findUnique({ where: { id }, select: { id: true, name: true, plan: true } });
  if (!school) return res.status(404).json({ success: false, message: 'School not found' });

  const expiryDate = new Date(Date.now() + parseInt(days) * 24 * 60 * 60 * 1000);
  const licenseKey = generateLicenseKey(id, plan, expiryDate);

  await prisma.school.update({
    where: { id },
    data: {
      licenseKey,
      licenseExpiry: expiryDate,
      plan,
      status: 'active',
    },
  });

  res.json({
    success: true,
    message: `Offline license generated for "${school.name}"`,
    data: {
      licenseKey,
      expiryDate: expiryDate.toLocaleDateString('en-PK'),
      daysValid: days,
      plan,
      instructions: `Give this key to the school admin. Enter it in App → Settings → License.`,
    }
  });
}));

/* ── POST /platform/schools/:id/renew ──────────────────────────
   Renew a school's subscription: it can sign in again at once, until the
   new end date. Needs no signing key (the desktop licence below does).
   Body: { months | days | until: 'YYYY-MM-DD', plan?, fromEnd? }
   The new period starts where the current one ends when that is still
   ahead (renewing early loses no days), otherwise today. fromEnd: true
   starts it at the old end date even when that has passed (the days the
   school was locked out count). The school is also taken out of
   suspension. */
router.post('/schools/:id/renew', wrap(async (req, res) => {
  const id = parseInt(req.params.id, 10);
  const { months, days, until, plan, fromEnd } = req.body || {};
  if (plan !== undefined && !PLANS.includes(plan)) {
    return res.status(400).json({ success: false, message: `Plan must be one of: ${PLANS.join(', ')}.` });
  }
  const school = await prisma.school.findUnique({
    where: { id },
    select: { id: true, name: true, plan: true, licenseKey: true, licenseExpiry: true, activatedAt: true },
  });
  if (!school) return res.status(404).json({ success: false, message: 'School not found' });

  const now = new Date();
  const current = school.licenseKey && school.licenseExpiry ? new Date(school.licenseExpiry) : null;
  const from = current && (current > now || fromEnd === true) ? current : now;
  const expiry = renewalEnd({ from, months, days, until });
  if (!expiry) {
    return res.status(400).json({ success: false, message: 'Choose how long: 1 to 120 months, 1 to 3660 days, or an end date (YYYY-MM-DD).' });
  }
  if (expiry <= now) return res.status(400).json({ success: false, message: 'That end date has already passed.' });
  if (expiry - now > 3660 * DAY_MS) return res.status(400).json({ success: false, message: 'Renew for at most 10 years at a time.' });

  const newPlan = plan || school.plan || 'standard';
  // A desktop licence number (D10-…) is how that school's desktop app finds
  // itself here for the remote-suspend check, so it is kept. Otherwise a
  // fresh key for the new date (no signing key needed).
  const licenseKey = /^D\d+-/.test(school.licenseKey || '') ? school.licenseKey : generateLicenseKey(id, newPlan, expiry);

  const updated = await prisma.school.update({
    where: { id },
    data: {
      licenseKey,
      licenseExpiry: expiry,
      plan: newPlan,
      ...(newPlan !== school.plan && { maxStudents: PLAN_LIMITS[newPlan] }),
      status: 'active',
      suspendedAt: null,
      suspendReason: null,
      trialEndsAt: null,
      ...(!school.activatedAt && { activatedAt: now }),
    },
    select: { id: true, name: true, plan: true, status: true, maxStudents: true, licenseKey: true, licenseExpiry: true },
  });

  res.json({
    success: true,
    message: `"${updated.name}" renewed until ${pkLongDate(expiry)}. It can sign in now.`,
    data: {
      ...updated,
      endsOn: pkDay(expiry),
      endsOnText: pkLongDate(expiry),
      daysLeft: daysLeft(updated, now),
      startedFrom: pkDay(from),
      previousEnd: current ? pkDay(current) : null,
    },
  });
}));

/* ── POST /platform/schools/:id/desktop-license ─────────────────
   A signed licence for the desktop app (utils/desktopLicense.js): the app
   checks it offline and it cannot be made up. Body: { days | expires,
   plan, machine? } — machine ties it to one computer (the "Computer ID"
   the app shows). The licence id is kept on the school so a suspended
   school's desktop app stops at its next online check. */
router.post('/schools/:id/desktop-license', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const { days, expires, plan } = req.body || {};
  const machine = req.body?.machine ? String(req.body.machine).trim().toUpperCase() : null;
  const school = await prisma.school.findUnique({ where: { id }, select: { id: true, name: true, plan: true } });
  if (!school) return res.status(404).json({ success: false, message: 'School not found' });
  const expiry = expires ? new Date(expires) : new Date(Date.now() + (parseInt(days) || 365) * 86400000);
  if (Number.isNaN(expiry.getTime()) || expiry < new Date()) return res.status(400).json({ success: false, message: 'Choose an expiry date in the future.' });
  if (machine && !/^[A-Z0-9-]{8,40}$/i.test(String(machine).trim())) return res.status(400).json({ success: false, message: 'The Computer ID does not look right: copy it from the desktop app.' });
  const lid = `D${id}-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  let license;
  try {
    license = signLicense({ lid, school: school.name, plan: plan || school.plan || 'standard', expires: expiry, machine: machine || null });
  } catch (e) {
    return res.status(e.status || 500).json({ success: false, message: e.message });
  }
  await prisma.school.update({
    where: { id },
    data: { licenseKey: lid, licenseExpiry: expiry, ...(plan && { plan }), status: 'active' },
  });
  res.json({
    success: true,
    message: `Desktop licence made for "${school.name}"`,
    data: { license, lid, expires: expiry.toISOString().slice(0, 10), plan: plan || school.plan, machine: machine || null },
  });
}));

/* ── DELETE /platform/schools/:id/license ───────────────────── */
router.delete('/schools/:id/license', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const school = await prisma.school.findUnique({ where: { id }, select: { name: true } });

  // The key is kept (only the school is suspended): offline and desktop
  // apps look themselves up by it, and with the key cleared a revoked
  // licence could no longer be found and so kept working.
  await prisma.school.update({
    where: { id },
    data: { status: 'suspended', suspendReason: 'License revoked by platform admin' },
  });

  res.json({ success: true, message: `License revoked for "${school?.name}". Offline access disabled.` });
}));

/* ── POST /platform/schools/:id/plan ────────────────────────── */
router.post('/schools/:id/plan', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const { plan, maxStudents } = req.body;
  const PLAN_LIMITS = { free: 100, starter: 300, standard: 800, premium: 999999 };

  const school = await prisma.school.update({
    where: { id },
    data: {
      plan,
      maxStudents: maxStudents || PLAN_LIMITS[plan] || 100,
    },
  });

  res.json({ success: true, message: `Plan updated to ${plan} for "${school.name}"`, data: school });
}));

/* ── DELETE /platform/schools/:id — Permanently delete a school ─
   Deletes ALL school data: students, staff, fees, exams, etc.
   Use with extreme caution — irreversible!
─────────────────────────────────────────────────────────── */
router.delete('/schools/:id', wrap(async (req, res) => {
  const id = parseInt(req.params.id);
  const prisma = require('../config/prisma');

  const school = await prisma.school.findUnique({
    where: { id },
    select: { id: true, name: true, email: true },
  });
  if (!school) return res.status(404).json({ success: false, message: 'School not found' });

  // Delete in correct order (FK constraints)
  // Archive email first so same email can re-register
  const archivedEmail = `deleted-${id}-${Date.now()}@deleted.local`;

  try {
    // Use a transaction for atomicity
    await prisma.$transaction([
      // Archive school email first (unique constraint)
      prisma.school.update({ where: { id }, data: { email: archivedEmail, status: 'deleted', deletedAt: new Date() } }),
    ], { timeout: 30000 });

    // Then cascade delete all data
    // Delete all school data in FK-safe order
    const w = { schoolId: id };
    const schoolTables = [
      'chatMessage','conversationParticipant','conversation',
      'quizAttempt','quizQuestion','quiz','testMark','test',
      'ptmBooking','ptmSlot','ptmEvent','eventParticipant','schoolEvent',
      'alumniProfile','bookIssue','libraryBook','paymentTransaction','certificateRegistry',
      'leaveBalance','attendanceCorrection','examTimetable',
      'biometricPunch','faceEnrollment','biometricDevice','gatePass',
      'leadFollowUp','admissionLead','behaviorRecord','schoolTask','certificate',
      'announcement','videoTutorial','holidayEvent','leaveApplication',
      'onlineClass','studyMaterial','noticeboard','staffLoan','timetableEntry',
      'auditLog','admissionInquiry','parentComplaint','transportRoute',
      'stockTransaction','product','staffAppraisal','payrollAdjustment',
      'salaryRecord','staffAttendance','notificationLog','automationRule',
      'notificationTemplate','deviceToken','roboBuddyConfig','dbBackup',
      'rolePermission','feePayment','feeInvoice','feeStructure','expense',
      'expenseCategory','attendance','homeworkDiary','examMark','examSettings',
      'exam','otpToken','parentStudent','parent','student','staff','user',
      'section','subject','class','campus','academicSession','department',
    ];
    for (const t of schoolTables) {
      if (prisma[t]) await prisma[t].deleteMany({ where: w }).catch(() => {});
    }
    // Finally delete the school
    await prisma.school.delete({ where: { id } });

    res.json({
      success: true,
      message: `School "${school.name}" permanently deleted. Original email "${school.email}" can be re-used to register.`,
      originalEmail: school.email,
    });
  } catch (err) {
    // Rollback: restore email
    await prisma.school.update({ where: { id }, data: { email: school.email } }).catch(() => {});
    res.status(500).json({ success: false, message: `Delete failed: ${err.message}` });
  }
}));

/* ── DELETE /platform/schools/cleanup-email ─────────────────
   Testing only — archive a school by email so you can re-register
   Body: { email: "test@example.com" }
─────────────────────────────────────────────────────────── */
/* ── DELETE /platform/schools — Nuclear reset: delete ALL schools ── */
router.delete('/schools', wrap(async (req, res) => {
  const { confirm } = req.body;
  if (confirm !== 'DELETE_ALL_SCHOOLS') {
    return res.status(400).json({ success: false, message: 'Send { confirm: "DELETE_ALL_SCHOOLS" } to proceed' });
  }

  const schools = await prisma.school.findMany({ select: { id: true, name: true } });
  if (schools.length === 0) {
    return res.json({ success: true, message: 'No schools — database already empty.' });
  }

  // Delete in FK-safe order using correct Prisma model names
  const tables = [
    'chatMessage','conversationParticipant','conversation',
    'quizAttempt','quizQuestion','quiz',
    'testMark','test',
    'ptmBooking','ptmSlot','ptmEvent',
    'eventParticipant','schoolEvent',
    'alumniProfile',
    'bookIssue','libraryBook',
    'paymentTransaction','certificateRegistry',
    'leaveBalance','attendanceCorrection',
    'examTimetable',
    'biometricPunch','faceEnrollment','biometricDevice',
    'gatePass',
    'leadFollowUp','admissionLead',
    'behaviorRecord','schoolTask','certificate',
    'announcement','videoTutorial','holidayEvent',
    'leaveApplication','onlineClass','studyMaterial','noticeboard',
    'staffLoan','timetableEntry',
    'auditLog','admissionInquiry','parentComplaint',
    'transportRoute',
    'stockTransaction','product',
    'staffAppraisal','payrollAdjustment','salaryRecord','staffAttendance',
    'notificationLog','automationRule','notificationTemplate','deviceToken',
    'roboBuddyConfig','dbBackup','sopDocument',
    'rolePermission',
    'feePayment','feeInvoice','feeStructure','expense','expenseCategory',
    'attendance',
    'homeworkDiary',
    'examMark','examSettings','exam',
    'otpToken',
    'parentStudent','parent','student',
    'staff',
    'user',
    'section','subject','class',
    'campus','academicSession','department',
  ];
  for (const t of tables) {
    if (prisma[t]) await prisma[t].deleteMany({}).catch(() => {});
  }
  await prisma.school.deleteMany({});

  res.json({ success: true, message: `✅ All ${schools.length} schools deleted. Fresh start ready!`, deleted: schools.map(s => s.name) });
}));

router.delete('/cleanup-email', wrap(async (req, res) => {
  const { email } = req.body;
  if (!email) return res.status(400).json({ success: false, message: 'email required' });

  const prisma = require('../config/prisma');

  // Find all schools/users with this email
  const schools = await prisma.school.findMany({ where: { email: email.toLowerCase() } });
  const users   = await prisma.user.findMany({ where: { email: email.toLowerCase() } });

  if (schools.length === 0 && users.length === 0) {
    return res.json({ success: true, message: `No records found for ${email} — you can register fresh!` });
  }

  // Archive (soft-delete) schools
  const archivedSchools = [];
  for (const school of schools) {
    const archived = `archived-${school.id}-${Date.now()}@deleted.local`;
    await prisma.school.update({
      where: { id: school.id },
      data: { email: archived, status: 'inactive', deletedAt: new Date() },
    });
    archivedSchools.push({ id: school.id, name: school.name, archivedEmail: archived });
  }

  // Archive users with this email
  for (const user of users) {
    await prisma.user.update({
      where: { id: user.id },
      data: { email: `archived-${user.id}-${Date.now()}@deleted.local`, deletedAt: new Date(), isActive: false },
    });
  }

  res.json({
    success: true,
    message: `✅ Email "${email}" cleared! You can now register a new school with this email.`,
    archived: { schools: archivedSchools.length, users: users.length },
    details: archivedSchools,
  });
}));

/* ── POST /platform/test-email ──────────────────────────────
   Test email sending from platform panel
─────────────────────────────────────────────────────────── */
router.post('/test-email', wrap(async (req, res) => {
  const { to } = req.body;
  if (!to) return res.status(400).json({ success: false, message: 'to email required' });

  const { sendEmail, isEmailConfigured, verifySmtpConnection } = require('../services/email.service');

  if (!isEmailConfigured()) {
    return res.json({ success: false, message: 'SMTP not configured. Add SMTP_USER + SMTP_PASS to Render env vars.' });
  }

  const verify = await verifySmtpConnection();
  if (!verify.success) {
    return res.json({ success: false, message: `SMTP connect fail: ${verify.error}`, host: process.env.SMTP_HOST });
  }

  const result = await sendEmail({
    to,
    subject: '✅ Daffodils ERP Platform Email Test',
    html: `<h2>✅ Email Working!</h2><p>Daffodils ERP platform email test successful.</p><p>SMTP: ${process.env.SMTP_HOST}</p>`,
    text: 'Daffodils ERP email test OK',
  });

  res.json({
    success: result.success,
    message: result.success ? `Test email sent to ${to}` : `Failed: ${result.error}`,
    smtp: { host: process.env.SMTP_HOST, user: process.env.SMTP_USER },
  });
}));

module.exports = router;
