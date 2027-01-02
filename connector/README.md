# Daffodils Biometric Connector

A Windows program that connects a **USB fingerprint reader** on a school computer to
**Daffodils ERP School ERP** (online or self-hosted) for student and staff attendance.

- Enrol students and staff (with a parent's or guardian's agreement for students).
- Attendance screen: *Place your finger on the reader* → name, roll number, class, time and
  status (present / late / check-in / check-out), marked by Daffodils ERP with the school's own rules.
- Works with no internet: every scan is saved on the computer first (encrypted database) and
  sent when the connection is back. Daffodils ERP counts each scan once, even if it is sent twice.
- First-run set-up in 12 steps; it does not take attendance until every required check passed.
- Readers: **ZKTeco** USB readers (Live20R / SLK20R, ZK9500) through ZKTeco's ZKFinger SDK.
  DigitalPersona and SecuGen readers are recognised but **not supported** in this version.
  A clearly marked **simulated reader** exists for testing only.

> **Hardware status:** everything here was tested with the simulated reader, automated tests
> and a live local Daffodils ERP server. It has **not** been tested with a physical fingerprint
> reader yet. See [docs/TESTING.md](docs/TESTING.md).

## Mukhtasar tareeqa (Roman Urdu)

1. Reader ke saath ZKTeco ka driver **ZKFinger SDK for Windows** aata hai. Usay computer par aik dafa install karein ([docs/DEVICE-SETUP.md](docs/DEVICE-SETUP.md)).
2. Daffodils ERP website par **Attendance Tracker → Fingerprint Machines → Add a machine or reader → Small USB fingerprint reader → Download the connector**, phir **IlmForgeBiometricConnectorSetup.exe** chalayein (administrator ki zaroorat nahi).
3. Connector khud set-up kholega: Daffodils ERP server ka address (online: `https://ilmforge-erp.onrender.com`), admin login, branch, reader, test press, sync — 12 qadam. Har qadam green hona chahiye.
4. **Enrol fingerprints** se student/staff dhoondein, waldain ki ijazat likhein, ungli chunein aur **teen dafa** rakhein.
5. **Attendance** page (ya **Full screen**) khula rakhein: ungli rakhte hi hazri Daffodils ERP mein lag jati hai. Internet na ho to bhi scan mehfooz rehta hai aur baad mein chala jata hai.

## Documents

| Document | For |
|---|---|
| [docs/INSTALL.md](docs/INSTALL.md) | Installing and setting up at a school (the 12 steps), daily use, upgrade, uninstall |
| [docs/DEVICE-SETUP.md](docs/DEVICE-SETUP.md) | The reader's driver and SDK, Windows settings, supported readers |
| [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md) | What a message means and what to do |
| [docs/DEPLOYMENT-CHECKLIST.md](docs/DEPLOYMENT-CHECKLIST.md) | Server changes, settings and roll-out, step by step |
| [docs/BUILD-RELEASE.md](docs/BUILD-RELEASE.md) | Building, signing and releasing the installer |
| [docs/TESTING.md](docs/TESTING.md) | What was tested, how, and what was not |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How it is built; the API; adding another make of reader |
| [docs/COMPATIBILITY-REPORT.md](docs/COMPATIBILITY-REPORT.md) | What the ERP already had, what was reused and what was added |

## Layout

```
connector/
  IlmForge.Connector.sln
  build.ps1                         tests → self-contained publish → installer
  installer/IlmForgeBiometricConnector.iss   Inno Setup 6 script
  src/
    IlmForge.Connector.Core/        services: devices, matching, enrolment, attendance, sync, ERP client (no UI, no Windows APIs)
    IlmForge.Connector.Data/        SQLite store (encrypted templates), DPAPI, backups, file logs
    IlmForge.Connector.Devices/     reader adapters: ZKTeco (ZKFinger SDK), DigitalPersona/SecuGen (recognised only), simulated
    IlmForge.Connector.App/         WPF program (MVVM, dependency injection)
  tests/IlmForge.Connector.Tests/   xUnit tests (simulated reader, fake server, real SQLite)
  tools/IlmForge.Connector.LiveCheck/  live contract check against a local/staging Daffodils ERP server
```

The server side lives in the ERP's backend: `backend/src/routes/biometricConnector.routes.js`,
`backend/src/routes/connectorDevice.routes.js`, `backend/src/services/biometricConnector.service.js`,
`backend/src/utils/templateCrypto.js` and the migration
`backend/prisma/migrations/20261224000000_biometric_connector`.

## Develop

```powershell
dotnet build IlmForge.Connector.sln
dotnet test IlmForge.Connector.sln
dotnet run --project src/IlmForge.Connector.App          # uses %LocalAppData%\IlmForge\BiometricConnector
$env:ILMFORGE_CONNECTOR_HOME = "$env:TEMP\connector-dev"   # …or any scratch folder instead
```

Needs the .NET 8 SDK (or later) on Windows 10/11 x64.
