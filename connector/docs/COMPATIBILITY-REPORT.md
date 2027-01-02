# Compatibility report and implementation plan

How the Biometric Connector fits the Daffodils ERP School ERP that already existed: what the ERP
had, what was reused unchanged, what was added, and what was deliberately left alone.
Written after reading the ERP's code (backend, Prisma schema, frontend), before building.

## 1. What the ERP already had

**Stack.** Express + Prisma backend (`backend/`), React + Vite frontend (`frontend/`).
Production: PostgreSQL (Neon) on Render, schema changes through `prisma migrate deploy` in the
Render build (`backend/prisma/migrations`). Daffodils ERP Desktop: the same backend on SQLite
(`prisma db push`).

**Sign-in.** `POST /api/v1/auth/login` `{ email | phone, password, schoolSlug? }` →
`{ accessToken (15 min), refreshToken (7 days), user { id, role, schoolId, campusId }, school, mustChangePassword }`;
`POST /api/v1/auth/refresh`. Roles that administer a school: `super_admin`, `admin`, `principal`; the fingerprint routes (`/api/v1/biometric`, mounted with `super_admin`, `admin`, `teacher`, `gatekeeper`) leave out `principal`, so the connector signs in only `super_admin` and `admin`.
`GET /health` → `{ status: "ok", version }`.

**Biometric tables** (Prisma), all scoped by `schoolId`:

| Table | Holds |
|---|---|
| `BiometricDevice` | one row per attendance device (`kind`: zkteco, hikvision, web, file, reader) |
| `BiometricUser` | the device user number (PIN) ↔ student or staff member |
| `BiometricTemplate` | fingerprint templates, with `format` (zk, reader…) and finger slot |
| `BiometricPunch` | every punch received, with the device and time |
| `DeviceCommand` | commands queued for wall machines |
| `AuditLog` | `schoolId, userId, action, resource, resourceId, details, ipAddress, userAgent` |

**Attendance rules engine.** `markPass` in `backend/src/services/attendanceDevice.service.js`
marks a punch with the school's settings: students present or late (`lateAfter`), a minimum gap
between scans, a second scan as "out"; staff check-in / check-out and shifts; duplicates by
identical time; Pakistan time (UTC+5). `punchIntake.takePunches` accepts punches at most 30 days
old and at most 4 minutes in the future.

**USB reader (Daffodils ERP Desktop only).** `usbReader.service.js` drives a ZKTeco reader through
`libzkfp.dll` (ZKFinger SDK) from inside Daffodils ERP Desktop, with PINs `1<studentId>` and
`2<staffId>` and templates in format `reader` (slot 100 + finger). Reader templates are never
sent to wall machines (`fingerCommands` excludes them).

**People search.** `GET /api/v1/biometric/people?type=students|staff&search=` (behind sign-in
and the attendance roles) returns id, name, roll number, class, section, device PIN and finger count.

## 2. Decisions

| Need | Decision |
|---|---|
| Sign-in for enrolment | **Reused** `/auth/login` and `/auth/refresh`; the connector keeps tokens in memory only and signs out after 15 minutes idle |
| Searching people | **Reused** `GET /biometric/people` |
| Marking attendance | **Reused** `markPass` unchanged, so a connector scan follows exactly the same rules as a wall machine |
| PINs and templates | **Reused** the USB reader's PIN scheme and the `reader` template format, so fingers enrolled on Daffodils ERP Desktop's reader and on the connector are interchangeable |
| A connector as a device | **Reused** `BiometricDevice` with a new `kind` value `connector` |
| Identifying the connector | **Added** a per-device key (`ifc_…`), shown once at pairing; only its SHA-256 is stored (`BiometricDevice.keyHash`, unique) |
| Branch scope | **Added** `BiometricDevice.campusId` (nullable): a connector for one branch downloads that branch's students only |
| Offline resend without double marking | **Added** `BiometricPunch.eventId` with a unique index on `(schoolId, eventId)`: a scan sent twice is answered "duplicate" |
| Agreement for minors | **Added** `BiometricUser.consentBy / consentRel / consentAt / consentUser` |
| Templates at rest on the server | **Added** optional AES-256-GCM sealing (`BIOMETRIC_TEMPLATE_KEY`, stored as `enc1:…`) for reader-format templates; without the key they are kept as before |
| Endpoints | **Added** 7 administrator endpoints under `/api/v1/biometric/connector/…` and 3 device endpoints under `/machine/connector/v1/…`, mounted from the existing `biometric.routes.js` and `machinePush.routes.js` (no change to `app.js`) |
| Audit | **Reused** `AuditLog` with new actions: `BIOMETRIC_CONNECTOR_PAIRED` / `_REPAIRED`, `BIOMETRIC_ENROLLED` / `BIOMETRIC_REENROLLED`, `BIOMETRIC_DELETED`, `BIOMETRIC_CONSENT_WITHDRAWN`, `BIOMETRIC_PURGED_LEFT` |
| ERP screens | **Extended** the existing *Machines* page: a connector shows its computer, version, reader, pending scans, and a red warning when it runs the simulated reader |

