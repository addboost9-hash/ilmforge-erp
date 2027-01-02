# Architecture

## Projects

| Project | Target | Holds | Depends on |
|---|---|---|---|
| `IlmForge.Connector.Core` | net8.0 | Device abstraction and `DeviceManager`, `TemplateLibrary` (matching), `PressRouter`, `EnrollmentService`, `AttendanceService`, `SyncEngine`, `ErpClient`, `AdminSession`, settings | logging abstractions only |
| `IlmForge.Connector.Data` | net8.0-windows | `SqliteConnectorStore` (encrypted templates, event queue, settings, secrets), `DpapiProtector`, `BackupService`, `FileLoggerProvider` + `Redactor` | Core, Microsoft.Data.Sqlite, ProtectedData |
| `IlmForge.Connector.Devices` | net8.0-windows | `ZkTecoAdapter` / `ZkTecoDevice` (ZKFinger SDK), `DetectionOnlyAdapter` (DigitalPersona, SecuGen), `SimulatedAdapter`, `WindowsUsbScanner` (WMI) | Core, System.Management |
| `IlmForge.Connector.App` | net8.0-windows (WPF) | Views, view models (CommunityToolkit.Mvvm), `ConnectorRuntime`, start-up, dependency injection (Microsoft.Extensions.Hosting) | all of the above |
| `IlmForge.Connector.Tests` | net8.0-windows | xUnit tests: simulated reader, fake ERP, real SQLite in temp folders | Core, Data, Devices |
| `IlmForge.Connector.LiveCheck` | net8.0-windows | console check of the real services against a running server | Core, Data, Devices |

`Core` has no UI and no Windows API, so all rules are testable without hardware.

## Runtime

```
 USB reader ──SDK──> IFingerprintDevice ──(one worker thread)──> DeviceManager ──press──> PressRouter
                                                                                         │
                                         enrolment holds the reader exclusively ◄────────┤
                                                                                         ▼
                                      TemplateLibrary.Identify (matched on this computer)
                                                                                         │
                                         AttendanceService: debounce, event written to SQLite first
                                                                                         │
                                         SyncEngine ──HTTPS──> Daffodils ERP /machine/connector/v1/events
                                                                                         │
                                                       markPass (school rules) → Attendance / StaffAttendance
```

- **DeviceManager** owns the device on one dedicated thread: every SDK call happens there, so a
  slow or hanging driver cannot freeze the screen. It searches (USB scan + SDK check), opens,
  polls for presses, watches the reader's status and reopens it after an unplug, with backoff.
  Every SDK failure becomes a `DeviceState` with a plain message; nothing is thrown to the UI.
- **PressRouter** hands each press either to attendance or, while an enrolment or capture test
  runs, exclusively to that — a press during enrolment is never attendance.
- **TemplateLibrary** keeps the school's templates (downloaded and decrypted from the local store)
  loaded in the reader library's cache, and identifies a press on the computer — attendance works
  with no internet.
- **AttendanceService** writes the scan to SQLite **before** the screen says "recorded", then asks
  the sync to send it. The same person again within the debounce time is "already scanned".
- **SyncEngine**: check-in every 60 s (`hello`), fingerprints when their signature changes (or every
  30 min), pending scans in batches. Results: `marked` / `duplicate` / `unlinked` → synced;
  `refused` / `invalid` → kept as rejected; anything else → retried with backoff
  (5 s doubling to 10 min). *Sync now* sends everything at once. A refused key (401) stops sync and
  asks for pairing; network changes trigger a sync.
- **VisitorFingerService** (1.1.0) reads a visitor's finger for Daffodils ERP's Visitor Desk. A browser
  cannot reach a USB reader, so the desk makes a request on the server and the connector, paired and
  set up, waits for one with a long poll (`GET /jobs?wait=25`, held open by the server). It takes the
  reader exclusively (the press is never attendance), identifies the first press among the loaded
  fingerprints — a visitor's → `found` (visitor id only), a student's or staff member's → `failed`,
  nobody's → two more presses of the same finger, joined by the SDK → `new` (the template) — and
  reports progress at each step and every 8 s while waiting, stopping when the server says the
  request is no longer `taken` (the desk cancelled). Nothing is stored locally: a visitor's template
  arrives with the next download once the desk has saved the visit. Visitors' templates are listed as
  people of kind `visitor` (PIN `V<id>`, template id 1,000,000,000 + id); a match in attendance shows
  "Visitor" and makes no event, and enrolling a finger kept as a visitor's is refused.

## Local storage

