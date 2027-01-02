/**
 * IlmForge — Complete User Manual v3.4
 * Updated: Smart Workflow Hub, BISE Result Cards, Homework Diary, POS,
 * Parent Wallet, Admin Permissions, Website Management, WhatsApp Types,
 * Annual Attendance Calendar, Online Payments.
 *
 * Structure:
 *   - Step({ n, text })            numbered step
 *   - Chapter({ chapter, ... })    collapsible accordion
 *   - UserManualPage()             default export (search, tabs, print)
 *   - SECTIONS (11 sections)
 *   - DEMO_SCRIPT (12 steps)
 *   - ROLE_QUICK_START (6 roles)
 *   - OPERATIONAL_CHECKLIST (8 items)
 */
import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import api from '../../api/client';
import {
  BookOpen, CheckCircle, AlertTriangle, Info, Printer,
  Search, ChevronDown, ChevronRight, Users, DollarSign,
  Award, Settings, Phone, Star, Zap, PlayCircle, ClipboardCheck, Download,
} from 'lucide-react';
import { OVERVIEW as PAY_OVERVIEW, GUIDES as PAY_GUIDES, DESKTOP_NOTE as PAY_DESKTOP_NOTE } from '../settings/payments/guides';
import { PkFlag } from '../../components/brand/Brand';

/* ═══════════════════════════════════════════════════════════
   DEMO SCRIPT — 12-step client presentation (~26 minutes)
═══════════════════════════════════════════════════════════ */
const DEMO_SCRIPT = [
  { step: 1,  action: 'Login',            detail: "Open the school's sign-in page → sign in with the school admin account", time: '1 min' },
  { step: 2,  action: 'Dashboard Tour',   detail: 'Show Smart Workflow Hub banner → KPI cards → Recent Activity feed', time: '2 min' },
  { step: 3,  action: 'Workflow Hub',     detail: 'Click 🔄 Smart Workflow Hub → walk the New Admission cycle step by step', time: '3 min' },
  { step: 4,  action: 'Admit Student',    detail: 'Admissions → Wizard → Fill form → capture live camera photo → show auto roll number', time: '3 min' },
  { step: 5,  action: 'Fee Voucher',      detail: 'Fees → Generate → Print 3-copy voucher (Bank / School / Parent) with HBL details', time: '2 min' },
  { step: 6,  action: 'Attendance',       detail: 'Attendance → Mark class attendance → show auto-SMS to parents toggle (03XX numbers)', time: '2 min' },
  { step: 7,  action: 'Exam & Result',    detail: 'Exams Hub → Create exam → Enter marks → View BISE result card + Merit List', time: '3 min' },
  { step: 8,  action: 'ID Cards',         detail: 'Students → ID Cards → choose one of 11 designs (student, teacher and staff cards) → Print with school logo, photo, barcode & QR code', time: '1 min' },
  { step: 9,  action: 'Parent Portal',    detail: 'Portal Management → Email/SMS credentials → open the parent view (fees + attendance)', time: '2 min' },
  { step: 10, action: 'Reports',          detail: 'Reports → Daily balance sheet → Fee defaulters → Export Excel', time: '2 min' },
  { step: 11, action: 'New Features',     detail: 'Show Parent Wallet top-up, POS quick-sale, and Homework Diary entry', time: '3 min' },
  { step: 12, action: 'Q&A + Close',      detail: 'Show Settings → School profile + DB backup → hand over pricing & onboarding plan', time: '2 min' },
];

