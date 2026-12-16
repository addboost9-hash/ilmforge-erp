/**
 * The admin panel's pages: the sidebar (NAV) and everything the search box
 * and voice control can open (MODULE_INDEX). One list, so the sidebar, Ctrl+K
 * search and "say a page name" always agree.
 */
import {
  LayoutDashboard, Users, GraduationCap,
  DollarSign, UserCheck, DoorOpen,
  Bell, MessageSquare, Settings,
  Briefcase,
  BookOpen, CheckSquare,
  Wallet, Landmark,
  Bot,
  ShieldCheck, BarChart2, Database, ClipboardList,
  ShoppingCart,
  CalendarDays, Rocket, Truck, Link2, Upload,
  TrendingUp, BookMarked, Globe, QrCode, UserPlus, Receipt, Award,
  BookOpenCheck,
  History, Monitor, CreditCard,
} from 'lucide-react';
import { isDesktop as inDesktopApp } from '../utils/desktop';

export const NAV = [
  {
    group: 'OVERVIEW',
    items: [
      { to: '/dashboard',    icon: LayoutDashboard, label: 'Smart Dashboard',   shortcut: 'Ctrl+D' },
      { to: '/mentor-ai',    icon: Bot,             label: 'AI Copilot' },
      { to: '/reports-hub',  icon: BarChart2,        label: 'Insights Hub',     roles: ['super_admin','admin'] },
      { to: '/analytics/students', icon: TrendingUp, label: 'Analytics',        roles: ['super_admin','admin'] },
    ],
  },
  {
    group: 'LEARNING',
    items: [
      { to: '/academics',      icon: BookOpen,      label: 'Curriculum Planner' },
      { to: '/examination',    icon: ClipboardList, label: 'Exam Vault' },
      { to: '/timetable',      icon: CalendarDays,  label: 'Class Schedule' },
      { to: '/homework/diary', icon: BookMarked,    label: 'Homework Diary' },
      { to: '/online-classes', icon: Globe,         label: 'Virtual Classes',   roles: ['super_admin','admin','teacher'] },
    ],
  },
  {
    group: 'TRACKING',
    items: [
      { to: '/attendance-hub', icon: CheckSquare,   label: 'Attendance Tracker', shortcut: 'Ctrl+A' },
      { to: '/behaviour',      icon: ShieldCheck,   label: 'Behaviour Log' },
      { to: '/gate-passes',    icon: QrCode,        label: 'Gate Control',       roles: ['super_admin','admin','gatekeeper'] },
      { to: '/visitor-desk',   icon: DoorOpen,      label: 'Visitor Desk',       roles: ['super_admin','admin'] },
      { to: '/ptm',            icon: Users,         label: 'Parent Meetings',    roles: ['super_admin','admin'] },
    ],
  },
  {
    group: 'FINANCES',
    items: [
      { to: '/hub/fees',       icon: DollarSign,   label: 'Invoicing Hub',     shortcut: 'Ctrl+F',  roles: ['super_admin','admin','accountant'] },
      { to: '/accounts',       icon: Landmark,     label: 'Accounts Ledger',   roles: ['super_admin','admin','accountant'] },
      { to: '/payroll',        icon: Wallet,        label: 'Payroll Manager',   roles: ['super_admin','admin','accountant'] },
      { to: '/expenses',       icon: Receipt,      label: 'Expense Tracker',   roles: ['super_admin','admin','accountant'] },
    ],
  },
  {
    group: 'PEOPLE',
    items: [
      { to: '/students',        icon: GraduationCap, label: 'Student Registry',  shortcut: 'Ctrl+S' },
      { to: '/admissions/wizard',icon: UserPlus,    label: 'New Admission' },
      { to: '/staff',           icon: Briefcase,    label: 'Staff Directory' },
      { to: '/human-resource',  icon: UserCheck,    label: 'HR Central',        roles: ['super_admin','admin'] },
      { to: '/hub/parents',     icon: Users,        label: 'Parent Network' },
      { to: '/alumni',          icon: Award,        label: 'Alumni Portal',     roles: ['super_admin','admin'] },
    ],
  },
  {
    group: 'CONNECT',
    items: [
      { to: '/announcements',      icon: Bell,          label: 'Announcements' },
      { to: '/notifications/sms',  icon: MessageSquare, label: 'SMS Gateway',       roles: ['super_admin','admin','accountant'] },
      { to: '/chat',               icon: MessageSquare, label: 'Team Messenger' },
      { to: '/sops',               icon: ShieldCheck,   label: 'School Playbook',   roles: ['super_admin','admin'] },
    ],
  },
  {
    group: 'OPERATIONS',
    items: [
      { to: '/library',       icon: BookOpenCheck, label: 'Library System',    roles: ['super_admin','admin','accountant','teacher'] },
      { to: '/transport',     icon: Truck,         label: 'Fleet Manager',     roles: ['super_admin','admin'] },
      { to: '/stock/pos',     icon: ShoppingCart,  label: 'School Store',      roles: ['super_admin','admin','accountant'] },
      { to: '/tasks',         icon: ClipboardList, label: 'Task Board',        roles: ['super_admin','admin','teacher'] },
    ],
  },
  {
    group: 'ADMIN',
    items: [
      { to: '/settings',        icon: Settings,    label: 'School Settings' },
      { to: '/settings/payments', icon: CreditCard, label: 'Payment Settings', roles: ['super_admin','admin'] },
      { to: '/settings/portal-links', icon: Link2, label: 'Portal Links',  roles: ['super_admin','admin'] },
      { to: '/settings/ai',     icon: Bot,         label: 'AI Keys',           roles: ['super_admin','admin'] },
      { to: '/settings/import-export', icon: Upload, label: 'Import & Export', roles: ['super_admin','admin'] },
      { to: '/settings/past-records', icon: History, label: 'Past Records', roles: ['super_admin','admin'] },
      { to: '/launch-setup',    icon: Rocket,      label: 'Quick Setup',       roles: ['super_admin','admin'] },
      { to: '/settings/backup', icon: Database,    label: 'Backup & Restore',  roles: ['super_admin','admin'], webOnly: true },
      { to: '/settings/desktop', icon: Monitor,    label: 'This Computer',     roles: ['super_admin','admin'], desktopOnly: true },
      { to: '/manual',          icon: BookOpen,    label: 'User Manual' },
    ],
  },
];

