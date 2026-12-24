; IlmForge Biometric Connector — Windows installer (Inno Setup 6).
;
; Build with build.ps1 (it publishes the program first), or by hand:
;   ISCC.exe /DAppVersion=1.0.0 /DPublishDir=..\artifacts\publish IlmForgeBiometricConnector.iss
;
; What it does
;   - Installs for the current Windows user only: no administrator rights.
;   - Windows 10 or 11, 64-bit. The .NET 8 runtime is included (self-contained),
;     so nothing else has to be installed first.
;   - Start menu shortcut (and a desktop one if chosen).
;   - Upgrades in place; the connector's data (%LocalAppData%\IlmForge\
;     BiometricConnector: settings, encrypted fingerprints, scans waiting to
;     be sent, backups, logs) is never touched by install, upgrade or uninstall.
;   - Never installs a fingerprint driver or SDK: those are licensed by the
;     reader's maker. It only checks for ZKTeco's library and explains.

#ifndef AppVersion
  #define AppVersion "1.0.0"
#endif
#ifndef PublishDir
  #define PublishDir "..\artifacts\publish"
#endif
#define AppName "IlmForge Biometric Connector"
#define AppExe "IlmForgeBiometricConnector.exe"

[Setup]
; The AppId identifies the program for upgrades and uninstall: never change it.
AppId={{6F0B7A52-3C1E-4D8B-9A57-1B2E4C9D7F31}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=IlmForge
AppPublisherURL=https://ilmforge-erp.vercel.app
AppSupportURL=https://ilmforge-erp.vercel.app
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}
DefaultDirName={autopf}\IlmForge Biometric Connector
DefaultGroupName=IlmForge
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.14393
; The running connector holds this; setup asks to close it first.
AppMutex=Local\IlmForge.BiometricConnector
CloseApplications=no
OutputDir=..\artifacts
OutputBaseFilename=IlmForgeBiometricConnectorSetup
SetupIconFile=..\src\IlmForge.Connector.App\Assets\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Fingerprint attendance for IlmForge"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Open the connector now"; Flags: nowait postinstall skipifsilent

[Code]
var
  DriverPage: TOutputMsgWizardPage;

function ZkLibraryFound: Boolean;
begin
  // In 64-bit install mode the system folder is the 64-bit System32, where the
  // 64-bit ZKFinger library belongs; the connector also honours ILMFORGE_ZKFP_DLL.
  Result := FileExists(ExpandConstant('{sys}\libzkfp.dll'))
    or ((GetEnv('ILMFORGE_ZKFP_DLL') <> '') and FileExists(GetEnv('ILMFORGE_ZKFP_DLL')));
end;

procedure InitializeWizard;
begin
  DriverPage := CreateOutputMsgPage(wpSelectTasks,
    'Fingerprint reader driver',
    'The ZKTeco fingerprint driver was not found on this computer',
    'The connector works with ZKTeco USB fingerprint readers (Live20R, SLK20R, ZK9500, ZK4500). ' +
    'It needs ZKTeco''s own driver package (ZKFinger SDK), which installs libzkfp.dll. ' +
    'This installer does not include it: it is licensed by ZKTeco and comes from ZKTeco or your reader''s supplier.' + #13#10#13#10 +
    'You can carry on now. Install the driver afterwards, plug the reader in, and the connector finds it by itself. ' +
    'The set-up inside the connector checks the driver again (step 6) and shows what is missing.' + #13#10#13#10 +
    'For testing without a reader, the connector has a clearly marked SIMULATED reader.');
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (DriverPage <> nil) and (PageID = DriverPage.ID) and ZkLibraryFound;
end;

procedure CurUninstallStepChanged(CurUninstallStep: TUninstallStep);
begin
  if CurUninstallStep = usUninstall then
  begin
    // "Start with Windows" is set by the program itself; take it away with it.
    // The data folder is kept on purpose (scans not yet sent must not be lost).
    RegDeleteValue(HKEY_CURRENT_USER, 'Software\Microsoft\Windows\CurrentVersion\Run', 'IlmForgeBiometricConnector');
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if CurPageID = wpFinished then
    WizardForm.FinishedLabel.Caption := WizardForm.FinishedLabel.Caption + #13#10#13#10 +
      'Your settings, fingerprints and waiting scans are kept in ' + ExpandConstant('{localappdata}') + '\IlmForge\BiometricConnector. ' +
      'Uninstalling keeps them too; delete that folder yourself to remove everything.';
end;
