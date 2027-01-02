; Daffodils Biometric Connector — Windows installer (Inno Setup 6).
;
; Build with build.ps1 (it publishes the program first), or by hand:
;   ISCC.exe /DAppVersion=1.4.0 /DPublishDir=..\artifacts\publish IlmForgeBiometricConnector.iss
;   Signed (build.ps1 -CertThumbprint does this): add /DSignTool=ilmforge and
;   /S"ilmforge=signtool.exe sign /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 /sha1 <thumbprint> $f"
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
;     reader's maker. It only checks for ZKTeco's library and explains, with
;     a button that opens the setup guide.
;   - An open connector is asked to close (the Quit signal) before files are
;     replaced, and a silent upgrade opens it again afterwards.

#ifndef AppVersion
  #define AppVersion "1.4.0"
#endif
#ifndef PublishDir
  #define PublishDir "..\artifacts\publish"
#endif
#define AppName "Daffodils Biometric Connector"
; Before 1.4.0 it was the IlmForge Biometric Connector: its shortcuts are
; replaced (see [InstallDelete]); the exe, its data folder, the mutex and the
; auto-start entry keep their names so an upgrade carries on as before.
#define OldAppName "IlmForge Biometric Connector"
#define AppExe "IlmForgeBiometricConnector.exe"
#define GuideUrl "https://ilmforge-erp.vercel.app/guides/IlmForge-Biometric-Connector-Guide.pdf"
; ZKTeco's own page for the driver (it asks for a ZKTeco account to download).
#define ZkDriverUrl "https://www.zkteco.com/en/Biometrics_Module_SDK/ZKFinger-SDK-for-Windows"