export const canAccessItem = (item, role) => {
  // The desktop app has its own complete backups (This Computer); the online
  // JSON backup is for the web app.
  if (item.desktopOnly && !inDesktopApp) return false;
  if (item.webOnly && inDesktopApp) return false;
  if (!Array.isArray(item.roles) || item.roles.length === 0) return true;
  return item.roles.includes(role);
};

/* The sidebar link for a page: the most specific one that matches, so
   /settings/payments lights up Payment Settings and not School Settings too. */
const linkMatches = (to, path) => path === to || (to !== '/dashboard' && path.startsWith(`${to}/`));
const NAV_LINKS = NAV.flatMap((g) => g.items.map((i) => i.to));
export const activeLink = (path) => NAV_LINKS.filter((to) => linkMatches(to, path)).sort((a, b) => b.length - a.length)[0];

/* The sidebar group a page belongs to, for the breadcrumb. */
export const groupOf = (path) => {
  for (const group of NAV) {
    if (group.items.some((item) => linkMatches(item.to, path))) {
      return group.group.split(' ').map((w) => w[0] + w.slice(1).toLowerCase()).join(' ');
    }
  }
  return null;
};

/* Features and pages for the search box (Ctrl+K) and voice control. */
export const MODULE_INDEX = [
  // Students
  { label: 'All Students', desc: 'View student roster', path: '/hub/students', icon: '👨‍🎓', group: 'Students' },
  { label: 'Admit New Student', desc: 'Admission wizard', path: '/hub/students?tab=admit', icon: '📋', group: 'Students' },
  { label: 'Import & Export Records', desc: 'Students and staff from Excel; move a school', path: '/settings/import-export', icon: '📁', group: 'Students' },
  { label: 'Past Records', desc: 'Old fees, previous balances, salaries and expenses from Excel', path: '/settings/past-records', icon: '🗂️', group: 'Settings' },
  { label: 'Admissions CRM', desc: 'Lead pipeline', path: '/admissions/crm', icon: '🎯', group: 'Students' },
  { label: 'Student Promotion', desc: 'Promote to next class', path: '/students/promote', icon: '⬆️', group: 'Students' },
  { label: 'Roll Numbers', desc: 'Rearrange and renumber a class', path: '/students/roll-numbers', icon: '🔢', group: 'Students' },
  { label: 'Student Health Records', desc: 'Medical info', path: '/student-health', icon: '🏥', group: 'Students' },
  { label: 'Gate Passes', desc: 'Student exit management', path: '/gate-passes', icon: '🔲', group: 'Students' },
  // Fees
  { label: 'Collect Fee', desc: 'Receive fee payment', path: '/hub/fees?tab=collect', icon: '💰', group: 'Fees' },
  { label: 'Generate Monthly Fee', desc: 'Create invoices', path: '/hub/fees?tab=generate', icon: '📄', group: 'Fees' },
  { label: 'Fee Defaulters', desc: 'Unpaid fees list', path: '/fees/defaulters', icon: '⚠️', group: 'Fees' },
  { label: 'Fee Register', desc: 'Each student month by month: paid, pending, collected date', path: '/hub/fees?tab=register', icon: '📅', group: 'Fees' },
  { label: 'Bank Challans', desc: 'Print fee challans for the bank, record deposits, match the bank statement', path: '/hub/fees?tab=challans', icon: '🏦', group: 'Fees' },
  { label: 'Online Payments', desc: 'Approve wallet, Raast and bank transfer payments parents sent (transaction ID), JazzCash / Easypaisa online payments', path: '/hub/fees?tab=online-payment', icon: '📲', group: 'Fees' },
  { label: 'Fee Structure', desc: 'Set fee per class', path: '/fees/structure', icon: '🗂️', group: 'Fees' },
  { label: 'Fee Voucher Download', desc: 'Public fee slip', path: '/fee-voucher', icon: '🎫', group: 'Fees' },
  // 'Parent Wallet' (/fees/parent-wallet) and 'EMI Plans' (/fees/emi) are
  // not listed here: both pages are still "Coming Soon" placeholders, and
  // offering them in the command palette advertised features the system
  // cannot perform. Re-add these entries when the pages are built.
  // Attendance
  { label: 'Mark Attendance', desc: 'Daily class attendance', path: '/attendance', icon: '✅', group: 'Attendance' },
  { label: 'Attendance Kiosk', desc: 'Scan ID cards, QR codes and fingerprints', path: '/attendance/barcode', icon: '📷', group: 'Attendance' },
  { label: 'Fingerprint Machines', desc: 'Set up and test fingerprint machines and scanners', path: '/settings/biometric', icon: '🖐', group: 'Attendance' },
  { label: 'Attendance Report', desc: 'View reports', path: '/attendance/report', icon: '📊', group: 'Attendance' },
  { label: 'Annual Attendance Calendar', desc: 'P/A/H full year', path: '/reports/attendance-calendar', icon: '🗓️', group: 'Attendance' },
  { label: 'Attendance Register', desc: 'Class month by day: view, correct, print or save as PDF', path: '/attendance/register', icon: '📒', group: 'Attendance' },
  // Exams
  { label: 'Exams & Tests', desc: 'Create and manage exams', path: '/hub/exams', icon: '📝', group: 'Exams' },
  { label: 'Enter Marks', desc: 'Subject-wise marks', path: '/exams', icon: '✏️', group: 'Exams' },
  { label: 'Merit List', desc: 'Rank list', path: '/exams/merit-list', icon: '🏆', group: 'Exams' },
  { label: 'BISE Result Card', desc: 'Pakistani board format', path: '/exams/bise-result-card', icon: '🎓', group: 'Exams' },
  { label: 'Result Settings', desc: 'Grade config, signatures, card options', path: '/exams/result-config', icon: '⚙️', group: 'Exams' },
  { label: 'Exam Timetable', desc: 'Date sheet', path: '/exams/timetable', icon: '📅', group: 'Exams' },
  { label: 'Roll Number Slips', desc: 'Subjects, slip design, print every class', path: '/examination?tab=roll-slips', icon: '🎫', group: 'Exams' },
  { label: 'Exam Vault', desc: 'Exam, date sheet, slips, papers, marks, results', path: '/examination', icon: '🗄️', group: 'Exams' },
  // Staff
  { label: 'All Staff', desc: 'Teaching & non-teaching', path: '/staff', icon: '👨‍🏫', group: 'Staff' },
  { label: 'Add New Staff', desc: 'Register staff member', path: '/staff/new', icon: '➕', group: 'Staff' },
  { label: 'Generate Salary', desc: 'Monthly payroll', path: '/salary', icon: '💵', group: 'Staff' },
  { label: 'Staff Attendance', desc: 'Daily staff attendance', path: '/attendance/staff', icon: '✅', group: 'Staff' },
  // Reports
  { label: 'Reports Hub (110+)', desc: 'All reports', path: '/reports-hub', icon: '📊', group: 'Reports' },
  { label: 'Daily Balance Sheet', desc: 'Finance summary', path: '/accounting/balancesheet', icon: '📒', group: 'Reports' },
  { label: 'Student Info Reports', desc: 'Printable lists', path: '/students/info-reports', icon: '📋', group: 'Reports' },
  { label: 'Academic Calendar', desc: 'Events & holidays', path: '/academic-calendar', icon: '📅', group: 'Reports' },
  // Settings
  { label: 'School Profile', desc: 'Logo & basic info', path: '/settings', icon: '🏫', group: 'Settings' },
  { label: 'Payment Settings', desc: 'School bank account (IBAN) for fee challans and salaries, campus accounts, challan due day, late fee', path: '/settings/payments', icon: '🏦', group: 'Settings' },
  { label: 'Online & Wallet Payments setup', desc: 'JazzCash, Easypaisa wallet numbers, Raast ID, JazzCash / Easypaisa online checkout, 1Bill / Kuickpay consumer number, payment gateway', path: '/settings/payments?tab=online', icon: '💳', group: 'Settings' },
  { label: 'Classes & Sections', desc: 'Grade management', path: '/settings/classes', icon: '🏛️', group: 'Settings' },
  { label: 'Portal Links', desc: 'Sign-in link for each role', path: '/settings/portal-links', icon: '🔗', group: 'Settings' },
  { label: 'AI Keys', desc: 'Gemini, Groq, OpenRouter, Qwen, ChatGPT, Grok…: keys for reading papers and forms, AI questions', path: '/settings/ai', icon: '🤖', group: 'Settings' },
  { label: 'SMS Templates', desc: '15+ auto templates', path: '/settings/sms-templates', icon: '📱', group: 'Settings' },
  { label: 'Admin Accounts', desc: 'Manage admins', path: '/settings/admins', icon: '👤', group: 'Settings' },
  { label: 'Backup & Restore', desc: 'Database export', path: '/settings/backup', icon: '💾', group: 'Settings' },
  // Notifications
  { label: 'Send SMS', desc: 'Bulk SMS to parents', path: '/notifications/sms', icon: '💬', group: 'Communication' },
  { label: 'WhatsApp Notifications', desc: 'Bulk WhatsApp', path: '/notifications/whatsapp', icon: '📲', group: 'Communication' },
  { label: 'Push Notifications', desc: 'FCM push alerts', path: '/push', icon: '🔔', group: 'Communication' },
  { label: 'Announcements', desc: 'School-wide notices', path: '/announcements', icon: '📢', group: 'Communication' },
  // Portals
  { label: 'Parent Portal Setup', desc: 'Send credentials', path: '/portal-management', icon: '👪', group: 'Portals' },
  { label: 'Homework Diary', desc: 'Daily homework', path: '/homework/diary', icon: '📚', group: 'Academics' },
  { label: 'Timetable', desc: 'Class schedule', path: '/timetable', icon: '🕐', group: 'Academics' },
  { label: 'Library', desc: 'Book management', path: '/library', icon: '📖', group: 'Academics' },
  { label: 'Transport', desc: 'Bus routes', path: '/transport', icon: '🚌', group: 'Operations' },
  { label: 'Smart Workflow Hub', desc: 'Admission to leaving cycle', path: '/workflow', icon: '🔄', group: 'Navigation' },
  // Certificates & ID Cards
  { label: 'Certificates', desc: 'Leaving, character, merit certificates', path: '/certificates', icon: '🎓', group: 'Certificates' },
  { label: 'Leaving Certificate', desc: 'Print leaving certificate', path: '/certificates', icon: '📜', group: 'Certificates' },
  { label: 'Character Certificate', desc: 'Print character certificate', path: '/certificates', icon: '📜', group: 'Certificates' },
  { label: 'Merit Certificate', desc: 'Print merit certificate', path: '/certificates', icon: '🏅', group: 'Certificates' },
  { label: 'Certificate Registry', desc: 'All issued certificates log', path: '/certificates/registry', icon: '📋', group: 'Certificates' },
  { label: 'Student ID Cards', desc: 'Print student ID cards', path: '/students/id-cards', icon: '🪪', group: 'Certificates' },
  { label: 'Staff ID Cards', desc: 'Print staff ID cards', path: '/staff/id-cards', icon: '🪪', group: 'Certificates' },
  { label: 'Admission Form Print', desc: 'Print admission form', path: '/admissions/form-print', icon: '📄', group: 'Certificates' },
  // Academics
  { label: 'Online Classes', desc: 'Virtual classroom links', path: '/online-classes', icon: '🖥️', group: 'Academics' },
  { label: 'Study Materials', desc: 'Upload PDFs, videos, links', path: '/study-materials', icon: '📂', group: 'Academics' },
  { label: 'Quizzes', desc: 'Quick assessments', path: '/quiz', icon: '📝', group: 'Academics' },
  { label: 'PTM Scheduler', desc: 'Parent-teacher meetings', path: '/ptm', icon: '👨‍👩‍👧', group: 'Academics' },
  // Operations
  { label: 'Behaviour Tracking', desc: 'Student discipline records', path: '/behaviour', icon: '⚡', group: 'Operations' },
  { label: 'Task Management', desc: 'Staff task assignments', path: '/tasks', icon: '✅', group: 'Operations' },
  { label: 'Events Calendar', desc: 'School events', path: '/events', icon: '🎉', group: 'Operations' },
  { label: 'Alumni Management', desc: 'Passout students', path: '/alumni', icon: '🎓', group: 'Operations' },
  { label: 'Complaints', desc: 'Parent complaints', path: '/complaints', icon: '📢', group: 'Operations' },
  { label: 'Point of Sale', desc: 'Canteen / school shop', path: '/stock/pos', icon: '🛒', group: 'Operations' },
  // Payroll
  { label: 'Staff Salary', desc: 'Generate monthly salaries', path: '/salary', icon: '💵', group: 'Payroll' },
  { label: 'Loan Management', desc: 'Staff loans & advances', path: '/salary/loans', icon: '🏦', group: 'Payroll' },
  { label: 'Expense Management', desc: 'Track school expenses', path: '/expenses', icon: '💸', group: 'Payroll' },
  { label: 'Accounting', desc: 'Income & expense tracking', path: '/accounting', icon: '📒', group: 'Payroll' },
];
