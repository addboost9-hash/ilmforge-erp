const express = require('express');
const router = express.Router();
const prisma = require('../config/prisma');
const { validateSlug } = require('../utils/slug');
const { cleanBank } = require('../services/feeCollect.service');
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

// ---------------------------------------------------------------------------
// DB-based settings store — uses School.settingsJson column
// Replaces the old file-based store that failed on Render (ephemeral FS)
// ---------------------------------------------------------------------------
const getSchoolSettings = async (schoolId) => {
  try {
    const school = await prisma.school.findUnique({
      where: { id: schoolId },
      select: { settingsJson: true },
    });
    if (!school?.settingsJson) return {};
    return JSON.parse(school.settingsJson);
  } catch {
    return {};
  }
};

const setSchoolSettings = async (schoolId, patch) => {
  const existing = await getSchoolSettings(schoolId);
  const merged = { ...existing, ...patch, updatedAt: new Date().toISOString() };
  await prisma.school.update({
    where: { id: schoolId },
    data: { settingsJson: JSON.stringify(merged) },
  });
  return merged;
};

// ---------------------------------------------------------------------------
// Generic settings bag — arbitrary keys merged into School.settingsJson.
// Used by pages that store a single named blob (e.g. smsTemplates) that
// doesn't warrant its own dedicated sub-route.
// ---------------------------------------------------------------------------
router.get('/', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: settings });
}));

router.put('/', wrap(async (req, res) => {
  // The AI keys are changed only through PUT /settings/ai (checked and sealed there);
  // payment settings (bank, wallets, online connections) only through their own routes.
  const { ai: _ai, payment: _payment, ...patch } = req.body || {};
  const settings = await setSchoolSettings(req.schoolId, patch);
  res.json({ success: true, data: settings });
}));

router.get('/school', wrap(async (req, res) => {
  const school = await prisma.school.findUnique({ where: { id: req.schoolId }, include: { campuses: true } });
  res.json({ success: true, data: school });
}));

router.put('/school', wrap(async (req, res) => {
  const allowed = ['name','address','city','phone','email','logoUrl','subdomain'];
  const data = {};
  allowed.forEach(k => { if (req.body[k] !== undefined) data[k] = req.body[k]; });
  // The logo prints on every card, certificate and voucher and travels with
  // every sign-in: a picture, of a sensible size.
  if (data.logoUrl) {
    const logo = String(data.logoUrl);
    if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(logo) && !/^https:\/\//i.test(logo)) {
      return res.status(400).json({ success: false, message: 'The logo must be a PNG, JPG or WebP picture.' });
    }
    if (logo.length > 1_500_000) {
      return res.status(400).json({ success: false, message: 'This logo is too large. Choose a picture under 1 MB.' });
    }
  }
  if (data.name !== undefined) {
    data.name = String(data.name).replace(/\s+/g, ' ').trim().slice(0, 150);
    if (data.name.length < 3) return res.status(400).json({ success: false, message: 'Enter the school\'s full name.' });
  }
  const school = await prisma.school.update({ where: { id: req.schoolId }, data });
  res.json({ success: true, data: school });
}));

// GET /api/v1/settings/portal-links
// The sign-in link for each role, so the office can look one up later rather
// than relying on the credentials slip shown once at the time of creation.
router.get('/portal-links', wrap(async (req, res) => {
  const school = await prisma.school.findUnique({
    where: { id: req.schoolId },
    select: { name: true, slug: true, logoUrl: true, phone: true, city: true, address: true },
  });
  if (!school) return res.status(404).json({ success: false, message: 'School not found.' });

  const base = process.env.FRONTEND_URL || 'http://localhost:5173';
  const ROLES = [
    { role: 'admin',      portal: 'Admin Dashboard',   loginIdLabel: 'Email' },
    { role: 'teacher',    portal: 'Teacher Portal',    loginIdLabel: 'Email' },
    { role: 'accountant', portal: 'Accountant Portal', loginIdLabel: 'Email' },
    { role: 'gatekeeper', portal: 'Gate Portal',       loginIdLabel: 'Email' },
    { role: 'student',    portal: 'Student Portal',    loginIdLabel: 'Roll number' },
    { role: 'parent',     portal: 'Parent Portal',     loginIdLabel: 'Phone number' },
  ];

  res.setHeader('Cache-Control', 'private, no-cache');
  res.json({
    success: true,
    data: {
      school: { name: school.name, slug: school.slug, logoUrl: school.logoUrl, phone: school.phone, city: school.city, address: school.address },
      links: ROLES.map((r) => ({
        ...r,
        url: `${base}/login?slug=${school.slug}&role=${r.role}`,
      })),
    },
  });
}));

