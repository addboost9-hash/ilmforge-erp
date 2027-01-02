/**
 * IlmForge — Notification Scheduler Service
 * Cron-based automated notifications: fee reminders, absent alerts,
 * birthday wishes, daily collection reports.
 *
 * Uses node-cron (if available) or a simple setInterval fallback.
 */

const prisma = require('../config/prisma');
const { sendSMS } = require('./sms.service');
const { sendWhatsApp } = require('./whatsapp.service');
const { sendEmail } = require('./email.service');
const { monthLabel, byPeriodDesc } = require('../utils/feeMonth');

/* ─── Template tag resolver ───────────────────────────────────────── */
const { fill, savedTemplate } = require('./messageTemplate');
// {name} and {{name}} both, so the SMS Templates page's wording works here.
const resolveTemplate = (body, vars = {}) => fill(body, vars);

/* The text for an automation rule: the template the rule names, else the
   school's own wording from Settings → SMS Templates (null when switched
   off there), else the built-in text. */
async function ruleBody(rule, tpl, smsTemplateId, builtIn) {
  if (tpl?.body) return tpl.body;
  const saved = await savedTemplate(rule.schoolId, smsTemplateId);
  if (saved && saved.enabled === false) return null;
  if (saved && String(saved.message || '').trim()) return saved.message;
  return builtIn;
}
const schoolNameOf = async (schoolId) => (await prisma.school.findUnique({ where: { id: schoolId }, select: { name: true } }))?.name || 'School';

/* ─── Fee dues, one entry per student ─────────────────────────────
   Reminders went out once per unpaid invoice, so a parent three months
   behind got three messages, each quoting the stored paisa as rupees
   (Rs. 350,000 for a Rs 3,500 fee). duesByStudent() folds the unpaid
   invoices into one entry per student: what is still due in total and
   the months it covers, oldest first. The fee routes use it too.
─────────────────────────────────────────────────────────────────── */

/** Stored paisa -> "3,500", for a message that already says "Rs.". */
const rupees = (paisa) =>
  (Number(paisa || 0) / 100).toLocaleString('en-PK', { maximumFractionDigits: 2 });

const periodOf = (inv) => (inv.month ? `${monthLabel(inv.month)} ${inv.year || ''}`.trim() : '');

/**
 * @param invoices rows with { studentId, dueAmount, month, year, student? }
 * @returns [{ studentId, student, invoices, totalDue (paisa), months: ['July 2026', ...] }]
 */
function duesByStudent(invoices) {
  const byStudent = new Map();
  for (const inv of invoices || []) {
    if (!(inv.dueAmount > 0)) continue;
    const id = inv.studentId ?? inv.student?.id;
    if (!byStudent.has(id)) byStudent.set(id, { studentId: id, student: inv.student || null, invoices: [], totalDue: 0 });
    const due = byStudent.get(id);
    due.invoices.push(inv);
    due.totalDue += inv.dueAmount;
  }
  return [...byStudent.values()].map((due) => {
    const oldestFirst = [...due.invoices].sort((a, b) => byPeriodDesc(b, a));
    return { ...due, invoices: oldestFirst, months: [...new Set(oldestFirst.map(periodOf).filter(Boolean))] };
  });
}

/* ─── Dispatcher: send via configured channel ─────────────────────── */
async function dispatch({ channel, phone, email, subject, message }) {
  const results = [];
  if ((channel === 'sms' || channel === 'all') && phone) {
    results.push(await sendSMS(phone, message));
  }
  if ((channel === 'whatsapp' || channel === 'all') && phone) {
    results.push(await sendWhatsApp(phone, message));
  }
  if ((channel === 'email' || channel === 'all') && email) {
    results.push(await sendEmail({ to: email, subject: subject || 'Daffodils ERP Notification', text: message, html: `<p>${message.replace(/\n/g, '<br/>')}</p>` }));
  }
  return results;
}

