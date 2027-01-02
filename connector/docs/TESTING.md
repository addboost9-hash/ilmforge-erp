# Testing report

Date: 24 December 2026, updated 26 December 2026 after a review of the fingerprint features, and again for
visitors' fingerprints at the Visitor Desk (connector 1.1.0, section 1b), and on 30 December 2026 for connector 1.3.0
(pairing code and sign-in, section 1d). Build computer: Windows 11 Pro 24H2 (26100), x64,
.NET SDK 9.0.302 targeting .NET 8.

**No fingerprint reader and no ZKFinger SDK (`libzkfp.dll`) were available on the build computer.
Nothing in this report is a hardware test.** Everything below used the simulated reader, fakes, or a
local server. The hardware test plan is in section 4; its results are still to be recorded.

## 1. What was run

| Check | How | Result |
|---|---|---|
| Connector unit and integration tests | `dotnet test` (xUnit): simulated reader, fake Daffodils ERP server, real SQLite and DPAPI in temporary folders | **113 / 113 passed**, Debug and Release, 0 build warnings (warnings are errors); the 9 reader-timing tests run 5 times in a row, all passed |
| Backend connector tests | `vitest` `tests/attendance/connector.test.mjs`, in-memory database fake | **35 / 35 passed** |
| Whole backend suite, clean checkout of the commit | `vitest run` in a fresh git worktree of the commit | **43 files, 571 tests passed** |
| Frontend production build, clean checkout | `vite build` | **Built**, no errors |
| Live contract check | `tools/IlmForge.Connector.LiveCheck`: the real connector services against the real backend (local, loopback only), on a **copy** of a development database, simulated reader | **28 / 28 checks passed** (run twice) |
| Live contract check on **PostgreSQL** | The committed backend (a clean checkout, production mode, no `.env`) against a throwaway PostgreSQL 18 database made by `db push` and the seed, as Render and Neon run it | **28 / 28, twice.** Without `BIOMETRIC_ALLOW_SIMULATED` the same server refuses the simulated reader's fingerprints with its message, as the live server will |
| ZKTeco wall machine (ADMS) on PostgreSQL | A machine's own requests played by hand: start-up options, `getrequest`, `ATTLOG` lines for a student, a staff member and an unknown number, then the same lines again | Options sent; punches saved at the school's time (+05:00); the unknown number kept unmatched; the repeat saved nothing new |
| People search on PostgreSQL | `Ali`, `ali`, `ALI`, part of a name | Same results in every case |
| Set-up wizard and every page, through the real UI | Windows UI Automation drove the program: all 12 set-up steps against the local server, then each of the 10 pages; screenshots reviewed | **All steps passed, all pages shown**; no errors and no data-binding errors in the log |
| Data-binding error detection | A deliberately broken binding, built and run once, then removed | Caught and logged — so the clean logs above are meaningful |
| Database change on PostgreSQL | Throwaway PostgreSQL 18 cluster: previous schema → deploy as Render does (`db push`) → migration SQL → rollback → migration again → compare with the schema | Additive only; migration a no-op after `db push`; rollback and re-apply clean; **no difference** from the schema at the end |
| Self-contained program | `dotnet publish -r win-x64 --self-contained`, started against an empty data folder | Starts, opens the set-up, runs |
| Installer | Inno Setup 6.7.3 compiled `IlmForgeBiometricConnectorSetup.exe` (48.2 MB, SHA-256 `0384DB80…3EAC92`) from a clean checkout of the 26 December commit; its program started against an empty data folder | **Compiled. Not installed or run** (see section 3) |

### Connector tests by area (113 cases)

