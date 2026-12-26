import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'react-hot-toast';
import React from 'react';
import PWAInstallPrompt from './components/PWAInstallPrompt';
import OfflineStatus from './components/OfflineStatus';
import UpdateBanner from './components/UpdateBanner';
import useAuthStore from './store/auth.store';
import { localServer } from './utils/desktop';
import { PageErrorBoundary } from './components/ErrorBoundary';
import PageLoader from './components/PageLoader';
import { lazyPage } from './utils/lazyPage';
import { RouteSeo } from './utils/seo';
import VoiceControl from './voice/VoiceControl';
import { DialogHost } from './components/ui/dialogs';
const AdminLayout = lazyPage(() => import('./layouts/AdminLayout'));
import LandingPage from './pages/public/LandingPage';
const PublicAdmissionPage = lazyPage(() => import('./pages/public/PublicAdmissionPage'));
const SchoolHomePage = lazyPage(() => import('./pages/public/SchoolHomePage'));
const PublicFeeVoucherPage = lazyPage(() => import('./pages/public/PublicFeeVoucherPage'));
import LoginPage from './pages/auth/LoginPage';
const BrandedLoginPage = lazyPage(() => import('./pages/auth/BrandedLoginPage'));
const RegisterPage = lazyPage(() => import('./pages/auth/RegisterPage'));
const VerifyPhonePage = lazyPage(() => import('./pages/auth/VerifyPhonePage'));
const ForgotPasswordPage = lazyPage(() => import('./pages/auth/ForgotPasswordPage'));
const ResetPasswordPage = lazyPage(() => import('./pages/auth/ResetPasswordPage'));
const ForcePasswordChangePage = lazyPage(() => import('./pages/auth/ForcePasswordChangePage'));
const OnboardingPage = lazyPage(() => import('./pages/auth/OnboardingPage'));
const DashboardPage = lazyPage(() => import('./pages/dashboard/DashboardPage'));
const StudentsPage = lazyPage(() => import('./pages/students/StudentsPage'));
const StudentProfilePage = lazyPage(() => import('./pages/students/StudentProfilePage'));
const BirthdaysPage = lazyPage(() => import('./pages/students/BirthdaysPage'));
const ParentsPage = lazyPage(() => import('./pages/students/ParentsPage'));
const AdmissionsPage = lazyPage(() => import('./pages/admission/AdmissionsPage'));
const AdmissionWizardPage = lazyPage(() => import('./pages/admission/AdmissionWizardPage'));
const ChatPage = lazyPage(() => import('./pages/chat/ChatPage'));
const MessengerShell = lazyPage(() => import('./pages/chat/MessengerShell'));
const StudentsHub = lazyPage(() => import('./pages/hub/StudentsHub'));
const StaffHub = lazyPage(() => import('./pages/hub/StaffHub'));
const ParentsHub = lazyPage(() => import('./pages/hub/ParentsHub'));
const AcademicsHub = lazyPage(() => import('./pages/hub/AcademicsHub'));
const AttendanceHub = lazyPage(() => import('./pages/hub/AttendanceHub'));
const ExamsHub = lazyPage(() => import('./pages/hub/ExamsHub'));
const FeesHub = lazyPage(() => import('./pages/hub/FeesHub'));
const PayrollHub = lazyPage(() => import('./pages/hub/PayrollHub'));
const CommunicationHub = lazyPage(() => import('./pages/hub/CommunicationHub'));
const OperationsHub = lazyPage(() => import('./pages/hub/OperationsHub'));
const SettingsHub = lazyPage(() => import('./pages/hub/SettingsHub'));
const AttendanceFlowPage = lazyPage(() => import('./pages/attendance/AttendanceFlowPage'));
const AdmissionInquiriesPage = lazyPage(() => import('./pages/admission/AdmissionInquiriesPage'));
const FeeDashboardPage = lazyPage(() => import('./pages/fees/FeeDashboardPage'));
const FeeCollectionPage = lazyPage(() => import('./pages/fees/FeeCollectionPage'));
const FeeGeneratePage = lazyPage(() => import('./pages/fees/FeeGeneratePage'));
const FeeDefaultersPage = lazyPage(() => import('./pages/fees/FeeDefaultersPage'));
const FeeRegisterPage = lazyPage(() => import('./pages/fees/FeeRegisterPage'));
const FeeChallansPage = lazyPage(() => import('./pages/fees/FeeChallansPage'));
const RollNumbersPage = lazyPage(() => import('./pages/students/RollNumbersPage'));
const AttendanceRegisterPage = lazyPage(() => import('./pages/attendance/AttendanceRegisterPage'));
const FeeStructurePage = lazyPage(() => import('./pages/fees/FeeStructurePage'));
const AttendancePage = lazyPage(() => import('./pages/attendance/AttendancePage'));
const AttendanceHubPage = lazyPage(() => import('./pages/attendance/AttendanceHubPage'));
const BarcodeScanPage = lazyPage(() => import('./pages/attendance/BarcodeScanPage'));
const AttendanceReportPage = lazyPage(() => import('./pages/attendance/AttendanceReportPage'));
const StaffAttendancePage = lazyPage(() => import('./pages/attendance/StaffAttendancePage'));
const StaffPage = lazyPage(() => import('./pages/staff/StaffPage'));
const StaffFormPage = lazyPage(() => import('./pages/staff/StaffFormPage'));
const DepartmentsPage = lazyPage(() => import('./pages/staff/DepartmentsPage'));
const StaffBirthdaysPage = lazyPage(() => import('./pages/staff/StaffBirthdaysPage'));
const NotFoundPage = lazyPage(() => import('./pages/NotFoundPage'));
const SalaryPage = lazyPage(() => import('./pages/salary/SalaryPage'));
const ExamsPage = lazyPage(() => import('./pages/exams/ExamsPage'));
const ExamMarksPage = lazyPage(() => import('./pages/exams/ExamMarksPage'));
const ExamResultsPage = lazyPage(() => import('./pages/exams/ExamResultsPage'));
const ExpensesPage = lazyPage(() => import('./pages/expenses/ExpensesPage'));
const StockPage = lazyPage(() => import('./pages/stock/StockPage'));
const TransportPage = lazyPage(() => import('./pages/transport/TransportPage'));
const TimetablePage = lazyPage(() => import('./pages/timetable/TimetablePage'));
const NotificationsPage = lazyPage(() => import('./pages/notifications/NotificationsPage'));
const SMSPage = lazyPage(() => import('./pages/notifications/SMSPage'));
const WhatsAppPage = lazyPage(() => import('./pages/notifications/WhatsAppPage'));
const ReportsPage = lazyPage(() => import('./pages/reports/ReportsPage'));
const ComplaintsPage = lazyPage(() => import('./pages/complaints/ComplaintsPage'));
const ClassesPage = lazyPage(() => import('./pages/settings/ClassesPage'));
const SessionsPage = lazyPage(() => import('./pages/settings/SessionsPage'));
const SMSTemplatesPage = lazyPage(() => import('./pages/settings/SMSTemplatesPage'));
const ChannelSettingsPage = lazyPage(() => import('./pages/settings/ChannelSettingsPage'));
const AiKeysPage = lazyPage(() => import('./pages/settings/AiKeysPage'));
const AutomationPage = lazyPage(() => import('./pages/settings/AutomationPage'));
const CampusesPage = lazyPage(() => import('./pages/settings/CampusesPage'));
const AdminsPage = lazyPage(() => import('./pages/settings/AdminsPage'));
const NoticeboardPage = lazyPage(() => import('./pages/settings/NoticeboardPage'));
const PaymentSettingsPage = lazyPage(() => import('./pages/settings/PaymentSettingsPage'));
const ProfilePage = lazyPage(() => import('./pages/settings/ProfilePage'));
const SchoolProfilePage = lazyPage(() => import('./pages/settings/SchoolProfilePage'));
const PortalLinksPage = lazyPage(() => import('./pages/settings/PortalLinksPage'));
const CertificatesPage = lazyPage(() => import('./pages/certificates/CertificatesPage'));
const IDCardsPage = lazyPage(() => import('./pages/idcards/IDCardsPage'));
const FamilyVoucherPage = lazyPage(() => import('./pages/fees/FamilyVoucherPage'));
const ExamSettingsPage = lazyPage(() => import('./pages/settings/ExamSettingsPage'));
const BiometricSettingsPage = lazyPage(() => import('./pages/settings/BiometricSettingsPage'));
const ThermalPrinterPage = lazyPage(() => import('./pages/settings/ThermalPrinterPage'));
const ThemeSettingsPage = lazyPage(() => import('./pages/settings/ThemeSettingsPage'));
const OnlineClassesPage = lazyPage(() => import('./pages/academics/OnlineClassesPage'));
const StudyMaterialsPage = lazyPage(() => import('./pages/academics/StudyMaterialsPage'));
const EmailManagementPage = lazyPage(() => import('./pages/email/EmailManagementPage'));
const GeneralSettingsPage = lazyPage(() => import('./pages/settings/GeneralSettingsPage'));
const WebsiteSettingsPage = lazyPage(() => import('./pages/settings/WebsiteSettingsPage'));
const LeavePage = lazyPage(() => import('./pages/leaves/LeavePage'));
const AnnouncementsPage = lazyPage(() => import('./pages/announcements/AnnouncementsPage'));
const VideoTutorialsPage = lazyPage(() => import('./pages/tutorials/VideoTutorialsPage'));
const PortalManagementPage = lazyPage(() => import('./pages/portal/PortalManagementPage'));
const UserManualPage = lazyPage(() => import('./pages/manual/UserManualPage'));
const ParentPortalPage = lazyPage(() => import('./pages/portal/ParentPortalPage'));
const TeacherPortalPage = lazyPage(() => import('./pages/portal/TeacherPortalPage'));
const StudentPortalPage = lazyPage(() => import('./pages/portal/StudentPortalPage'));
const AccountantPortalPage = lazyPage(() => import('./pages/portal/AccountantPortalPage'));
const GatekeeperPortalPage = lazyPage(() => import('./pages/portal/GatekeeperPortalPage'));
const HolidayCalendarPage = lazyPage(() => import('./pages/calendar/HolidayCalendarPage'));
const BehaviourPage = lazyPage(() => import('./pages/behaviour/BehaviourPage'));
const QuizPage = lazyPage(() => import('./pages/quiz/QuizPage'));
const SubjectsPage = lazyPage(() => import('./pages/settings/SubjectsPage'));
const AccountingPage = lazyPage(() => import('./pages/accounting/AccountingPage'));
const LoanManagementPage = lazyPage(() => import('./pages/salary/LoanManagementPage'));
const ExaminationSlipPage = lazyPage(() => import('./pages/exams/ExaminationSlipPage'));
const TaskManagementPage = lazyPage(() => import('./pages/tasks/TaskManagementPage'));
const TestManagementPage = lazyPage(() => import('./pages/exams/TestManagementPage'));
const ReportingAreaPage = lazyPage(() => import('./pages/reports/ReportingAreaPage'));
const DiscountedStudentsPage = lazyPage(() => import('./pages/fees/DiscountedStudentsPage'));
const FeeIncrementPage = lazyPage(() => import('./pages/fees/FeeIncrementPage'));
const AttendanceAwardsPage = lazyPage(() => import('./pages/attendance/AttendanceAwardsPage'));
const FeatureMatrixPage = lazyPage(() => import('./pages/governance/FeatureMatrixPage'));
const MentorAIToolsPage = lazyPage(() => import('./pages/ai/MentorAIToolsPage'));
const HeadOfficeSupportPage = lazyPage(() => import('./pages/support/HeadOfficeSupportPage'));
const AuditLogsPage = lazyPage(() => import('./pages/settings/AuditLogsPage'));
const StaffAppraisalsPage = lazyPage(() => import('./pages/staff/StaffAppraisalsPage'));
const PermissionsMatrixPage = lazyPage(() => import('./pages/settings/PermissionsMatrixPage'));
const StudentPromotionPage = lazyPage(() => import('./pages/students/StudentPromotionPage'));
const PeriodAttendancePage = lazyPage(() => import('./pages/attendance/PeriodAttendancePage'));
const PaymentTransactionsPage = lazyPage(() => import('./pages/payments/PaymentTransactionsPage'));
const PushManagementPage = lazyPage(() => import('./pages/push/PushManagementPage'));