/* ═══════════════════════════════════════════════════════════
   MANUAL SECTIONS (11)
═══════════════════════════════════════════════════════════ */
const SECTIONS = [
  /* ──────────────────────────────────────────
     0. SMART WORKFLOW HUB
  ────────────────────────────────────────── */
  {
    id: 'workflow',
    icon: '🔄',
    color: '#1B2F6E',
    title: 'Smart Workflow Hub',
    desc: 'From admission to leaving — the entire cycle in one place',
    chapters: [
      {
        title: 'What is the Workflow Hub?',
        steps: [
          { n:1, text:'Click the "🔄 Smart Workflow Hub" banner on the Dashboard, or use the "Smart Workflow Hub" link in the sidebar' },
          { n:2, text:'5 complete workflows: New Admission, Daily Routine, Exam Cycle, Class Promotion, Student Leaving' },
          { n:3, text:'Each workflow has step-by-step cards — every step includes a direct action button' },
          { n:4, text:'Click "Mark Done ✓" — the progress bar updates and the next step is highlighted' },
          { n:5, text:'No need to jump between separate hubs — everything is available in one place' },
        ],
        tip: 'When demoing to clients, show the Workflow Hub first — clients immediately understand how the system flows.',
      },
      {
        title: 'New Admission Flow (Admission)',
        steps: [
          { n:1, text:'Inquiry → Create a lead in the CRM (Admissions → CRM)' },
          { n:2, text:'Admit → Fill in the complete details through the wizard (Admissions → Admit Student)' },
          { n:3, text:'Fee Structure → Assign the fee for the class (Fees → Structure)' },
          { n:4, text:'Voucher → Generate and print the first fee voucher (Fees → Generate)' },
          { n:5, text:'ID Card → Print the student\'s ID card and gate pass' },
          { n:6, text:'Portal → Send parent and student portal credentials by email/SMS' },
          { n:7, text:'Welcome SMS → A welcome message is sent automatically to the parent\'s 03XX number' },
        ],
        note: 'The roll number and registration number are generated automatically as soon as the wizard is completed.',
      },
      {
        title: 'Daily Routine Flow',
        steps: [
          { n:1, text:'Attendance → Mark attendance class-wise; absent students\' parents receive an automatic SMS' },
          { n:2, text:'Homework Diary → Enter today\'s homework — it appears live on the parent portal' },
          { n:3, text:'Fee Collection → Receive fees at the counter/POS and print the receipt' },
          { n:4, text:'Notifications → Send out any announcements or alerts' },
          { n:5, text:'Day Close → Review the daily balance sheet and close out the day' },
        ],
        tip: 'The Daily Routine card brings both the teacher\'s and the accountant\'s everyday tasks onto a single screen.',
      },
      {
        title: 'Exam, Promotion & Leaving Flows',
        steps: [
          { n:1, text:'Exam Cycle → Create exam → Timetable → Enter marks → BISE result card → Merit list → Gazette' },
          { n:2, text:'Class Promotion → At the end of the session, promote the entire class to the next class' },
          { n:3, text:'During promotion, roll numbers are reassigned and the new fee structure is attached' },
          { n:4, text:'Student Leaving → Leaving certificate, dues clearance, portal deactivation' },
          { n:5, text:'On leaving, outstanding fees are checked for clearance — the system warns about any pending dues' },
        ],
        warning: 'Once Class Promotion has been run, it is difficult to undo — always take a database backup first (Settings → Backup).',
      },
    ],
  },

  /* ──────────────────────────────────────────
     1. GETTING STARTED
  ────────────────────────────────────────── */
  {
    id: 'getting-started',
    icon: '🚀',
    color: '#0F766E',
    title: 'Getting Started',
    desc: 'Registration, onboarding, and login — your first day',
    chapters: [
      {
        title: 'School Registration',
        steps: [
          { n:1, text:'Go to ilmforge-erp.vercel.app → click "Register School"' },
          { n:2, text:'Enter the school name, city, address, and the administrator\'s name' },
          { n:3, text:'Provide the admin\'s email and phone number (03XXXXXXXXX) — this account becomes the super-admin' },
          { n:4, text:'Choose a strong password (8+ characters, with at least one number and one capital letter)' },
          { n:5, text:'Click "Create School" — your own dedicated school workspace is created' },
        ],
        note: 'Each school\'s data is kept separate (multi-tenant) — data from different schools is never mixed together.',
      },
      {
        title: 'Onboarding Wizard (Initial Setup)',
        steps: [
          { n:1, text:'The onboarding wizard opens automatically on your first login' },
          { n:2, text:'School profile: logo upload, address, phone, current session (2025-2026)' },
          { n:3, text:'Create classes: from Play Group through Matric, along with sections (A/B/C)' },
          { n:4, text:'Fee structure: set each class\'s monthly fee (e.g. Rs. 3,500) and admission fee (Rs. 5,000)' },
          { n:5, text:'Add staff: at least one accountant and one teacher' },
          { n:6, text:'Click "Finish Setup" and your dashboard is ready' },
        ],
        tip: 'You can also skip onboarding — everything can be configured later from Settings.',
      },
      {
        title: 'Login & Roles',
        steps: [
          { n:1, text:'Enter your email and password on the login page' },
          { n:2, text:'Depending on your role, a different portal opens (Admin, Accountant, Teacher, Parent, Student, Gatekeeper)' },
          { n:3, text:'"Forgot Password" → a reset link is sent to your registered email' },
          { n:4, text:'Admins can reset other users\' passwords from Settings → Users' },
        ],
        warning: 'Be sure to change the default admin password after your first login.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     2. STUDENTS
  ────────────────────────────────────────── */
  {
    id: 'students',
    icon: '👨‍🎓',
    color: '#0891B2',
    title: 'Student Management',
    desc: 'Students — classes, admission wizard, gate pass, CRM, promotion',
    chapters: [
      {
        title: 'Classes & Sections Setup',
        steps: [
          { n:1, text:'Academics → Classes (or /academics/classes)' },
          { n:2, text:'"Add Class" → enter the class name (Nursery, One, Two ... Matric)' },
          { n:3, text:'Add sections: A, B, C — assign a class teacher to each section' },
          { n:4, text:'Link a fee structure to each class' },
          { n:5, text:'Assign subjects — the result card will be based on these' },
        ],
        note: 'Set up classes before starting admissions, since the admission wizard requires a class and section.',
      },
      {
        title: 'Admission Wizard (Live Camera)',
        steps: [
          { n:1, text:'Admissions → Admit Student → step-by-step wizard' },
          { n:2, text:'Student details: name, B-Form/CNIC, date of birth, gender, class + section' },
          { n:3, text:'Parent/Guardian details: name, CNIC, phone (03XXXXXXXXX), occupation' },
          { n:4, text:'Photo: capture a live photo via webcam using "Use Camera", or upload a file' },
          { n:5, text:'Documents: attach scans of the B-Form and previous school certificate' },
          { n:6, text:'Review → Submit → the roll number and registration number are generated automatically' },
          { n:7, text:'The ID card and first fee voucher can be printed immediately' },
        ],
        tip: 'As soon as a photo is captured via the live camera, the same photo is used on the ID card and portal profile.',
      },
      {
        title: 'Gate Passes (QR)',
        steps: [
          { n:1, text:'Gate Passes (/gate-passes, or the Parents hub) → find the student by name or roll number' },
          { n:2, text:'Who is collecting: choose the father or mother from the record (phone and CNIC filled in), someone who collected before, or "Someone else" with name, relation, phone and CNIC' },
          { n:3, text:'Someone not on the record: call the parent, then tick "The parent agreed by phone"' },
          { n:4, text:'Pick a reason, Issue, then Print pass: QR code and "Release to" the person' },
          { n:5, text:'At the gate (this page or the Gatekeeper portal) scan the code: "Release only to" the person, with relation, phone and CNIC to check' },
        ],
        note: 'A pass works once, on its own day. A used, cancelled or other day\'s pass is refused. History shows who issued, released and cancelled each pass.',
      },
      {
        title: 'Visitor Desk (reception and kiosk)',
        steps: [
          { n:1, text:'Sidebar → Visitor Desk (reception: Gatekeeper portal → Visitor → Open the Visitor Desk)' },
          { n:2, text:'Type the CNIC: someone who came before is found. A first visit: name, mobile, address; photos are optional' },
          { n:3, text:'Choose why they came. A complaint goes to Complaints, an admission to Admission CRM, taking a child early makes a gate pass' },
          { n:4, text:'The child: the father\'s CNIC finds the children (whoever comes), or search by name. Missing father\'s details wait for the admin under Approvals' },
          { n:5, text:'Write what they said (live feed) and office notes (office only), Check in, Print the slip. At the gate the slip\'s QR code or number checks them out' },
          { n:6, text:'Admin: Live feed (also on the dashboard), Approvals, Kiosk tablets (a tablet where visitors fill the form in Urdu or English)' },
        ],
        tip: 'No internet? Write in later → Print the paper register; enter the lines when the system is back.',
      },
      {
        title: 'Student CRM & Promotion',
        steps: [
          { n:1, text:'Admissions → CRM: inquiry leads (New → Contacted → Visited → Admitted/Lost)' },
          { n:2, text:'Add follow-up notes and reminders — conversion rate is tracked automatically' },
          { n:3, text:'Clicking "Convert to Admitted" opens the admission wizard directly' },
          { n:4, text:'Promotion: Academics → Promote Class → at the end of the session, move the entire class to the next one' },
          { n:5, text:'Failing/repeating students can be excluded from promotion' },
        ],
        warning: 'Finalize all exam results and fee dues before running promotion.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     3. FEES
  ────────────────────────────────────────── */
  {
    id: 'fees',
    icon: '💰',
    color: '#D97706',
    title: 'Fee Management',
    desc: 'Structure, generate, collect, fee calendar and register, voucher, EMI, wallet, defaulters',
    chapters: [
      {
        title: 'Fee Structure',
        steps: [
          { n:1, text:'Fees → Structure (or /fees/structure)' },
          { n:2, text:'Select a class → add fee heads: Tuition (Rs. 3,500), Admission (Rs. 5,000), Exam (Rs. 800), Transport (Rs. 2,000)' },
          { n:3, text:'Set the frequency: monthly, quarterly, or annual' },
          { n:4, text:'Apply a sibling discount or scholarship percentage' },
          { n:5, text:'Save — this structure applies to every student in the class' },
        ],
        note: 'Once created, fee heads can be reused across all classes.',
      },
      {
        title: 'Generate & Collect',
        steps: [
          { n:1, text:'Fees → Generate → select the month and year → generate vouchers for a class. A month already billed (including one brought in from Past Records) is skipped, so nobody is billed twice' },
          { n:2, text:'Fees → Collect → search for the student (name/roll number) → the outstanding amount is displayed' },
          { n:3, text:'Payment mode: Cash / Bank / Card / Wallet / Online' },
          { n:4, text:'Partial payments are allowed — the remaining balance carries forward' },
          { n:5, text:'Print the receipt. The parent gets a message confirming "Rs. X received" unless you choose "Do not notify"' },
          { n:6, text:'Money received on an earlier day? Set "Payment date" to that day: it is filed on that date in every report. The message switches to "Do not notify"; change it back if the parent should be told' },
        ],
        tip: 'A late fee can be added automatically (e.g. Rs. 100/day) if the due date is missed — enable it from Settings → Fees.',
      },
      {
        title: '3-Copy Voucher',
        steps: [
          { n:1, text:'Fees → Generate → select a student or class → "Print Voucher"' },
          { n:2, text:'The voucher prints in 3 copies: Bank Copy, School Copy, Parent Copy' },
          { n:3, text:'Bank details are printed on the voucher (HBL / UBL account number + branch)' },
          { n:4, text:'The barcode/challan number makes reconciliation at the bank counter easy' },
          { n:5, text:'The due date, late fee warning, and QR code also appear on the voucher' },
        ],
        note: 'The school\'s logo and theme color are applied to the voucher automatically (Settings → School Profile).',
      },
      {
        title: 'EMI, Parent Wallet & Online Payment',
        steps: [
          { n:1, text:'EMI: split large fees (admission + annual) into 3-6 installments — Fees → EMI Plan' },
          { n:2, text:'Parent Wallet: parents can deposit an advance amount, and fees are auto-deducted from it' },
          { n:3, text:'Top up the wallet online through the parent portal, or with cash at the counter' },
          { n:4, text:'Online Payment: parents can pay fees via card or bank transfer through the parent portal (payment gateway)' },
          { n:5, text:'Every online transaction generates a receipt and an SMS confirmation' },
        ],
        tip: 'The Parent Wallet lets fees for multiple children be managed from a single balance — parents really appreciate this feature.',
      },
      {
        title: 'Fee Calendar & Fee Register',
        steps: [
          { n:1, text:'Collect Fee → choose a student: the Fee calendar shows every month of the session — Paid (with the day collected and receipt), Part paid, Unpaid, Due, Not billed' },
          { n:2, text:'The line above says how many months are pending, which ones, and any earlier dues. "Collect" on a month opens its payment' },
          { n:3, text:'"Fee card" prints the student\'s whole year on one page (Save as PDF to keep it)' },
          { n:4, text:'Invoicing Hub → Fee Register (accountant portal: Fee Register tab): a row per student, a column per month. ✓ 05/09 = paid on that day, P = part paid, red = unpaid' },
          { n:5, text:'Show → "3 or more months pending" picks out students who are behind. Click a month for its payments; click a name to collect' },
          { n:6, text:'Print / Save as PDF: A4 landscape, each class from a new page, with signature lines. Excel downloads the same register' },
        ],
        tip: 'The register opens on the session today falls in (or this calendar year). Pick another session or year at the top.',
      },
      {
        title: 'Collect Several Months at Once',
        steps: [
          { n:1, text:'Collect Fee → choose a student → "Collect fee — choose the months": only the unpaid months, oldest first, all ticked' },
          { n:2, text:'Untick the months not being paid now, and type the amount received' },
          { n:3, text:'Each month shows what happens before saving: the oldest ticked month is paid first, the last one reached may be part paid, the rest stay as balance' },
          { n:4, text:'Collect → one receipt with every month, what was paid now and what is still owed. Print receipt' },
          { n:5, text:'"Print bank challan" (or "Print fee slip" with no bank account) prints just the ticked months' },
        ],
        tip: 'Click Collect on a month of the fee calendar to tick just that month.',
      },
      {
        title: 'Bank Challans',
        steps: [
          { n:1, text:"Once: Settings → Payment Settings → the school's bank account, a campus's own account, the due day, the late fee and a note" },
          { n:2, text:'Invoicing Hub → Bank Challans → Print challans: choose the class and due date → Make and print. One page per student, Bank / School / Parent copies, unpaid months only' },
          { n:3, text:"The parent deposits it at the bank: the money goes straight into the school's account" },
          { n:4, text:'Record deposits: type or scan the challan number → check the amount → Record deposit. The months are marked paid, oldest first' },
          { n:5, text:'Bank statement: open the statement (Excel or CSV) from internet banking → Check → Record the matches at once' },
          { n:6, text:'All challans: not paid yet, paid, part paid; print again or cancel one' },
        ],
        tip: 'Paying online, the parent writes the 12-digit challan number as the reference, so the statement finds it.',
      },
      {
        title: 'Defaulters',
        steps: [
          { n:1, text:'Fees → Defaulters (or /fees/defaulters)' },
          { n:2, text:'A list of overdue students: name, class, outstanding amount, days overdue' },
          { n:3, text:'Filter: class-wise, amount-wise, month-wise' },
          { n:4, text:'"Send Reminder" → one message per student to the parent, with the total due in rupees and the months it covers' },
          { n:5, text:'Export to Excel/PDF for the principal\'s review' },
        ],
        warning: 'Review the list before sending bulk reminders — make sure parents who have already paid don\'t get a message by mistake.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     4. EXAMS
  ────────────────────────────────────────── */
  {
    id: 'exams',
    icon: '📝',
    color: '#7C3AED',
    title: 'Exam Management',
    desc: 'Exam Vault step by step: exam, date sheet, syllabus, roll number slips, question papers, marks, results',
    chapters: [
      {
        title: 'Before the first exam',
        steps: [
          { n:1, text:'School Settings → Exam Settings: pass mark, grades, divisions, number of terms' },
          { n:2, text:'Settings → Subjects: each subject with its "Max marks in exams" (Urdu 75, Drawing 50…)' },
        ],
      },
      {
        title: 'Steps 1–3: Exam, date sheet, syllabus',
        steps: [
          { n:1, text:'Exam Vault → 1. Exam Setup → Add Exam: pick every class it is for, name, dates' },
          { n:2, text:'The exam row shows its progress (date sheets planned, marks entered, published) and its steps: Date sheet, Roll no. slips, Papers, Marks, Results' },
          { n:3, text:'2. Date Sheet: only the exam\'s classes. Edit → "Add every subject", "Quick fill dates" (one paper a day, Sundays skipped), room; save for all sections or one. Print one class or all' },
          { n:4, text:'3. Syllabus, for each exam: open a class, write each subject\'s chapters and what to prepare (pages, exercises); the paper\'s date is shown; Paste a list or Copy from another exam or class; print one class or all, with the stamp' },
        ],
      },
      {
        title: 'Step 4: Roll number slips',
        steps: [
          { n:1, text:'Exam Vault → 4. Roll No. Slips (or Roll no. slips on the exam\'s row). Choose the term and the exam' },
          { n:2, text:'Subjects and date sheet: class by class, the papers printed on the slip (the same as the date sheet). "Same papers for every class" copies one class to all' },
          { n:3, text:'Design the slip: title, colour, two slips or one on an A4 page, the student\'s roll number or exam roll numbers (prefix and first number), what is shown (photo, father\'s name, day, time, room, marks, invigilator column, instructions)' },
          { n:4, text:'Signatures at the bottom: the student\'s, the principal\'s (name, title and a picture of the signature; the paper\'s white is removed) and, if wanted, the class teacher\'s. The preview is exactly what prints' },
          { n:5, text:'Print and download: "Download all classes (PDF)" prints every class, each from a new page; or one class, one section, or one student (search by name or roll number). Choose Save as PDF as the printer to download' },
          { n:6, text:'The Check column shows a class with no date sheet, students without a roll number and students without a photo' },
        ],
      },
      {
        title: 'Step 5: Question papers with real questions',
        steps: [
          { n:1, text:'Choose term and exam: every class and its subjects — grey no paper, yellow draft, green ready. Click a subject' },
          { n:2, text:'Four steps at the top of the paper: 1 Paper (exam, class, subject: filled in from the subject clicked) → 2 Pattern → 3 Questions → 4 Check & print' },
          { n:3, text:'Pattern: "From photos of the paper" (the teacher wrote it on paper: photos of its pages are read and arranged in the board pattern, ticked options fill the answer key, hard-to-read questions marked). Read with AI (handwriting too, needs an AI key) or Read the text (OCR): free, no key, for typed or printed papers in English or Urdu; correct the text read, then make the paper. Or a pattern (board style, junior classes, short and long, MCQs only) → Lay out the paper' },
          { n:4, text:'Questions: type (Enter moves through an MCQ\'s options), Paste from Word/WhatsApp, From earlier papers, or Suggest with AI: they fill the empty questions first. "Next to write" jumps to the next empty one' },
          { n:5, text:'Check & print: a checklist (all written, every MCQ answered, total = subject marks) with Fix it; the paper as printed; Print paper, Answer key, MCQ answer sheets; Save · ready' },
        ],
      },
      {
        title: 'AI keys (Settings → AI keys)',
        steps: [
          { n:1, text:'Settings → AI keys (or the "AI keys" button on Question Papers): Add an AI service — Google Gemini, Groq, OpenRouter (free), Qwen (free quota), ChatGPT, Grok, Claude (paid), DeepSeek (text only), or Other (any OpenAI-style service)' },
          { n:2, text:'Get a key opens the service\'s key page; paste the key, leave the model empty for the usual one, Test, Save' },
          { n:3, text:'They are tried from the top: when one\'s free limit is used up or its key stops working, the next answers. The list shows what each last did' },
          { n:4, text:'A key stopped working? Paste the new one in its Key box and Save (an empty box keeps the saved key)' },
        ],
        note: 'Keys are locked on the server and never shown again, only their last four characters. Photos need a service that reads images; a PDF, Gemini or Claude.',
      },
      {
        title: 'MCQ answer sheets (OMR): print, scan with the phone, marks',
        steps: [
          { n:1, text:'"MCQ sheets" in the papers list (or step 4 of the paper): board-pattern sheets with a circle for every option, up to 100 questions on one A4 page' },
          { n:2, text:'Print: a sheet for each student (name, roll number and a code printed: easiest), blank sheets (students fill their roll number circles), or the answer key' },
          { n:3, text:'After the exam: Take a picture with the phone, or choose many scans at once. Clear sheets are marked and saved by themselves; "Look at it" for a faint mark or two circles' },
          { n:4, text:'Look and save: the picture with the circles marked (green right, red wrong, orange to look at); click a letter to correct it' },
          { n:5, text:'Results: right, wrong, blank and marks; type the written part\'s marks if any; Send to marks entry; how each question went; Print the list' },
        ],
        note: 'All four black corner squares must be in the picture. Two circles on a question count wrong. A corrected answer key marks every sheet again.',
      },
      {
        title: 'Step 6: Marks entry',
        steps: [
          { n:1, text:'Each class shows how many marks are in → Enter marks' },
          { n:2, text:'Each subject column says what it is out of. A = absent. Enter moves to the next student' },
          { n:3, text:'Red = fix (over the maximum, half marks); orange = not saved yet' },
          { n:4, text:'Total, % and grade update as you type; Save saves only the changes; empty a box to take a mark out' },
        ],
      },
      {
        title: 'Step 7: Results and publishing',
        steps: [
          { n:1, text:'Choose exam, class, section: passed, failed, average, top positions' },
          { n:2, text:'Result sheet and result cards: positions within the class; the result card is a framed A4 page with letterhead, photo, subjects with percentage bars, position of how many, a PASSED / FAILED seal, remarks, grading scale, signatures and stamp' },
          { n:3, text:'Annual result card (/exams/annual-report): every exam of the session, subject by subject, the year\'s total, grade, position and attendance; print all or one' },
          { n:4, text:'Gazette, merit list and failed list open for the class chosen' },
          { n:5, text:'Publish result → parents and students see it in their portal (they print a provisional copy of the card); Hide again takes it back' },
        ],
        note: 'Result card settings only change how cards look; they do not publish anything or send SMS.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     5. STAFF
  ────────────────────────────────────────── */
  {
    id: 'staff',
    icon: '👨‍🏫',
    color: '#BE185D',
    title: 'Staff & Teacher Management',
    desc: 'Add staff, salary, attendance, appraisals',
    chapters: [
      {
        title: 'Add Staff',
        steps: [
          { n:1, text:'Staff → Add Staff (or /staff/add)' },
          { n:2, text:'Details: name, CNIC, phone (03XXXXXXXXX), designation, joining date' },
          { n:3, text:'Assign a role: Teacher / Accountant / Admin / Gatekeeper / Support' },
          { n:4, text:'If the staff member is a teacher, assign classes and subjects' },
          { n:5, text:'Portal login credentials are auto-generated and sent by email/SMS' },
        ],
      },
      {
        title: 'Salary Management',
        steps: [
          { n:1, text:'Staff → Salary → select the month' },
          { n:2, text:'Basic + allowances (house, transport) minus deductions (loan, absence)' },
          { n:3, text:'e.g. Basic Rs. 45,000 + Allowance Rs. 8,000 − Deduction Rs. 2,000 = Rs. 51,000' },
          { n:4, text:'Generate and print the payslip; it is also available on the staff portal' },
          { n:5, text:'Bank transfer sheet export (HBL/UBL bulk salary)' },
          { n:6, text:'Payroll → set "Paid on" to the day the salary was really paid, then Pay (one person) or Pay all. The salary is also recorded under Expenses › Salaries on that day' },
          { n:7, text:'Pay through bank: give staff their account (Staff → Edit → Salary bank account), then Payroll → Pay through bank → print the letter for the bank or download the sheet, and Mark as paid once the bank has paid' },
          { n:7, text:'An unpaid month can be edited (allowances, bonus, deductions); a paid month cannot. Staff who joined after the month are left out of it' },
        ],
        tip: 'Absence deductions can be calculated automatically from the attendance module.',
      },
      {
        title: 'Staff Attendance & Appraisals',
        steps: [
          { n:1, text:'Staff → Attendance → mark daily present/absent/leave' },
          { n:2, text:'Staff are marked on Attendance → Staff Attendance, or by a fingerprint machine (check-in and check-out); Fingerprint Machines → Staff timesheet shows the month against each shift' },
          { n:3, text:'Leave applications are submitted through the staff portal — admins approve/reject them' },
          { n:4, text:'Appraisals: Staff → Appraisals → performance rating + remarks' },
          { n:5, text:'The annual appraisal report supports increment decisions' },
        ],
      },
    ],
  },

  /* ──────────────────────────────────────────
     6. PORTALS
  ────────────────────────────────────────── */
  {
    id: 'portals',
    icon: '🔐',
    color: '#4338CA',
    title: 'Portal Access — Parents, Teachers, Students',
    desc: 'Teacher, Parent, Student, Accountant, Gatekeeper portals',
    chapters: [
      {
        title: 'Portal Credentials',
        steps: [
          { n:1, text:'Settings → Portal Management' },
          { n:2, text:'Generate bulk credentials: for students/parents, class-wise' },
          { n:3, text:'Use "Email Credentials" or "SMS Credentials" to send logins to 03XX numbers' },
          { n:4, text:'The parent\'s username is usually the child\'s registration number' },
          { n:5, text:'The admin can reset a password at any time; that person then sets their own at the next sign-in, and their other devices are signed out' },
          { n:6, text:'Students and parents get a random first password on the admission slip and choose their own at the first sign-in' },
        ],
        isTable: true,
        content: [
          { role:'Admin',      username:'Registered email',        password:'Self-set',  example:'admin@school.edu.pk' },
          { role:'Teacher',    username:'Staff ID / email',         password:'Auto → change', example:'TCH-014' },
          { role:'Accountant', username:'Staff ID / email',         password:'Auto → change', example:'ACC-002' },
          { role:'Parent',     username:'Student reg. number',       password:'Auto → change', example:'REG-2026-108' },
          { role:'Student',    username:'Roll / reg. number',        password:'Auto → change', example:'STD-2026-108' },
          { role:'Gatekeeper', username:'Staff ID',                  password:'Auto → change', example:'GATE-01' },
        ],
      },
      {
        title: 'What Each Portal Shows',
        steps: [
          { n:1, text:'Teacher: attendance mark, marks entry, homework diary, class materials' },
          { n:2, text:'Parent: the child\'s fees + dues, attendance, results, homework, notices, wallet' },
          { n:3, text:'Student: homework, results, timetable, announcements, attendance' },
          { n:4, text:'Accountant: fee collection, defaulters, financial reports, POS' },
          { n:5, text:'Gatekeeper: barcode attendance + QR gate pass verify only (limited access)' },
        ],
        note: 'The Gatekeeper portal is minimal — only entry logs and pass verification, with no access to financial or student data.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     7. COMMUNICATION
  ────────────────────────────────────────── */
  {
    id: 'communication',
    icon: '📢',
    color: '#059669',
    title: 'Communication & Notifications',
    desc: 'SMS, WhatsApp (5 types), Email, Push, Templates',
    chapters: [
      {
        title: 'SMS',
        steps: [
          { n:1, text:'Communication → SMS → select recipients (class / defaulters / custom)' },
          { n:2, text:'Message type: attendance alert, fee reminder, announcement, result' },
          { n:3, text:'Pakistani numbers in the 03XXXXXXXXX format are validated automatically' },
          { n:4, text:'Choose a template or write a custom message' },
          { n:5, text:'Send → a delivery report (sent/failed) is displayed' },
        ],
      },
      {
        title: 'WhatsApp — 5 Types',
        steps: [
          { n:1, text:'Type 1: Attendance — "Your child was absent today (attendance alert)"' },
          { n:2, text:'Type 2: Fee Reminder — "Rs. 3,500 due, please clear by 10th"' },
          { n:3, text:'Type 3: Result — sends the result card link/summary to the parent' },
          { n:4, text:'Type 4: Announcement — holiday, event, PTM notices' },
          { n:5, text:'Type 5: Homework — today\'s homework sent to the parent on WhatsApp' },
        ],
        tip: 'WhatsApp templates are pre-approved to keep delivery reliable.',
      },
      {
        title: 'Email, Push & Templates',
        steps: [
          { n:1, text:'Email: bulk email sent via Brevo integration (credentials, reports, receipts)' },
          { n:2, text:'Push notifications give real-time alerts to logged-in portal users' },
          { n:3, text:'Templates: Communication → Templates → create reusable SMS/WhatsApp/Email templates' },
          { n:4, text:'Placeholders: {student_name}, {amount}, {due_date}, {class}' },
          { n:5, text:'Sent history and delivery logs are retained for auditing' },
        ],
        note: 'Brevo (formerly Sendinblue) is used for email delivery — HBL/UBL voucher emails are also sent through it.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     8. REPORTS
  ────────────────────────────────────────── */
  {
    id: 'reports',
    icon: '📊',
    color: '#0369A1',
    title: 'Reports & Printing',
    desc: '110+ reports — student info, attendance calendar, defaulters',
    chapters: [
      {
        title: 'Report Categories',
        steps: [
          { n:1, text:'Reports → 110+ reports across categories: Students, Fees, Exams, Staff, Attendance' },
          { n:2, text:'Financial: daily balance sheet, income/expense, fee collection, defaulters' },
          { n:3, text:'Academic: result gazette, merit list, subject analysis' },
          { n:4, text:'Every report supports Print and Export (PDF/Excel)' },
          { n:5, text:'Date range, class, and section filters are available on every report' },
        ],
      },
      {
        title: 'Student Info & Attendance Calendar',
        steps: [
          { n:1, text:'Reports → Student Info → complete profile: personal, parent, fee, exam, attendance' },
          { n:2, text:'Reports → Attendance Calendar → select a student and year' },
          { n:3, text:'12-month grid: P=Present (green), A=Absent (red), L=Leave (yellow), H=Holiday (purple)' },
          { n:4, text:'Monthly and yearly totals are calculated automatically' },
          { n:5, text:'"Print Calendar" → BISE-style annual attendance with signature spaces' },
        ],
        tip: 'The attendance calendar report is very useful for parent-teacher meetings.',
      },
      {
        title: 'Defaulters & Financial Reports',
        steps: [
          { n:1, text:'Reports → Defaulters → outstanding by class/amount/days overdue' },
          { n:2, text:'Daily Balance Sheet: the day\'s total collection, broken down by mode (cash/bank/online)' },
          { n:3, text:'Fee Collection report: month-wise trend + comparison' },
          { n:4, text:'Export to Excel for accountant reconciliation and auditing' },
          { n:5, text:'Principal dashboard shows key report summary widgets' },
        ],
      },
    ],
  },

  /* ──────────────────────────────────────────
     LATEST — added after v3.4
  ────────────────────────────────────────── */
  {
    id: 'latest',
    icon: '✨',
    color: '#0F3D33',
    title: 'Latest Additions',
    desc: 'Attendance register, roll numbers, school stamp, roll number slips, Exam Vault in seven steps, ID card scanning, paper forms read in',
    chapters: [
      {
        title: 'New: attendance register with calendar',
        steps: [
          { n:1, text:'Attendance Tracker → Attendance Register (teachers: Attendance Register tab): a row per student, a column per day — P, A, L, Lt; weekly off days and holidays shaded' },
          { n:2, text:'% is of school days (the days the class was marked since the student joined): a day the class was marked without the student shows "–" and counts against it' },
          { n:3, text:'Weekly off (administrator, button at the top): Sunday, Saturday and Sunday, Friday… Never school days; auto-absent does not run on them' },
          { n:4, text:'Updates by itself: attendance marked anywhere (register, kiosk, fingerprint) shows within 30 seconds' },
          { n:5, text:'Click a day to correct it (class teacher or admin); it shows who marked it and how' },
          { n:6, text:'Click a name for the student\'s whole year as calendars, with attendance %' },
          { n:7, text:'Print / Save as PDF (A4 landscape, signatures and stamp) or Excel' },
        ],
      },
      {
        title: 'New: rearrange and renumber roll numbers',
        steps: [
          { n:1, text:'Student Registry → Roll Numbers: choose the class, put them in order (name, admission date, girls/boys first, or by hand)' },
          { n:2, text:'Number them with your own pattern (prefix, first number, digits) or type any number; mistakes are marked before saving' },
          { n:3, text:'Every change is shown before saving and can be undone; slips, result cards and registers follow the new order' },
        ],
        warning: 'The roll number is also on the ID card and used at the kiosk and to sign in: print new ID cards after renumbering.',
      },
      {
        title: 'New: the school stamp on printed papers',
        steps: [
          { n:1, text:'School Settings → School stamp: upload a photo of the stamp on white paper (the white is removed)' },
          { n:2, text:'Choose where it prints: roll number slips, result cards, date sheets, fee cards and register, attendance register' },
          { n:3, text:'It prints over the principal\'s signature. Result cards now also print the signature pictures and final remarks from the result settings' },
        ],
      },
      {
        title: 'New: roll number slips for every class',
        steps: [
          { n:1, text:'Exam Vault → Roll No. Slips: subjects of each class, the slip\'s design with a live preview, then print or save as PDF' },
          { n:2, text:'Each slip: photo, roll number, class, the papers with date, day and time, instructions, and the student\'s and principal\'s signatures' },
          { n:3, text:'Download all classes at once, class by class (each class from a new page), two slips on an A4 page or one' },
        ],
      },
      {
        title: 'New: the Exam Vault in seven steps',
        steps: [
          { n:1, text:'Exam Setup → Date Sheet → Syllabus → Roll No. Slips → Question Papers → Marks Entry → Results, numbered in order' },
          { n:2, text:'Question papers now hold real questions and print with an answer key' },
          { n:3, text:'Marks: each subject out of its own maximum, A for absent, whole numbers, totals as you type' },
          { n:4, text:'Results per class and section with positions; report cards with names and subjects; publish to parents' },
        ],
      },
      {
        title: 'New: scan ID cards for attendance',
        steps: [
          { n:1, text:'Attendance → Barcode scan, with a USB scanner: scan card after card, nothing lost' },
          { n:2, text:'Already-marked cards say so; staff cards check in and out; optional late time' },
        ],
      },
      {
        title: 'New: read a filled paper admission form',
        steps: [
          { n:1, text:'Admission Form Print → "Filled form came back? Read it in" (or New Admission → "Got a filled paper form back?")' },
          { n:2, text:'Add the pages: choose photos, a scan or a PDF, take a photo, drag them in, or press Ctrl+V to paste a picture. A message with the details can be pasted as text' },
          { n:3, text:'The photo pasted on the form (a passport-size box, 35 × 45 mm, on the printed form) is cut out in colour at once. "Adjust the photo" (or "Mark the photo" when none was found): drag the green frame onto it, and its corners to its edges' },
          { n:4, text:'Click "Read the form", then check the list: correct any box, untick what you do not want. "check" marks a value that was hard to read' },
          { n:5, text:'Click "Fill the admission form … and the photo": the wizard is filled in, class, section and the photo included. Check every step against the paper, then Complete Admission' },
        ],
        note: 'Nothing is saved until you admit the student. Reading the fields needs an AI key (Settings → AI keys); the photo is cut on this computer or phone without one ("Put only the photo in the form").',
      },
      {
        title: 'New: correct or complete an admission in the admission form',
        steps: [
          { n:1, text:'Edit on the Student Registry row, Edit or "Correct details" on the profile, or Edit details on the Admission Form page' },
          { n:2, text:'The same admission form opens with the record filled in: fill what was missed, correct what is wrong. Click any step to jump to it' },
          { n:3, text:'Step 2 also changes roll number and status; step 4 the parent mobile, email and CNIC' },
          { n:4, text:'Review & Save lists every change (old → new) with Undo; only what you change is saved. Then print the corrected admission form' },
          { n:5, text:'Quick edit (⚡) is a short pop-up for a one-line fix; right after admitting, "Correct a mistake in this admission" on the success screen' },
        ],
      },
      {
        title: 'New: departments for staff',
        steps: [
          { n:1, text:'Staff form → Department: pick one, or "+ New" to add one there and then; "No department" takes someone out' },
          { n:2, text:'Staff Directory: department buttons above the list, and "Group by department"; the list now shows everyone (not just 25)' },
          { n:3, text:'Manage departments → "View / assign": remove staff, or tick several and add them in one go' },
          { n:4, text:'Staff Attendance and the Staff Attendance Report filter by department' },
        ],
      },
      {
        title: 'New: old records, earlier dates, fixing student records',
        steps: [
          { n:1, text:'Settings → Past Records brings in fees, previous balances, salaries and expenses from before the school used Daffodils ERP, each on its real date' },
          { n:2, text:'Fee Collection, Payroll and Expenses take the date something really happened ("Payment date", "Paid on", "Date")' },
          { n:3, text:'Student Registry: list a whole class, see what is missing, edit any record, add or change photos; the same photo buttons are on ID Cards, Certificates and the Admission Form' },
          { n:4, text:'Details: Import, Export & Photos → "Past records", "Entering something that happened earlier" and "Fixing a student\'s record"' },
        ],
      },
      {
        title: 'Correcting a fee that was collected wrongly',
        steps: [
          { n:1, text:'Collect Fee → search the student → scroll to the "Payments Received" panel' },
          { n:2, text:'Use "Correct" to change the amount, or "Void" to cancel the payment outright' },
          { n:3, text:'A reason is required for both, and it is kept on the record' },
          { n:4, text:'The original entry is never deleted — it stays, marked, and a new receipt is issued' },
          { n:5, text:'Collection totals, reports and the dashboard update to the corrected figure at once' },
        ],
        note: 'Collecting more than the amount outstanding is refused, so an over-collection cannot be recorded in the first place.',
      },
      {
        title: 'Portal links for every role',
        steps: [
          { n:1, text:'School Settings → Portal Links lists the sign-in link for all six portals' },
          { n:2, text:'Each row shows what that person signs in with: email, roll number or phone' },
          { n:3, text:'Copy a single link, or use "Copy all" to send the whole set' },
          { n:4, text:'Staff sign-in details are also shown once, on screen, when the staff record is saved' },
        ],
        note: 'A link only opens the sign-in page. What someone can see is decided by their own account, so sharing a link is safe.',
      },
      {
        title: 'Printing the admission form',
        steps: [
          { n:1, text:'After admitting a student, click "Print Admission Form" on the success screen' },
          { n:2, text:'The A4 form prints on your school letterhead, already filled in' },
          { n:3, text:'It carries signature lines for parent, class teacher, coordinator and principal' },
          { n:4, text:'To reprint later: Admissions → Admission Form Print → Filled Form → search the student' },
          { n:5, text:'Choose "Blank Form" for empty forms to keep at the front desk' },
        ],
      },
      {
        title: 'ID card designs',
        steps: [
          { n:1, text:'Five ready-made designs: Academic, Campus Arc, Executive, Minimal, Bold Band' },
          { n:2, text:'School Logo (top left of the ID Cards page): "Add logo" saves it to the school profile, so it prints on every card on every computer' },
          { n:3, text:'Pick a design first, then set the primary and accent colours to match the school' },
          { n:4, text:'Every card prints front and back together, with a QR code on both sides. The full school name is printed; a long name takes two lines' },
          { n:5, text:'"Add photo" on a row adds or changes that person\'s photo; fields with no value are left off the card' },
        ],
      },
      {
        title: 'Renaming a class',
        steps: [
          { n:1, text:'School Settings → Classes → click "Rename" on the class row' },
          { n:2, text:'Edit the name, then press Enter or click Save. Escape cancels' },
          { n:3, text:'Two classes cannot share the same name — the system will say so' },
        ],
      },
      {
        title: 'The dashboard',
        steps: [
          { n:1, text:'Blue banner: Mark attendance, Collect fee, Admission and Export PDF. Figures refresh by themselves every 2 minutes' },
          { n:2, text:'Three Today cards: student attendance, staff attendance, fee collected today. "TO DO" = some people not marked yet. "Needs attention" lists only real problems, each with a link to fix it' },
          { n:3, text:'Quick actions: 12 big shortcuts (Mark attendance, Collect fee, Exam Vault, New admission...). Click "Customise" to choose your own, up to 12' },
          { n:4, text:'School health: a score out of 100 with the reason for it shown underneath' },
          { n:5, text:'Anything not yet recorded is left out of the score rather than counted as zero' },
          { n:6, text:'"Why this result?" explains the change month to month, and the parts always add up exactly' },
          { n:7, text:'Panels saying "N more months of data needed" switch on by themselves as history builds' },
          { n:8, text:'"Fee income forecast" projects the next three months once fee income exists in three different months' },
          { n:9, text:'"Export PDF" in the blue banner produces a clean copy for board meetings' },
        ],
      },
    ],
  },

  /* ──────────────────────────────────────────
     9. NEW FEATURES v3.4
  ────────────────────────────────────────── */
  {
    id: 'new-features',
    icon: '🆕',
    color: '#DB2777',
    title: 'New Features v3.4',
    desc: 'BISE cards, Homework Diary, POS, Wallet, Permissions, Website, Calendar',
    chapters: [
      {
        title: 'BISE Result Cards & Homework Diary',
        steps: [
          { n:1, text:'BISE Result Card: official board-style card with grade, position, percentage' },
          { n:2, text:'Batch-print result cards for an entire class in a single click' },
          { n:3, text:'Homework Diary: teachers enter daily homework by subject through the teacher portal' },
          { n:4, text:'Homework appears live on the parent and student portals' },
          { n:5, text:'Homework can be delivered to parents automatically via WhatsApp/SMS' },
        ],
      },
      {
        title: 'POS & Parent Wallet',
        steps: [
          { n:1, text:'POS: Accounting → POS → quick-sale counter (books, uniforms, stationery)' },
          { n:2, text:'Item scan/select → quantity → total → receipt print' },
          { n:3, text:'A POS sale can be linked to a student\'s account or wallet' },
          { n:4, text:'Parent Wallet: advance balance; fees + POS purchases are auto-deducted' },
          { n:5, text:'The wallet statement on the parent portal shows every transaction' },
        ],
        tip: 'The POS + Wallet combination brings the book shop and canteen into the same system.',
      },
      {
        title: 'Admin Permissions & Website Management',
        steps: [
          { n:1, text:'Settings → Admin Permissions → granular role-based access control' },
          { n:2, text:'Set view/edit/delete permissions per role for each module' },
          { n:3, text:'Website Management: edit the content of the school\'s public website' },
          { n:4, text:'9 color themes + custom color + logo, about, facilities, gallery' },
          { n:5, text:'Click "Save Changes" → branding updates across the website, portals, and documents' },
        ],
        note: 'As soon as the website theme color is changed, the branding updates across vouchers, ID cards, and portals.',
      },
      {
        title: 'Academic Calendar',
        steps: [
          { n:1, text:'Settings → Academic Calendar → session dates, terms, holidays' },
          { n:2, text:'Mark public holidays (14 August, Eid, etc.) and school events' },
          { n:3, text:'Holidays show up as H (purple) on the attendance calendar' },
          { n:4, text:'Publish events on the portals and notices' },
          { n:5, text:'Exam dates from the calendar can be linked to the timetable' },
        ],
      },
    ],
  },

  /* ──────────────────────────────────────────
     WORKING WITHOUT INTERNET
  ────────────────────────────────────────── */
  {
    id: 'offline',
    icon: '📴',
    color: '#334155',
    title: 'Working Without Internet',
    desc: 'What still works when the school internet drops, and how attendance is sent later',
    chapters: [
      {
        title: 'What works offline',
        steps: [
          { n:1, text:'Daffodils ERP opens on a computer or phone that has used it before, even with no internet' },
          { n:2, text:'Pages you opened earlier show the data they had when you last saw them' },
          { n:3, text:'A dark bar at the bottom says "You\'re offline" while there is no connection' },
          { n:4, text:'Fees, admissions, marks and settings need the internet: you are told, and your form stays filled in' },
        ],
      },
      {
        title: 'Marking attendance offline',
        steps: [
          { n:1, text:'Mark the register as usual (class register, Mark Now, teacher portal or staff attendance) and press Save' },
          { n:2, text:'It says "saved on this device" and the bar shows how many saves are waiting' },
          { n:3, text:'When the internet is back it says "Back online" and sends them by itself' },
          { n:4, text:'If any are still waiting, the amber bar has a "Send now" button' },
        ],
        warning: 'Keep the device signed in until the waiting attendance has been sent. Absence messages to parents go out when it reaches the server.',
        note: 'Fee payments are never saved offline: a receipt only exists once the server has confirmed the payment.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     ILMFORGE DESKTOP
  ────────────────────────────────────────── */
  {
    id: 'desktop',
    icon: '🖥️',
    color: '#0d2056',
    title: 'Daffodils ERP Desktop (No Internet)',
    desc: 'Daffodils ERP on the school\'s own computer: install, licence, setup, other computers, backups, updates',
    chapters: [
      {
        title: "Installing and activating",
        steps: [
          { n:1, text:"Windows 10 or 11 (64-bit), about 1 GB free. Double-click IlmForge-Setup-<version>.exe" },
          { n:2, text:"If Windows says \"Windows protected your PC\": More info → Run anyway (the installer is not yet code-signed)" },
          { n:3, text:"Accept the licence agreement → Install. No administrator password is needed" },
          { n:4, text:"Daffodils ERP asks for the licence and shows This computer's ID (send it to Daffodils ERP for a one-computer licence)" },
          { n:5, text:"Paste the licence (starts with ILMF1.) or Open a licence file… → Activate. No internet needed" },
        ],
      },
      {
        title: "Setting up the school (once)",
        steps: [
          { n:1, text:"Start a new school: school name, your name, email (your sign-in), password. Then do First-time setup" },
          { n:2, text:"Or bring it from Daffodils ERP online: online, Backup & Restore → Download everything for the desktop app → a .ilmforge file" },
          { n:3, text:"Bring that file to the computer, choose \"Bring the school from Daffodils ERP online\" and pick it: every record comes across" },
          { n:4, text:"Everyone signs in with the same email or phone and password as online" },
          { n:5, text:"Or Restore a desktop backup: for a school moving to a new computer" },
        ],
        warning: 'The online school is copied, not moved, and the two do not stay in step. Once the school works on the desktop app, enter everything there.',
      },
      {
        title: "Other computers and phones in the school",
        steps: [
          { n:1, text:"This Computer (sidebar) → Other computers and phones in the school → On" },
          { n:2, text:"It shows an address like http://192.168.1.10:8090: open it in Chrome or Edge on any device on the school Wi-Fi" },
          { n:3, text:"First time: Windows asks about the network → tick Private networks → Allow" },
          { n:4, text:"Keep Daffodils ERP open on the main computer; closing the window keeps it running by the clock (right-click the icon → Quit)" },
        ],
        note: 'If the address stops working after the router restarts, This Computer shows the new one. A fixed address in the router stops it changing.',
      },
      {
        title: "Backups",
        steps: [
          { n:1, text:"Automatic: every day while open (last 14 kept), on closing if none in 4 hours, before an update or a restore" },
          { n:2, text:"This Computer → Back up now, or Save a copy to… (USB drive)" },
          { n:3, text:"To put one back: Put back next to it, or Restore from a file… Daffodils ERP asks first and keeps the current data" },
          { n:4, text:"Files: C:\\Users\\<you>\\AppData\\Roaming\\IlmForge (This Computer → Open folder)" },
        ],
        warning: 'Save a copy to a USB drive every week and keep it away from the computer: a backup on the same computer does not survive a broken disk, theft or a virus.',
      },
      {
        title: "Passwords, new computer, updates",
        steps: [
          { n:1, text:"Forgotten password: on the main computer, Forgot Password? on the sign-in page (or Help → Reset a password…). No emailed code" },
          { n:2, text:"New computer: Save a copy to… on the old one; install and activate on the new one; choose Restore a desktop backup" },
          { n:3, text:"A licence for one computer does not work on another: ask Daffodils ERP for one for the new computer's ID" },
          { n:4, text:"Updating with internet: This Computer → Updates → Check for updates → Download and install (or Help → Check for updates…). Daffodils ERP also tells you once when a new version is out" },
          { n:5, text:"Updating without internet: on any computer with internet download DaffodilsERP-Setup.exe (online: Backup & Restore → Download Daffodils ERP Desktop), bring it on a USB drive → This Computer → Updates → Install an update from a file…" },
          { n:6, text:"Either way a backup is made first, Daffodils ERP closes while the new version installs, and every record stays; the database is brought up to date when it opens again" },
        ],
      },
      {
        title: "The licence",
        steps: [
          { n:1, text:"This Computer shows who it is licensed to, until when, and the days left" },
          { n:2, text:"From 14 days before the end, Daffodils ERP reminds you each time it opens" },
          { n:3, text:"Renew: get a new licence from Daffodils ERP (WhatsApp 0346-5146609) → This Computer → Enter a new licence" },
          { n:4, text:"If it ends, Daffodils ERP opens at the licence screen until a new one is entered. The records stay untouched" },
        ],
        note: 'SMS, WhatsApp and email to parents need the computer to have internet. AI help is not switched on in the desktop app. Uninstalling removes the program only, never the school\'s records.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     SQL SERVER COPY (DESKTOP)
  ────────────────────────────────────────── */
  {
    id: 'sql-server',
    icon: '🗄️',
    color: '#7c2d12',
    title: 'SQL Server Copy (Desktop)',
    desc: 'Every record also in the school\'s own SQL Server: for SQL queries, and a second place the records live',
    chapters: [
      {
        title: "What it is",
        steps: [
          { n:1, text:"Daffodils ERP Desktop works on its own database on the computer (SQLite), as always. Nothing about daily work changes" },
          { n:2, text:"Given a SQL Server database, it also copies every record there (students, fees, attendance, results, staff, settings: all 92 tables) and keeps it up to date within about half a minute" },
          { n:3, text:"Use it to look at the records with your own SQL queries (SQL Server Management Studio, Excel, Power BI)" },
          { n:4, text:"And as a second place the records live: if the computer's database is lost or damaged, Daffodils ERP makes it again from SQL Server" },
          { n:5, text:"If SQL Server is switched off or cannot be reached, Daffodils ERP keeps working; the changes wait and are copied when SQL Server answers again" },
        ],
        note: 'The copy is for reading. Change records in Daffodils ERP, not in SQL Server: Daffodils ERP writes over the copy, and a change made only in SQL Server is lost at the next update.',
      },
      {
        title: "Install SQL Server Express (free) on the same computer",
        steps: [
          { n:1, text:"Download SQL Server Express (free) from Microsoft (search \"SQL Server 2022 Express download\"), run it, choose Basic, accept, Install" },
          { n:2, text:"Download and install SQL Server Management Studio (SSMS, free) to look at the records with queries" },
          { n:3, text:"In Daffodils ERP: This Computer → SQL Server copy → \"SQL Server is installed on this computer? Get it ready for Daffodils ERP\" → Get SQL Server ready" },
          { n:4, text:"Windows asks for administrator permission (the person who installed SQL Server approves). Daffodils ERP turns TCP/IP on, creates the database Daffodils ERP and gives this Windows account a login that owns it" },
          { n:5, text:"The form is filled in: press Test the connection, then Start copying" },
        ],
        tip: 'The full guide (PDF, with pictures of each SQL Server screen) is on the release page: online, Backup & Restore → Setup guide (PDF).',
      },
      {
        title: "Or give a connection string",
        steps: [
          { n:1, text:"This Computer → SQL Server copy. Fill in: Server (e.g. localhost\\SQLEXPRESS, or 192.168.1.10,1433 on another computer), Database, and how to sign in" },
          { n:2, text:"Sign in with This Windows account, or with a SQL Server login (user name and password)" },
          { n:3, text:"Or Paste a connection string, as SSMS gives it: Server=localhost\\SQLEXPRESS;Database=Daffodils ERP;Trusted_Connection=True;TrustServerCertificate=True" },
          { n:4, text:"Test the connection. If the database does not exist yet, press Create the database. Then Start copying" },
          { n:5, text:"The first copy takes a minute or two for a big school; the card shows each table as it goes. After that: Up to date" },
        ],
        note: 'The password is kept sealed by Windows for this Windows user only; it is never shown again or stored as plain text. Use an empty database made for Daffodils ERP: Daffodils ERP never touches tables it did not make.',
      },
      {
        title: "Looking at the records in SQL Server Management Studio",
        steps: [
          { n:1, text:"Open SSMS → Server name: the same as in Daffodils ERP (e.g. localhost\\SQLEXPRESS) → Connect. Expand Databases → Daffodils ERP → Tables" },
          { n:2, text:"New Query, then e.g.: SELECT COUNT(*) FROM Student WHERE deletedAt IS NULL" },
          { n:3, text:"Students with their class: SELECT s.name, c.name AS class FROM Student s LEFT JOIN Class c ON c.id = s.classId WHERE s.deletedAt IS NULL ORDER BY c.name, s.name" },
          { n:4, text:"Which column links to which table: SELECT * FROM _IlmForgeRelations ORDER BY fromTable" },
          { n:5, text:"When the copy was last updated, and from which computer: SELECT * FROM _IlmForgeCopy" },
        ],
      },
      {
        title: "Checking the copy, and when something goes wrong",
        steps: [
          { n:1, text:"Compare record counts: every table counted here and in SQL Server, side by side" },
          { n:2, text:"Copy changes now (without waiting), or Copy everything again (empties Daffodils ERP's tables in SQL Server and fills them again)" },
          { n:3, text:"Cannot reach SQL Server: Daffodils ERP keeps working; check SQL Server is running and TCP/IP is on. The changes are copied when it answers" },
          { n:4, text:"Needs your decision: the database is another computer's copy, or has tables Daffodils ERP did not make. Choose to replace them, or use another database" },
          { n:5, text:"After a Daffodils ERP update that changes the tables, the copy is made again in full by itself" },
        ],
      },
      {
        title: "Bringing the records back from SQL Server",
        steps: [
          { n:1, text:"Database damaged but Daffodils ERP opens: This Computer → SQL Server copy → Bring the records back from SQL Server (press twice)" },
          { n:2, text:"Daffodils ERP does not open: the error screen offers Bring the records back from SQL Server" },
          { n:3, text:"New computer: install and activate Daffodils ERP, then at Set up the school choose Bring the school back from SQL Server, give the connection, Look for the copy → Bring the school back" },
          { n:4, text:"Everything comes back as it was at the copy's last update, with the same ids; everyone signs in with their passwords. The old database is kept in the backups folder" },
        ],
        warning: 'The SQL Server copy does not replace backups: keep saving a backup to a USB drive every week. A record deleted in Daffodils ERP is deleted in the copy too.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     ONLINE ADMISSIONS & SCHOOL LINKS
  ────────────────────────────────────────── */
  {
    id: 'school-links',
    icon: '🌐',
    color: '#0073b7',
    title: 'Online Admissions & School Links',
    desc: "Your school's own web pages, the online admission form, and how applications reach the office",
    chapters: [
      {
        title: "Your school's own links",
        steps: [
          { n:1, text:'Every school has its own web name, e.g. future-foundation-school' },
          { n:2, text:'School page: ilmforge-erp.vercel.app/s/<web name> — apply, fee slip and sign-in in one place' },
          { n:3, text:'Admission form: …/s/<web name>/apply · Fee slip: …/s/<web name>/fees' },
          { n:4, text:"Each page shows only your school's name, logo, colours, classes and campuses" },
          { n:5, text:'Find them in Sidebar → Portal Links → Share with families: Copy, Open or QR code' },
          { n:6, text:'Admission form → QR code → Print "Admissions open" poster: an A4 poster with your logo and QR code' },
        ],
        tip: 'Put the school page link in your WhatsApp groups, Facebook page and on banners. One link covers everything.',
      },
      {
        title: 'When a parent applies online',
        steps: [
          { n:1, text:'The parent fills the form and gets a reference number like ADM-00042' },
          { n:2, text:'The bell at the top of every admin page shows a red count: open it to see the application' },
          { n:3, text:'The dashboard "Needs attention" list shows new applications waiting for a call back' },
          { n:4, text:"An email goes to the school's registered email address (when email is set up)" },
          { n:5, text:'If Daffodils ERP is open, a short message pops up within a minute' },
        ],
        note: "Another school's form can never send an application to you. Each form sends only to its own school.",
      },
      {
        title: 'Following up and admitting',
        steps: [
          { n:1, text:'Admissions → Admission Inquiries: new applications are under "New"' },
          { n:2, text:'Click the arrow to see everything the parent wrote' },
          { n:3, text:'Call or WhatsApp the parent with one click; set the status to Contacted, Admitted or Closed' },
          { n:4, text:'Click "Admit": the admission wizard opens with the details filled in and the class chosen' },
          { n:5, text:'After admitting, the inquiry is marked Admitted automatically' },
          { n:6, text:'Walk-in and phone enquiries: "Add inquiry", so every enquiry is in one list' },
        ],
      },
      {
        title: 'Changing your web name',
        steps: [
          { n:1, text:'Sidebar → Portal Links → "Change web name"' },
          { n:2, text:'Use small letters, numbers and single dashes, e.g. future-foundation' },
          { n:3, text:'Save, then share the new links' },
        ],
        warning: 'Links already shared with the old name (WhatsApp, banners, QR codes) stop working after a change.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     ONLINE PAYMENTS (the same guides as Payment Settings › Online & Wallets)
  ────────────────────────────────────────── */
  {
    id: 'online-payments',
    icon: '💳',
    color: '#0D9488',
    title: 'Online Payments: Wallets, Raast, JazzCash, Easypaisa, 1Bill',
    desc: 'How parents pay without coming to the office, how to set each way up, and how the office approves',
    chapters: [
      {
        title: 'The three ways, side by side',
        steps: PAY_OVERVIEW.map((o, i) => ({ n: i + 1, text: `${o.title}: ${o.how} (${o.cost})` })),
        tip: 'Start with wallets / Raast: it works the same day. Add an online connection when the school has a merchant account.',
      },
      ...['bank', 'wallets', 'jazzcash', 'easypaisa', 'biller'].map((k) => ({
        title: PAY_GUIDES[k].title,
        steps: PAY_GUIDES[k].steps.map((text, i) => ({ n: i + 1, text })),
        ...(PAY_GUIDES[k].notes?.length ? { note: PAY_GUIDES[k].notes.join(' ') } : {}),
      })),
      {
        title: 'What the parent does (parent portal)',
        steps: [
          { n:1, text:'Parent portal → Fees → "Pay fee". The total due and the months owed are shown.' },
          { n:2, text:'Pay online: choose JazzCash or Easypaisa, pay on their page, and come back: the fee shows as paid with a receipt.' },
          { n:3, text:'Consumer number: pay it from any bank app, ATM, JazzCash or Easypaisa under Bill payment. Recorded by itself.' },
          { n:4, text:'Wallet / Raast / Bank: send the fee to the number shown, then enter the transaction ID, amount and date and press "I have paid".' },
          { n:5, text:'"My payments" shows each payment: waiting for the school, paid (with the receipt number), or not accepted (with the reason).' },
        ],
      },
      {
        title: 'What the accountant does (approvals)',
        steps: [
          { n:1, text:'Fees → Online Payment (or Accountant Portal → Online Payments) → "Payments sent by parents".' },
          { n:2, text:'Find the transaction ID in the school\'s wallet app or bank statement.' },
          { n:3, text:'Found: Approve (change the amount if less arrived). The fee is paid oldest month first, with a receipt and a WhatsApp message.' },
          { n:4, text:'Not found: Reject with the reason. The parent sees it and can send again.' },
          { n:5, text:'An Easypaisa online payment shown as waiting: "Ask Easypaisa again".' },
        ],
        warning: 'Approve only after you have seen the money in the school\'s own account. The same transaction ID can never pay twice.',
      },
      {
        title: 'Desktop app',
        steps: [{ n:1, text: PAY_DESKTOP_NOTE }],
      },
    ],
  },

  /* ──────────────────────────────────────────
     IMPORT, EXPORT & PHOTOS
  ────────────────────────────────────────── */
  {
    id: 'records',
    icon: '📥',
    color: '#15803D',
    title: 'Import, Export & Photos',
    desc: 'Students and staff from Excel, fixing records and photos, past fees, salaries and expenses, moving a school',
    chapters: [
      {
        title: 'Download the Excel template',
        download: true,
        steps: [
          { n:1, text:'Click "Download template" below, or go to Sidebar → Import & Export → Download template' },
          { n:2, text:'The workbook has four sheets: Read me, Classes, Students and Staff' },
          { n:3, text:'Signed in as admin, your existing classes come already filled in on the Classes sheet' },
          { n:4, text:'Each sheet starts with a grey "Example" row — it is never imported, so leave it or delete it' },
        ],
        note: 'Without signing in, a blank copy is at ilmforge-erp.vercel.app/IlmForge-Import-Template.xlsx',
      },
      {
        title: 'Fill and import students and staff',
        steps: [
          { n:1, text:'Students sheet — required: Student Name, Father Name, Class. Also: Father CNIC, Gender, Date of Birth, B-Form, Section, Parent Phone, Parent Email, Address, Blood Group, Admission Date' },
          { n:2, text:'Staff sheet — required: Name, and a Phone or Email. Also: Designation, Role, CNIC, Department, Joining Date, Monthly Salary (Rs), Status (Active, or Left for someone who no longer works here: added for their old salaries, with no login)' },
          { n:3, text:'Leave Roll No and Employee Code blank — Daffodils ERP creates them (e.g. C5A-26-001, TCH-26-0019)' },
          { n:4, text:'Dates are day first: 14/03/2014 is 14 March. Type phones as 03001234567' },
          { n:5, text:'Sidebar → Import & Export → Choose Excel file. "Check before importing" lists every problem by sheet, row and column. Nothing is saved yet' },
          { n:6, text:'Click "Import". Then click "Download login details" straight away — it lists every new username and password' },
          { n:7, text:'The imported students are listed underneath. Filter "Incomplete", "No photo", "No date of birth" or "No parent phone" and fix each one there with Edit or the photo button' },
        ],
        tip: 'Nobody is added twice: a student already in the school (the same roll number, the same B-Form number, or the same name and father\'s name with the same date of birth or parent phone) is skipped, and a student listed twice in the file is added once. Importing the same file again is safe. Brothers and sisters with the same parent phone share one parent account.',
      },
      {
        title: 'Every student\'s photo at once',
        steps: [
          { n:1, text:'After the students are imported: Sidebar → Import & Export → "Student photos in bulk" (bottom of the page)' },
          { n:2, text:'Name each photo file with the student\'s roll number, e.g. NUR-26-001.jpg. "Photo list" downloads every student with the file name to use. The B-Form number, or the student\'s full name when no other student has it, also work' },
          { n:3, text:'Click "Choose photos" and select them all (Ctrl + A in the folder), or "Choose a folder". Large camera photos are fine: each is made small first' },
          { n:4, text:'Check the list of who each photo is for, then click "Upload". Students who already have a photo keep it, unless "Replace photos students already have" is ticked' },
        ],
        tip: 'Give the photographer the photo list, class by class, and ask for each photo to be saved with the roll number as its name.',
      },
      {
        title: 'New students from their photos',
        steps: [
          { n:1, text:'Sidebar → Import & Export → "Register from photos". Name each photo with the student\'s name, e.g. Ali Raza.jpg' },
          { n:2, text:'Choose the class and section (photos in class folders, like Class 5/A/Ali Raza.jpg, go to their own class)' },
          { n:3, text:'What is not known yet is filled the same for everyone: father\'s name ".", father\'s CNIC 11111111111, parent phone 111111 (change them if you like)' },
          { n:4, text:'Choose the photos. Each is cut to passport size (head and shoulders); click a photo to move or zoom its frame' },
          { n:5, text:'Click "Register", then "Download login details". Fill in the real details later with Edit: until then the records show as incomplete' },
        ],
        tip: 'Each student gets a parent account of their own, so the stand-in phone never joins two students as brother and sister.',
      },
      {
        title: 'Filled admission forms (scan): admit or update from a photo of the form',
        steps: [
          { n:1, text:'Sidebar → Import & Export → "Filled admission forms (scan)". Print blank forms, or "Print for the class": one form for each student with the roll number and a code printed in, to correct their records' },
          { n:2, text:'The parent fills it in CAPITAL letters, one letter in each box with an empty box between words, fills the circle for M or F, and pastes a passport photo in its box' },
          { n:3, text:'"Take a photo" or "Choose photos" (many at once, from a scanner as JPG). Each form is read on this computer or phone: free, no AI key. The first time it fetches the text reader (a few MB)' },
          { n:4, text:'"Check and save": every field is shown as written beside what was read (yellow: look at it). The photo is cut out in colour, even pasted a little off its box; "Adjust the photo" (or "Mark the photo on the form") moves a green frame onto it; "Another photo" chooses a different one' },
          { n:5, text:'A new child: "Admit the student" (roll number and logins made; download the logins). A student already in the school (found by the code on their printed form, roll number, B-Form, or name and father): "Update", ticking the fields to change; "Now:" shows what the record says' },
        ],
        tip: 'Numbers (mobile, B-Form, CNIC) are read less surely than names: check each digit against the picture beside it.',
      },
      {
        title: 'Fixing a student\'s record',
        steps: [
          { n:1, text:'Student Registry → type a name or roll number, or choose a class to list the whole class' },
          { n:2, text:'A "Missing" badge shows what is not filled in yet: photo, date of birth, parent phone, B-Form' },
          { n:3, text:'Click Edit: name, father and mother name, date of birth, gender, class and section, roll number, parent mobile, B-Form, address and status. Only what you change is saved' },
          { n:4, text:'Changing the parent mobile also changes the number the parent signs in with; you are told when it does' },
          { n:5, text:'Delete offers two choices: "Mark as left school" keeps everything (use this when a student leaves), "Delete record" is only for an entry made by mistake and is refused once fees have been paid' },
        ],
        note: 'A student marked as left moves to the Inactive tab and can still get a leaving or character certificate.',
      },
      {
        title: 'Moving a school to another server',
        steps: [
          { n:1, text:'On the old server: Sidebar → Import & Export → Export records. You get one Excel file in the same format as the template' },
          { n:2, text:'On the new server: sign in as admin → Import & Export → choose that file → check → import' },
          { n:3, text:'Classes, students (with parents) and staff are recreated, each with a new login' },
        ],
        warning: 'Fee history, attendance and exam marks are not part of this file. Use Settings → Backup & Restore to move the whole database.',
      },
      {
        title: 'Student and staff photos',
        steps: [
          { n:1, text:'Student: click the photo on the student\'s row in Student Registry, or open the student → "Add photo" (or "Change photo")' },
          { n:2, text:'While printing: ID Cards shows "No photo · Add photo" on each card without one ("Show only these" lists them); Certificates and the Admission Form page have a photo button next to the student' },
          { n:3, text:'Staff: Staff Directory → Edit → click the "Add Photo" box → Save, or the photo spot on their ID card row' },
          { n:4, text:'JPG, PNG or WEBP up to 5 MB. Any phone picture works: it is shrunk automatically to about 40 KB' },
          { n:5, text:'The same photo then appears on the ID card, character certificate, leaving certificate, admission form and the portal' },
          { n:6, text:'Parents can attach the child\'s photo on the school\'s online admission form; it comes across when the application is admitted' },
        ],
        tip: 'If a page says a photo is saved only on this computer, click "Save to records" (ID Cards) or "save it to the record" (student profile) so every computer sees it.',
      },
      {
        title: 'Past records: old fees, salaries and expenses',
        download: 'history',
        steps: [
          { n:1, text:'First add all students and staff with Import & Export, including those who have left (students: Status Inactive; staff: Status Left)' },
          { n:2, text:'Settings → Past Records → Download template. It has four sheets, and lists your students and staff to copy roll numbers and employee codes from' },
          { n:3, text:'Fee History: one row per student per month — Fee Amount, Concession, Paid, and the day it was paid. Or Previous Balance: just what each student still owed on a day (it becomes one unpaid bill to collect). Use one or the other for the same months' },
          { n:4, text:'Salary History: one row per staff member per month, Paid (with the day) or Unpaid. Expenses: date, category and amount for everything else' },
          { n:5, text:'Choose Excel file → "Check before importing" shows every problem by row and the rupee totals. Nothing is saved yet' },
          { n:6, text:'Click Import. Every row is filed on its own date: reports, the dashboard, each student\'s fee record and Payroll show the right months' },
        ],
        note: 'No message is sent to parents or staff when importing, and old fees are not counted as any accountant\'s cash. Anything left unpaid is a real due that parents see and are reminded about: enter an amount the school has written off as Concession. Importing the same file again adds nothing. "Earlier imports" lets you undo an import, unless fees were collected or salaries paid against it since.',
      },
      {
        title: 'Entering something that happened earlier',
        steps: [
          { n:1, text:'A fee received on an earlier day: Fees → Collect → set "Payment date"' },
          { n:2, text:'A salary paid on an earlier day: Payroll → "Paid on"' },
          { n:3, text:'An expense from an earlier day: Expenses → Date' },
          { n:4, text:'Each one is filed on that date in every report. Dates in the future are refused' },
        ],
      },
    ],
  },

  /* ──────────────────────────────────────────
     ATTENDANCE DEVICES
  ────────────────────────────────────────── */
  {
    id: 'devices',
    icon: '📷',
    color: '#0E7C86',
    title: 'Attendance Devices',
    desc: 'ID card scanner, webcam, photo check-in, fingerprint machines — what works and how to set it up',
    chapters: [
      {
        title: 'Handheld QR / barcode scanner (recommended: like a shop till)',
        steps: [
          { n:1, text:'Buy any USB or Bluetooth "1D/2D" barcode scanner that reads QR and Code 39 (about Rs 4,000–9,000). No driver needed' },
          { n:2, text:'Plug it in. Test in Notepad: scanning a card should type the roll number and go to a new line' },
          { n:3, text:'Attendance → Barcode scan (/attendance/barcode). No need to click anywhere: the page catches the scanner. Full screen for a gate' },
          { n:4, text:'Scan card after card: each is saved at once (nothing lost when fast). Photo, name and class show with PRESENT, LATE, ALREADY MARKED or NOT MARKED, and a beep' },
          { n:5, text:'Staff cards: first scan checks in, a scan 30+ minutes later checks out' },
          { n:6, text:'"Mark late after" marks later scans as Late. Without internet, scans are kept and sent later' },
        ],
        note: 'Scanning the same card again changes nothing and shows when it was first marked. A student marked Absent or Leave who scans in becomes Present. One record per student per day.',
      },
      {
        title: 'Webcam or laptop camera',
        steps: [
          { n:1, text:'Any USB webcam (720p) or laptop camera works. Good light helps' },
          { n:2, text:'Attendance → Barcode scan → "Use camera" → allow camera access' },
          { n:3, text:'Hold the ID card 15–25 cm from the camera — it is read automatically' },
        ],
        warning: 'Use Chrome or Edge, and the https:// address. Browsers refuse the camera on plain http.',
      },
      {
        title: 'Face attendance (phone camera)',
        steps: [
          { n:1, text:'Attendance Tracker → Face Attendance → Teach faces → Learn faces: every student\'s and staff member\'s face is learnt from the photo on their record' },
          { n:2, text:'Photos with no face found are listed: change them, or "Add a face with the camera" (2–3 photos)' },
          { n:3, text:'Put a phone on a stand at the gate (Gatekeeper account → Face Attendance), choose Auto or Confirm, press Start' },
          { n:4, text:'Confirm: the name and photo appear, the person on duty taps "Yes, mark". Auto: marked by itself when the face is surely recognised' },
          { n:5, text:'Not recognised? Find by name under the camera and tap Mark. The same person within a minute is not marked again' },
        ],
        note: 'In Auto mode a photo held up to the camera could fool it: keep the phone where someone on duty can see it. Faces are recognised on the phone; only 128 numbers per face are kept.',
      },
      {
        title: 'Fingerprint and face machines (any make)',
        steps: [
          { n:1, text:'Attendance Tracker → Fingerprint Machines → Add a machine or reader: choose ZKTeco, Small USB fingerprint reader, Hikvision, another make, or "Any machine: upload its log file"; give it a name (a ZKTeco also needs its serial number)' },
          { n:2, text:'Type what Daffodils ERP shows into the machine (ZKTeco: Cloud Server Setting; Hikvision: HTTP Listening; another make: its private link). It says "Daffodils ERP hears" at the first call or punch. A USB file: choose it, check the preview, Mark attendance' },
          { n:3, text:'Put names on it (everyone, staff or one class), then enrol fingers on the machine or with Enrol on the People tab' },
          { n:4, text:'Copy fingers here: fingerprints kept by Daffodils ERP go to the school\'s other machines, or back to a machine that was reset' },
          { n:5, text:'An old machine with users already: Get users and fingers, then link each user on People → Users on the machines' },
          { n:6, text:'Rules: auto-absent at a set time (not when the machines were silent), staff shifts, the late rule; Staff timesheet shows each month' },
        ],
        note: 'Online, a machine that sends by itself needs HTTPS in that setting; without it, upload its USB file. People on Hikvision and other makes are enrolled on the machine with their Device ID. The bell warns when a ZKTeco is offline, a clock is off, or someone punching is not linked.',
      },
      {
        title: 'USB fingerprint reader on this computer (ZKTeco Live20R) — Daffodils ERP Desktop',
        steps: [
          { n:1, text:'Install ZKTeco\'s driver once: ZKFinger SDK for Windows (on the reader\'s CD, from the seller, or ZKTeco\'s website). Choose x64 if it asks' },
          { n:2, text:'Plug the reader into the computer where Daffodils ERP Desktop runs. Attendance Tracker → Fingerprint Machines → Machines → "Fingerprint reader on this computer (USB)" shows Connected within a minute. Nothing to add or type' },
          { n:3, text:'Enrol a finger → find the person → choose the finger → Start → press the same finger three times, lifting it each time. Or People & fingers → Enrol → machine "Fingerprint reader (USB)" → Start on the reader' },
          { n:4, text:'Each press marks attendance at once (Present or Late; Left after the check-out minutes), whichever Daffodils ERP page is open. Last presses shows each one; the Punch log lists them under "Fingerprint reader (USB)"' },
          { n:5, text:'Keep Daffodils ERP open (minimised) in school hours. In Windows: sleep Never, and USB power saving off on each USB Root Hub (Device Manager → Power Management)' },
        ],
        note: 'Daffodils ERP keeps the fingerprints (and its backups include them), so a replaced reader works at once. They are not copied to wall machines. "Driver needed" means the ZKFinger SDK is missing; the Guide button on the reader\'s panel opens the full setup guide (PDF).',
        warning: 'Daffodils ERP online in a browser cannot reach a USB reader by itself: online, use the free Daffodils Biometric Connector (next section).',
      },
      {
        title: 'USB fingerprint reader with Daffodils ERP online — Daffodils Biometric Connector',
        steps: [
          { n:1, text:'On the Windows computer with the reader: install ZKTeco\'s driver once (ZKFinger SDK 5, 64-bit), then plug the reader in' },
          { n:2, text:'Attendance Tracker → Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader → Download the connector, and run it. If Windows says "Windows protected your PC": More info → Run anyway' },
          { n:3, text:'The connector\'s set-up asks for the server address shown on that page (https://ilmforge-erp.onrender.com) and an admin\'s email and password: it pairs the computer by itself. The page says "paired" within seconds' },
          { n:4, text:'In the connector: Enrol fingerprints → find the person → Enrol → press the same finger three times. Then open Attendance and leave it open in school hours' },
          { n:5, text:'Each press marks attendance in Daffodils ERP within seconds. With no internet, presses are kept on that computer and sent by themselves when it comes back' },
        ],
        note: 'The Machines tab shows the connector as a card: Connected, Reader unplugged or Last heard. The same connector reads visitors\' fingerprints on the Visitor Desk. Every step, with pictures of what to press: Setup guide (PDF) on the same page.',
        warning: 'Keep that computer switched on in school hours, set to never sleep, and the connector open.',
      },
    ],
  },

  /* ──────────────────────────────────────────
     10. SETTINGS
  ────────────────────────────────────────── */
  {
    id: 'settings',
    icon: '⚙️',
    color: '#475569',
    title: 'Settings & Administration',
    desc: 'School profile, DB backup, SOPs, biometric, admin roles',
    chapters: [
      {
        title: 'School Profile',
        steps: [
          { n:1, text:'Settings → School Profile' },
          { n:2, text:'Name, address, city, phone (03XXXXXXXXX), email, website' },
          { n:3, text:'Upload a logo and choose a theme color (9 presets or custom)' },
          { n:4, text:'Set the current session (2025-2026) and currency (Rs. / PKR)' },
          { n:5, text:'Save → branding is applied to all documents (vouchers, cards, reports)' },
        ],
      },
      {
        title: 'Database Backup',
        steps: [
          { n:1, text:'Settings → Backup → "Create Backup Now"' },
          { n:2, text:'Download the full database snapshot (JSON/SQL) — store it in a safe location' },
          { n:3, text:'Scheduled automatic backups can be set to run daily or weekly' },
          { n:4, text:'Use "Restore" to load a backup back in (be careful — this replaces current data)' },
          { n:5, text:'Take a backup before every major operation (promotion, session close)' },
        ],
        warning: 'Restoring overwrites current data — take a backup of the current data before restoring.',
      },
      {
        title: 'SOPs, Biometric & Admin Roles',
        steps: [
          { n:1, text:'SOPs: Settings → SOPs → store standard operating procedure documents' },
          { n:2, text:'Biometric: Attendance Tracker → Fingerprint Machines connects ZKTeco machines, links their users and keeps fingerprints (see Attendance Devices)' },
          { n:3, text:'Admin Roles: create multiple admins with scoped permissions' },
          { n:4, text:'Audit log: tracks which user changed what — for accountability' },
          { n:5, text:'Users: reset password, deactivate, re-assign roles' },
        ],
      },
    ],
  },
];

/* ═══════════════════════════════════════════════════════════
   ROLE QUICK START (6 roles)
═══════════════════════════════════════════════════════════ */
const ROLE_QUICK_START = [
  { role: 'Admin',      color: '#0F766E', path: '/dashboard',           bullets: ['Start with the Smart Workflow Hub', 'Configure classes, fees, and staff', 'Manage settings and portals'] },
  { role: 'Accountant', color: '#1D4ED8', path: '/accountant-portal',   bullets: ['Collect and post fees (POS)', 'Track defaulters and reminders', 'Run the daily balance sheet'] },
  { role: 'Teacher',    color: '#7C3AED', path: '/teacher-portal',      bullets: ['Mark attendance', 'Enter marks and homework diary', 'Share class materials'] },
  { role: 'Parent',     color: '#D97706', path: '/parent-portal',       bullets: ['View your child\'s fees and dues', 'Track attendance and results', 'Top up the wallet, read notices'] },
  { role: 'Student',    color: '#0891B2', path: '/student-portal',      bullets: ['Check homework and results', 'View timetable and announcements', 'View attendance'] },
  { role: 'Gatekeeper', color: '#B91C1C', path: '/gatekeeper-portal',   bullets: ['Barcode attendance only', 'Verify QR gate passes', 'Live daily entry log'] },
];

/* ═══════════════════════════════════════════════════════════
   OPERATIONAL CHECKLIST (8 items)
═══════════════════════════════════════════════════════════ */
const OPERATIONAL_CHECKLIST = [
  'School Profile complete — logo, address, phone (03XXXXXXXXX), session 2025-2026',
  'All classes and sections created, with class teachers assigned',
  'Fee structure set for every class (Tuition Rs. 3,500, Admission Rs. 5,000, etc.)',
  'Bank details configured for vouchers (HBL / UBL account + branch)',
  'Staff added with roles — at least one accountant and teachers',
  'Portal credentials generated and sent via email/SMS (parents + staff)',
  'SMS/WhatsApp/Email (Brevo) gateway test message delivered successfully',
  'First database backup taken (Settings → Backup) and stored in a safe location',
];

/* ═══════════════════════════════════════════════════════════
   COMPONENTS
═══════════════════════════════════════════════════════════ */
function Step({ n, text }) {
  return (
    <div style={{ display:'flex', gap:10, marginBottom:8, alignItems:'flex-start' }}>
      <div style={{ width:24, height:24, borderRadius:'50%', background:'#0F766E', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:800, fontSize:11, flexShrink:0, marginTop:1 }}>
        {n}
      </div>
      <span style={{ fontSize:13.5, color:'#374151', lineHeight:1.6 }}>{text}</span>
    </div>
  );
}

/* Signed-in admins get the template with their own classes filled in; anyone
   else (or if the server is unreachable) gets the blank copy on the website. */
function TemplateDownload({ kind }) {
  const [busy, setBusy] = useState(false);
  const get = async () => {
    setBusy(true);
    if (kind === 'history') {
      // Lists the school's own students and staff, so there is no public copy.
      try {
        const res = await api.get('/history/template', { responseType: 'blob' });
        const href = URL.createObjectURL(res.data);
        const a = document.createElement('a');
        a.href = href; a.download = 'past-records.xlsx';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(href), 2000);
        toast.success('Past records template downloaded');
      } catch {
        toast.error('Sign in as the school admin and open Settings → Past Records to download it.');
      } finally { setBusy(false); }
      return;
    }
    try {
      const res = await api.get('/bulk/template', { responseType: 'blob' });
      const href = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = href; a.download = 'ilmforge-import-template.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(href), 2000);
      toast.success('Template downloaded — your classes are filled in');
    } catch {
      const a = document.createElement('a');
      a.href = '/IlmForge-Import-Template.xlsx'; a.download = 'IlmForge-Import-Template.xlsx';
      document.body.appendChild(a); a.click(); a.remove();
      toast.success('Blank template downloaded');
    } finally { setBusy(false); }
  };
  return (
    <button type="button" onClick={get} disabled={busy}
      style={{ display:'inline-flex', alignItems:'center', gap:8, margin:'6px 0 4px', padding:'9px 16px', borderRadius:8, border:'none', background:'#15803D', color:'#fff', fontWeight:700, fontSize:13, cursor: busy ? 'wait' : 'pointer' }}>
      <Download size={15} /> {busy ? 'Preparing…' : kind === 'history' ? 'Download past records template' : 'Download template'}
    </button>
  );
}

function Chapter({ chapter, defaultOpen }) {
  const [open, setOpen] = useState(defaultOpen || false);
  return (
    <div style={{ border:'1px solid #E5E7EB', borderRadius:10, marginBottom:10, overflow:'hidden' }}>
      <button onClick={()=>setOpen(o=>!o)}
        style={{ width:'100%', display:'flex', alignItems:'center', justifyContent:'space-between', padding:'14px 18px', background:open?'#F0FDF9':'#FAFAFA', border:'none', cursor:'pointer', textAlign:'left' }}>
        <span style={{ fontWeight:700, fontSize:14, color:'#1E3A5F' }}>{chapter.title}</span>
        {open ? <ChevronDown size={16} color="#0F766E"/> : <ChevronRight size={16} color="#6B7280"/>}
      </button>
      {open && (
        <div style={{ padding:'16px 20px', borderTop:'1px solid #E5E7EB' }}>
          {chapter.steps && chapter.steps.map(s => <Step key={s.n} {...s}/>)}
          {chapter.download && <TemplateDownload kind={chapter.download === 'history' ? 'history' : 'records'} />}

          {chapter.isTable && chapter.content && (
            <div style={{ overflowX:'auto', marginTop:6 }}>
              <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                <thead>
                  <tr style={{ background:'#F0FDF9' }}>
                    {['Role','Username / Login ID','Default Password','Example'].map(h=>(
                      <th key={h} style={{ padding:'8px 12px', textAlign:'left', fontWeight:700, color:'#0F766E', borderBottom:'2px solid #CCFBF1' }}>{h}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {chapter.content.map((row,i)=>(
                    <tr key={i} style={{ background:i%2===0?'#fff':'#F8FAFC' }}>
                      <td style={{ padding:'8px 12px', fontWeight:700, color:'#1E3A5F', borderBottom:'1px solid #E5E7EB' }}>{row.role}</td>
                      <td style={{ padding:'8px 12px', color:'#374151', borderBottom:'1px solid #E5E7EB' }}>{row.username}</td>
                      <td style={{ padding:'8px 12px', borderBottom:'1px solid #E5E7EB' }}>
                        <span style={{ fontFamily:'monospace', fontWeight:700, background:'#F0FDF9', color:'#0F766E', padding:'2px 8px', borderRadius:4 }}>{row.password}</span>
                      </td>
                      <td style={{ padding:'8px 12px', fontFamily:'monospace', fontSize:12, color:'#6B7280', borderBottom:'1px solid #E5E7EB' }}>{row.example}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {chapter.note && (
            <div style={{ background:'#EFF6FF', border:'1px solid #BFDBFE', borderRadius:8, padding:'10px 14px', marginTop:12, display:'flex', gap:8, alignItems:'flex-start' }}>
              <Info size={14} color="#2563EB" style={{ flexShrink:0, marginTop:1 }}/>
              <span style={{ fontSize:12.5, color:'#1D4ED8', lineHeight:1.5 }}><strong>Note:</strong> {chapter.note}</span>
            </div>
          )}
          {chapter.warning && (
            <div style={{ background:'#FFF7ED', border:'1px solid #FED7AA', borderRadius:8, padding:'10px 14px', marginTop:12, display:'flex', gap:8, alignItems:'flex-start' }}>
              <AlertTriangle size={14} color="#C2410C" style={{ flexShrink:0, marginTop:1 }}/>
              <span style={{ fontSize:12.5, color:'#9A3412', lineHeight:1.5 }}><strong>Warning:</strong> {chapter.warning}</span>
            </div>
          )}
          {chapter.tip && (
            <div style={{ background:'#F0FDF9', border:'1px solid #CCFBF1', borderRadius:8, padding:'10px 14px', marginTop:12, display:'flex', gap:8, alignItems:'flex-start' }}>
              <CheckCircle size={14} color="#0D9488" style={{ flexShrink:0, marginTop:1 }}/>
              <span style={{ fontSize:12.5, color:'#0F766E', lineHeight:1.5 }}>💡 <strong>Tip:</strong> {chapter.tip}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════
   MAIN PAGE
═══════════════════════════════════════════════════════════ */
export default function UserManualPage() {
  const [search, setSearch]     = useState('');
  const [showDemo, setShowDemo] = useState(false);
  const [checked, setChecked]   = useState({});

  // Opened at a section (e.g. /manual#sql-server from This Computer).
  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return undefined;
    const t = setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 200);
    return () => clearTimeout(t);
  }, []);

  const toggleCheck = (i) => setChecked(c => ({ ...c, [i]: !c[i] }));
  const doneCount = OPERATIONAL_CHECKLIST.filter((_, i) => checked[i]).length;

  const filteredSections = SECTIONS.map(sec => ({
    ...sec,
    chapters: sec.chapters.filter(ch =>
      !search ||
      ch.title.toLowerCase().includes(search.toLowerCase()) ||
      ch.steps?.some(s => s.text.toLowerCase().includes(search.toLowerCase())) ||
      ch.note?.toLowerCase().includes(search.toLowerCase()) ||
      ch.tip?.toLowerCase().includes(search.toLowerCase()) ||
      ch.warning?.toLowerCase().includes(search.toLowerCase())
    )
  })).filter(sec => !search || sec.chapters.length > 0);

  return (
    <div className="page-content fade-up" id="user-manual">

      {/* ── Header ── */}
      <div style={{ background:'linear-gradient(135deg,#0F4C45,#0F766E)', borderRadius:16, padding:'28px 32px', marginBottom:20, color:'#fff' }}>
        <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', flexWrap:'wrap', gap:12 }}>
          <div style={{ display:'flex', alignItems:'center', gap:14 }}>
            <div style={{ fontSize:40 }}>📖</div>
            <div>
              <h1 style={{ margin:0, fontSize:24, fontWeight:900, display:'flex', alignItems:'center', gap:10 }}>
                Daffodils ERP User Manual
                <span style={{ background:'rgba(255,255,255,0.2)', padding:'3px 12px', borderRadius:99, fontSize:13, fontWeight:800 }}>v3.4</span>
              </h1>
              <p style={{ margin:'4px 0 0', opacity:0.8, fontSize:13 }}>11 sections · 60+ chapters · BISE cards · POS · Homework Diary · 12-step demo script</p>
            </div>
          </div>
          <div style={{ display:'flex', gap:8, flexWrap:'wrap' }}>
            <button onClick={()=>setShowDemo(d=>!d)}
              style={{ background:'#f59e0b', border:'none', color:'#fff', padding:'8px 16px', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:700, display:'flex', alignItems:'center', gap:6 }}>
              <PlayCircle size={14}/> Demo Script
            </button>
            <button onClick={()=>window.print()}
              style={{ background:'rgba(255,255,255,0.15)', border:'1px solid rgba(255,255,255,0.3)', color:'#fff', padding:'8px 16px', borderRadius:8, cursor:'pointer', fontSize:13, fontWeight:600, display:'flex', alignItems:'center', gap:6 }}>
              <Printer size={14}/> Print Manual
            </button>
          </div>
        </div>
        <div style={{ display:'flex', gap:8, marginTop:16, flexWrap:'wrap' }}>
          {['🔄 Workflow Hub','Admission','Fees','BISE Result Card','Homework Diary','POS','Parent Wallet','Admin Permissions','Website Mgmt','Online Payment'].map(tag => (
            <span key={tag} style={{ background:'rgba(255,255,255,0.15)', padding:'3px 10px', borderRadius:99, fontSize:11.5, fontWeight:600 }}>{tag}</span>
          ))}
        </div>
      </div>

      {/* ── Demo Script Panel ── */}
      {showDemo && (
        <div style={{ background:'#fff', border:'2px solid #f59e0b', borderRadius:12, padding:20, marginBottom:20 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:14 }}>
            <div style={{ fontSize:15, fontWeight:800, color:'#92400e', display:'flex', alignItems:'center', gap:8 }}>
              <Star size={16} color="#f59e0b"/> Client Demo Script — 12 steps · ~26 minutes
            </div>
            <button onClick={()=>setShowDemo(false)} style={{ border:'none', background:'none', cursor:'pointer', color:'#94a3b8', fontSize:18 }}>×</button>
          </div>
          <div style={{ display:'grid', gap:8 }}>
            {DEMO_SCRIPT.map(d => (
              <div key={d.step} style={{ display:'flex', gap:12, alignItems:'flex-start', padding:'10px 14px', background:'#fffbeb', border:'1px solid #fde68a', borderRadius:8 }}>
                <div style={{ width:28, height:28, borderRadius:'50%', background:'#f59e0b', color:'#fff', display:'flex', alignItems:'center', justifyContent:'center', fontWeight:800, fontSize:12, flexShrink:0 }}>{d.step}</div>
                <div style={{ flex:1 }}>
                  <div style={{ fontWeight:700, fontSize:13.5, color:'#92400e' }}>{d.action}</div>
                  <div style={{ fontSize:12.5, color:'#374151', marginTop:2 }}>{d.detail}</div>
                </div>
                <div style={{ fontSize:11, fontWeight:700, color:'#d97706', background:'#fef3c7', padding:'3px 8px', borderRadius:99, flexShrink:0 }}>⏱ {d.time}</div>
              </div>
            ))}
          </div>
          <div style={{ marginTop:12, padding:'10px 14px', background:'#ecfdf5', border:'1px solid #a7f3d0', borderRadius:8, fontSize:12.5, color:'#065f46' }}>
            💡 <strong>Demo Tip:</strong> Show the Workflow Hub first — clients immediately understand how the system flows. Then run the live admission wizard (camera photo) — it makes the strongest impression.
          </div>
        </div>
      )}

      {/* ── Search ── */}
      <div style={{ position:'relative', marginBottom:20 }}>
        <Search size={16} style={{ position:'absolute', left:14, top:'50%', transform:'translateY(-50%)', color:'#94A3B8' }}/>
        <input aria-label="Search the user manual" className="form-input" style={{ paddingLeft:42, fontSize:14, height:46, width:'100%' }}
          placeholder="Search any feature, step, or topic (e.g. voucher, attendance, wallet)..."
          value={search} onChange={e=>setSearch(e.target.value)}/>
      </div>

      {/* ── Role Cards ── */}
      {!search && (
        <div style={{ background:'#fff', border:'1px solid #E5E7EB', borderRadius:14, padding:'16px', marginBottom:20 }}>
          <div style={{ fontSize:15, fontWeight:800, color:'#1E3A5F', marginBottom:12, display:'flex', alignItems:'center', gap:8 }}>
            <Users size={16} color="#0F766E"/> Role Quick Start
          </div>
          <div style={{ display:'grid', gridTemplateColumns:'repeat(auto-fit,minmax(220px,1fr))', gap:10 }}>
            {ROLE_QUICK_START.map(item => (
              <a key={item.role} href={item.path}
                style={{ border:`1px solid ${item.color}30`, background:`${item.color}10`, borderRadius:10, padding:'12px 14px', textDecoration:'none' }}>
                <div style={{ fontSize:13.5, fontWeight:800, color:item.color, marginBottom:6 }}>{item.role}</div>
                {item.bullets.map(b => (
                  <div key={b} style={{ fontSize:12, color:'#334155', lineHeight:1.5 }}>• {b}</div>
                ))}
              </a>
            ))}
          </div>
        </div>
      )}

      {/* ── Operational Checklist ── */}
      {!search && (
        <div style={{ background:'#fff', border:'1px solid #E5E7EB', borderRadius:14, padding:'16px', marginBottom:20 }}>
          <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', marginBottom:12, flexWrap:'wrap', gap:8 }}>
            <div style={{ fontSize:15, fontWeight:800, color:'#1E3A5F', display:'flex', alignItems:'center', gap:8 }}>
              <ClipboardCheck size={16} color="#0F766E"/> System Readiness Checklist
            </div>
            <span style={{ background:doneCount===OPERATIONAL_CHECKLIST.length?'#DCFCE7':'#F0FDF9', color:doneCount===OPERATIONAL_CHECKLIST.length?'#166534':'#0F766E', padding:'3px 12px', borderRadius:99, fontSize:12.5, fontWeight:800 }}>
              {doneCount} / {OPERATIONAL_CHECKLIST.length} done
            </span>
          </div>
          <div style={{ display:'grid', gap:8 }}>
            {OPERATIONAL_CHECKLIST.map((item, i) => (
              <label key={i} style={{ display:'flex', gap:10, alignItems:'flex-start', padding:'10px 12px', background:checked[i]?'#F0FDF9':'#F8FAFC', border:`1px solid ${checked[i]?'#CCFBF1':'#E5E7EB'}`, borderRadius:8, cursor:'pointer' }}>
                <input type="checkbox" checked={!!checked[i]} onChange={()=>toggleCheck(i)} style={{ marginTop:2, width:16, height:16, accentColor:'#0F766E', flexShrink:0 }}/>
                <span style={{ fontSize:13, color:checked[i]?'#0F766E':'#374151', lineHeight:1.5, textDecoration:checked[i]?'line-through':'none' }}>{item}</span>
              </label>
            ))}
          </div>
        </div>
      )}

      {/* ── Section Nav Pills ── */}
      {!search && (
        <div style={{ display:'flex', gap:8, flexWrap:'wrap', marginBottom:24 }}>
          {SECTIONS.map(sec => (
            <a key={sec.id} href={`#${sec.id}`}
              style={{ display:'flex', alignItems:'center', gap:6, padding:'7px 14px', borderRadius:99, background:`${sec.color}15`, border:`1px solid ${sec.color}30`, color:sec.color, textDecoration:'none', fontSize:12.5, fontWeight:700 }}>
              {sec.icon} {sec.title}
            </a>
          ))}
        </div>
      )}

      {/* ── Content ── */}
      {filteredSections.map(sec => (
        <div key={sec.id} id={sec.id} style={{ marginBottom:32 }}>
          <div style={{ display:'flex', alignItems:'center', gap:12, marginBottom:16, paddingBottom:12, borderBottom:`3px solid ${sec.color}` }}>
            <div style={{ width:42, height:42, borderRadius:11, background:`${sec.color}15`, display:'flex', alignItems:'center', justifyContent:'center', fontSize:22 }}>
              {sec.icon}
            </div>
            <div>
              <h2 style={{ margin:0, fontSize:17, fontWeight:800, color:'#1E3A5F' }}>{sec.title}</h2>
              <p style={{ margin:0, fontSize:12.5, color:'#6B7280' }}>{sec.desc}</p>
            </div>
            <span style={{ marginLeft:'auto', background:`${sec.color}15`, color:sec.color, padding:'3px 10px', borderRadius:99, fontSize:12, fontWeight:700 }}>
              {sec.chapters.length} chapters
            </span>
          </div>
          {sec.chapters.map((ch,i) => <Chapter key={i} chapter={ch} defaultOpen={i===0 && !search}/>)}
        </div>
      ))}

      {filteredSections.length === 0 && (
        <div style={{ textAlign:'center', padding:'40px 20px', color:'#94A3B8', fontSize:14 }}>
          No results found for "<strong>{search}</strong>". Try a different keyword.
        </div>
      )}

      {/* ── Footer ── */}
      <div style={{ background:'#F8FAFC', border:'1px solid #E5E7EB', borderRadius:12, padding:'20px 24px', textAlign:'center', marginTop:16 }}>
        <div style={{ fontSize:20, marginBottom:6 }}>🎓 <PkFlag size={22} style={{ verticalAlign: '-3px' }} /></div>
        <div style={{ fontWeight:800, color:'#1E3A5F', fontSize:15 }}>Daffodils Foundation ERP</div>
        <div style={{ fontSize:12, color:'#6B7280', marginTop:6 }}>
          Pakistan's #1 School ERP · Made in Pakistan · Live: <strong>https://ilmforge-erp.vercel.app</strong>
        </div>
        <div style={{ fontSize:12, color:'#6B7280', marginTop:4 }}>
          Support: interface_alerts@carecloud.com · Version 3.4
        </div>
      </div>

      <style>{`
        @media print {
          .sidebar, .top-header, .app-header { display: none !important; }
          .main-wrapper { margin-left: 0 !important; }
          button { display: none !important; }
          body { font-size: 11pt; }
        }
      `}</style>
    </div>
  );
}
