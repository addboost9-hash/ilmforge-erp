# Testing report

Date: 24 December 2026. Connector version 1.0.0. Build computer: Windows 11 Pro 24H2 (26100), x64,
.NET SDK 9.0.302 targeting .NET 8.

**No fingerprint reader and no ZKFinger SDK (`libzkfp.dll`) were available on the build computer.
Nothing in this report is a hardware test.** Everything below used the simulated reader, fakes, or a
local server. The hardware test plan is in section 4; its results are still to be recorded.

## 1. What was run

| Check | How | Result |
|---|---|---|
| Connector unit and integration tests | `dotnet test` (xUnit): simulated reader, fake IlmForge server, real SQLite and DPAPI in temporary folders | **104 / 104 passed**, Debug and Release, 0 build warnings (warnings are errors) |
| Backend connector tests | `vitest` `tests/attendance/connector.test.mjs`, in-memory database fake | **31 / 31 passed** |
| Whole backend suite, clean checkout of the commit | `vitest run` in a fresh git worktree of the commit | **43 files, 567 tests passed** |
| Frontend production build, clean checkout | `vite build` | **Built**, no errors |
| Live contract check | `tools/IlmForge.Connector.LiveCheck`: the real connector services against the real backend (local, loopback only), on a **copy** of a development database, simulated reader | **28 / 28 checks passed** (run twice) |
| Set-up wizard and every page, through the real UI | Windows UI Automation drove the program: all 12 set-up steps against the local server, then each of the 10 pages; screenshots reviewed | **All steps passed, all pages shown**; no errors and no data-binding errors in the log |
| Data-binding error detection | A deliberately broken binding, built and run once, then removed | Caught and logged — so the clean logs above are meaningful |
| Database change on PostgreSQL | Throwaway PostgreSQL 18 cluster: previous schema → deploy as Render does (`db push`) → migration SQL → rollback → migration again → compare with the schema | Additive only; migration a no-op after `db push`; rollback and re-apply clean; **no difference** from the schema at the end |
| Self-contained program | `dotnet publish -r win-x64 --self-contained`, started against an empty data folder | Starts, opens the set-up, runs |
| Installer | Inno Setup 6.7.3 compiled `IlmForgeBiometricConnectorSetup.exe` (50.5 MB) from a clean checkout | **Compiled. Not installed or run** (see section 3) |

### Connector tests by area (104 cases)

| Area | Covers |
|---|---|
| Device (13) | no reader; reader without a driver; ZKTeco reader without ZKTeco's library; 32-bit library only (bitness read from the file header); a file that is not ZKTeco's library refused; DigitalPersona and SecuGen → the exact "not supported" message; failing USB listing does not stop the program; USB rows of one device merged; unplug and find again; work on a missing reader fails cleanly; one finger = one press; simulated templates never match real ones |
| Enrolment (16) | three presses enrolled and usable at once; a different finger or poor press asked again; one finger never kept for two people; same finger again needs re-enrol; parent/guardian agreement for students, staff for themselves; sign-in needed, ended sign-in told; already enrolled in IlmForge told; needs the internet, keeps nothing offline; timeout and cancel keep nothing; presses during enrolment never count as attendance; removal here and in IlmForge; capture test keeps nothing |
| Attendance and sync (17) | fingerprints downloaded and loaded into the reader; known finger saved, then marked by IlmForge; staff; unknown finger and poor press save nothing; pressing again at once is *already scanned*; many people in a row each recorded once; nothing recorded before pairing; check-out-only direction sent; no internet → scans wait and are sent later; a scan sent twice is marked once; refused scans kept as not marked, unanswered ones retried; removed connector keeps its scans and stops calling; connector switched off in IlmForge; only changed fingerprints downloaded, removed ones forgotten; reader unplugged and back gets its fingerprints again; matching works with no internet from the start |
| ERP client and sign-in (18) | address rules (HTTPS required except localhost; website address vs server explained); server answers mapped (401 removed vs sign-in ended, 403, 404, 409, 429, 5xx, offline, timeout); key only in the header; token renewal, idle sign-out, refused renewal signs out; wrong password, must-change password; only admin / principal / super admin can sign in; another school's account refused once paired |
| Store (9) | a scan survives closing the program; the same scan cannot be written twice; oldest first, waiting after a failure; clearing old scans never deletes an unsent one; counts; templates and the key encrypted on disk; downloaded templates replace old ones in one go; damaged database reported, not used; settings saved |
| Backup and logs (7) | backup holds waiting scans and restores; a non-backup file refused; daily backup once a day; damaged database replaced by the newest backup; logs never keep a fingerprint; redaction of keys, tokens, passwords, bearer headers |
| Other (4) | a database restored on another computer keeps its scans and downloads fingerprints again; display names; data-folder override |

### Live contract check (28)

