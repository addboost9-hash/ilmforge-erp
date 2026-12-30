const express = require('express');
const router = express.Router();
const rateLimit = require('express-rate-limit');
const authService = require('../services/auth.service');
const { authMiddleware, requireRole } = require('../middleware/auth.middleware');

const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

/* This file used to apply one 10-per-IP-per-15-minutes limiter to /login as
   well. A school is normally a single public IP, so only ten people could sign
   in each morning before everyone else was locked out — and an admin could
   reset at most ten staff passwords. Sign-in throttling is handled in app.js
   instead, keyed by IP + account and counting only FAILED attempts.

   What remains here guards the endpoints where each *successful* call costs
   something or creates something: sending an SMS code, and registering a new
   school. Those must count every request, not just failures. */
const sensitiveLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please try again in 15 minutes.' },
});

// POST /api/v1/auth/register
// password is optional — system auto-generates one if not provided
router.post('/register', sensitiveLimiter, wrap(async (req, res) => {
  const { schoolName, name, email, phone, password, plan, logoUrl } = req.body;
  if (!schoolName || !name || !email || !phone) {
    return res.status(400).json({ success: false, message: 'School name, your name, email and phone are required.' });
  }
  // password may be empty — auth service will generate one
  const data = await authService.register({
    schoolName,
    name,
    email,
    phone,
    password: password || '',
    plan,
    logoUrl,
    requestOrigin: req.get('origin') || '',
  });
  res.status(201).json({ success: true, data });
}));

// GET /api/v1/auth/register
// Helpful response for manual browser access; registration endpoint is POST-only.
router.get('/register', (req, res) => {
  res.status(405).json({
    success: false,
    message: 'Method not allowed. Use POST /api/v1/auth/register to create a school account.',
  });
});

// POST /api/v1/auth/verify-phone  (also handles email OTP)
router.post('/verify-phone', sensitiveLimiter, wrap(async (req, res) => {
  const { userId, otp } = req.body;
  if (!userId || !otp) return res.status(400).json({ success: false, message: 'userId and otp are required.' });
  const data = await authService.verifyPhone({ userId, otp, requestOrigin: req.get('origin') || '' });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/verify-email-otp  (dedicated email OTP endpoint)
router.post('/verify-email-otp', sensitiveLimiter, wrap(async (req, res) => {
  const { userId, otp } = req.body;
  if (!userId || !otp) return res.status(400).json({ success: false, message: 'userId and otp are required.' });
  // Reuse verifyPhone — OTP stored same way regardless of delivery method
  const data = await authService.verifyPhone({ userId, otp, requestOrigin: req.get('origin') || '' });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/resend-otp
router.post('/resend-otp', sensitiveLimiter, wrap(async (req, res) => {
  const { userId } = req.body;
  const data = await authService.resendOTP({ userId, requestOrigin: req.get('origin') || '' });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/resend-credentials
// Compatibility endpoint for onboarding modal button.
router.post('/resend-credentials', authMiddleware, wrap(async (req, res) => {
  const data = await authService.resendCredentialsForUser({ userId: req.user.id, requestOrigin: req.get('origin') || '' });
  res.json({ success: true, ...data });
}));

// POST /api/v1/auth/verify-email
router.post('/verify-email', wrap(async (req, res) => {
  const { userId, token } = req.body;
  const data = await authService.verifyEmail({ userId, token });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/login
// Throttled in app.js by IP + account, failed attempts only — see the note at
// the top of this file for why a plain per-IP limit does not work here.
router.post('/login', wrap(async (req, res) => {
  const { email, phone, password, schoolSlug, purpose } = req.body;
  if (!password || (!email && !phone)) {
    return res.status(400).json({ success: false, message: 'Email/phone and password are required.' });
  }
  const data = await authService.login({ email, phone, password, schoolSlug, purpose });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/refresh
router.post('/refresh', wrap(async (req, res) => {
  const { refreshToken } = req.body;
  if (!refreshToken) return res.status(400).json({ success: false, message: 'Refresh token required.' });
  const data = await authService.refreshToken({ refreshToken });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/logout
router.post('/logout', (req, res) => {
  res.json({ success: true, message: 'Logged out successfully.' });
});

// POST /api/v1/auth/forgot-password
router.post('/forgot-password', sensitiveLimiter, wrap(async (req, res) => {
  const { email } = req.body;
  const data = await authService.forgotPassword({ email });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/reset-password
router.post('/reset-password', wrap(async (req, res) => {
  const { userId, token, newPassword } = req.body;
  const data = await authService.resetPassword({ userId, token, newPassword });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/change-password (requires auth)
router.post('/change-password', authMiddleware, wrap(async (req, res) => {
  const { currentPassword, newPassword } = req.body;
  const data = await authService.changePassword({ userId: req.user.id, currentPassword, newPassword });
  res.json({ success: true, data });
}));

// POST /api/v1/auth/reset-staff-password — admin resets any user's password
//
// Security fixes applied:
//   1. authenticate middleware (authMiddleware) ensures caller is logged in
//   2. requireRole guard restricts access to super_admin and admin only
//   3. schoolId ownership check prevents cross-tenant password resets
//   4. Minimum password length raised from 4 to 8 characters
const resetStaffPasswordHandler = wrap(async (req, res) => {
  const { userId, newPassword } = req.body;
  if (!userId || !newPassword || newPassword.length < 8) {
    return res.status(400).json({ success: false, message: 'userId and newPassword (min 8 chars) required.' });
  }
  const bcrypt = require('bcryptjs');
  const prisma = require('../config/prisma');

  // /auth routes are mounted before tenant middleware; use JWT payload scope.
  const callerSchoolId = parseInt(req.user?.schoolId, 10);
  if (!callerSchoolId) {
    return res.status(403).json({ success: false, message: 'School context missing.' });
  }

  // Ownership check: the target user must belong to the same school as the caller.
  const targetUser = await prisma.user.findFirst({
    where: { id: parseInt(userId, 10), schoolId: callerSchoolId },
  });
  if (!targetUser) {
    return res.status(404).json({ success: false, message: 'User not found.' });
  }

  const hashed = await bcrypt.hash(newPassword, 10);
  // A password set by an admin is temporary: the person chooses their own at
  // the next sign-in (not when admins reset their own).
  const own = targetUser.id === req.user?.id;
  await prisma.user.update({ where: { id: targetUser.id }, data: { passwordHash: hashed, tokenVersion: { increment: 1 }, ...(!own && { mustChangePassword: true }) } });
  res.json({ success: true, message: 'Password reset successfully.' });
});

// Already gated by authentication + super_admin/admin role. A 10-per-IP cap
// here only stopped an admin part-way through resetting their staff's
// passwords; the app-level auth limiter still covers abuse.
router.post('/reset-staff-password', authMiddleware, requireRole('super_admin', 'admin'), resetStaffPasswordHandler);
router.put('/reset-staff-password', authMiddleware, requireRole('super_admin', 'admin'), resetStaffPasswordHandler);

// GET /api/v1/auth/me
router.get('/me', authMiddleware, wrap(async (req, res) => {
  const prisma = require('../config/prisma');
  const user = await prisma.user.findUnique({
    where: { id: req.user.id },
    include: { school: { include: { campuses: true } } }
  });
  if (!user) return res.status(404).json({ success: false, message: 'User not found.' });
  const { passwordHash, school, ...safe } = user;
  // Only the safe school fields: the full row carries the WhatsApp gateway
  // token and the licence key (see authService.publicSchool).
  res.json({ success: true, data: { ...safe, school: authService.publicSchool(school) } });
}));

module.exports = router;