// EXISTS
const WorkflowHub = lazyPage(() => import('./pages/hub/WorkflowHub'));
const PlatformControlPage = lazyPage(() => import('./pages/platform/PlatformControlPage'));
const SuspendedPage = lazyPage(() => import('./pages/public/SuspendedPage'));
const StudentAttendanceCalendarPage = lazyPage(() => import('./pages/reports/StudentAttendanceCalendarPage'));
const AdmissionFormPrintPage = lazyPage(() => import('./pages/admission/AdmissionFormPrintPage'));
const AcademicCalendarPage = lazyPage(() => import('./pages/calendar/AcademicCalendarPage'));
const ReportsHubPage = lazyPage(() => import('./pages/reports/ReportsHubPage'));
const BISEResultCardPage = lazyPage(() => import('./pages/exams/BISEResultCardPage'));
const StudentInfoReportsPage = lazyPage(() => import('./pages/students/StudentInfoReportsPage'));
const HomeworkDiaryPage = lazyPage(() => import('./pages/homework/HomeworkDiaryPage'));
const ParentWalletPage = lazyPage(() => import('./pages/fees/ParentWalletPage'));
const POSPage = lazyPage(() => import('./pages/stock/POSPage'));
const WebsiteManagementPage = lazyPage(() => import('./pages/settings/WebsiteManagementPage'));
const LibraryPage = lazyPage(() => import('./pages/library/LibraryPage'));
const PTMSchedulerPage = lazyPage(() => import('./pages/academics/PTMSchedulerPage'));
const AlumniPage = lazyPage(() => import('./pages/students/AlumniPage'));
const EventsPage = lazyPage(() => import('./pages/operations/EventsPage'));
const FeeBarcodeCollectionPage = lazyPage(() => import('./pages/fees/FeeBarcodeCollectionPage'));
const DailyBalancesheetPage = lazyPage(() => import('./pages/accounting/DailyBalancesheetPage'));
const AttendanceDeficitPage = lazyPage(() => import('./pages/attendance/AttendanceDeficitPage'));
// Previously unrouted — now wired
const BackupPage = lazyPage(() => import('./pages/backup/BackupPage'));
const DesktopPage = lazyPage(() => import('./pages/settings/DesktopPage'));
const LicenseRenewalPage = lazyPage(() => import('./pages/settings/LicenseRenewalPage'));
const AdmissionCRMPage = lazyPage(() => import('./pages/crm/AdmissionCRMPage'));
const GatePassPage = lazyPage(() => import('./pages/gatepass/GatePassPage'));
const SOPsPage = lazyPage(() => import('./pages/sops/SOPsPage'));
const RecordsImportExportPage = lazyPage(() => import('./pages/students/RecordsImportExportPage'));
const RegisterFromPhotosPage = lazyPage(() => import('./pages/students/RegisterFromPhotosPage'));
const VisitorDeskPage = lazyPage(() => import('./pages/visitors/VisitorDeskPage'));
const DuplicateStudentsPage = lazyPage(() => import('./pages/students/DuplicateStudentsPage'));
const VisitorKioskPage = lazyPage(() => import('./pages/visitors/VisitorKioskPage'));
const HistoryImportPage = lazyPage(() => import('./pages/students/HistoryImportPage'));
const RoboBuddyPage = lazyPage(() => import('./pages/robobuddy/RoboBuddyPage'));
const FeeInvoicesManagePage = lazyPage(() => import('./pages/fees/FeeInvoicesManagePage'));

