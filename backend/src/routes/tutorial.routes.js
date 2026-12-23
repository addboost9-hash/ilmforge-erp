const express = require('express');
const router = express.Router();
const prisma = require('../config/prisma');
const wrap = (fn) => (req, res, next) => fn(req, res, next).catch(next);

const canManage = (req) => ['admin', 'super_admin'].includes(req.user.role);

// Only web links. The link is shown as "Watch" on every staff member's
// screen, so a "javascript:" address saved here would run in their browser
// when clicked.
const webLink = (v) => {
  const s = String(v || '').trim();
  if (!/^https?:\/\//i.test(s) || s.length > 500) return null;
  try { return new URL(s).toString(); } catch { return null; }
};

// The platform's own videos (schoolId null) and the school's.
router.get('/', wrap(async (req, res) => {
  const data = await prisma.videoTutorial.findMany({
    where: { OR: [{ schoolId: null }, { schoolId: req.schoolId }] },
    orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }],
  });
  res.json({ success: true, data });
}));

router.post('/', wrap(async (req, res) => {
  if (!canManage(req)) return res.status(403).json({ success: false, message: 'Only the school admin can add videos.' });
  const title = String(req.body.title || '').trim().slice(0, 150);
  const category = String(req.body.category || '').trim().slice(0, 60) || 'General';
  const duration = String(req.body.duration || '').trim().slice(0, 12) || null;
  const videoUrl = webLink(req.body.videoUrl);
  if (!title) return res.status(400).json({ success: false, message: 'Give the video a title.' });
  if (!videoUrl) return res.status(400).json({ success: false, message: 'The link must be a web address starting with https://' });
  const t = await prisma.videoTutorial.create({ data: { schoolId: req.schoolId, title, category, videoUrl, duration } });
  res.status(201).json({ success: true, data: t });
}));

// A school can remove its own videos, not the platform's.
router.delete('/:id', wrap(async (req, res) => {
  if (!canManage(req)) return res.status(403).json({ success: false, message: 'Only the school admin can remove videos.' });
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) return res.status(400).json({ success: false, message: 'Unknown video.' });
  // Without a school, `schoolId: undefined` would match every row.
  if (req.schoolId == null) return res.status(400).json({ success: false, message: 'No school selected.' });
  const { count } = await prisma.videoTutorial.deleteMany({ where: { id, schoolId: req.schoolId } });
  if (!count) return res.status(404).json({ success: false, message: 'That video is not one your school added.' });
  res.json({ success: true });
}));

module.exports = router;