// PUT /api/v1/settings/portal-links/slug  { slug }
// Lets the school choose its own web name, e.g. "future-foundation" in
// ilmforge-erp.vercel.app/s/future-foundation. Links shared with the old
// name stop working, which the page says before saving.
router.put('/portal-links/slug', wrap(async (req, res) => {
  const slug = String(req.body?.slug || '').trim().toLowerCase();
  const problem = validateSlug(slug);
  if (problem) return res.status(400).json({ success: false, message: problem });

  const current = await prisma.school.findUnique({ where: { id: req.schoolId }, select: { slug: true } });
  if (current?.slug === slug) return res.json({ success: true, data: { slug } });

  const taken = await prisma.school.findFirst({ where: { slug, NOT: { id: req.schoolId } }, select: { id: true } });
  if (taken) {
    return res.status(409).json({
      success: false,
      message: 'Another school already uses that name. Try adding your city or area, e.g. ' + slug + '-lahore.',
    });
  }

  const school = await prisma.school.update({ where: { id: req.schoolId }, data: { slug }, select: { slug: true } });
  await prisma.auditLog.create({
    data: { schoolId: req.schoolId, userId: req.user.id, action: 'SCHOOL_LINK_CHANGED', resource: 'school', resourceId: req.schoolId },
  }).catch(() => { /* the change itself succeeded */ });
  res.json({ success: true, data: school });
}));

router.get('/sessions', wrap(async (req, res) => {
  const sessions = await prisma.academicSession.findMany({ where: { schoolId: req.schoolId }, orderBy: { startDate: 'desc' } });
  res.json({ success: true, data: sessions });
}));

// GET /settings/admins — administrator accounts for this school.
// The launch checklist counts these; with no such endpoint it always read
// zero, so the "Admin Accounts" setup step could never be satisfied.
// Never returns passwordHash.
router.get('/admins', wrap(async (req, res) => {
  const admins = await prisma.user.findMany({
    where: {
      schoolId: req.schoolId,
      role: { in: ['super_admin', 'admin'] },
      deletedAt: null,
    },
    select: {
      id: true, name: true, email: true, phone: true, role: true,
      isActive: true, lastLoginAt: true, createdAt: true,
    },
    orderBy: { createdAt: 'asc' },
  });
  res.json({ success: true, data: admins });
}));

router.post('/sessions', wrap(async (req, res) => {
  const { name, startDate, endDate, isActive } = req.body;
  if (isActive) await prisma.academicSession.updateMany({ where: { schoolId: req.schoolId }, data: { isActive: false } });
  const session = await prisma.academicSession.create({ data: { schoolId: req.schoolId, name, startDate: new Date(startDate), endDate: new Date(endDate), isActive: isActive || false } });
  res.status(201).json({ success: true, data: session });
}));

// ---------------------------------------------------------------------------
// Campuses — real Campus rows (schoolId-scoped), used by CampusesPage.
// ---------------------------------------------------------------------------
router.post('/campuses', wrap(async (req, res) => {
  const { name, city, address, phone, isMain } = req.body;
  if (!name) return res.status(400).json({ success: false, message: 'Campus name is required.' });

  if (isMain) {
    await prisma.campus.updateMany({ where: { schoolId: req.schoolId }, data: { isMain: false } });
  }

  const campus = await prisma.campus.create({
    data: { schoolId: req.schoolId, name, city: city || null, address: address || null, phone: phone || null, isMain: !!isMain },
  });
  res.status(201).json({ success: true, data: campus });
}));