Database changes are additive only (new nullable columns and two unique indexes); nothing is
renamed or dropped. Migration: `backend/prisma/migrations/20261224000000_biometric_connector`;
rollback: `backend/prisma/rollbacks/20261224000000_biometric_connector.down.sql`.

## 3. Gaps found and left as they are

- **Holidays.** The existing device path (`markPass`) does not refuse scans on holidays; it marks
  them like any day. The connector does not add its own holiday rule, so wall machines, Daffodils ERP
  Desktop's reader and the connector behave the same. If holidays must block device attendance,
  that belongs in `markPass` for every device, as a separate change.
- **Time zone.** `markPass` uses Pakistan time (UTC+5). The connector shows the school's offset from
  Daffodils ERP and sends UTC times; Daffodils ERP converts.
- **DigitalPersona and SecuGen.** Their SDKs (U.are.U, FDx SDK Pro) were not available to build and
  test against, and no SDK method was guessed. The connector recognises these readers by USB vendor
  ID (05BA, 1162) and says exactly: *"Fingerprint device is not supported. Please install the correct
  driver or SDK."* An adapter can be added later (see ARCHITECTURE.md, *Adding a reader*).
- **Templates are vendor-specific.** A ZKFinger template matches only with the ZKFinger library; it
  cannot be used by another make of reader. Re-enrolment is needed when changing make.

## 4. Implementation plan (as carried out)

1. Read the ERP; this report.
2. Identify readers: USB vendor/product IDs through Windows (WMI), driver state, SDK library and its
   32/64-bit architecture — `WindowsUsbScanner`, `KnownReaders`, `ZkTecoAdapter.CheckSdk`.
3. SDK: ZKTeco ZKFinger SDK through `libzkfp.dll`, the same calls Daffodils ERP Desktop already uses.
4. Design: `IFingerprintDevice` / `IFingerprintAdapter`, services in `Core`, storage in `Data`.
5. Backend endpoints, then the migration and rollback.
6. WPF program, enrolment, matching on the computer, offline queue and sync, dashboard.
7. Installer (Inno Setup, per-user), first-run wizard.
8. Tests: unit/integration with the simulated reader, backend tests, a live contract check against
   a local server, and a UI run of the wizard and every page.
9. Physical reader test: **not done** (no reader or SDK on the build computer) — see TESTING.md.

## 5. Where each requirement is

| Requirement | Where |
|---|---|
| Device abstraction (Initialize, Connect, Disconnect, Capture, Info, Status, Dispose) | `Core/Devices/IFingerprintDevice.cs` |
| Device life cycle: connect, reconnect, unplug, busy, missing driver/SDK, timeouts — never crashes | `Core/Devices/DeviceManager.cs` (one worker thread owns the device) |
| ZKTeco | `Devices/ZkTeco/*` |
| Mock for testing, clearly marked | `Devices/Simulated/SimulatedReader.cs`; red banner in every screen while on |
| Enrolment (3 presses, quality, duplicate finger check, consent, re-enrol, remove, history) | `Core/Enrollment/EnrollmentService.cs`, `App/ViewModels/EnrollmentViewModel.cs` |
| Attendance screen and messages | `Core/Attendance/AttendanceService.cs`, `App/Views/AttendanceView.xaml`, `KioskWindow.xaml` |
| Offline queue, idempotent sync, retries, never deleting unsent scans | `Data/SqliteConnectorStore.cs`, `Core/Sync/SyncEngine.cs` |
| Local encryption | templates AES-256-GCM, key protected by Windows DPAPI (`Data/SqliteConnectorStore.cs`) |
| Power-failure safety | SQLite WAL + `synchronous=FULL`, integrity check at start, automatic recovery from the newest good backup (`Data/BackupService.cs`) |
| Dashboard | `App/ViewModels/DashboardViewModel.cs` |
| Logs without secrets | `Data/FileLogging.cs` (`Redactor`) |
| 12-step wizard | `App/ViewModels/SetupWizardViewModel.cs` |
| Installer | `installer/IlmForgeBiometricConnector.iss`, `build.ps1` |