Health; administrator sign-in; set-up information (reader format, branches, rules, sealing key);
pairing; simulated reader; first sync; people search; student enrolment with consent; the server's
enrolment record and history (with the administrator's email); template download equals the
enrolled one (server sealing and opening round trip); student scan marked *present*; second scan
*already scanned*; the same scan sent again → *duplicate*; staff enrolment and check-in; unknown
finger; poor press; removal; removed finger no longer matches; consent withdrawal removes all
fingers; re-pairing keeps the connector but refuses the old key; new key accepted with the update offer.

The scratch database afterwards held: only the key's SHA-256 (never the key); each punch with its
event id; the attendance row; the audit actions paired, enrolled ×2, deleted, consent withdrawn,
re-paired; no leftover templates.

## 2. Problems found by this testing, and fixed

| Found by | Problem | Fix |
|---|---|---|
| Unit test | A failed database open on a damaged file left the connection open, so recovery could not move the file | Connection disposed on failure |
| Live check | The backend's generated database client was older than the schema (pairing failed with HTTP 500) | Regenerated locally; nothing to change in the commit (Render generates it on build) |
| UI run | Set-up step numbers drawn as empty boxes (icon font has no digits) | Numbers in Segoe UI, icons only for ✓ ✗ ! |
| UI run | With the simulated reader, set-up step 7 could not pass (no way to press) | *Simulate a press (testing only)* button, shown only with the simulated reader |
| UI run | Reader page said a DigitalPersona/SecuGen reader "is plugged in" when none was | Neutral wording, with a test |
| UI run | Settings claimed IlmForge applies holidays to scans; the device rules do not | Claim removed |
| UI run | "Simulated Simulated reader" (make repeated in the model) | One display name for make and model |
| DB check | The migration would fail with "already exists" once the build switches to `migrate deploy` after `db push` already added the columns | `IF NOT EXISTS` throughout |
| DB check | The rollback stopped on databases without Prisma's migration table (as production today) | Guarded |
| Review | Restoring a backup on another computer or Windows user would have broken fingerprint storage permanently (key not readable) | Detected at start: local fingerprints cleared and downloaded again, scans kept, user told; with a test |
| Review | Pairing audit entries had no device id | Device id recorded |

## 3. Not tested

- **Any physical fingerprint reader**, the ZKFinger SDK and the ZKTeco adapter's real calls
  (open, capture, merge, identify, lights, error codes from a real device, unplugging a real reader).
  The adapter uses the same library functions and codes as IlmForge Desktop's existing USB reader, but
  that is not a test.
- DigitalPersona and SecuGen readers (recognised only, by design).
- **Running the installer**: install, upgrade over an older version, uninstall, SmartScreen, the
  driver-missing page. Not run on the build computer by policy (it is the owner's working computer).
- Windows 10, other display scalings and small screens, multiple monitors (one Windows 11 machine, 100%).
- Long runs (days), many thousands of templates, very slow or flaky networks beyond the automated cases.
- The deployed Render + Neon server (all server checks were local; nothing was deployed).

## 4. Hardware test plan (to run and record before release)

With a ZKTeco Live20R or SLK20R, the ZKFinger SDK 5.x (x64), a test school, on a spare Windows 10 and a
Windows 11 computer. Record pass/fail, date, tester, reader serial and SDK version.

| # | Do | Expect |
|---|---|---|
| H1 | Install the connector without the SDK | Installer shows the driver page; set-up step 6 names the missing library |
| H2 | Install the SDK, plug the reader in, **Reconnect** | Reader connected: model, serial, image size; step 6 all green |
| H3 | Install the **32-bit** SDK only | *…for a different kind of Windows (32/64-bit)…* |
| H4 | Open ZKTeco's demo, then the connector | *…another program is using it…*; works after closing the demo |
| H5 | Set-up step 7 with a real finger | *The reader read the finger* |
| H6 | Enrol 5 students and 2 staff (3 presses each) | Saved; visible in IlmForge with consent |
| H7 | Enrol the same finger for a second person | Refused (one finger, one person) |
| H8 | Each enrolled person presses 10 times over a day | Recognised every time or asked to press again; present/late and check-in/out right |
| H9 | 10 unenrolled fingers | *Fingerprint not recognised* every time |
| H10 | Wet, dry, partial presses | *Press again* messages; no false match |
| H11 | Unplug the reader during attendance, plug back | Red status, then reconnected by itself; no crash |
| H12 | Network off for 30 min, 20 presses, network on | All 20 arrive once in IlmForge |
| H13 | Power off the computer (no shutdown) right after a press | After restart the scan is there and is sent |
| H14 | Sleep/resume and a full school day running | Reader still works; no growth of memory beyond normal |
| H15 | Upgrade with a newer installer; uninstall | Data kept; uninstall leaves data folder, removes start-up entry |
| H16 | Enrol on IlmForge Desktop's USB reader, scan on the connector (same school) | Recognised (shared `reader` format) |