// v3.7 new modules
const LessonPlanPage = lazyPage(() => import('./pages/academics/LessonPlanPage'));
const SchemeOfStudiesPage = lazyPage(() => import('./pages/academics/SchemeOfStudiesPage'));
const AcademicCalendarNewPage = lazyPage(() => import('./pages/academics/AcademicCalendarPage'));
const PayrollPage = lazyPage(() => import('./pages/staff/PayrollPage'));
const FeeCollectionReportPage = lazyPage(() => import('./pages/fees/FeeCollectionReportPage'));
// v3.8 new modules
const WorksheetGeneratorPage = lazyPage(() => import('./pages/academics/WorksheetGeneratorPage'));
const MCQGeneratorPage = lazyPage(() => import('./pages/exams/MCQGeneratorPage'));
const SyllabusPage = lazyPage(() => import('./pages/academics/SyllabusPage'));
const SubjectSyllabusPage = lazyPage(() => import('./pages/academics/SubjectSyllabusPage'));
const ResultConfigPage = lazyPage(() => import('./pages/exams/ResultConfigPage'));
// v3.9: School Mentor parity modules
const HumanResourcePage = lazyPage(() => import('./pages/hr/HumanResourcePage'));
const AccountsPage = lazyPage(() => import('./pages/accounts/AccountsPage'));
const LaunchSetupPage = lazyPage(() => import('./pages/setup/LaunchSetupPage'));
// v4.0: Unified Examination Module (School Mentor style)
const ExaminationPage = lazyPage(() => import('./pages/exams/ExaminationPage'));
// v4.1: Unified Academics Hub (School Mentor style)
const AcademicsPage = lazyPage(() => import('./pages/academics/AcademicsPage'));
// v4.2: School Mentor Academics Module (exact SM parity)
const SchoolMentorAcademicsPage = lazyPage(() => import('./pages/academics/SchoolMentorAcademicsPage'));
// v4.3: School Mentor Hub — all SM modules in one page
const SchoolMentorHub = lazyPage(() => import('./pages/SchoolMentorHub'));