// ---------------------------------------------------------------------------
// Exam settings — grading, division thresholds and marksheet layout options,
// stored per-school on the ExamSettings model.
//
// FIX: this previously read/wrote a fictional field set (passPercentage,
// gradeThresholds, showGradeOnResult, showPositionOnResult, allowGraceMarks,
// maxGraceMarksPerSubject) that exists on NEITHER the ExamSettings Prisma
// model (schema.prisma: passingMarks, gradeAPlus/A/B/C/D, firstDivision/
// secondDivision/thirdDivision, showRankOnMarksheet, showPercentage,
// showGrade, showAttendance, ...) NOR the ExamSettingsPage.jsx form fields
// (passingMarks, gradeAPlus.., firstDivisionPercent, showPercentageOnMarksheet,
// ...). Since the body keys the frontend actually sends never matched
// `passPercentage`/`gradeThresholds`/etc., PUT always silently produced an
// empty update — the admin's "Saved!" toast was a lie, nothing persisted, and
// exam.routes.js's own grade calculator (calcGradeFromThresholds/
// loadThresholds) could never see a school's configured grade boundaries.
// Field names below map 1:1 to the real schema columns; a handful differ
// only in their frontend form-state key spelling (see FIELD_MAP).
// ---------------------------------------------------------------------------

// frontend form field -> ExamSettings column (only where the names differ)
const EXAM_SETTINGS_FIELD_MAP = {
  showPercentageOnMarksheet: 'showPercentage',
  showGradeOnMarksheet: 'showGrade',
  showAttendanceOnMarksheet: 'showAttendance',
  firstDivisionPercent: 'firstDivision',
  secondDivisionPercent: 'secondDivision',
  thirdDivisionPercent: 'thirdDivision',
};
const EXAM_SETTINGS_FIELD_MAP_REVERSE = Object.fromEntries(
  Object.entries(EXAM_SETTINGS_FIELD_MAP).map(([fe, db]) => [db, fe])
);
const EXAM_SETTINGS_INT_FIELDS = new Set([
  'passingMarks', 'gradeAPlus', 'gradeA', 'gradeB', 'gradeC', 'gradeD',
  'firstDivision', 'secondDivision', 'thirdDivision',
  'termsCount',
]);

/* A school runs between one and six exam terms. The bound is enforced here
   rather than trusted from the form, so a bad value cannot make the Exam
   Vault render an absurd number of tabs. */
const MIN_TERMS = 1;
const MAX_TERMS = 6;
const EXAM_SETTINGS_BOOL_FIELDS = new Set([
  'showRankOnMarksheet', 'showPercentage', 'showGrade', 'showAttendance',
  'showTeacherSignature', 'showPrincipalSignature',
]);
const EXAM_SETTINGS_STRING_FIELDS = new Set([
  'admitCardInstructions', 'resultCardHeader', 'failCriteria', 'gradingSystem',
]);

// Default exam settings returned when no record exists — keyed exactly like
// ExamSettingsPage.jsx's own DEFAULTS so the form never sees an unrecognized shape.
const DEFAULT_EXAM_SETTINGS = {
  admitCardInstructions: '',
  failCriteria: 'less_than_passing',
  passingMarks: 40,
  termsCount: 2,
  gradingSystem: 'percentage',
  gradeAPlus: 90, gradeA: 80, gradeB: 65, gradeC: 50, gradeD: 40,
  showRankOnMarksheet: true,
  showPercentageOnMarksheet: true,
  showGradeOnMarksheet: true,
  showAttendanceOnMarksheet: false,
  showTeacherSignature: true,
  showPrincipalSignature: true,
  resultCardHeader: '',
  firstDivisionPercent: 60,
  secondDivisionPercent: 45,
  thirdDivisionPercent: 33,
};

// Convert a raw ExamSettings row (DB column names) into the frontend's field-name shape
const toFrontendExamSettings = (settings) => {
  const out = {};
  for (const [dbField, value] of Object.entries(settings)) {
    out[EXAM_SETTINGS_FIELD_MAP_REVERSE[dbField] || dbField] = value;
  }
  return out;
};