`%LocalAppData%\IlmForge\BiometricConnector\` (or `ILMFORGE_CONNECTOR_HOME`):

| | |
|---|---|
| `connector.db` | SQLite, WAL, `synchronous=FULL`, foreign keys; tables `meta`, `events`, `people`, `templates`, `sync_log` |
| templates | AES-256-GCM per template; the data key is in `meta`, protected by Windows DPAPI for this Windows user |
| secrets | the connector key (`ifc_…`), DPAPI-protected; passwords and sign-in tokens are never stored |
| `backups\` | automatic daily backup (kept: 7), checked with an integrity check |
| `logs\` | JSON lines, 14 days, secrets removed by `Redactor` |

At start: a scheduled restore is applied; `quick_check` runs; a damaged database is moved aside and
replaced by the newest good backup (or a new one), and the user is told. Scans that Daffodils ERP already
has (synced or rejected) are removed from the computer after 90 days (`KeepFinishedDays`, 7–3650);
a scan not yet sent is **never** removed.

## Security

- HTTPS required for every server address except `localhost`.
- Administrator actions use the administrator's own Daffodils ERP sign-in (roles super_admin, admin,
  as Daffodils ERP's fingerprint pages allow; checked by the server); tokens live in memory, refreshed, dropped after 15 minutes idle.
- The device key is per connector, shown once, stored hashed on the server; re-pairing replaces it
  and the old key is refused at once.
- Templates are never images and never leave the connector except to the school's own server; the
  ERP's normal pages and reports never return them. Server-side sealing with `BIOMETRIC_TEMPLATE_KEY`.
- A connector downloads only its school's templates, and with a branch set, only that branch's students.
- Logs never contain templates, keys, tokens or passwords; staff never see stack traces.

## API

All responses `{ success, … }`; errors `{ success: false, message, code? }`.

**Administrator** (Bearer = the administrator's access token; `/api/v1/biometric/connector`):

| Method and path | Body / query | Returns |
|---|---|---|
| `GET /setup` | | school, branches, rules, `formats`, `encryption { sealed, problem }` |
| `POST /pair` | `{ name, computer, appVersion, campusId?, replaceId? }` | `{ key, device, school }` — the key is shown once |
| `GET /overview` | | connectors, enrolled people, fingerprints of people who left |
| `GET /enrolment/:kind/:id` | kind = `student` \| `staff` | person, PIN, fingers, consent, history |
| `POST /enrol` | `{ personType, personId, finger, template, format:"reader", consent { by, relation, confirmed }, replace }` | template id, PIN, person |
| `DELETE /enrol/:kind/:id` | `?finger=0-9` (one) or all; `&withdraw=1` clears consent | `{ removed, withdrawn }` |
| `POST /purge-left` | | removes fingerprints of people no longer active |

People search reuses `GET /api/v1/biometric/people?type=students|staff&search=`.

**Connector** (Bearer = the connector key; `/machine/connector/v1`):

| Method and path | Body / query | Returns |
|---|---|---|
| `POST /hello` | `{ computer, appVersion, os, reader {…}, pending, rejected, fingers, lastError, clockUtc }` | server time, school, device, rules, template signature, `update { version, url }` |
| `GET /templates` | `?format=reader&since=&visitors=1` | people (PIN, name, roll, class, section) and templates (decrypted for the connector), `unreadable` count; `visitors=1` (1.1.0+) adds the Visitor Desk's visitors (kind `visitor`) |
| `POST /events` | `{ events: [{ eventId, pin, at, direction?, clockOffsetSec? }] }` | per event: `result` (marked / duplicate / unlinked / refused / invalid), action, status, person; a visitor's PIN (`V<id>`) is refused. `clockOffsetSec` (1.4.0+, server minus computer, seconds) is the clock offset the connector knew when it took the scan (from the last check-in of that run, and only while the clock was not changed since); the server corrects `at` by it (2 min to 2 days) instead of by the last hello's. Without it (older connectors, or not known) the last hello's is used, as before |
| `GET /jobs` | `?wait=0-30` (seconds held open) | `{ job: { id, kind: "visitor-finger", of, at } \| null }` — a Visitor Desk request, now `taken` |
| `POST /jobs/:id` | `{ state: "progress", step, of, message? }` \| `{ state: "found", visitorId }` \| `{ state: "new", template, format }` \| `{ state: "failed", message }` | `{ status, message }` — anything but `taken` (after progress) or `done` (after found/new) means stop |

Bodies over 512 KB are refused; the `/machine` rate limit applies.

## Adding a reader

A make of reader is two classes in `IlmForge.Connector.Devices`:

```csharp
public sealed class AcmeAdapter : IFingerprintAdapter
{
    public string Vendor => "Acme";
    public string Name => "Acme USB readers — Acme SDK";
    public bool IsSimulated => false;
    public bool Supports(UsbDevice usb) => usb.VendorId == "ABCD";      // USB vendor ID
    public SdkCheck CheckSdk() { /* find the maker's DLL, check 32/64-bit, try loading it */ }
    public IFingerprintDevice Create() => new AcmeDevice(/* … */);
}

public sealed class AcmeDevice : IFingerprintDevice
{
    // Initialize / Connect / Disconnect / CaptureFingerprint / GetDeviceInformation /
    // CheckDeviceStatus / Dispose, plus the template functions the library needs:
    // CreateEnrollmentTemplate (merge the samples), Match, AddToCache, RemoveFromCache,
    // ClearCache, Identify, Signal (LED/beep), TemplateFormat, EnrollmentSamples, MatchThreshold.
}
```

Rules:

1. Use only the maker's **official SDK**, with its documented functions; map every SDK error code to
   a `CaptureOutcome` / `DeviceErrorKind` with a plain message. Never guess functions.
2. Give the templates their own `TemplateFormat` (for example `acme`): the server keeps formats apart
   and a connector downloads only its own format. Templates of different makes are not compatible.
3. Register the adapter in `ReaderAdapters.All` and its vendor ID in `KnownReaders`.
4. Add tests with a fake of the SDK layer, and run the hardware test plan in TESTING.md with the
   real reader before release.
5. Allow the new format on the server (`formats` in the setup answer and the enrol validation).
