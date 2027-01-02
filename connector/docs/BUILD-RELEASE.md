# Build and release

## Prerequisites (build computer)

- Windows 10/11 x64, .NET 8 SDK or later (`dotnet --version`).
- Inno Setup 6 (`ISCC.exe`) for the installer — https://jrsoftware.org/isinfo.php. `build.ps1` looks in
  `-Iscc`, `$env:ISCC`, then the usual install folders. It never installs anything itself.
- A code-signing certificate for releases given to schools (see *Signing*).

Build from a clean checkout of the release commit (not a working copy with other changes).

## Build

```powershell
cd connector
.\build.ps1                    # version from Directory.Build.props
.\build.ps1 -Version 1.0.1     # or a given version
```

It runs the tests (simulated reader only), publishes the program self-contained for win-x64
(`artifacts\publish`, about 150 MB, .NET runtime included), and compiles
`artifacts\DaffodilsBiometricConnectorSetup.exe` (about 50 MB), printing its SHA-256.
Exit code 3 means everything built except the installer because ISCC was not found.

## Version

`Directory.Build.props` → `<Version>`. The installer's `AppId` must never change (it is how Windows
upgrades and uninstalls the program). The connector reports its version to Daffodils ERP on every check-in.

## Live check (before a release)

Runs the real connector services — ERP client, encrypted store, sync, enrolment, attendance — against
a running Daffodils ERP server with the simulated reader. The server must run with
`BIOMETRIC_ALLOW_SIMULATED=1` (a local or staging server only), or it refuses the simulated reader's
fingerprints, as the live server does:

```powershell
$env:ILMFORGE_LIVECHECK_PASSWORD = '<admin password>'
dotnet run --project tools\IlmForge.Connector.LiveCheck -- --url http://127.0.0.1:5000 --user admin@school.pk --school <slug>
```

It pairs a connector, enrols simulated fingers for one student and one staff member, marks their
attendance, checks idempotent resend, removal, consent withdrawal and key replacement, then removes the
fingers (28 checks). It writes to the server it is given, so use a local server on a **copy** of a
database, or staging. Addresses that are not on this computer are refused unless `--allow-remote`.

## Hardware test (before the first release to schools, and when the SDK changes)

Not automated — needs a real reader and the ZKFinger SDK. Follow the plan in [TESTING.md](TESTING.md)
section 4 and record the results there.

## Signing

Unsigned programs make Windows SmartScreen warn. With a certificate (for example in the Windows
certificate store), sign the program before packing it, then the installer:

```powershell
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /a artifacts\publish\IlmForgeBiometricConnector.exe
# build the installer (build.ps1 -SkipTests, or ISCC directly), then:
signtool sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /a artifacts\DaffodilsBiometricConnectorSetup.exe
```

(Inno Setup can also sign during compilation with its `SignTool` setting.)

## Release

1. Tests green, live check green, hardware test recorded.
2. Build and sign; note the SHA-256.
3. Publish the installer (for example a GitHub release tagged `connector-v1.0.0`, with the SHA-256 in
   the notes). Releasing is a deliberate step: it is not done by the build.
4. On the server, set `CONNECTOR_LATEST_VERSION` and `CONNECTOR_DOWNLOAD_URL` (HTTPS) so existing
   connectors offer the update (**About & updates**). Connectors never install updates by themselves.
5. Update the school roll-out notes if anything changed for staff.