// GET /settings/exam — find ExamSettings by schoolId; if not found return defaults
router.get('/exam', wrap(async (req, res) => {
  try {
    const settings = await prisma.examSettings.findFirst({ where: { schoolId: req.schoolId } });
    if (!settings) {
      return res.json({ success: true, data: { ...DEFAULT_EXAM_SETTINGS, schoolId: req.schoolId, isDefault: true } });
    }
    res.json({ success: true, data: toFrontendExamSettings(settings) });
  } catch (err) {
    // ExamSettings model may not exist in this schema version
    res.json({ success: true, data: { ...DEFAULT_EXAM_SETTINGS, schoolId: req.schoolId, isDefault: true }, warning: 'ExamSettings model not available; returning defaults.' });
  }
}));

// PUT /settings/exam — upsert ExamSettings for schoolId
router.put('/exam', wrap(async (req, res) => {
  const data = {};
  for (const [feField, value] of Object.entries(req.body || {})) {
    if (value === undefined) continue;
    const dbField = EXAM_SETTINGS_FIELD_MAP[feField] || feField;
    if (dbField === 'termsCount') {
      const n = parseInt(value);
      data.termsCount = Math.min(MAX_TERMS, Math.max(MIN_TERMS, Number.isFinite(n) ? n : 2));
    }
    else if (EXAM_SETTINGS_INT_FIELDS.has(dbField)) data[dbField] = parseInt(value) || 0;
    else if (EXAM_SETTINGS_BOOL_FIELDS.has(dbField)) data[dbField] = Boolean(value);
    else if (EXAM_SETTINGS_STRING_FIELDS.has(dbField)) data[dbField] = String(value);
    // Any other key (e.g. isDefault, schoolId) is ignored — not a real column.
  }

  try {
    const existing = await prisma.examSettings.findFirst({ where: { schoolId: req.schoolId } });
    let settings;
    if (existing) {
      settings = await prisma.examSettings.update({ where: { id: existing.id }, data });
    } else {
      settings = await prisma.examSettings.create({ data: { schoolId: req.schoolId, ...data } });
    }
    res.json({ success: true, data: toFrontendExamSettings(settings) });
  } catch (err) {
    res.status(500).json({ success: false, message: 'Failed to save exam settings.', detail: err.message });
  }
}));

// ---------------------------------------------------------------------------
// Payment settings persisted in backend JSON store (school-scoped)
// ---------------------------------------------------------------------------

const DEFAULT_PAYMENT_SETTINGS = {
  bank: {
    bankName: '',
    branch: '',
    accountTitle: '',
    accountNumber: '',
  },
  voucher: {
    headerText: 'School Fee Voucher',
    footerText: 'Thank you for timely payment. Keep this voucher as your receipt.',
    showLogo: true,
    showBarcode: true,
    copies: '2',
    thermalPrinter: false,
  },
};

router.get('/payment', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: settings.payment || DEFAULT_PAYMENT_SETTINGS });
}));

router.put('/payment', wrap(async (req, res) => {
  const incoming = req.body || {};
  const before = (await getSchoolSettings(req.schoolId)).payment || {};
  const payment = {
    ...before,
    bank: { ...DEFAULT_PAYMENT_SETTINGS.bank, ...(incoming.bank || before.bank || {}) },
    voucher: { ...DEFAULT_PAYMENT_SETTINGS.voucher, ...(incoming.voucher || before.voucher || {}) },
  };
  // A campus's own account, where its fees are deposited (else the school's).
  if (incoming.campusBanks !== undefined) {
    const campuses = await prisma.campus.findMany({ where: { schoolId: req.schoolId }, select: { id: true } });
    const ids = new Set(campuses.map((c) => String(c.id)));
    const banks = {};
    for (const [id, b] of Object.entries(incoming.campusBanks || {})) {
      if (!ids.has(String(id)) || !b) continue;
      const clean = cleanBank(b);
      if (clean.accountNumber || clean.bankName) banks[id] = clean;
    }
    payment.campusBanks = banks;
  }
  // Challans: the due day of the month, the late fee after it (paisa), a note.
  if (incoming.challan !== undefined) {
    const c = incoming.challan || {};
    const day = parseInt(c.dueDay, 10);
    const late = Math.round(Number(c.lateFee) || 0);
    if (!(day >= 1 && day <= 28)) return res.status(400).json({ success: false, message: 'The due day must be from 1 to 28.' });
    if (late < 0 || late > 100000000) return res.status(400).json({ success: false, message: 'The late fee must be 0 or more.' });
    payment.challan = { dueDay: day, lateFee: late, note: String(c.note || '').trim().slice(0, 300) };
  }
  const settings = await setSchoolSettings(req.schoolId, { payment });
  res.json({ success: true, data: settings.payment });
}));