const EmiPlansPage              = lazyPage(() => import('./pages/fees/EmiPlansPage'));
const OnlinePaymentPage         = lazyPage(() => import('./pages/fees/OnlinePaymentPage'));
const StudentHealthPage         = lazyPage(() => import('./pages/students/StudentHealthPage'));
const CertificateRegistryPage   = lazyPage(() => import('./pages/certificates/CertificateRegistryPage'));
const AttendanceCorrectionPage  = lazyPage(() => import('./pages/attendance/AttendanceCorrectionPage'));
const LeaveBalancePage          = lazyPage(() => import('./pages/attendance/LeaveBalancePage'));
const StaffAttendanceReportPage = lazyPage(() => import('./pages/attendance/StaffAttendanceReportPage'));
const StudentAnalyticsPage      = lazyPage(() => import('./pages/analytics/StudentAnalyticsPage'));
const AttendanceExcelPage       = lazyPage(() => import('./pages/attendance/AttendanceExcelPage'));
const BiometricAttendancePage   = lazyPage(() => import('./pages/attendance/BiometricAttendancePage'));
const FaceAttendancePage        = lazyPage(() => import('./pages/attendance/FaceAttendancePage'));
const AnnualReportCardPage      = lazyPage(() => import('./pages/exams/AnnualReportCardPage'));
const ExamTimetablePage         = lazyPage(() => import('./pages/exams/ExamTimetablePage'));
const FailedStudentsPage        = lazyPage(() => import('./pages/exams/FailedStudentsPage'));
const GazetteSheetPage          = lazyPage(() => import('./pages/exams/GazetteSheetPage'));
const MeritListPage             = lazyPage(() => import('./pages/exams/MeritListPage'));
const ResultPublicationPage     = lazyPage(() => import('./pages/exams/ResultPublicationPage'));
const SubjectAnalysisPage       = lazyPage(() => import('./pages/exams/SubjectAnalysisPage'));
const NotificationConfigPage    = lazyPage(() => import('./pages/settings/NotificationConfigPage'));

const qc = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime:            5 * 60 * 1000,      // 5 min - data stays fresh longer
      gcTime:               30 * 60 * 1000,      // 30 min - keep in cache longer
      retry:                1,                   // only retry once on fail
      refetchOnWindowFocus: false,               // don't refetch on tab switch
      refetchOnMount:       false,               // don't refetch if data is fresh
      networkMode:          'offlineFirst',      // use cache while offline
    },
    mutations: {
      retry: 1,
      // With the default ('online') a save made without internet was paused:
      // the button span forever and nothing told the user. Always attempt
      // it: the API client says "You are offline", and attendance saves are
      // kept on the device and sent later (utils/offlineQueue.js).
      networkMode: 'always',
    },
  },
});

/* Parent/Student portal guard */
const ParentRoute = ({ children }) => {
  const ok = useAuthStore(s => s.isAuthenticated);
  return ok ? children : <Navigate to="/login" replace />;
};

/* ── Role-based portal routing table ── */
const ROLE_PORTALS = {
  parent:     '/parent-portal',
  student:    '/student-portal',
  teacher:    '/teacher-portal',
  accountant: '/accountant-portal',
  gatekeeper: '/gatekeeper-portal',
  // admin/super_admin use admin panel
};


/* ═══ RoleRoute — STRICT role isolation. Each portal only for its own role. ═══ */
const RoleRoute = ({ allow, children }) => {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  // Default-password / admin-reset accounts must change their password
  // before reaching any portal — the backend has tracked this flag all
  // along (mustChangePassword), but nothing on the frontend ever checked it.
  if (user?.mustChangePassword) return <Navigate to="/change-password-required" replace />;
  if (allow.includes(user?.role)) return children;
  // Wrong portal → send user to their own home
  const home = ROLE_PORTALS[user?.role] || '/dashboard';
  return <Navigate to={home} replace />;
};

/* Route guards */

const AuthedAny = ({ children }) => {
  const { isAuthenticated } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  return children;
};

const Protected = ({ children }) => {
  const { isAuthenticated, user } = useAuthStore();
  if (!isAuthenticated) return <Navigate to="/login" replace />;
  if (user?.mustChangePassword) return <Navigate to="/change-password-required" replace />;
  // Non-admin roles → redirect to their dedicated portal
  const portal = ROLE_PORTALS[user?.role];
  if (portal) return <Navigate to={portal} replace />;
  return children;
};
const Public = ({ children }) => {
  const ok = useAuthStore(s => s.isAuthenticated);
  return ok ? <Navigate to="/dashboard" replace /> : children;
};
/* Home: landing if logged out, dashboard if logged in. The desktop edition
   is one school's own app: straight to sign-in. */
const Home = () => {
  const ok = useAuthStore(s => s.isAuthenticated);
  if (ok) return <Navigate to="/dashboard" replace />;
  return localServer ? <Navigate to="/login" replace /> : <LandingPage />;
};

/* PortalRedirect — sends user to their role-specific portal */
function PortalRedirect() {
  const { user } = useAuthStore();
  const rolePortals = {
    parent:      '/parent-portal',
    teacher:     '/teacher-portal',
    student:     '/student-portal',
    accountant:  '/accountant-portal',
    gatekeeper:  '/gatekeeper-portal',
    admin:       '/dashboard',
    super_admin: '/dashboard',
  };
  const target = rolePortals[user?.role] || '/login';
  return <Navigate to={target} replace />;
}
/**
 * SmartLogin — routes to BrandedLoginPage if ?slug= is present,
 * otherwise shows the generic LoginPage.
 * Both are public-only (redirect to /dashboard if already logged in).
 */
const SmartLogin = () => {
  const ok = useAuthStore(s => s.isAuthenticated);
  if (ok) return <Navigate to="/dashboard" replace />;
  const slug = new URLSearchParams(window.location.search).get('slug');
  return slug ? <BrandedLoginPage /> : <LoginPage />;
};