| Area | Covers |
|---|---|
| Device (13) | no reader; reader without a driver; ZKTeco reader without ZKTeco's library; 32-bit library only (bitness read from the file header); a file that is not ZKTeco's library refused; DigitalPersona and SecuGen → the exact "not supported" message; failing USB listing does not stop the program; USB rows of one device merged; unplug and find again; work on a missing reader fails cleanly; one finger = one press; simulated templates never match real ones |
| Enrolment (16) | three presses enrolled and usable at once; a different finger or poor press asked again; one finger never kept for two people; same finger again needs re-enrol; parent/guardian agreement for students, staff for themselves; sign-in needed, ended sign-in told; already enrolled in Daffodils ERP told; needs the internet, keeps nothing offline; timeout and cancel keep nothing; presses during enrolment never count as attendance; removal here and in Daffodils ERP; capture test keeps nothing |
| Attendance and sync (17) | fingerprints downloaded and loaded into the reader; known finger saved, then marked by Daffodils ERP; staff; unknown finger and poor press save nothing; pressing again at once is *already scanned*; many people in a row each recorded once; nothing recorded before pairing; check-out-only direction sent; no internet → scans wait and are sent later; a scan sent twice is marked once; refused scans kept as not marked, unanswered ones retried; removed connector keeps its scans and stops calling; connector switched off in Daffodils ERP; only changed fingerprints downloaded, removed ones forgotten; reader unplugged and back gets its fingerprints again; matching works with no internet from the start |
| ERP client and sign-in (18) | address rules (HTTPS required except localhost; website address vs server explained); server answers mapped (401 removed vs sign-in ended, 403, 404, 409, 429, 5xx, offline, timeout); key only in the header; token renewal, idle sign-out, refused renewal signs out; wrong password, must-change password; only admin and super admin can sign in (a principal is refused, as Daffodils ERP's fingerprint routes refuse them); another school's account refused once paired |
| Store (9) | a scan survives closing the program; the same scan cannot be written twice; oldest first, waiting after a failure; clearing old scans never deletes an unsent one; counts; templates and the key encrypted on disk; downloaded templates replace old ones in one go; damaged database reported, not used; settings saved |
| Backup and logs (7) | backup holds waiting scans and restores; a non-backup file refused; daily backup once a day; damaged database replaced by the newest backup; logs never keep a fingerprint; redaction of keys, tokens, passwords, bearer headers |
| Reader timing (9) | a real reader's looks played by a scripted reader: an unclear first look followed by a clear one is one press, not "poor"; an empty look in the middle of a press is not a second press; lifting and pressing again is; lifted after only unclear looks → one *press again*; held unclear → told once while still down; an unexpected library code is logged once and the next press counts; one status check that misses the reader does not unplug it, two do; unplugging during an enrolment or the capture test ends it at once |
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

## 1b. Visitors' fingerprints (Visitor Desk, connector 1.1.0) — 26 December 2026

| Check | How | Result |
|---|---|---|
| Connector tests | `dotnet test` (Release) | **132 / 132 passed** (113 before + 17 visitor + 2 ERP client), 0 warnings |
| Backend tests | `vitest run` | **50 files, 652 tests passed**; `tests/visitors/visitor-fingerprint.test.mjs` 24 / 24 |
| Live contract check on PostgreSQL | LiveCheck against the backend (clean checkout of the commit plus this change, production mode, no `.env`) on a throwaway PostgreSQL 18 database (`db push` + seed) | **40 / 40, twice**, including 12 new: connector listed as able and online; new visitor read (3 presses); visit saved with only a name and the fingerprint; the same read refused a second time; the fingerprint downloaded at the next sync; found again with one press; second visit on the same record; a staff member's finger refused; a visitor's press makes no attendance; the server refuses a visitor's PIN as a scan; the desk cancelling frees the reader; the admin's removal reaches the connector |
| Visitor Desk in a browser | Playwright (local only, outside requests and service workers blocked) against the same server, with a stand-in 1.1.0 connector answering over the real connector API | **20 / 20**: Name marked needed, the rest optional, *No CNIC* gone; consent needed before reading; empty name sends nothing; name-only visit saved; new fingerprint read and kept; returning visitor found and the form filled; both visits on one record; *Fingerprint kept* and the admin's **Remove fingerprint**; phone width fits; no page errors |
| Database change | previous schema → migration → again → compare → rollback → compare | Additive (two tables); idempotent; **no difference** either way |

Found and fixed while testing: the desk's progress line repeated the press count ("(1 of 3 done). (1 of 3)").
Not tested: a real reader (as above). The 1.1.0 installer was later built from a clean checkout of commit
6836388 (132 / 132 tests passed) and published as the pre-release `connector-v1.1.0`; its download was checked
against its SHA-256.

## 1c. Connector 1.2.0 (the fingerprint audit) — 26 December 2026

| Check | How | Result |
|---|---|---|
| Connector tests | `dotnet test` (Release) | **185 / 185 passed** (132 before; 53 new: address clean-up, the "not sent" banner and clock messages, update offers, the unreadable-fingerprint loop, enrolment page refresh, pairing again, set-up Next and Finish, settings key, sounds), 0 warnings |
| Installer | `build.ps1 -Iscc` from a clean checkout of commit 1c8b2ce (Inno Setup 6.7.3) | Compiled with no warnings; `IlmForgeBiometricConnectorSetup.exe` 48.2 MB, version 1.2.0, SHA-256 `D73E791CB540E8D576FE96A4E4F9D1D48904BC759C6D253DF6147826BC684600`. Not code-signed. Published as the pre-release `connector-v1.2.0`; the public download was checked against this SHA-256 |
| Backend with it | `vitest run` | **690 passed** (634 in a clean checkout of the backend commit) |
| Website with it | Playwright (local only) against a scratch PostgreSQL server with a stand-in connector | **28 / 28**: Add a machine or reader → Small USB fingerprint reader (steps, download, guide, server address), "paired on {computer}" by itself, update offered only to an older connector, "Reader unplugged", Switch off / Remove asked first, People & fingers enrol message, Visitor Desk reader name and "Not this person? Clear", phone width |

Not run: the connector's windows themselves (layout is unchecked), the installer on a computer (closing
an open connector, the driver page's guide button), and a real reader (section 4).

## 1d. Connector 1.3.0 (pairing code, sign-in that works) — 30 December 2026

Everything below ran on a clean checkout of commit 53f8547.

| Check | How | Result |
|---|---|---|
| Connector tests | `dotnet test` (Release) | **220 / 220 passed** (185 before; 35 new: email/phone and school-code tidy-up, each refusal's message, pairing code checked and claimed, wrong/used code, moving to another school, set-up step 3), 0 warnings |
| Backend tests | `vitest run` | **45 files, 650 passed**; new: `tests/auth/login-choice.test.mjs` 8 / 8 (account choice, codes, nothing told before the password), 8 pairing-code tests in `tests/attendance/connector.test.mjs` |
| Website | `vite build` | Built |
| Server on PostgreSQL | The committed backend (production mode, no `.env`) on a throwaway PostgreSQL 18 database, an HTTP script | **20 / 20**: connector sign-in; wrong password → 401 `INVALID_CREDENTIALS`; website sign-in unchanged; admin makes a code (not without sign-in), stored only as a hash; code checked in any case and with spaces; short code → `bad_code`; a branch of another school refused and the code kept; claim → key, device and the school's set-up, audit says *paired by code*; second use → `bad_code`; the new key works; a new code ends the earlier one; school expired → `school_inactive` / `SCHOOL_INACTIVE` only with the right password (a wrong one still says just *not right*); 21 wrong codes → 429 `too_many` |
| The connector's own client | A small program using the connector's real `ErpClient` and `AdminSession` against the same server | **9 / 9**: wrong password gives the plain message; spaces and an invisible character around the email are removed; the email is remembered (never the password); typed code tidied; code checked and claimed (key, device, set-up); used and short codes refused as *not right* (not "trying again") |
| Live contract check | LiveCheck against the same server | **40 / 40** (sign-in, pairing, enrolment, attendance, Visitor Desk, removal, re-pairing) |
| Installer | `build.ps1 -Iscc` (Inno Setup 6.7.3) | Compiled with no warnings; `IlmForgeBiometricConnectorSetup.exe` 48.2 MB, version 1.3.0, SHA-256 `112D3997F5789E01A4DB16CE70504626C83937D3C7302700207CA022F7BF61EA`. Not code-signed. Published as the pre-release `connector-v1.3.0`; the public download was checked against this SHA-256 |

Found and fixed while testing: a refused sign-in was shown twice (red line and the step box); *Not moved* was
replaced by *Not passed yet*. Not run: the installer on a computer, the connector's windows beyond step 3
(seen once on screen while it was made), and a real reader (section 4).

## 2. Problems found by this testing, and fixed

| Found by | Problem | Fix |
|---|---|---|
| Unit test | A failed database open on a damaged file left the connection open, so recovery could not move the file | Connection disposed on failure |
| Live check | The backend's generated database client was older than the schema (pairing failed with HTTP 500) | Regenerated locally; nothing to change in the commit (Render generates it on build) |
| UI run | Set-up step numbers drawn as empty boxes (icon font has no digits) | Numbers in Segoe UI, icons only for ✓ ✗ ! |
| UI run | With the simulated reader, set-up step 7 could not pass (no way to press) | *Simulate a press (testing only)* button, shown only with the simulated reader |
| UI run | Reader page said a DigitalPersona/SecuGen reader "is plugged in" when none was | Neutral wording, with a test |
| UI run | Settings claimed Daffodils ERP applies holidays to scans; the device rules do not | Claim removed |
| UI run | "Simulated Simulated reader" (make repeated in the model) | One display name for make and model |
| DB check | The migration would fail with "already exists" once the build switches to `migrate deploy` after `db push` already added the columns | `IF NOT EXISTS` throughout |
| DB check | The rollback stopped on databases without Prisma's migration table (as production today) | Guarded |
| Review | Restoring a backup on another computer or Windows user would have broken fingerprint storage permanently (key not readable) | Detected at start: local fingerprints cleared and downloaded again, scans kept, user told; with a test |
| Review | Pairing audit entries had no device id | Device id recorded |
| Review (26 Dec) | An unclear first look as a finger lands showed *Poor scan* and hid the clear look after it (set-up step 7 could fail at once) | *Press again* only when lifted with no clear look, or after 1.2 s of unclear looks |
| Review (26 Dec) | One empty look while a finger rolls re-armed the reader: one press counted twice (*Already scanned* right after *Recorded*; two enrolment samples from one press) | The reader must look empty for 250 ms before the next press |
| Review (26 Dec) | Unexpected library codes were never logged | Logged with the code (first time, then every 500th); recognised fingers logged with number and score |
| Review (26 Dec) | One status check missing the reader unplugged it | Two in a row needed |
| Review (26 Dec) | Unplugging during an enrolment waited a minute | Ends at once with a clear message |
| Review (26 Dec) | A principal could sign in, then was refused when pairing (Daffodils ERP's fingerprint routes leave out the principal) | Connector signs in admin and super admin only, and says so |
| Review (26 Dec) | The server kept the simulated reader's test fingerprints as real ones | Refused unless `BIOMETRIC_ALLOW_SIMULATED=1` (never on the live server) |
| Review (26 Dec) | A connector computer's clock 4+ minutes fast lost every scan; slow clocks shifted arrivals; no clock warning on the card | Scan times corrected by the clock offset of the last hello (2 min to 2 days); the offset shown on the card |
| Review (26 Dec) | A branch's connector accepted another branch's student, whose finger then never loaded on it | Refused with the reason; students with no branch load on every branch's connector |
| Review (26 Dec) | *People & fingers → Enrol* offered the connector and then failed with advice for wall machines | Connector left out; the row says to enrol from the connector app |
| SDK check (26 Dec) | ZK4500 was listed as supported, but ZKTeco does not list it for ZKFinger SDK 5.x | Removed from every list; ZK6500 / ZK8500R noted as listed by ZKTeco but untried |

## 3. Not tested

- **Any physical fingerprint reader**, the ZKFinger SDK and the ZKTeco adapter's real calls
  (open, capture, merge, identify, lights, error codes from a real device, unplugging a real reader).
  The adapter uses the same library functions and codes as Daffodils ERP Desktop's existing USB reader, but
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
| H2 | Install the SDK, plug the reader in, **Reconnect reader** | Reader connected: model, serial, image size; step 6 all green |
| H3 | Install the **32-bit** SDK only | *…for a different kind of Windows (32/64-bit)…* |
| H4 | Open ZKTeco's demo, then the connector | *…another program is using it…*; works after closing the demo |
| H5 | Set-up step 7 with a real finger | *The reader read the finger* |
| H6 | Enrol 5 students and 2 staff (3 presses each) | Saved; visible in Daffodils ERP with consent |
| H7 | Enrol the same finger for a second person | Refused (one finger, one person) |
| H8 | Each enrolled person presses 10 times over a day | Recognised every time or asked to press again; present/late and check-in/out right |
| H9 | 10 unenrolled fingers | *Fingerprint not recognised* every time |
| H10 | Wet, dry, partial presses | *Press again* messages; no false match |
| H11 | Unplug the reader during attendance, plug back | Red status, then reconnected by itself; no crash |
| H12 | Network off for 30 min, 20 presses, network on | All 20 arrive once in Daffodils ERP |
| H13 | Power off the computer (no shutdown) right after a press | After restart the scan is there and is sent |
| H14 | Sleep/resume and a full school day running | Reader still works; no growth of memory beyond normal |
| H15 | Upgrade with a newer installer; uninstall | Data kept; uninstall leaves data folder, removes start-up entry |
| H16 | Enrol on Daffodils ERP Desktop's USB reader, scan on the connector (same school) | Recognised (shared `reader` format) |
| H17 | Hold a finger on the reader for 3 seconds, rolling it a little; then press quickly 5 times | One scan for the long press; each quick press after lifting is its own press |
| H18 | After a day, **Logs**: lines *Finger recognised … score*, *Enrolment press … scored*, *Reader answered library code …* | Note the scores (to set thresholds) and any codes, and send them to Daffodils ERP support |
| H19 | Unplug the reader in the middle of an enrolment | Enrolment ends at once: *unplugged … Nothing was saved* |