// ---------------------------------------------------------------------------
// Theme settings persisted in backend JSON store (school-scoped)
// ---------------------------------------------------------------------------

const DEFAULT_THEME_SETTINGS = {
  selectedTheme: 'Navy Blue',
  customPrimary: '#1E3A5F',
  customSecondary: '#0D9488',
  applyMode: 'preset',
};

router.get('/theme', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: settings.theme || DEFAULT_THEME_SETTINGS });
}));

router.put('/theme', wrap(async (req, res) => {
  const incoming = req.body || {};
  const theme = { ...DEFAULT_THEME_SETTINGS, ...incoming };
  const settings = await setSchoolSettings(req.schoolId, { theme });
  res.json({ success: true, data: settings.theme });
}));

// ---------------------------------------------------------------------------
// Website settings persisted in backend JSON store (school-scoped)
// ---------------------------------------------------------------------------

const DEFAULT_WEBSITE_SETTINGS = {
  enableWebsite: 'No',
  aboutUs: '',
  schoolTiming: '',
  welcomeText: '',
  schoolEmail: '',
  twitterLink: '',
  contactNumber: '',
  facebookPage: '',
  sliderTitle: 'For Every Child',
  sliderSubTitle: 'Quality Education',
  sliderDetails: '',
  feature1Title: '',
  feature1Details: '',
  feature2Title: '',
  feature2Details: '',
  feature3Title: '',
  feature3Details: '',
  feature4Title: '',
  feature4Details: '',
  aboutSchool: '',
  classesText: '',
  studentsEnrolled: '0',
  classesCompleted: '0',
  awardsWon: '0',
  coursesCompleted: '0',
  facilitiesText: '',
  fac1Title: '',
  fac1Text: '',
  fac2Title: '',
  fac2Text: '',
  fac3Title: '',
  fac3Text: '',
  galleryText: '',
  noticeboardText: '',
  principalTitle: '',
  principalMessage: '',
  googleMapEmbed: '',
  primaryColor: '#0F766E',
  secondaryColor: '#D97706',
  logoPreview: null,
  sliderBg: null,
};

router.get('/website', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: settings.website || DEFAULT_WEBSITE_SETTINGS });
}));

router.put('/website', wrap(async (req, res) => {
  // Two different frontend pages (WebsiteSettingsPage + WebsiteManagementPage)
  // both write partial, differently-shaped payloads into this same bag. Merge
  // onto the previously-saved value (not just the defaults) so saving from
  // one page doesn't wipe out fields only the other page knows about.
  const existing = await getSchoolSettings(req.schoolId);
  const website = { ...DEFAULT_WEBSITE_SETTINGS, ...(existing.website || {}), ...(req.body || {}) };
  const settings = await setSchoolSettings(req.schoolId, { website });
  res.json({ success: true, data: settings.website });
}));

// ---------------------------------------------------------------------------
// SMTP Test — send a test email to verify configuration
// ---------------------------------------------------------------------------
router.post('/smtp-test', wrap(async (req, res) => {
  const { sendEmail, verifySmtpConnection, isEmailConfigured } = require('../services/email.service');
  const { testEmail } = req.body;

  if (!isEmailConfigured()) {
    return res.status(400).json({
      success: false,
      message: 'SMTP not configured. Set SMTP_USER and SMTP_PASS in environment variables.',
      configured: false,
    });
  }

  // First verify connection
  const verify = await verifySmtpConnection();
  if (!verify.success) {
    return res.status(502).json({ success: false, message: `SMTP connection failed: ${verify.error}`, configured: true, connected: false });
  }

  // Send test email
  const to = testEmail || req.user?.email || 'test@example.com';
  const result = await sendEmail({
    to,
    subject: '✅ Daffodils ERP SMTP Test — Email Working!',
    html: `
      <div style="max-width:480px;margin:0 auto;font-family:Arial,sans-serif;background:white;border-radius:12px;overflow:hidden;border:1px solid #e2e8f0;">
        <div style="background:linear-gradient(135deg,#1B2F6E,#0073b7);color:white;padding:24px;text-align:center;">
          <div style="font-size:36px;">✅</div>
          <h2 style="margin:6px 0 0;">Email Test Successful!</h2>
        </div>
        <div style="padding:24px;">
          <p>Congratulations! Your Daffodils ERP email system is working perfectly.</p>
          <p><strong>Provider:</strong> ${process.env.SMTP_HOST}</p>
          <p><strong>From:</strong> ${process.env.FROM_EMAIL || process.env.SMTP_USER}</p>
          <p style="color:#94a3b8;font-size:12px;">— Daffodils ERP Team</p>
        </div>
      </div>
    `,
    text: 'Daffodils ERP SMTP test successful!',
  });

  res.json({
    success: result.success,
    message: result.success ? `Test email sent to ${to}` : `Email send failed: ${result.error}`,
    configured: true,
    connected: true,
    sentTo: to,
    provider: process.env.SMTP_HOST,
  });
}));

