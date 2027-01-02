/**
 * IlmForge — Auth Middleware
 * Checks JWT token + school status (active/suspended/expired)
 * Platform owner can suspend any school — users see clear message
 */
const jwt    = require('jsonwebtoken');
const prisma = require('../config/prisma');
const { trialEnded, licenceEnded, pkDay, pkLongDate } = require('../utils/schoolAccess');

const authMiddleware = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'No token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = jwt.verify(token, process.env.JWT_SECRET);
    req.user = decoded;

    // A default or reset password must be changed first: until then only the
    // sign-in routes (change password, who am I, sign out) answer.
    if (decoded.mcp && !String(req.originalUrl || '').startsWith('/api/v1/auth/')) {
      return res.status(403).json({ success: false, code: 'MUST_CHANGE_PASSWORD', message: 'Please set a new password first.' });
    }

    /* ── School Status Check ─────────────────────────────────────
       Check if school is still active — cached per request
       Platform owner can suspend any school via /platform/schools/:id/suspend
    ─────────────────────────────────────────────────────────── */
    if (decoded.schoolId) {
      const school = await prisma.school.findUnique({
        where: { id: decoded.schoolId },
        select: {
          id: true, name: true, status: true,
          suspendReason: true, trialEndsAt: true,
          plan: true, maxStudents: true,
          licenseKey: true, licenseExpiry: true,
        },
      });

      if (!school) {
        return res.status(403).json({ success: false, message: 'School account not found.', code: 'SCHOOL_NOT_FOUND' });
      }

      // ── SUSPENDED by platform owner ──
      if (school.status === 'suspended') {
        return res.status(403).json({
          success: false,
          code: 'SCHOOL_SUSPENDED',
          message: 'Your school account has been suspended.',
          reason: school.suspendReason || 'Contact Daffodils ERP support to reactivate.',
          contact: 'WhatsApp: 0346-5146609',
        });
      }

      // ── INACTIVE ──
      if (school.status === 'inactive') {
        return res.status(403).json({
          success: false,
          code: 'SCHOOL_INACTIVE',
          message: 'School account is inactive. Please contact Daffodils ERP support.',
          contact: 'WhatsApp: 0346-5146609',
        });
      }

      // The desktop app checks its own signed licence before the server
      // even starts; the online trial and licence dates (copied over with a
      // transferred school) do not apply on that computer.
      const desktop = process.env.ILMFORGE_DESKTOP === '1';

      // ── TRIAL ENDED ── (same rule as Platform Control: utils/schoolAccess.js)
      if (!desktop && trialEnded(school)) {
        return res.status(403).json({
          success: false,
          code: 'TRIAL_EXPIRED',
          message: `Your free trial ended on ${pkLongDate(school.trialEndsAt)}.`,
          endedOn: pkDay(school.trialEndsAt),
          school: school.name,
          schoolId: school.id,
          upgrade: 'To choose a plan: WhatsApp 0346-5146609',
        });
      }

      // ── SUBSCRIPTION ENDED ── (renewed in Platform Control → Renew)
      if (!desktop && licenceEnded(school)) {
        return res.status(403).json({
          success: false,
          code: 'LICENSE_EXPIRED',
          message: `Your Daffodils ERP subscription ended on ${pkLongDate(school.licenseExpiry)}.`,
          expiredOn: school.licenseExpiry,
          endedOn: pkDay(school.licenseExpiry),
          school: school.name,
          schoolId: school.id,
          renew: 'To renew: WhatsApp 0346-5146609',
        });
      }

      // Attach school info to request
      req.school = school;
    }

    next();
  } catch (err) {
    if (err.name === 'TokenExpiredError') {
      return res.status(401).json({ success: false, message: 'Token expired', code: 'TOKEN_EXPIRED' });
    }
    return res.status(401).json({ success: false, message: 'Invalid token' });
  }
};

const requireRole = (...roles) => (req, res, next) => {
  if (!roles.includes(req.user?.role)) {
    return res.status(403).json({ success: false, message: 'Access denied. Insufficient permissions.' });
  }
  next();
};

module.exports = { authMiddleware, requireRole };