/* ─── Log automation run ──────────────────────────────────────────── */
async function logRun(schoolId, ruleId, status, details) {
  try {
    await prisma.notificationLog.create({
      data: {
        schoolId,
        type: 'automation',
        title: `Automation Rule #${ruleId}`,
        body: details,
        status,
        sentAt: new Date(),
      },
    });
    await prisma.automationRule.update({
      where: { id: ruleId },
      data: { lastRunAt: new Date(), lastRunStatus: status, totalRuns: { increment: 1 } },
    });
  } catch (_) {}
}

/* ═══════════════════════════════════════════════════════════════════
   JOB 1 — Fee Reminders
   Runs daily. Checks if today matches any school's configured reminder
   days. Sends to all parents with unpaid invoices.
═══════════════════════════════════════════════════════════════════ */
async function runFeeReminders() {
  const today = new Date().getDate();
  console.log(`[Scheduler] Fee reminder check — day ${today}`);

  try {
    const rules = await prisma.automationRule.findMany({
      where: { trigger: 'fee_reminder', isActive: true },
    });

    for (const rule of rules) {
      const runDays = JSON.parse(rule.runDays || '[]');
      if (!runDays.includes(today)) continue;

      // Get template
      const tpl = rule.templateId
        ? await prisma.notificationTemplate.findUnique({ where: { id: rule.templateId } })
        : null;

      const defaultBody =
        'Dear {{parent_name}},\nYour child {{student_name}} (Class {{class}}) has a pending fee of Rs. {{amount}} for {{month}}.\nPlease pay at your earliest convenience to avoid a late fee.\n\nThank you — {{school_name}}';

      const bodyTemplate = await ruleBody(rule, tpl, 'fee_reminder', defaultBody);
      if (!bodyTemplate) continue;
      const schoolName = await schoolNameOf(rule.schoolId);

      // Find unpaid invoices. A whole school's unpaid book is loaded (it
      // used to stop at 500 invoices), so no student's total is cut short.
      const unpaid = await prisma.feeInvoice.findMany({
        where: {
          schoolId: rule.schoolId,
          status: { in: ['unpaid', 'partial', 'overdue'] },
          dueAmount: { gt: 0 },
        },
        select: {
          id: true, studentId: true, dueAmount: true, month: true, year: true,
          student: {
            select: {
              name: true, emergencyPhone: true,
              class: { select: { name: true } },
              parents: { take: 1, select: { parent: { select: { user: { select: { name: true, phone: true, email: true } } } } } },
            },
          },
        },
      });

      let sent = 0;

      // One message per student: the total still due and every month it covers.
      for (const due of duesByStudent(unpaid)) {
        const parentUser = due.student?.parents?.[0]?.parent?.user;
        const phone = parentUser?.phone || due.student?.emergencyPhone;
        const email  = parentUser?.email;
        if (!phone && !email) continue;

        const months = due.months.join(', ');
        const msg = resolveTemplate(bodyTemplate, {
          parent_name:  parentUser?.name || 'Parent',
          student_name: due.student?.name || 'Student',
          class:        due.student?.class?.name || '',
          class_name:   due.student?.class?.name || '',
          amount:       rupees(due.totalDue),
          fee_due:      rupees(due.totalDue),
          month:        months,
          fee_title:    months,
          months,
          school_name:  schoolName,
        });

        await dispatch({ channel: rule.channel, phone, email, subject: `Fee Reminder — ${schoolName}`, message: msg });
        sent++;
      }

      await logRun(rule.schoolId, rule.id, 'success', `Fee reminders sent to ${sent} parent(s)`);
      console.log(`[Scheduler] Fee reminders sent: ${sent} for school ${rule.schoolId}`);
    }
  } catch (err) {
    console.error('[Scheduler] Fee reminder error:', err.message);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   JOB 2 — Daily Absent Alerts
   Runs Mon–Sat at configured time. Finds today's absent students
   and notifies their parents.
═══════════════════════════════════════════════════════════════════ */
async function runAbsentAlerts() {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);

  console.log('[Scheduler] Absent alerts running');

  try {
    const rules = await prisma.automationRule.findMany({
      where: { trigger: 'absent_alert', isActive: true },
    });

    for (const rule of rules) {
      const tpl = rule.templateId
        ? await prisma.notificationTemplate.findUnique({ where: { id: rule.templateId } })
        : null;

      const defaultBody =
        'Dear {{parent_name}},\n{{student_name}} was marked ABSENT today ({{date}}).\nPlease ensure regular attendance.\n\n— {{school_name}}';

      const bodyTemplate = await ruleBody(rule, tpl, 'absent_alert', defaultBody);
      if (!bodyTemplate) continue;
      const schoolName = await schoolNameOf(rule.schoolId);

      const absentRecords = await prisma.attendance.findMany({
        where: {
          schoolId: rule.schoolId,
          status: 'absent',
          date: { gte: today, lt: tomorrow },
        },
        select: {
          student: {
            select: {
              name: true, emergencyPhone: true,
              parents: { take: 1, select: { parent: { select: { user: { select: { name: true, phone: true, email: true } } } } } },
            },
          },
        },
        take: 300,
      });

      const dateStr = today.toLocaleDateString('en-PK', { day: '2-digit', month: 'short', year: 'numeric' });
      let sent = 0;

      for (const rec of absentRecords) {
        const parentUser = rec.student?.parents?.[0]?.parent?.user;
        const phone  = parentUser?.phone || rec.student?.emergencyPhone;
        const email  = parentUser?.email;
        if (!phone && !email) continue;

        const msg = resolveTemplate(bodyTemplate, {
          parent_name:  parentUser?.name || 'Parent',
          student_name: rec.student?.name || 'Student',
          date:         dateStr,
          school_name:  schoolName,
        });

        await dispatch({ channel: rule.channel, phone, email, subject: `Absent Alert — ${schoolName}`, message: msg });
        sent++;
      }

      await logRun(rule.schoolId, rule.id, 'success', `Absent alerts sent to ${sent} parent(s)`);
    }
  } catch (err) {
    console.error('[Scheduler] Absent alert error:', err.message);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   JOB 3 — Birthday Wishes
   Runs daily. Finds students/staff with birthday today and sends wishes.
═══════════════════════════════════════════════════════════════════ */
async function runBirthdayWishes() {
  const now   = new Date();
  const month = now.getMonth() + 1;
  const day   = now.getDate();

  console.log('[Scheduler] Birthday wishes running');

  try {
    const rules = await prisma.automationRule.findMany({
      where: { trigger: 'birthday_wish', isActive: true },
    });

    for (const rule of rules) {
      const tpl = rule.templateId
        ? await prisma.notificationTemplate.findUnique({ where: { id: rule.templateId } })
        : null;

      const defaultBody =
        'Happy Birthday {{name}}! 🎂\nWishing you a wonderful birthday from all of us at {{school_name}}.\nMay you achieve great success!';

      const bodyTemplate = await ruleBody(rule, tpl, 'student_birthday', defaultBody);
      if (!bodyTemplate) continue;
      const schoolName = await schoolNameOf(rule.schoolId);

      // Find students born today
      const students = await prisma.student.findMany({
        where: {
          schoolId: rule.schoolId,
          deletedAt: null,
          dob: { not: null },
        },
        select: {
          name: true, dob: true, emergencyPhone: true,
          parents: { take: 1, select: { parent: { select: { user: { select: { phone: true, email: true } } } } } },
        },
      });

      const birthdayStudents = students.filter(s => {
        if (!s.dob) return false;
        const d = new Date(s.dob);
        return d.getMonth() + 1 === month && d.getDate() === day;
      });

      let sent = 0;
      for (const s of birthdayStudents) {
        const parentUser = s.parents?.[0]?.parent?.user;
        const phone = parentUser?.phone || s.emergencyPhone;
        const email = parentUser?.email;
        if (!phone && !email) continue;
        const msg = resolveTemplate(bodyTemplate, { name: s.name, student_name: s.name, school_name: schoolName });
        await dispatch({ channel: rule.channel, phone, email, subject: `Happy Birthday ${s.name}! 🎂`, message: msg });
        sent++;
      }

      await logRun(rule.schoolId, rule.id, 'success', `Birthday wishes sent to ${sent} student(s)`);
    }
  } catch (err) {
    console.error('[Scheduler] Birthday wish error:', err.message);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   JOB 4 — Daily Collection Report to Admin
   Runs daily. Sends today's fee collection summary to admin email.
═══════════════════════════════════════════════════════════════════ */
async function runDailyCollectionReport() {
  // Today in Pakistan. The online server runs in UTC, whose midnight is
  // 5 am here: payments taken before 5 am went into the wrong day's report.
  const pkNow = new Date(Date.now() + 5 * 3600e3);
  const today = new Date(Date.UTC(pkNow.getUTCFullYear(), pkNow.getUTCMonth(), pkNow.getUTCDate()) - 5 * 3600e3);
  const tomorrow = new Date(today.getTime() + 864e5);

  console.log('[Scheduler] Daily collection report running');

  try {
    const rules = await prisma.automationRule.findMany({
      where: { trigger: 'daily_collection', isActive: true },
    });

    for (const rule of rules) {
      const payments = await prisma.feePayment.findMany({
        where: { voidedAt: null,
          schoolId: rule.schoolId,
          paymentDate: { gte: today, lt: tomorrow },
        },
        select: { amountPaid: true },
      });

      const total = payments.reduce((sum, p) => sum + Number(p.amountPaid || 0), 0);
      const count = payments.length;

      const school = await prisma.school.findUnique({
        where: { id: rule.schoolId },
        select: { name: true, email: true },
      });

      // Find admin emails
      const admins = await prisma.user.findMany({
        where: { schoolId: rule.schoolId, role: { in: ['super_admin', 'admin'] }, isActive: true },
        select: { email: true, name: true },
      });

      const dateStr = today.toLocaleDateString('en-PK', { timeZone: 'Asia/Karachi', weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });

      const html = `
        <div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto">
          <div style="background:#1B2F6E;color:white;padding:20px;border-radius:8px 8px 0 0">
            <h2 style="margin:0">📊 Daily Collection Report</h2>
            <p style="margin:5px 0 0;opacity:0.8">${school?.name} — ${dateStr}</p>
          </div>
          <div style="padding:24px;background:#f8fafc;border:1px solid #e2e8f0">
            <div style="display:flex;gap:16px;margin-bottom:20px">
              <div style="flex:1;background:white;padding:16px;border-radius:8px;border-left:4px solid #00a65a;text-align:center">
                <div style="font-size:28px;font-weight:800;color:#00a65a">Rs. ${rupees(total)}</div>
                <div style="color:#666;font-size:13px">Total Collected Today</div>
              </div>
              <div style="flex:1;background:white;padding:16px;border-radius:8px;border-left:4px solid #0073b7;text-align:center">
                <div style="font-size:28px;font-weight:800;color:#0073b7">${count}</div>
                <div style="color:#666;font-size:13px">Payments Received</div>
              </div>
            </div>
            <p style="color:#475569;font-size:13px">Login to view full reports: <a href="${process.env.FRONTEND_URL}/accounting/balancesheet">Daily Balance Sheet</a></p>
          </div>
          <div style="padding:12px 20px;background:#1B2F6E;color:rgba(255,255,255,0.6);font-size:11px;text-align:center;border-radius:0 0 8px 8px">
            Daffodils Foundation ERP — Learning for Life | Automated Report
          </div>
        </div>`;

      for (const admin of admins) {
        await sendEmail({
          to:      admin.email,
          subject: `📊 Daily Collection: Rs. ${rupees(total)} — ${dateStr}`,
          html,
          text:    `Daily Collection for ${dateStr}: Rs. ${rupees(total)} (${count} payments)`,
        });
      }

      await logRun(rule.schoolId, rule.id, 'success', `Collection report sent to ${admins.length} admin(s). Total: Rs. ${rupees(total)}`);
    }
  } catch (err) {
    console.error('[Scheduler] Collection report error:', err.message);
  }
}

/* ═══════════════════════════════════════════════════════════════════
   SCHEDULER INIT
   Uses node-cron if available. Falls back to setInterval for
   environments where node-cron is not installed.
═══════════════════════════════════════════════════════════════════ */
/* Students who did not come, marked absent at each school's own time. */
async function runAutoAbsent() {
  try {
    await require('./attendanceRules.service').runAutoAbsentAll(new Date());
  } catch (err) {
    console.error('[Scheduler] Auto-absent error:', err.message);
  }
}

function initScheduler() {
  if (process.env.NODE_ENV === 'test') return;

  let cron;
  try {
    cron = require('node-cron');
  } catch (_) {
    console.log('[Scheduler] node-cron not found — using interval fallback');
    cron = null;
  }

  if (cron) {
    // Fee reminders — daily at 9:00 AM
    cron.schedule('0 9 * * *', runFeeReminders, { timezone: 'Asia/Karachi' });

    // Absent alerts — Mon–Sat at 8:00 AM
    cron.schedule('0 8 * * 1-6', runAbsentAlerts, { timezone: 'Asia/Karachi' });

    // Birthday wishes — daily at 7:00 AM
    cron.schedule('0 7 * * *', runBirthdayWishes, { timezone: 'Asia/Karachi' });

    // Daily collection report — Mon–Sat at 6:00 PM
    cron.schedule('0 18 * * 1-6', runDailyCollectionReport, { timezone: 'Asia/Karachi' });

    // Auto-absent — every 5 minutes; each school at its own time
    cron.schedule('*/5 * * * *', runAutoAbsent, { timezone: 'Asia/Karachi' });

    console.log('[Scheduler] Cron jobs initialized (PKT Asia/Karachi):');
    console.log('  • Fee Reminders    → daily 09:00');
    console.log('  • Absent Alerts    → Mon-Sat 08:00');
    console.log('  • Birthday Wishes  → daily 07:00');
    console.log('  • Collection Report→ Mon-Sat 18:00');
    console.log('  • Auto-absent      → every 5 min (schools that turned it on)');
  } else {
    setInterval(runAutoAbsent, 5 * 60 * 1000);
    // Fallback: run every hour, jobs do their own day-of-month checks
    setInterval(() => {
      const h = new Date().getHours();
      if (h === 9)  runFeeReminders();
      if (h === 8)  runAbsentAlerts();
      if (h === 7)  runBirthdayWishes();
      if (h === 18) runDailyCollectionReport();
    }, 60 * 60 * 1000);
    console.log('[Scheduler] Hourly interval fallback active');
  }
}

/* ─── Render Keep-Alive Ping ──────────────────────────────────────
   Pings own /health endpoint every 14 min to prevent Render free tier
   from spinning down (Render spins down after 15 min inactivity)
─────────────────────────────────────────────────────────────────── */
function startKeepAlivePing() {
  const appUrl = process.env.APP_URL || '';
  if (!appUrl || process.env.NODE_ENV !== 'production') return;

  const https = require('https');
  const http  = require('http');
  const url   = new URL('/health', appUrl);
  const lib   = url.protocol === 'https:' ? https : http;

  setInterval(() => {
    lib.get(url.toString(), (res) => {
      console.log(`[KeepAlive] Ping → ${url.hostname} → ${res.statusCode}`);
    }).on('error', () => {});
  }, 14 * 60 * 1000); // every 14 minutes

  console.log('[KeepAlive] Render keep-alive ping active (every 14 min)');
}

module.exports = {
  initScheduler,
  startKeepAlivePing,
  runFeeReminders,
  runAbsentAlerts,
  runBirthdayWishes,
  runDailyCollectionReport,
  resolveTemplate,
  dispatch,
  duesByStudent,
  rupees,
};