// ---------------------------------------------------------------------------
// Notification preferences persisted in backend JSON store (school-scoped)
// ---------------------------------------------------------------------------

const DEFAULT_NOTIFICATION_PREFS = {
  attendanceAlerts: true,
  feeAlerts: true,
  examAlerts: true,
  complaintAlerts: true,
  channelApp: true,
  channelSms: false,
  channelEmail: true,
  channelWhatsapp: false,
};

router.get('/notifications', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: settings.notificationPrefs || DEFAULT_NOTIFICATION_PREFS });
}));

router.put('/notifications', wrap(async (req, res) => {
  const prefs = { ...DEFAULT_NOTIFICATION_PREFS, ...(req.body || {}) };
  const settings = await setSchoolSettings(req.schoolId, { notificationPrefs: prefs });
  res.json({ success: true, data: settings.notificationPrefs });
}));

// ---------------------------------------------------------------------------
// WhatsApp integration settings persisted in backend JSON store (school-scoped)
// FIX: WhatsAppSettingsPage's Save button called PUT /settings/whatsapp, which
// didn't exist — the call 404'd but was swallowed by a blanket .catch(), so
// the page always showed "saved!" without ever persisting anything.
// ---------------------------------------------------------------------------
const DEFAULT_WHATSAPP_SETTINGS = {
  apiToken: '',
  connectionMethod: 'qr',
  pairingCode: '',
  apiProvider: 'wasender',
  apiUrl: 'https://api.wasender.app/api',
};

router.get('/whatsapp', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: settings.whatsapp || DEFAULT_WHATSAPP_SETTINGS });
}));

router.put('/whatsapp', wrap(async (req, res) => {
  const whatsapp = { ...DEFAULT_WHATSAPP_SETTINGS, ...(req.body || {}) };
  const settings = await setSchoolSettings(req.schoolId, { whatsapp });
  res.json({ success: true, data: settings.whatsapp });
}));

// ---------------------------------------------------------------------------
// General settings alias (same as /school for backwards compat)
// ---------------------------------------------------------------------------
router.get('/general', wrap(async (req, res) => {
  const school = await prisma.school.findUnique({ where: { id: req.schoolId } });
  const extra = await getSchoolSettings(req.schoolId);
  res.json({ success: true, data: { ...school, ...extra.general } });
}));

router.put('/general', wrap(async (req, res) => {
  const {
    name, address, city, phone, email,
    currency, session, runningSession, smsSignature,
    timezone, institutionType, rollIdSequence, barcodeAttMsg, showClassOnDash,
  } = req.body;
  const schoolData = {};
  if (name)    schoolData.name    = name;
  if (address) schoolData.address = address;
  if (city)    schoolData.city    = city;
  if (phone)   schoolData.phone   = phone;
  if (email)   schoolData.email   = email;
  if (Object.keys(schoolData).length) {
    await prisma.school.update({ where: { id: req.schoolId }, data: schoolData });
  }

  const existing = await getSchoolSettings(req.schoolId);
  const general = {
    ...existing.general,
    ...(currency !== undefined && { currency }),
    ...((session !== undefined || runningSession !== undefined) && { session: runningSession ?? session }),
    ...(smsSignature !== undefined && { smsSignature }),
    ...(timezone !== undefined && { timezone }),
    ...(institutionType !== undefined && { institutionType }),
    ...(rollIdSequence !== undefined && { rollIdSequence }),
    ...(barcodeAttMsg !== undefined && { barcodeAttMsg }),
    ...(showClassOnDash !== undefined && { showClassOnDash }),
  };
  await setSchoolSettings(req.schoolId, { general });

  res.json({ success: true, message: 'General settings saved.' });
}));