[Setup]
; The AppId identifies the program for upgrades and uninstall: never change it.
AppId={{6F0B7A52-3C1E-4D8B-9A57-1B2E4C9D7F31}
AppName={#AppName}
AppVersion={#AppVersion}
AppVerName={#AppName} {#AppVersion}
AppPublisher=Daffodils Foundation ERP
AppPublisherURL=https://ilmforge-erp.vercel.app
AppSupportURL=https://ilmforge-erp.vercel.app
VersionInfoVersion={#AppVersion}
VersionInfoProductName={#AppName}
DefaultDirName={autopf}\Daffodils Biometric Connector
DefaultGroupName=Daffodils ERP
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.14393
; No AppMutex: it would stop setup at its first page. The open connector is
; closed in PrepareToInstall / InitializeUninstall instead (see [Code]).
CloseApplications=no
OutputDir=..\artifacts
OutputBaseFilename=DaffodilsBiometricConnectorSetup
SetupIconFile=..\src\IlmForge.Connector.App\Assets\icon.ico
UninstallDisplayIcon={app}\{#AppExe}
UninstallDisplayName={#AppName}
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
ShowLanguageDialog=no
#ifdef SignTool
; Signed with the school's or IlmForge's certificate: Windows SmartScreen then
; shows IlmForge as the publisher instead of "Unknown publisher".
SignTool={#SignTool}
SignedUninstaller=yes
#endif

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"

[Files]
Source: "{#PublishDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[InstallDelete]
; The shortcuts of the versions before 1.4.0 (named IlmForge Biometric Connector).
Type: files; Name: "{autoprograms}\{#OldAppName}.lnk"
Type: files; Name: "{autodesktop}\{#OldAppName}.lnk"

[Icons]
Name: "{autoprograms}\{#AppName}"; Filename: "{app}\{#AppExe}"; Comment: "Fingerprint attendance for Daffodils Foundation ERP"
Name: "{autodesktop}\{#AppName}"; Filename: "{app}\{#AppExe}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#AppExe}"; Description: "Open the connector now"; Flags: nowait postinstall skipifsilent
; A silent upgrade (for example from IlmForge support) opens the connector again if it was open.
Filename: "{app}\{#AppExe}"; Flags: nowait; Check: WasRunning and WizardSilent

[Code]
const
  // The running connector holds this mutex, and closes by itself when the event is set
  // (it then saves, releases the mutex and exits without asking).
  AppMutexName = 'Local\IlmForge.BiometricConnector';
  QuitEventName = 'Local\IlmForge.BiometricConnector.Quit';
  EVENT_MODIFY_STATE = $0002;
  StillOpenText = 'The Daffodils Biometric Connector is still open. Close its window (the X at the top right, then Yes), then click Retry.';

var
  DriverPage: TOutputMsgWizardPage;
  ConnectorWasRunning: Boolean;

function OpenEvent(dwDesiredAccess: Cardinal; bInheritHandle: Boolean; lpName: String): THandle;
  external 'OpenEventW@kernel32.dll stdcall';
function SetEvent(hEvent: THandle): Boolean;
  external 'SetEvent@kernel32.dll stdcall';
function CloseHandle(hObject: THandle): Boolean;
  external 'CloseHandle@kernel32.dll stdcall';

function WasRunning: Boolean;
begin
  Result := ConnectorWasRunning;
end;

// Asks a running connector to close and waits for it (about 15 seconds at most).
// True when it is closed (or was not running); a version that does not know the
// signal (1.1 and older) is asked for by a message instead.
function CloseConnector: Boolean;
var
  H: THandle;
  I: Integer;
begin
  if CheckForMutexes(AppMutexName) then
  begin
    ConnectorWasRunning := True;
    H := OpenEvent(EVENT_MODIFY_STATE, False, QuitEventName);
    if H <> 0 then
    begin
      SetEvent(H);
      CloseHandle(H);
      I := 0;
      while CheckForMutexes(AppMutexName) and (I < 60) do
      begin
        Sleep(250);
        I := I + 1;
      end;
    end;
  end;
  while CheckForMutexes(AppMutexName) do
  begin
    if SuppressibleMsgBox(StillOpenText, mbError, MB_RETRYCANCEL, IDCANCEL) <> IDRETRY then
    begin
      Result := False;
      Exit;
    end;
  end;
  Result := True;
end;

function ZkLibraryFound: Boolean;
begin
  // In 64-bit install mode the system folder is the 64-bit System32, where the
  // 64-bit ZKFinger library belongs; the connector also honours ILMFORGE_ZKFP_DLL.
  Result := FileExists(ExpandConstant('{sys}\libzkfp.dll'))
    or ((GetEnv('ILMFORGE_ZKFP_DLL') <> '') and FileExists(GetEnv('ILMFORGE_ZKFP_DLL')));
end;

procedure OpenGuideClick(Sender: TObject);
var
  ErrorCode: Integer;
begin
  if not ShellExec('open', '{#GuideUrl}', '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode) then
    MsgBox('The guide could not be opened. It is at {#GuideUrl}', mbInformation, MB_OK);
end;

procedure OpenDriverClick(Sender: TObject);
var
  ErrorCode: Integer;
begin
  if not ShellExec('open', '{#ZkDriverUrl}', '', '', SW_SHOWNORMAL, ewNoWait, ErrorCode) then
    MsgBox('The page could not be opened. It is at {#ZkDriverUrl}', mbInformation, MB_OK);
end;

procedure InitializeWizard;
var
  GuideButton, DriverButton: TNewButton;
begin
  DriverPage := CreateOutputMsgPage(wpSelectTasks,
    'Fingerprint reader driver',
    'ZKTeco''s fingerprint driver is not installed yet',
    'The connector works with ZKTeco USB fingerprint readers (Live20R, SLK20R, ZK9500). ' +
    'They need ZKTeco''s driver, installed once: ZKFinger SDK for Windows, 64-bit (x64). ' +
    'It is not included here because ZKTeco licenses it: get it from the reader''s seller or CD, or from ZKTeco''s download page (it asks you to sign in with a ZKTeco account).' + #13#10#13#10 +
    'You can finish this installation first. Then install the driver and plug the reader in: the connector finds it by itself.');
  GuideButton := TNewButton.Create(DriverPage);
  GuideButton.Parent := DriverPage.Surface;
  GuideButton.Caption := 'Open the setup guide';
  GuideButton.Left := 0;
  GuideButton.Top := DriverPage.MsgLabel.Top + DriverPage.MsgLabel.Height + ScaleY(16);
  GuideButton.Width := ScaleX(170);
  GuideButton.Height := WizardForm.NextButton.Height;
  GuideButton.OnClick := @OpenGuideClick;
  DriverButton := TNewButton.Create(DriverPage);
  DriverButton.Parent := DriverPage.Surface;
  DriverButton.Caption := 'ZKTeco''s download page';
  DriverButton.Left := GuideButton.Left + GuideButton.Width + ScaleX(10);
  DriverButton.Top := GuideButton.Top;
  DriverButton.Width := ScaleX(170);
  DriverButton.Height := GuideButton.Height;
  DriverButton.OnClick := @OpenDriverClick;
  // The Ready page's first line can be long: wrap it instead of hiding it to the right.
  WizardForm.ReadyMemo.WordWrap := True;
end;

function ShouldSkipPage(PageID: Integer): Boolean;
begin
  Result := (DriverPage <> nil) and (PageID = DriverPage.ID) and ZkLibraryFound;
end;

function UpdateReadyMemo(Space, NewLine, MemoUserInfoInfo, MemoDirInfo, MemoTypeInfo, MemoComponentsInfo, MemoGroupInfo, MemoTasksInfo: String): String;
begin
  Result := 'The connector is installed for this Windows user only: install it while signed in to the Windows account used on this computer every day.' + NewLine;
  if MemoDirInfo <> '' then Result := Result + NewLine + MemoDirInfo + NewLine;
  if MemoGroupInfo <> '' then Result := Result + NewLine + MemoGroupInfo + NewLine;
  if MemoTasksInfo <> '' then Result := Result + NewLine + MemoTasksInfo + NewLine;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  // An open connector is closed first (its program files are replaced); it is opened again afterwards.
  if CloseConnector then
    Result := ''
  else
    Result := 'The connector is still open, so nothing was installed. Close it, then run this installer again.';
end;

function InitializeUninstall: Boolean;
begin
  Result := CloseConnector;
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
