using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Data;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

public sealed partial class SetupStep : ObservableObject
{
    public SetupStep(int number, string title, string help, bool mandatory)
    {
        Number = number;
        Title = title;
        Help = help;
        Mandatory = mandatory;
    }

    public int Number { get; }
    public string Title { get; }
    public string Help { get; }
    public bool Mandatory { get; }

    /// <summary>"" (not done), "ok", "failed", "skipped".</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(Level), nameof(Mark), nameof(MarkIsGlyph))]
    private string _state = "";

    [ObservableProperty] private string? _message;
    [ObservableProperty] private bool _isCurrent;

    public string Level => State switch { "ok" => "ok", "failed" => "bad", "skipped" => "warn", _ => "off" };

    public string Mark => State switch { "ok" => "\uE73E", "failed" => "\uE711", "skipped" => "\uE7BA", _ => Number.ToString(System.Globalization.CultureInfo.InvariantCulture) };

    /// <summary>The mark is an icon (Segoe MDL2 Assets), not the step's number.</summary>
    public bool MarkIsGlyph => State.Length > 0;

    public bool Passed => State is "ok" or "skipped";
}

public sealed record CheckRow(string Name, string Result, string Level);

public sealed record CampusChoice(int? Id, string Name);

/// <summary>
/// The first-run set-up, twelve steps: the server, a connection test, the
/// administrator's sign-in, the school and branch (pairing), the reader, its
/// driver and library, a capture test, the attendance rules, offline storage,
/// a sync test, saving securely, and a summary. It can be left and resumed;
/// the connector takes attendance only after every mandatory step passed.
/// Next does what the step is for when it has not been done yet. Opened again
/// on a set-up computer ("Pair again / change branch"), only the sign-in and
/// the pairing are redone, attendance carries on, and it can be cancelled.
/// </summary>
public sealed partial class SetupWizardViewModel : PageViewModel
{
    /// <summary>What step 5 says, word for word the same as the guide.</summary>
    public const string DriverHelp = "The reader needs ZKTeco's driver, installed once: ZKFinger SDK for Windows, 64-bit (x64). It is on the CD that came with the reader, or ask the seller. Install it, then plug the reader straight into a USB port on this computer (not a hub). The connector finds it by itself within a few seconds.";

    public const string SimulatedBlocksFinish = "The SIMULATED reader is on: attendance taken with it is not real. Switch it off and connect the ZKTeco reader to finish.";

    /// <summary>A ZKTeco reader that is not plugged in: asks ZKTeco's adapter whether its driver is installed.</summary>
    private static readonly UsbDevice ZkTecoProbe = new(KnownReaders.ZKTeco, "", "ZKTeco reader", null, 0, "");

    private readonly SettingsProvider _settings;
    private readonly IErpClient _erp;
    private readonly AdminSession _session;
    private readonly DeviceManager _devices;
    private readonly EnrollmentService _enrollment;
    private readonly SyncEngine _sync;
    private readonly SqliteConnectorStore _store;
    private readonly TemplateLibrary _library;
    private readonly AppInfo _app;
    private readonly AppPaths _paths;
    private readonly Navigator _nav;
    private readonly AdminGate _gate;
    private bool _checkingReader;
    private bool _checkReaderAgain;

    public SetupWizardViewModel(SettingsProvider settings, IErpClient erp, AdminSession session, DeviceManager devices, EnrollmentService enrollment, SyncEngine sync,
        SqliteConnectorStore store, TemplateLibrary library, AppInfo app, AppPaths paths, Navigator nav, AdminGate gate, PressRouter router, ILogger<SetupWizardViewModel> log) : base(log)
    {
        _settings = settings;
        _erp = erp;
        _session = session;
        _devices = devices;
        _enrollment = enrollment;
        _sync = sync;
        _store = store;
        _library = library;
        _app = app;
        _paths = paths;
        _nav = nav;
        _gate = gate;
        Steps = new ObservableCollection<SetupStep>
        {
            new(1, "Daffodils ERP server", "The address of your school's Daffodils ERP server.", true),
            new(2, "Test the connection", "Checks that this computer reaches the Daffodils ERP server safely.", true),
            new(3, "Connect to your school", "Type the pairing code from the Daffodils ERP website, or sign in with the school's admin account.", true),
            new(4, "School and branch", "Choose the branch this reader is for, and pair this computer with Daffodils ERP.", true),
            new(5, "Connect the reader", "Install ZKTeco's driver once, then plug the USB fingerprint reader into this computer.", true),
            new(6, "Driver and library", "Checks Windows' driver and ZKTeco's driver (ZKFinger SDK) for the reader.", true),
            new(7, "Test a press", "Press a finger once to check the reader reads it.", true),
            new(8, "Attendance rules", "The school's rules come from Daffodils ERP; choose how this screen counts scans.", false),
            new(9, "Offline storage", "Scans are saved on this computer first, encrypted, and sent when online.", true),
            new(10, "Test sync", "Checks in with Daffodils ERP and downloads the school's fingerprints.", true),
            new(11, "Save securely", "Checks that the connector's key is stored protected by Windows.", true),
            new(12, "Finish", "A summary of every check.", true),
        };
        devices.StatusChanged += (_, _) => Ui.Post(OnReader);
        // A finger pressed while the set-up runs is not attendance: say so instead of nothing.
        router.PressedWhilePaused += (_, _) => Ui.Post(() =>
        {
            if (IsShown && !Busy) Notice = AttendanceService.PausedMessage;
        });
        _erpUrl = settings.Current.ErpUrl;
        _connectorName = $"Fingerprint reader — {Environment.MachineName}";
        _identifier = settings.Current.LastSignIn ?? "";
        _schoolCode = settings.Current.SchoolSlug ?? "";
        // A pairing code first, unless this computer was set up before by signing in.
        _useCode = string.IsNullOrEmpty(settings.Current.LastSignIn);
    }