/* ═══ AI keys ═══════════════════════════════════════════════════════════
 * The AI services the school uses (reading written papers and admission
 * forms, suggesting questions, lesson plans), tried in this order; when one
 * runs out or stops working the next answers (services/aiProvider.service.js).
 *   GET  /settings/ai        the list (keys shown only as their last 4
 *                            characters), what each last did, the catalogue
 *   PUT  /settings/ai        { providers: [{ id?, kind, key?, model, baseUrl,
 *                            name, vision, enabled }], useServerKeys }: the
 *                            whole list in order; a key left empty is kept
 *   POST /settings/ai/test   { id } or an entry not saved yet: a tiny question
 * Keys are sealed (utils/secretBox.js) and never sent back. */
const ai = require('../services/aiProvider.service');
const secretBox = require('../utils/secretBox');
const MAX_AI = 8;

const aiOut = (e) => ({
  id: e.id, kind: e.kind, label: ai.BY_KIND[e.kind]?.label || e.kind, name: e.name || '', model: e.model || '', baseUrl: e.baseUrl || '',
  vision: e.kind === 'custom' ? e.vision !== false : !!ai.BY_KIND[e.kind]?.vision, enabled: e.enabled !== false,
  hasKey: !!e.keyEnc, keyHint: e.keyHint || '', keyReadable: !!secretBox.open(e.keyEnc),
  lastOkAt: e.lastOkAt || null, lastError: e.lastError || null, lastErrorKind: e.lastErrorKind || null, lastErrorAt: e.lastErrorAt || null,
});

/* A custom service's address: https (plain http only to this computer while developing). */
function cleanBase(raw) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch { return { error: 'Write the service\'s address, e.g. https://api.example.com/v1' }; }
  const local = /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname);
  const inside = local || /^(10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.)/.test(u.hostname);
  if (process.env.NODE_ENV === 'production') {
    if (u.protocol !== 'https:') return { error: 'The service\'s address must start with https://' };
    if (inside) return { error: 'That address is inside a private network: use the service\'s public address.' };
  } else if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) {
    return { error: 'The service\'s address must start with https://' };
  }
  return { base: `${u.origin}${u.pathname}`.replace(/\/$/, '') };
}

router.get('/ai', wrap(async (req, res) => {
  const s = (await getSchoolSettings(req.schoolId)).ai || {};
  res.json({
    success: true,
    data: {
      providers: (s.providers || []).map(aiOut),
      useServerKeys: s.useServerKeys !== false,
      server: ai.serverChain().map((p) => ({ id: p.id, label: p.label, model: p.model, ...(ai.serverStatus[p.id] || {}) })),
      catalog: ai.CATALOG.map(({ kind, label, model, vision, pdf, cost, note, keyUrl, maxImages }) => ({ kind, label, model, vision, pdf: !!pdf, cost, note, keyUrl, maxImages: maxImages || null })),
    },
  });
}));