export default function App() {
  // The school's saved name and logo, fetched once per visit, so documents
  // printed here use the current ones even when they changed elsewhere.
  const signedIn = useAuthStore(s => s.isAuthenticated);
  React.useEffect(() => { if (signedIn) useAuthStore.getState().refreshSchool(); }, [signedIn]);
  return (
    <QueryClientProvider client={qc}>
      <BrowserRouter future={{ v7_startTransition: true }}>
        {/* Title, description and indexing rules for each page */}
        <RouteSeo />
        {/* PWA Install Prompt — shows on mobile/desktop when installable */}
        <PWAInstallPrompt />
        {/* Offline banner + attendance saves waiting for the internet */}
        <OfflineStatus />
        {/* "A new version of IlmForge is ready": refresh when you are ready */}
        <UpdateBanner />
        {/* Voice control: say a page, tab or button name (Alt+V) */}
        <VoiceControl />
        {/* "Are you sure?" and "type a name" boxes (confirmAction / askText) */}
        <DialogHost />
        <Toaster
          // On a phone a message at the top right sat under the thumb-side
          // corner and was cut short; centred it has the whole width.
          position={typeof window !== 'undefined' && window.innerWidth < 640 ? 'top-center' : 'top-right'}
          containerStyle={{ top: 'calc(12px + env(safe-area-inset-top, 0px))' }}
          toastOptions={{
            duration: 3500,
            className: 'ilm-toast',
            style: {
              borderRadius: '10px',
              fontSize: '13.5px',
              lineHeight: 1.45,
              fontFamily: "'Inter', system-ui, sans-serif",
              color: '#0F172A',
              border: '1px solid #E2E8F0',
              boxShadow: '0 10px 30px rgba(15,23,42,0.12)',
              padding: '10px 14px',
              maxWidth: 420,
            },
            success: { iconTheme: { primary: '#0F766E', secondary: '#fff' } },
            // An error stays long enough to be read.
            error:   { duration: 5500, iconTheme: { primary: '#DC2626', secondary: '#fff' } },
          }}
        />
        <PageErrorBoundary>
        {/* Each page's code is downloaded when it is first opened. */}
        <React.Suspense fallback={<PageLoader full />}>
        <Routes>
          {/* ── Public ──────────────────────────── */}
          <Route path="/"                element={<Home />} />
          <Route path="/login"           element={<SmartLogin />} />
          <Route path="/register"        element={localServer ? <Navigate to="/login" replace /> : <Public><RegisterPage /></Public>} />
          <Route path="/verify-phone"    element={<VerifyPhonePage />} />
          <Route path="/forgot-password" element={<Public><ForgotPasswordPage /></Public>} />
          <Route path="/reset-password"  element={<Public><ResetPasswordPage /></Public>} />
          <Route path="/setup"             element={<Protected><OnboardingPage /></Protected>} />
          <Route path="/change-password-required" element={<AuthedAny><ForcePasswordChangePage /></AuthedAny>} />
          <Route path="/apply-admission"   element={<PublicAdmissionPage />} />
          <Route path="/fee-voucher"       element={<PublicFeeVoucherPage />} />
          {/* A school's own public pages, by its web name (slug). */}
          <Route path="/s/:slug"           element={<SchoolHomePage />} />
          <Route path="/s/:slug/apply"     element={<PublicAdmissionPage />} />
          <Route path="/s/:slug/fees"      element={<PublicFeeVoucherPage />} />
          {/* Platform Owner Control — Hidden URL, key-protected */}
          <Route path="/platform-control"  element={<PlatformControlPage />} />
          <Route path="/suspended"         element={<SuspendedPage />} />
          {/* The visitor kiosk: a reception tablet with its own key, no sign-in. */}
          <Route path="/kiosk"             element={<VisitorKioskPage />} />

          {/* ── Role-based portal redirect ── */}
          <Route path="/portal"            element={<PortalRedirect />} />

          {/* ── Role-specific portals — auth required, NO admin layout ─ */}
          <Route path="/parent-portal"     element={<RoleRoute allow={['parent']}><ParentPortalPage /></RoleRoute>}/>
          <Route path="/messenger"        element={<AuthedAny><MessengerShell /></AuthedAny>}/>
          <Route path="/teacher-portal"    element={<RoleRoute allow={['teacher']}><TeacherPortalPage /></RoleRoute>}/>
          <Route path="/student-portal"    element={<RoleRoute allow={['student']}><StudentPortalPage /></RoleRoute>}/>
          <Route path="/accountant-portal" element={<RoleRoute allow={['accountant']}><AccountantPortalPage /></RoleRoute>}/>
          <Route path="/gatekeeper-portal" element={<RoleRoute allow={['gatekeeper']}><GatekeeperPortalPage /></RoleRoute>}/>
          <Route path="/gatekeeper-portal/visitors" element={<RoleRoute allow={['gatekeeper']}><VisitorDeskPage standalone /></RoleRoute>}/>
          <Route path="/gatekeeper-portal/face" element={<RoleRoute allow={['gatekeeper']}><React.Suspense fallback={<div style={{ padding: 24 }}>Loading…</div>}><FaceAttendancePage standalone /></React.Suspense></RoleRoute>}/>

          {/* ── School Mentor Hub — hidden (copyright risk) ── */}
          {/* <Route path="/school-mentor" element={<Protected><SchoolMentorHub /></Protected>} /> */}

          {/* ── Protected — wrapped in AdminLayout ─ */}
          {/* NOTE: No path on the wrapper — avoids duplicate "/" */}
          <Route element={<Protected><AdminLayout /></Protected>}>

            {/* Dashboard */}
            <Route path="/dashboard"                  element={<DashboardPage />} />
            <Route path="/workflow"                      element={<WorkflowHub />} />
            <Route path="/reports/attendance-calendar"  element={<StudentAttendanceCalendarPage />} />
            <Route path="/admissions/form-print"        element={<AdmissionFormPrintPage />} />
            <Route path="/academic-calendar"            element={<AcademicCalendarPage />} />
            <Route path="/reports-hub"                  element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><ReportsHubPage /></React.Suspense>} />
            <Route path="/exams/bise-result-card"         element={<BISEResultCardPage />} />
            <Route path="/students/info-reports"          element={<StudentInfoReportsPage />} />
            <Route path="/homework/diary"                 element={<HomeworkDiaryPage />} />
            <Route path="/fees/parent-wallet"             element={<ParentWalletPage />} />
            <Route path="/stock/pos"                      element={<POSPage />} />
            <Route path="/settings/website-management"    element={<WebsiteManagementPage />} />

            {/* Students */}
            <Route path="/students"                   element={<StudentsPage />} />
            <Route path="/students/birthdays"         element={<BirthdaysPage />} />
            <Route path="/students/roll-numbers"      element={<RollNumbersPage />} />
            <Route path="/attendance/register"        element={<AttendanceRegisterPage />} />
            <Route path="/students/:id"               element={<StudentProfilePage />} />
            {/* Edit an admitted student in the same form as a new admission. */}
            <Route path="/students/:id/edit"          element={<AdmissionWizardPage />} />
            <Route path="/parents"                    element={<ParentsPage />} />

            {/* Admissions */}
            <Route path="/admissions"                 element={<AdmissionsPage />} />
            <Route path="/admissions/wizard"          element={<AdmissionWizardPage />} />
            <Route path="/hub/students"               element={<StudentsHub />} />
            <Route path="/hub/staff"                  element={<StaffHub />} />
            <Route path="/hub/parents"                element={<ParentsHub />} />
            <Route path="/hub/academics"              element={<AcademicsHub />} />
            <Route path="/hub/attendance"             element={<AttendanceHub />} />
            <Route path="/hub/exams"                  element={<ExamsHub />} />
            <Route path="/hub/fees"                   element={<FeesHub />} />
            <Route path="/hub/payroll"                element={<PayrollHub />} />
            <Route path="/hub/communication"          element={<CommunicationHub />} />
            <Route path="/hub/operations"             element={<OperationsHub />} />
            <Route path="/hub/settings"               element={<SettingsHub />} />
            <Route path="/chat"                       element={<ChatPage />} />
            <Route path="/attendance/flow"            element={<AttendanceFlowPage />} />
            <Route path="/admissions/inquiries"       element={<AdmissionInquiriesPage />} />

            {/* Fees */}
            <Route path="/fees"                       element={<FeeDashboardPage />} />
            <Route path="/fees/collect"               element={<FeeCollectionPage />} />
            <Route path="/fees/generate"              element={<FeeGeneratePage />} />
            <Route path="/fees/defaulters"            element={<FeeDefaultersPage />} />
            <Route path="/fees/register"              element={<FeeRegisterPage />} />
            <Route path="/fees/challans"              element={<FeeChallansPage />} />
            <Route path="/fees/structure"             element={<FeeStructurePage />} />

            {/* Attendance */}
            <Route path="/attendance"                 element={<AttendancePage />} />
            <Route path="/attendance-hub"             element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><AttendanceHubPage /></React.Suspense>} />
            <Route path="/attendance/barcode"         element={<BarcodeScanPage />} />
            <Route path="/attendance/report"          element={<AttendanceReportPage />} />
            <Route path="/attendance/staff"           element={<StaffAttendancePage />} />

            {/* Staff */}
            <Route path="/staff"                      element={<StaffPage />} />
            <Route path="/staff/new"                  element={<StaffFormPage />} />
            <Route path="/staff/:id/edit"             element={<StaffFormPage />} />

            {/* Academics */}
            <Route path="/exams"                      element={<ExamsPage />} />
            <Route path="/exams/:id/marks"            element={<ExamMarksPage />} />
            <Route path="/exams/:id/results"          element={<ExamResultsPage />} />
            <Route path="/timetable"                  element={<TimetablePage />} />
            {/* HomeworkPage was a weaker duplicate of HomeworkDiaryPage (dead
                "Send via SMS" button, no subject-level assign/done tracking) —
                redirect instead of keeping two competing UIs. */}
            <Route path="/homework"                   element={<Navigate to="/homework/diary" replace />} />

            {/* Finance */}
            <Route path="/salary"                     element={<SalaryPage />} />
            <Route path="/expenses"                   element={<ExpensesPage />} />
            <Route path="/stock"                      element={<StockPage />} />

            {/* Communication */}
            <Route path="/notifications"              element={<NotificationsPage />} />
            <Route path="/notifications/sms"          element={<SMSPage />} />
            <Route path="/notifications/whatsapp"     element={<WhatsAppPage />} />
            <Route path="/complaints"                 element={<ComplaintsPage />} />

            {/* Reports */}
            <Route path="/reports"                    element={<ReportsPage />} />

            {/* Misc */}
            <Route path="/transport"                  element={<TransportPage />} />
            <Route path="/certificates"               element={<CertificatesPage />} />
            <Route path="/id-cards"                   element={<IDCardsPage />} />
            <Route path="/fees/family-voucher"        element={<FamilyVoucherPage />} />

            {/* Settings */}
            <Route path="/settings"                   element={<SchoolProfilePage />} />
            <Route path="/settings/portal-links"      element={<PortalLinksPage />} />
            <Route path="/settings/classes"           element={<ClassesPage />} />
            <Route path="/settings/sessions"          element={<SessionsPage />} />
            <Route path="/settings/sms-templates"     element={<SMSTemplatesPage />} />
            {/* EmailSettingsPage and WhatsAppSettingsPage were dead-end forms
                (Email's Save didn't call any API; WhatsApp posted to a
                nonexistent endpoint) — ChannelSettingsPage is the real,
                database-backed SMTP/SMS/WhatsApp settings page. Redirect
                both old URLs instead of rendering the broken forms. */}
            <Route path="/settings/email"             element={<Navigate to="/settings/channels" replace />} />
            <Route path="/settings/channels"          element={<ChannelSettingsPage />} />
            <Route path="/settings/ai"                element={<AiKeysPage />} />
            <Route path="/settings/whatsapp"          element={<Navigate to="/settings/channels" replace />} />
            <Route path="/settings/automation"        element={<AutomationPage />} />
            <Route path="/settings/campuses"          element={<CampusesPage />} />
            <Route path="/settings/admins"            element={<AdminsPage />} />
            <Route path="/settings/noticeboard"       element={<NoticeboardPage />} />
            <Route path="/settings/payments"          element={<PaymentSettingsPage />} />
            <Route path="/settings/exam-settings"     element={<ExamSettingsPage />} />
            <Route path="/settings/biometric"         element={<BiometricSettingsPage />} />
            <Route path="/settings/thermal-printer"   element={<ThermalPrinterPage />} />
            <Route path="/settings/theme"             element={<ThemeSettingsPage />} />
            <Route path="/settings/website"           element={<WebsiteSettingsPage />} />
            <Route path="/settings/general"           element={<GeneralSettingsPage />} />
            <Route path="/online-classes"             element={<OnlineClassesPage />} />
            <Route path="/study-materials"            element={<StudyMaterialsPage />} />
            <Route path="/email"                      element={<EmailManagementPage />} />
            {/* Alias of /admissions/inquiries — same page, no separate feature. */}
            <Route path="/admissions/requests"        element={<Navigate to="/admissions/inquiries" replace />} />
            <Route path="/students/promote"           element={<StudentPromotionPage />} />
            <Route path="/students/id-cards"          element={<IDCardsPage />} />
            <Route path="/staff/id-cards"             element={<IDCardsPage />} />
            {/* Rendered the plain exams list, not an admit-card builder. */}
            <Route path="/exams/admit-cards"          element={<Navigate to="/exams" replace />} />
            <Route path="/leaves"                     element={<LeavePage />} />
            <Route path="/announcements"              element={<AnnouncementsPage />} />
            <Route path="/tutorials"                  element={<VideoTutorialsPage />} />
            <Route path="/profile"                    element={<ProfilePage />} />
            <Route path="/portal-management"          element={<PortalManagementPage />} />
            <Route path="/manual"                     element={<UserManualPage />} />
            <Route path="/holiday-calendar"           element={<HolidayCalendarPage />} />
            <Route path="/behaviour"                  element={<BehaviourPage />} />
            <Route path="/quiz"                       element={<QuizPage />} />
            <Route path="/settings/subjects"          element={<SubjectsPage />} />
            <Route path="/accounting"                 element={<AccountingPage />} />
            <Route path="/salary/loans"               element={<LoanManagementPage />} />
            <Route path="/exams/exam-slip"            element={<ExaminationSlipPage />} />
            <Route path="/tasks"                      element={<TaskManagementPage />} />
            <Route path="/tests"                      element={<TestManagementPage />} />
            <Route path="/reporting-area"             element={<ReportingAreaPage />} />
            {/* Parent accounts: credentials and password resets live in Portal Management. */}
            <Route path="/parents/requests"           element={<Navigate to="/portal-management" replace />} />
            {/* Both rendered the parent-accounts list, which is neither a gate
                pass register nor a dues report — point them at the real pages. */}
            <Route path="/parents/gate-passes"        element={<Navigate to="/gate-passes" replace />} />
            <Route path="/parents/dues-report"        element={<Navigate to="/fees/defaulters" replace />} />
            {/* ExpenseManagementPage was a localStorage-backed fake-data UI
                (seeded demo rows, nothing persisted to the server) — ExpensesPage
                is the real, API-wired expense tracker. Redirect instead of
                rendering the fake one. */}
            <Route path="/expense-management"         element={<Navigate to="/expenses" replace />} />
            {/* These nav items each used to render a generic list page, so the
                menu advertised features the app didn't actually have. Ones that
                duplicate a real page now redirect to it; the rest are real
                pages below. */}
            <Route path="/admissions/bulk"            element={<Navigate to="/students/bulk-import" replace />} />
            {/* Both rendered an unrelated existing page rather than the
                feature their path advertises; collapsed to the real one. */}
            <Route path="/admissions/reports"         element={<Navigate to="/admissions/inquiries" replace />} />
            <Route path="/students/transfer"          element={<Navigate to="/students" replace />} />
            <Route path="/staff/departments"          element={<DepartmentsPage />} />
            <Route path="/staff/birthdays"            element={<StaffBirthdaysPage />} />
            <Route path="/staff/cv-bank"              element={<Navigate to="/staff" replace />} />
            <Route path="/staff/appraisals"           element={<StaffAppraisalsPage />} />
            <Route path="/attendance/awards"          element={<AttendanceAwardsPage />} />
            <Route path="/attendance/period"          element={<PeriodAttendancePage />} />
            {/* FeeTypesPage kept a localStorage-only list of fee-type names,
                seeded with eight samples and three invented campuses, that
                nothing else in the app ever read. Fee titles and amounts are
                really configured per class in Fee Structure, which is
                server-backed — so this is the one canonical place. */}
            <Route path="/fees/types"                element={<Navigate to="/fees/structure" replace />} />
            <Route path="/fees/discounted"           element={<DiscountedStudentsPage />} />
            <Route path="/fees/increment"            element={<FeeIncrementPage />} />
            {/* FeeIncrementPage already carries both increment and decrement
                tabs, so a second route for it was a duplicate entry point. */}
            <Route path="/fees/decrement"            element={<Navigate to="/fees/increment" replace />} />
            <Route path="/payments/transactions"     element={<PaymentTransactionsPage />} />
            <Route path="/library"                   element={<LibraryPage />} />
            <Route path="/push"                      element={<PushManagementPage />} />
            <Route path="/platform/features"         element={<FeatureMatrixPage />} />
            <Route path="/mentor-ai"                 element={<MentorAIToolsPage />} />
            <Route path="/support-center"            element={<HeadOfficeSupportPage />} />
            <Route path="/settings/audit-logs"       element={<AuditLogsPage />} />
            <Route path="/settings/permissions-matrix" element={<PermissionsMatrixPage />} />

            {/* ── New module routes ── */}
            <Route path="/ptm"                        element={<PTMSchedulerPage />} />
            <Route path="/alumni"                     element={<AlumniPage />} />
            <Route path="/events"                     element={<EventsPage />} />
            <Route path="/fees/emi"                   element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <EmiPlansPage />
              </React.Suspense>
            } />
            <Route path="/fees/online-payment"        element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <OnlinePaymentPage />
              </React.Suspense>
            } />
            <Route path="/fees/barcode-collect"       element={<FeeBarcodeCollectionPage />} />
            <Route path="/student-health"             element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <StudentHealthPage />
              </React.Suspense>
            } />
            <Route path="/accounting/balancesheet"    element={<DailyBalancesheetPage />} />
            <Route path="/certificates/registry"      element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <CertificateRegistryPage />
              </React.Suspense>
            } />
            <Route path="/attendance/corrections"     element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <AttendanceCorrectionPage />
              </React.Suspense>
            } />
            <Route path="/attendance/leave-balance"   element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <LeaveBalancePage />
              </React.Suspense>
            } />
            <Route path="/attendance/deficit"         element={<AttendanceDeficitPage />} />
            <Route path="/attendance/staff-report"    element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <StaffAttendanceReportPage />
              </React.Suspense>
            } />

            {/* ── Previously unrouted — now wired ── */}
            <Route path="/settings/backup"            element={<BackupPage />} />
            <Route path="/settings/desktop"           element={<DesktopPage />} />
            <Route path="/settings/license"           element={<LicenseRenewalPage />} />
            <Route path="/admissions/crm"             element={<AdmissionCRMPage />} />
            <Route path="/gate-passes"                element={<GatePassPage />} />
            <Route path="/visitor-desk"               element={<VisitorDeskPage />} />
            <Route path="/sops"                       element={<SOPsPage />} />
            <Route path="/students/bulk-import"       element={<RecordsImportExportPage />} />
            <Route path="/students/from-photos"       element={<RegisterFromPhotosPage />} />
            <Route path="/students/duplicates"        element={<DuplicateStudentsPage />} />
            <Route path="/settings/import-export"     element={<RecordsImportExportPage />} />
            <Route path="/settings/past-records"      element={<HistoryImportPage />} />
            <Route path="/robobuddy"                  element={<RoboBuddyPage />} />
            <Route path="/fees/invoices"              element={<FeeInvoicesManagePage />} />
            <Route path="/fees/collection-report"     element={<FeeCollectionReportPage />} />
            {/* FeeManagementPage duplicated FeeStructurePage/FeeDefaultersPage/
                FeeCollectionReportPage and most of its tabs called nonexistent
                backend endpoints (/fees/challans-summary, /fees/challans/generate,
                /fees/challans-bulk/*, /fees/receiving-summary, /fees/history/:id,
                PUT /fees/structures/:id) — FeesHub is the real, working fee
                workspace (collect, generate, defaulters, structure, etc).
                Redirect instead of rendering the broken aggregator. */}
            <Route path="/fee-management"             element={<Navigate to="/hub/fees" replace />} />
            <Route path="/settings/notifications-config" element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <NotificationConfigPage />
              </React.Suspense>
            } />
            <Route path="/analytics/students"         element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <StudentAnalyticsPage />
              </React.Suspense>
            } />
            <Route path="/attendance/excel"           element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <AttendanceExcelPage />
              </React.Suspense>
            } />
            <Route path="/attendance/biometric-attendance" element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <BiometricAttendancePage />
              </React.Suspense>
            } />
            <Route path="/attendance/face-attendance" element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <FaceAttendancePage />
              </React.Suspense>
            } />
            <Route path="/exams/annual-report"        element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <AnnualReportCardPage />
              </React.Suspense>
            } />
            <Route path="/exams/timetable"            element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <ExamTimetablePage />
              </React.Suspense>
            } />
            <Route path="/exams/failed"               element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <FailedStudentsPage />
              </React.Suspense>
            } />
            <Route path="/exams/gazette"              element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <GazetteSheetPage />
              </React.Suspense>
            } />
            <Route path="/exams/merit-list"           element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <MeritListPage />
              </React.Suspense>
            } />
            <Route path="/exams/publication"          element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <ResultPublicationPage />
              </React.Suspense>
            } />
            <Route path="/exams/subject-analysis"     element={
              <React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}>
                <SubjectAnalysisPage />
              </React.Suspense>
            } />

            {/* ── v3.7: Question Papers / Lesson Plans / Scheme / Calendar / Appraisal / Payroll ── */}
            {/* Question papers are made in the Exam Vault now (with real questions). */}
            <Route path="/exams/question-papers"      element={<Navigate to="/examination?tab=question-papers" replace />} />
            <Route path="/academics/lesson-plans"     element={<LessonPlanPage />} />
            <Route path="/academics/scheme"           element={<SchemeOfStudiesPage />} />
            <Route path="/academics/calendar"         element={<AcademicCalendarNewPage />} />
            {/* AppraisalPage was a duplicate subset of StaffAppraisalsPage
                (same /appraisals backend, no unique functionality — that
                page already has its own "Create Appraisal" form) — redirect
                the old URL instead of rendering two competing UIs. */}
            <Route path="/staff/appraisals-new"       element={<Navigate to="/staff/appraisals" replace />} />
            <Route path="/payroll"                    element={<PayrollPage />} />
            {/* ── v3.8: Worksheets / MCQ Generator / Syllabus ── */}
            <Route path="/academics/worksheets"       element={<WorksheetGeneratorPage />} />
            <Route path="/exams/mcq-generator"        element={<MCQGeneratorPage />} />
            <Route path="/academics/syllabus"         element={<SyllabusPage />} />
            <Route path="/academics/subject-syllabus/:classId/:sectionId" element={<SubjectSyllabusPage />} />
            {/* ── Result Config (grade setup + card options) ── */}
            <Route path="/exams/result-config"        element={<ResultConfigPage />} />
            {/* ── v3.9: School Mentor parity ── */}
            <Route path="/human-resource"             element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><HumanResourcePage /></React.Suspense>} />
            <Route path="/accounts"                   element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><AccountsPage /></React.Suspense>} />
            <Route path="/launch-setup"               element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><LaunchSetupPage /></React.Suspense>} />
            {/* v4.0: Unified Examination Module */}
            <Route path="/examination"               element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><ExaminationPage /></React.Suspense>} />
            {/* v4.1: Unified Academics Hub */}
            <Route path="/academics-hub"             element={<AcademicsPage />} />
            {/* v4.2: School Mentor Academics Module */}
            <Route path="/academics"                 element={<React.Suspense fallback={<div className="card"><div className="card-body">Loading…</div></div>}><SchoolMentorAcademicsPage /></React.Suspense>} />
          </Route>

          {/* 404 — NotFoundPage existed but was never wired up, so any mistyped
              or dead URL silently redirected to the dashboard and looked like
              a successful navigation. Show a real 404 instead. */}
          <Route path="*" element={<NotFoundPage />} />
        </Routes>
        </React.Suspense>
        </PageErrorBoundary>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