    public override string Title => "Set-up";

    public ObservableCollection<SetupStep> Steps { get; }
    public ObservableCollection<CampusChoice> Campuses { get; } = new();
    public ObservableCollection<CheckRow> Checks { get; } = new();

    /// <summary>Step 5's checklist while the reader is not connected: USB, Windows' driver, ZKTeco's driver (32/64-bit).</summary>
    public ObservableCollection<CheckRow> ReaderChecks { get; } = new();

    public string[] Modes { get; } = { "Automatic (Daffodils ERP decides in or out)", "Check-in only", "Check-out only" };

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(Step), nameof(IsFirst), nameof(IsLast))]
    private int _index;

    public SetupStep Step => Steps[Index];
    public bool IsFirst => Index == 0;
    public bool IsLast => Index == Steps.Count - 1;

    // Step fields
    [ObservableProperty] private string _erpUrl;
    [ObservableProperty] private string? _serverNote;
    [ObservableProperty] private string _identifier = "";
    [ObservableProperty] private string _schoolCode = "";
    [ObservableProperty] private string? _signedInText;

    /// <summary>Step 3: a pairing code from the website (true), or the admin's email and password.</summary>
    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(UseSignIn))]
    private bool _useCode = true;

    public bool UseSignIn
    {
        get => !UseCode;
        set => UseCode = !value;
    }

    [ObservableProperty] private string _pairCode = "";
    [ObservableProperty] private string? _codeText;

    /// <summary>Other schools the account administers, and how to choose one (or null).</summary>
    [ObservableProperty] private string? _alsoInText;

    // A pairing code that was checked (step 3) and the school it is for: pairing (step 4) uses it up.
    private string? _checkedCode;
    private SetupInfo? _codeSetup;
    [ObservableProperty] private CampusChoice? _campus;
    [ObservableProperty] private string _connectorName;
    [ObservableProperty] private string? _encryptionText;
    [ObservableProperty] private string _readerLevel = "off";
    [ObservableProperty] private string _readerText = "";
    [ObservableProperty] private string? _readerDetail;
    [ObservableProperty] private bool _readerMissing = true;
    [ObservableProperty] private bool _useSimulated;
    [ObservableProperty] private string _rulesText = "";
    [ObservableProperty] private string _mode = "";
    [ObservableProperty] private int _debounceSeconds = 60;
    [ObservableProperty] private string _storageText = "";
    [ObservableProperty] private bool _autoBackup = true;
    [ObservableProperty] private bool _startWithWindows = true;
    [ObservableProperty] private string _summary = "";
    [ObservableProperty] private bool _canFinish;

    /// <summary>Opened again on a set-up computer: "Cancel – keep the current set-up" is offered.</summary>
    [ObservableProperty] private bool _isRerun;

    /// <summary>Why the set-up is open (the server changed, unpaired, pair again), or null.</summary>
    [ObservableProperty] private string? _reasonText;

    public string Password { get; set; } = "";

    /// <summary>
    /// After every sign-in attempt the password is gone from memory, so the box is
    /// emptied too (true: it was refused, and the box is focused to type it again).
    /// </summary>
    public event Action<bool>? PasswordReset;

    public override void OnShown()
    {
        var s = _settings.Current;
        ErpUrl = s.ErpUrl;
        ServerNote = null;
        UseSimulated = s.UseSimulatedReader;
        Mode = s.Mode switch { AttendanceMode.CheckInOnly => Modes[1], AttendanceMode.CheckOutOnly => Modes[2], _ => Modes[0] };
        DebounceSeconds = s.DebounceSeconds;
        AutoBackup = s.AutoBackup;
        StartWithWindows = s.StartWithWindows || Services.StartWithWindows.IsOn() || !s.Setup.Completed;
        LoadStates();
        Go(FirstOpen(0));
    }

    /// <summary>Each step's state as saved, less what only lives in memory (the sign-in).</summary>
    private void LoadStates()
    {
        var s = _settings.Current;
        IsRerun = s.Setup.Rerun && s.IsPaired;
        ReasonText = s.Setup.Reason;
        foreach (var st in Steps)
            st.State = s.Setup.Steps.TryGetValue(st.Number.ToString(System.Globalization.CultureInfo.InvariantCulture), out var v) ? v : "";
        // Pairing is kept; a sign-in is not (it lives in memory only). Pairing again needs one.
        if (!_session.IsSignedIn && _checkedCode is null && (!s.IsPaired || s.Setup.Rerun)) Steps[2].State = "";
        if (!s.IsPaired) Steps[3].State = "";
    }

    /// <summary>The first step from <paramref name="from"/> on that has not passed (the summary if all have).</summary>
    private int FirstOpen(int from)
    {
        var first = Steps.Skip(from).FirstOrDefault(x => !x.Passed && x.Number < 12);
        return first is null ? Steps.Count - 1 : Steps.IndexOf(first);
    }

    private void Go(int i)
    {
        Index = Math.Clamp(i, 0, Steps.Count - 1);
        foreach (var st in Steps) st.IsCurrent = st.Number == Index + 1;
        Error = null;
        Notice = null;
        _ = EnterAsync();
    }

    /// <summary>What a step does by itself when it is opened.</summary>
    private async Task EnterAsync()
    {
        switch (Step.Number)
        {
            case 2: await TestConnectionAsync(); break;
            case 3:
                SignedInText = _session.IsSignedIn ? SignedInLine() : null;
                if (_checkedCode is null) CodeText = null;
                break;
            case 4: await LoadSchoolAsync(); break;
            case 5: OnReader(); break;
            case 6: await CheckDriverAsync(); break;
            case 8: ShowRules(); break;
            case 9: await CheckStorageAsync(); break;
            case 12: MakeSummary(); break;
        }
    }

    private void Mark(int number, string state, string? message = null)
    {
        var st = Steps[number - 1];
        st.State = state;
        st.Message = message;
        _settings.Update(x =>
        {
            var key = number.ToString(System.Globalization.CultureInfo.InvariantCulture);
            if (state.Length == 0) x.Setup.Steps.Remove(key);
            else x.Setup.Steps[key] = state;
        });
    }

    [RelayCommand]
    private void Back()
    {
        if (!IsFirst) Go(Index - 1);
    }

    /// <summary>
    /// Next does the step when it has not passed (signs in, pairs, tests a press, tests
    /// the sync, saves), and moves on only when it has: a click is never silently lost.
    /// </summary>
    [RelayCommand]
    private async Task NextAsync()
    {
        var next = false;
        await RunAsync(async () =>
        {
            switch (Step.Number)
            {
                case 1: if (!SaveServer()) return; break;
                case 2 when !Step.Passed: await TestConnectionCoreAsync(); break;
                case 3 when !Step.Passed:
                    if (UseCode) await CheckCodeCoreAsync();
                    else await SignInCoreAsync();
                    break;
                case 4 when !Step.Passed: await PairCoreAsync(); break;
                case 6 when !Step.Passed: await CheckDriverCoreAsync(); break;
                case 7 when !Step.Passed: await TestPressCoreAsync(); break;
                case 8: SaveRules(); break;
                case 9 when !Step.Passed: await CheckStorageCoreAsync(); break;
                case 10 when !Step.Passed: await TestSyncCoreAsync(); break;
                case 11 when !Step.Passed: await SaveSecurelyCoreAsync(); break;
            }
            if (Step.Mandatory && !Step.Passed && Step.Number != 12)
            {
                // A refusal already shown in the step's own box is not said a second time.
                var shown = Step.Message is not null && (Step.State == "failed" || Step.Number == 3);
                if (!shown) Error = "Not passed yet: " + (Step.Message ?? (Step.Number == 5 ? ReaderText : null) ?? "do what the step asks, then press Next again.");
            }
            else
                next = true;
        }, "Set-up");
        // Opened after the check has finished, so the next step can run its own checks.
        // Pairing again, the steps already done are not walked through again.
        if (next && !IsLast) Go(IsRerun ? FirstOpen(Index + 1) : Index + 1);
    }

    [RelayCommand]
    private void Open(SetupStep step)
    {
        // Steps can be opened in order only up to the first that has not passed.
        var firstOpen = Steps.FirstOrDefault(x => x.Mandatory && !x.Passed && x.Number < 12);
        if (firstOpen is not null && step.Number > firstOpen.Number) return;
        Go(step.Number - 1);
    }

    /// <summary>Opened again to pair or change branch: leave, keeping the pairing as it is now.</summary>
    [RelayCommand]
    private void CancelRerun()
    {
        Pairing.CancelRerun(_settings);
        IsRerun = false;
        ReasonText = null;
        Log.LogInformation("Set-up opened again and cancelled: the current set-up is kept");
        _nav.Go("dashboard");
    }

    [RelayCommand]
    private void OpenGuide()
    {
        if (!Shell.OpenGuide()) Error = $"The guide could not be opened. It is at {Help.GuideUrl}";
    }

    // ── 1 ──
    /// <summary>Saves the tidied address. A new server while paired means pairing again (asked first).</summary>
    private bool SaveServer()
    {
        var tidy = ErpClient.TidyBaseUrl(ErpUrl);
        var url = tidy.Address.ToString().TrimEnd('/');
        var s = _settings.Current;
        var moved = s.IsPaired && !SameServer(url, s.ErpUrl);
        if (moved && !AdminGate.Confirm("Change the Daffodils ERP server address? This computer is paired with the current server, so it must be paired again with the new one. Scans waiting here are kept."))
        {
            ErpUrl = s.ErpUrl;
            Error = "The server address was not changed.";
            return false;
        }
        _settings.Update(x => x.ErpUrl = url);
        if (moved)
        {
            // The key belongs to the old server: it is never sent to another one.
            Pairing.Forget(_settings, _store, Pairing.ServerChangedReason, serverChanged: true);
            _sync.Trigger();
            Log.LogWarning("Set-up: server address changed while paired; pairing removed on this computer");
            LoadStates();
        }
        ErpUrl = url;
        ServerNote = tidy.Note;
        Mark(1, "ok", $"Server: {url}" + (tidy.Note is null ? "" : $". {tidy.Note}"));
        return true;
    }

    /// <summary>Same server (scheme, host and port), however it was typed.</summary>
    internal static bool SameServer(string a, string b)
    {
        try { return Uri.Compare(ErpClient.NormalizeBaseUrl(a), ErpClient.NormalizeBaseUrl(b), UriComponents.SchemeAndServer, UriFormat.Unescaped, StringComparison.OrdinalIgnoreCase) == 0; }
        catch (ErpException) { return false; }
    }

    // ── 2 ──
    [RelayCommand]
    private Task TestConnectionAsync() => RunAsync(TestConnectionCoreAsync, "Connection test");

    private async Task TestConnectionCoreAsync()
    {
        // The saved address is checked as it is: a test never changes the address the connector sends to.
        var address = ErpClient.NormalizeBaseUrl(_settings.Current.ErpUrl);
        Notice = "Connecting… a sleeping server can take up to a minute to wake.";
        try
        {
            var h = await _erp.CheckHealthAsync(address);
            Notice = null;
            if (h.Ok) Mark(2, "ok", $"{h.Message}{(h.Version is { } v ? $" (Daffodils ERP {v})" : "")}");
            else Mark(2, "failed", h.Message);
        }
        catch (ErpException e)
        {
            Notice = null;
            Mark(2, "failed", e.Message);
            throw;
        }
    }

    // ── 3 ──
    partial void OnUseCodeChanged(bool value)
    {
        Error = null;
        if (Step.Number == 3 && !Step.Passed) Steps[2].Message = null;
    }

    private string SignedInLine()
        => $"Signed in as {_session.User?.Name ?? _session.User?.Email} ({SignInText.RoleName(_session.User?.Role)}) for {_session.School?.Name ?? "your school"}.";

    [RelayCommand]
    private Task CheckCodeAsync() => RunAsync(CheckCodeCoreAsync, "Pairing code");

    /// <summary>The code from the website: which school it is for (the code is used up only by pairing, step 4).</summary>
    private async Task CheckCodeCoreAsync()
    {
        var code = SignInText.PairCode(PairCode);
        if (code.Length != 8)
        {
            Mark(3, "failed", code.Length == 0
                ? "Type the pairing code from the Daffodils ERP website (8 letters and numbers, for example K7M4-QX9P)."
                : $"A pairing code has 8 letters and numbers; this has {code.Length}. Type it again from the Daffodils ERP website.");
            return;
        }
        _erp.BaseUri = ErpClient.NormalizeBaseUrl(_settings.Current.ErpUrl);
        Notice = "Checking the code… a sleeping server can take up to a minute to wake.";
        SetupInfo info;
        try
        {
            info = await _erp.CheckPairCodeAsync(code);
        }
        catch (ErpException e)
        {
            Notice = null;
            Log.LogInformation("Set-up: pairing code refused: {Kind} {Status} {Code}", e.Kind, e.StatusCode, e.Code);
            Mark(3, "failed", e.Message);
            return;
        }
        Notice = null;
        if (info.School is null) throw new ErpException(ErpErrorKind.BadResponse, "The server's answer to the code could not be read.");
        if (!ConfirmSchool(info.School.Id, info.School.Name))
        {
            Mark(3, "", $"Not moved: this computer stays with {_settings.Current.SchoolName ?? "its school"}.");
            return;
        }
        _checkedCode = code;
        _codeSetup = info;
        PairCode = code[..4] + "-" + code[4..];
        CodeText = $"Code accepted for {info.School.Name}. Next: choose the branch and pair this computer.";
        Mark(3, "ok", CodeText);
        Log.LogInformation("Set-up: pairing code accepted for school {Id}", info.School.Id);
    }

    [RelayCommand]
    private Task SignInAsync() => RunAsync(SignInCoreAsync, "Sign-in");

    private async Task SignInCoreAsync()
    {
        var failed = true;
        try
        {
            await _session.SignInAsync(Identifier, Password, SchoolCode, allowOtherSchool: true);
            failed = false;
        }
        catch (ErpException e)
        {
            // Every refusal is in the log (never the password), so support can see what happened.
            Log.LogInformation("Set-up: sign-in refused for {Who}: {Kind} {Status} {Code}", SignInText.Mask(Identifier), e.Kind, e.StatusCode, e.Code);
            var easier = e.StatusCode is 401 or 429 || e.Code is "NOT_ADMIN" or "INVALID_CREDENTIALS"
                ? " Easier: choose \"Pairing code\" above; no password is typed on this computer."
                : "";
            Mark(3, "failed", e.Message + easier);
            return;
        }
        finally
        {
            // Used once and never kept: emptied every time, and after a refusal the box is ready for it again.
            Password = "";
            PasswordReset?.Invoke(failed);
        }
        if (!ConfirmSchool(_session.User?.SchoolId, _session.School?.Name))
        {
            _session.SignOut();
            Mark(3, "", $"Not moved: this computer stays with {_settings.Current.SchoolName ?? "its school"}.");
            return;
        }
        _checkedCode = null;
        _codeSetup = null;
        SignedInText = SignedInLine();
        var others = _session.AlsoIn;
        AlsoInText = others.Count == 0 ? null
            : $"This account is also the administrator of {string.Join(", ", others.Select(o => o.Name))}. To set up this computer for "
              + (others.Count == 1 ? "it" : "one of them") + " instead, type its school code ("
              + string.Join(", ", others.Select(o => o.Slug).Where(x => !string.IsNullOrEmpty(x))) + ") in the box above and sign in again.";
        Mark(3, "ok", SignedInText);
        Log.LogInformation("Set-up: administrator {Id} signed in", _session.User?.Id);
    }

    /// <summary>
    /// A computer set up for one school, now for another: asked first, saying what
    /// happens to the first school's fingerprints and unsent scans (see MoveSchool).
    /// </summary>
    private bool ConfirmSchool(int? schoolId, string? schoolName)
    {
        var s = _settings.Current;
        if (schoolId is null || s.SchoolId is not int old || old == schoolId) return true;
        var pending = _store.Counts(DateTimeOffset.UtcNow, DateTimeOffset.UtcNow).Pending;
        var was = s.SchoolName ?? "another school";
        var now = schoolName ?? "this school";
        return AdminGate.Confirm(
            $"This computer was set up for {was}. Move it to {now}?\n\n"
            + $"{was}'s fingerprints are removed from this computer"
            + (pending > 0 ? $", and its {pending} scan(s) not sent yet are kept aside here (History) and never sent to {now}" : "")
            + $". Remove this connector in {was}'s Daffodils ERP too ({Help.MachinesPath}).",
            "Move to another school");
    }

    /// <summary>Paired for another school than before: the old school's data is not used for the new one.</summary>
    private void MoveSchool(int? oldSchool, int newSchool, string? newName)
    {
        if (oldSchool is null || oldSchool == newSchool) return;
        var setAside = _store.SetAsideOtherSchools(newSchool, $"Taken for the school this computer was set up for before; not sent to {newName ?? "the new school"}.", DateTimeOffset.UtcNow);
        // Its fingerprints are those of the other school's people: none may match here.
        _store.ApplyTemplates(_library.Format, Array.Empty<LocalTemplate>(), Array.Empty<int>(), Array.Empty<LocalPerson>());
        Log.LogWarning("Set-up: moved from school {Old} to {New}; {Count} unsent scan(s) of the old school set aside", oldSchool, newSchool, setAside);
    }

    // ── 4 ──
    private Task LoadSchoolAsync() => RunAsync(async () =>
    {
        SetupInfo setup;
        if (_checkedCode is not null && _codeSetup is not null && !_session.IsSignedIn)
        {
            setup = _codeSetup;
        }
        else if (!_session.IsSignedIn)
        {
            if (_settings.Current.IsPaired && !_settings.Current.Setup.Rerun) return;
            Error = "Connect to your school first (step 3): a pairing code or the admin's sign-in.";
            return;
        }
        else
        {
            var token = await _session.GetAccessTokenAsync();
            setup = await _erp.GetSetupAsync(token);
        }
        Campuses.Clear();
        Campuses.Add(new CampusChoice(null, "All branches (students of every branch)"));
        foreach (var c in setup.Campuses) Campuses.Add(new CampusChoice(c.Id, c.Name + (c.IsMain ? " (main)" : "")));
        var current = _settings.Current.SchoolId == setup.School?.Id ? _settings.Current.CampusId : null;
        Campus = Campuses.FirstOrDefault(c => c.Id == current) ?? Campuses[0];
        if (setup.Rules is not null) _settings.Update(x => { x.Rules = setup.Rules; x.TimeZone = setup.Rules.TimeZone; });
        // Said plainly; the server's own words about its key go to the log only.
        if (setup.Encryption?.Problem is { } problem) Log.LogInformation("The server's fingerprint encryption: {Problem}", problem);
        EncryptionText = setup.Encryption?.Sealed == true
            ? "Daffodils ERP stores fingerprints encrypted, with the school's own key."
            : "Daffodils ERP stores these fingerprints without its extra encryption key. They are still never shown by any page. Daffodils ERP support can switch that encryption on for the server.";
        if (!setup.Formats.Contains("reader"))
            Error = "This Daffodils ERP server does not accept this reader's fingerprints. Update Daffodils ERP.";
    }, "Loading the school");

    [RelayCommand]
    private Task PairAsync() => RunAsync(PairCoreAsync, "Pairing");

    private async Task PairCoreAsync()
    {
        var byCode = _checkedCode is not null && (!_session.IsSignedIn || UseCode);
        if (!byCode && !_session.IsSignedIn) { Error = "Connect to your school first (step 3): a pairing code or the admin's sign-in."; return; }
        if (string.IsNullOrWhiteSpace(ConnectorName)) { Error = "Give this connector a name (for example: Main gate reader)."; return; }
        var s = _settings.Current;
        var schoolId = byCode ? _codeSetup?.School?.Id : _session.User?.SchoolId;
        var replace = s.DeviceId is int id && s.SchoolId == schoolId ? id : (int?)null;
        var request = new PairRequest(ConnectorName.Trim(), Environment.MachineName, _app.Version, Campus?.Id, replace);
        PairResult r;
        if (byCode)
        {
            try
            {
                r = await _erp.ClaimPairCodeAsync(_checkedCode!, request);
            }
            catch (ErpException e) when (e.Code == "bad_code")
            {
                // Expired (15 minutes) or used meanwhile: back to step 3 for a new one.
                _checkedCode = null;
                _codeSetup = null;
                Mark(3, "failed", e.Message);
                throw;
            }
        }
        else
        {
            var token = await _session.GetAccessTokenAsync();
            r = await _erp.PairAsync(token, request);
        }
        var school = r.School ?? (byCode ? _codeSetup?.School : _session.School);
        var newSchool = school?.Id ?? schoolId;
        if (newSchool is int ns) MoveSchool(s.SchoolId, ns, school?.Name);
        _store.SetSecret(Secrets.DeviceKey, r.Key);
        _settings.Update(x =>
        {
            x.DeviceId = r.Device.Id;
            x.DeviceName = r.Device.Name;
            x.CampusId = r.Device.CampusId;
            x.CampusName = Campus?.Id is null ? null : Campus.Name.Replace(" (main)", "", StringComparison.Ordinal);
            x.SchoolId = newSchool;
            x.SchoolName = school?.Name;
            x.SchoolSlug = school?.Slug;
            x.TemplatesSignature = null;
            x.TemplatesSinceUtc = null;
            if (r.Setup?.Rules is { } rules) { x.Rules = rules; x.TimeZone = rules.TimeZone; }
        });
        // A code is used once.
        _checkedCode = null;
        _codeSetup = null;
        _sync.Repaired();
        Mark(4, "ok", $"Paired as \"{r.Device.Name}\" (#{r.Device.Id}) for {school?.Name ?? "the school"}{(Campus?.Id is null ? "" : " — " + Campus.Name)}.");
        Log.LogInformation("Set-up: paired as device {Id} (replace={Replace}, by code={ByCode})", r.Device.Id, replace, byCode);
        Notice = Steps[3].Message;
    }

    // ── 5 ──
    private void OnReader()
    {
        var d = _devices.Status;
        ReaderLevel = d.IsConnected ? (d.Info?.Simulated == true ? "warn" : "ok") : d.State is DeviceState.Searching or DeviceState.Connecting ? "warn" : "bad";
        ReaderText = d.Message;
        ReaderDetail = d.Detail;
        ReaderMissing = !d.IsConnected;
        if (Steps.Count == 0) return;
        if (d.IsConnected && Steps[4].State != "ok") Mark(5, "ok", $"{d.Info?.DisplayName} connected.");
        else if (!d.IsConnected && Steps[4].State == "ok" && !_settings.Current.Setup.Completed) Mark(5, "", null);
        // Not connected: the checklist says what is missing (USB, Windows' driver, ZKTeco's driver, 32/64-bit).
        if (!d.IsConnected && Step.Number == 5 && d.State is not (DeviceState.Searching or DeviceState.Connecting)) _ = RefreshReaderChecksAsync();
    }

    private async Task RefreshReaderChecksAsync()
    {
        // One check at a time; a change while it runs asks for one more.
        if (_checkingReader) { _checkReaderAgain = true; return; }
        _checkingReader = true;
        try
        {
            do
            {
                _checkReaderAgain = false;
                var d = _devices.Status;
                var rows = await Task.Run(() => BuildChecks(d));
                ReaderChecks.Clear();
                foreach (var r in rows) ReaderChecks.Add(r);
            } while (_checkReaderAgain);
        }
        catch (Exception e)
        {
            Log.LogWarning(e, "Reader checklist not made");
        }
        finally
        {
            _checkingReader = false;
        }
    }

    /// <summary>Switch the simulated reader on (administrator, after a warning) or off. For IlmForge support only.</summary>
    [RelayCommand]
    private void ToggleSimulated()
    {
        var on = !_settings.Current.UseSimulatedReader;
        if (on)
        {
            if (!_gate.EnsureSignedIn()) return;
            if (!AdminGate.Confirm("Switch on the SIMULATED reader? It reads no real fingerprints and is only for Daffodils ERP support to test with. Attendance taken with it is not real, and the set-up cannot be finished while it is on.", "Simulated reader")) return;
        }
        _settings.Update(x => x.UseSimulatedReader = on);
        UseSimulated = on;
        Log.LogWarning("Set-up: simulated reader {State}", on ? "ON" : "off");
        Mark(6, "", null);
        Mark(7, "", null);
    }

    [RelayCommand]
    private void Reconnect() => _devices.Reconnect();

    // ── 6 ──
    [RelayCommand]
    private Task CheckDriverAsync() => RunAsync(CheckDriverCoreAsync, "Driver check");

    private async Task CheckDriverCoreAsync()
    {
        Checks.Clear();
        var d = _devices.Status;
        if (d.Info?.Simulated == true)
        {
            Checks.Add(new CheckRow("Simulated reader", "Testing only: no driver or library is checked, and no real fingerprints are read.", "warn"));
            Mark(6, "skipped", "Simulated reader: no real driver or library was checked.");
            return;
        }
        var rows = await Task.Run(() => BuildChecks(d));
        foreach (var r in rows) Checks.Add(r);
        var ok = rows.All(r => r.Level == "ok");
        Mark(6, ok ? "ok" : "failed", ok ? "Driver and library are working." : rows.First(r => r.Level != "ok").Result);
    }

    /// <summary>
    /// The reader's checklist: plugged in, Windows' driver, a make this version drives,
    /// ZKTeco's driver (and its 32/64-bit kind), opened. ZKTeco's driver is installed
    /// before the reader is plugged in, so it is checked even with no reader.
    /// </summary>
    private List<CheckRow> BuildChecks(DeviceStatus d)
    {
        var list = new List<CheckRow>();
        var usb = d.Usb ?? _devices.LastUsbScan.FirstOrDefault(KnownReaders.IsKnown);
        list.Add(usb is null
            ? new CheckRow("Reader on USB", "No fingerprint reader is plugged in. Plug it straight into a USB port on this computer (not a hub).", "bad")
            : new CheckRow("Reader on USB", $"{KnownReaders.VendorName(usb.VendorId)} — {usb.Name} ({usb.UsbId})", "ok"));
        if (usb is not null)
            list.Add(usb.DriverOk
                ? new CheckRow("Windows driver", "Working (Device Manager shows no problem).", "ok")
                : new CheckRow("Windows driver", $"Not working (Device Manager code {usb.ConfigManagerErrorCode}). Install ZKTeco's driver (ZKFinger SDK), then unplug the reader and plug it in again.", "bad"));
        var adapter = usb is null ? null : _devices.Adapters.FirstOrDefault(a => !a.IsSimulated && a.Supports(usb));
        if (usb is not null && adapter is null)
            list.Add(new CheckRow("Supported", KnownReaders.NotSupportedMessage, "bad"));
        var sdkOf = adapter ?? (usb is null ? _devices.Adapters.FirstOrDefault(a => !a.IsSimulated && a.Supports(ZkTecoProbe)) : null);
        if (sdkOf is not null)
        {
            var sdk = sdkOf.CheckSdk();
            list.Add(new CheckRow($"{sdkOf.Vendor}'s driver (SDK, {(Environment.Is64BitProcess ? 64 : 32)}-bit)", sdk.Message, sdk.Available ? "ok" : "bad"));
        }
        if (usb is not null || d.IsConnected)
            list.Add(d.IsConnected
                ? new CheckRow("Reader opened", $"{d.Info?.DisplayName}, serial {d.Info?.SerialNumber ?? "—"}, {d.Info?.Sdk}.", "ok")
                : new CheckRow("Reader opened", d.Message, "bad"));
        return list;
    }

    // ── 7 ──
    [RelayCommand]
    private Task TestPressAsync() => RunAsync(TestPressCoreAsync, "Capture test");

    private async Task TestPressCoreAsync()
    {
        Notice = "Press a finger on the reader now (30 seconds)…";
        var (ok, msg) = await _enrollment.TestCaptureAsync(TimeSpan.FromSeconds(30), CancellationToken.None);
        Notice = null;
        Mark(7, ok ? "ok" : "failed", msg);
        if (!ok) Error = msg;
    }

    /// <summary>The simulated reader has no finger to press: this stands in for one (testing only).</summary>
    [RelayCommand]
    private void SimulatePress()
    {
        if (_settings.Current.UseSimulatedReader) _devices.SimulatePress("setup-test-finger");
    }

    // ── 8 ──
    private void ShowRules()
    {
        var r = _settings.Current.Rules;
        RulesText = r is null
            ? "The rules arrive from Daffodils ERP with the first sync."
            : $"Students are late after {r.LateAfter ?? "—"}; staff after {r.StaffLateAfter ?? "—"}. A second scan within {r.GapMinutes} minutes is ignored by Daffodils ERP. Time zone UTC{r.TimeZone}."
              + (r.Shifts.Count > 0 ? $" Staff shifts: {string.Join(", ", r.Shifts.Select(x => $"{x.Name} from {x.Start}"))}." : "");
    }

    private void SaveRules()
    {
        if (DebounceSeconds is < 5 or > 3600) throw new ErpException(ErpErrorKind.Validation, "'Already scanned' time must be between 5 and 3600 seconds.");
        _settings.Update(x =>
        {
            x.Mode = Mode == Modes[1] ? AttendanceMode.CheckInOnly : Mode == Modes[2] ? AttendanceMode.CheckOutOnly : AttendanceMode.Automatic;
            x.DebounceSeconds = DebounceSeconds;
        });
        Mark(8, "ok", "Saved.");
    }

    // ── 9 ──
    [RelayCommand]
    private Task CheckStorageAsync() => RunAsync(CheckStorageCoreAsync, "Storage check");

    private async Task CheckStorageCoreAsync()
    {
        var (ok, text) = await Task.Run(() =>
        {
            try
            {
                var probe = Path.Combine(_paths.Folder, $".write-test-{Guid.NewGuid():N}");
                File.WriteAllText(probe, "ok");
                File.Delete(probe);
                var drive = new DriveInfo(Path.GetPathRoot(_paths.Folder)!);
                var freeMb = drive.AvailableFreeSpace / (1024 * 1024);
                var counts = _store.Counts(DateTimeOffset.UtcNow, DateTimeOffset.UtcNow);
                var msg = $"Saved in {_store.DatabasePath}. Fingerprints are stored encrypted, with a key only this Windows user on this computer can open. {freeMb:N0} MB free. {counts.Pending} scan(s) waiting to send.";
                return freeMb < 100 ? (false, $"Only {freeMb} MB free on {drive.Name}: free some space (at least 100 MB).") : (true, msg);
            }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                return (false, $"The connector cannot write to {_paths.Folder}: {e.Message}");
            }
        });
        StorageText = text;
        if (ok) _settings.Update(x => x.AutoBackup = AutoBackup);
        Mark(9, ok ? "ok" : "failed", text);
    }

    // ── 10 ──
    [RelayCommand]
    private Task TestSyncAsync() => RunAsync(TestSyncCoreAsync, "Sync test");

    private async Task TestSyncCoreAsync()
    {
        var ok = await _sync.SyncNowAsync();
        if (!ok)
        {
            Mark(10, "failed", _sync.Status.Message);
            Error = _sync.Status.Message;
            return;
        }
        var fmt = _library.Format;
        Mark(10, "ok", $"Connected. {_store.TemplateCount(fmt)} fingerprint(s) of {_store.PeopleWithTemplates(fmt)} people downloaded; {_library.Loaded} loaded into the reader.");
        Notice = Steps[9].Message;
    }

    // ── 11 ──
    [RelayCommand]
    private Task SaveSecurelyAsync() => RunAsync(SaveSecurelyCoreAsync, "Saving");

    private async Task SaveSecurelyCoreAsync()
    {
        await Task.Yield();
        var key = _store.GetSecret(Secrets.DeviceKey);
        if (key is null || !key.StartsWith("ifc_", StringComparison.Ordinal))
        {
            Mark(11, "failed", "The connector's key could not be read back. Pair again (step 4).");
            return;
        }
        _settings.Update(x => x.StartWithWindows = StartWithWindows);
        try { Services.StartWithWindows.Set(StartWithWindows); }
        catch (Exception e) { Log.LogWarning(e, "Start with Windows not set"); }
        _settings.Reload();
        if (!_settings.Current.IsPaired)
        {
            Mark(11, "failed", "The settings were not saved. See Logs.");
            return;
        }
        Mark(11, "ok", "The pairing key is stored encrypted, for this Windows user only; settings saved. Passwords and sign-in tokens are never stored.");
    }

    // ── 12 ──
    private void MakeSummary()
    {
        var failed = Steps.Where(s => s.Mandatory && s.Number < 12 && !s.Passed).ToList();
        var s = _settings.Current;
        var simulated = s.UseSimulatedReader;
        CanFinish = failed.Count == 0 && !simulated;
        Summary = simulated ? SimulatedBlocksFinish
            : CanFinish ? $"Ready. {s.SchoolName}{(s.CampusName is { } c ? " — " + c : "")}, connector \"{s.DeviceName}\". Attendance starts when you press Finish."
            : $"Not finished: {string.Join(", ", failed.Select(f => $"step {f.Number} ({f.Title})"))} must pass first.";
    }

    [RelayCommand]
    private void Finish()
    {
        MakeSummary();
        if (!CanFinish) { Error = Summary; return; }
        _settings.Update(x =>
        {
            x.Setup.Completed = true;
            x.Setup.Rerun = false;
            x.Setup.Reason = null;
            x.Setup.Steps["12"] = "ok";
        });
        Steps[11].State = "ok";
        IsRerun = false;
        ReasonText = null;
        Log.LogInformation("Set-up finished");
        _nav.Go("dashboard");
    }
}