router.put('/ai', wrap(async (req, res) => {
  const settings = await getSchoolSettings(req.schoolId);
  const before = settings.ai || {};
  const old = new Map((before.providers || []).map((e) => [e.id, e]));
  const list = Array.isArray(req.body?.providers) ? req.body.providers : [];
  if (list.length > MAX_AI) return res.status(400).json({ success: false, message: `At most ${MAX_AI} AI services.` });
  const out = [];
  for (const [i, raw] of list.entries()) {
    const cat = ai.BY_KIND[raw?.kind];
    if (!cat) return res.status(400).json({ success: false, message: `Line ${i + 1}: choose the AI service.` });
    const prev = raw.id && old.get(raw.id);
    const name = String(raw.name || '').trim().slice(0, 40);
    const label = raw.kind === 'custom' && name ? name : cat.label;
    const key = String(raw.key || '').trim();
    if (key && (key.length < 10 || key.length > 400 || /\s/.test(key))) return res.status(400).json({ success: false, message: `${label}: that does not look like a key (copy the whole key, without spaces).` });
    if (!key && !prev?.keyEnc) return res.status(400).json({ success: false, message: `${label}: paste its key.` });
    const model = String(raw.model || '').trim().slice(0, 120) || cat.model;
    if (!model) return res.status(400).json({ success: false, message: `${label}: write the model's name.` });
    const e = { id: prev ? prev.id : `ai_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, kind: raw.kind, model, enabled: raw.enabled !== false };
    if (raw.kind === 'custom') {
      const b = cleanBase(raw.baseUrl);
      if (b.error) return res.status(400).json({ success: false, message: `${label}: ${b.error}` });
      Object.assign(e, { baseUrl: b.base, name, vision: raw.vision !== false });
    }
    if (key) Object.assign(e, { keyEnc: secretBox.seal(key), keyHint: secretBox.hint(key), keyAt: new Date().toISOString() });
    else Object.assign(e, { keyEnc: prev.keyEnc, keyHint: prev.keyHint, keyAt: prev.keyAt });
    // What it last did still holds when neither the key nor the model changed.
    if (prev && !key && prev.model === model && (prev.baseUrl || '') === (e.baseUrl || '')) {
      Object.assign(e, { lastOkAt: prev.lastOkAt || null, lastError: prev.lastError || null, lastErrorKind: prev.lastErrorKind || null, lastErrorAt: prev.lastErrorAt || null });
    }
    e.addedAt = prev?.addedAt || new Date().toISOString();
    out.push(e);
  }
  const next = { providers: out, useServerKeys: req.body?.useServerKeys !== false, updatedAt: new Date().toISOString() };
  await setSchoolSettings(req.schoolId, { ai: next });
  // Which services, never the keys.
  await prisma.auditLog.create({
    data: { schoolId: req.schoolId, userId: req.user?.id, action: 'AI_KEYS_SAVED', resource: 'settings', details: JSON.stringify({ services: out.map((e) => e.kind), changedKeys: list.filter((r) => String(r.key || '').trim()).map((r) => r.kind) }) },
  }).catch(() => null);
  res.json({ success: true, message: out.length ? `${out.length} AI service${out.length === 1 ? '' : 's'} saved.` : 'AI keys removed.', data: { providers: out.map(aiOut), useServerKeys: next.useServerKeys } });
}));

router.post('/ai/test', wrap(async (req, res) => {
  const b = req.body || {};
  const stored = ((await getSchoolSettings(req.schoolId)).ai?.providers || []).find((e) => e.id === b.id);
  let entry;
  if (String(b.id || '').startsWith('server-')) {
    entry = ai.serverChain().find((p) => p.id === b.id);
    if (!entry) return res.status(404).json({ success: false, message: 'The server has no such key.' });
  } else {
    const kind = b.kind || stored?.kind;
    if (!ai.BY_KIND[kind]) return res.status(400).json({ success: false, message: 'Choose the AI service.' });
    const key = String(b.key || '').trim() || (stored && stored.kind === kind ? secretBox.open(stored.keyEnc) : '');
    let baseUrl = '';
    if (kind === 'custom') {
      const c = cleanBase(b.baseUrl || stored?.baseUrl);
      if (c.error) return res.status(400).json({ success: false, message: c.error });
      baseUrl = c.base;
    }
    entry = { id: stored?.id, kind, key, model: String(b.model || stored?.model || '').trim(), baseUrl, vision: b.vision !== undefined ? b.vision !== false : stored?.vision, name: b.name || stored?.name };
  }
  const r = await ai.testOne(entry);
  // A saved entry tested as saved: note what it did on the list.
  if (stored && !String(b.key || '').trim() && (!b.model || b.model === stored.model)) {
    await ai.note(req.schoolId, { ...ai.entryOf(stored), source: 'school' }, r.ok ? null : Object.assign(new Error(r.why), { cls: r.kind || 'request' }));
  }
  res.json({ success: true, data: r });
}));

module.exports = router;
