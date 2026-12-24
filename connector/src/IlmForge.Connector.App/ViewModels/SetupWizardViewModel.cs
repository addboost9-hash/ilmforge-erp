using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core;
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
/// </summary>
public sealed partial class SetupWizardViewModel : PageViewModel
{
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

    public SetupWizardViewModel(SettingsProvider settings, IErpClient erp, AdminSession session, DeviceManager devices, EnrollmentService enrollment, SyncEngine sync,
        SqliteConnectorStore store, TemplateLibrary library, AppInfo app, AppPaths paths, Navigator nav, ILogger<SetupWizardViewModel> log) : base(log)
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
        Steps = new ObservableCollection<SetupStep>
        {
            new(1, "IlmForge server", "The address of your school's IlmForge server.", true),
            new(2, "Test the connection", "Checks that this computer reaches the IlmForge server over HTTPS.", true),
            new(3, "Administrator sign-in", "Sign in with the school's administrator or principal account.", true),
            new(4, "School and branch", "Choose the branch this reader is for, and pair this computer with IlmForge.", true),
            new(5, "Connect the reader", "Plug the USB fingerprint reader into this computer.", true),
            new(6, "Driver and library", "Checks Windows' driver and the maker's library (SDK) for the reader.", true),
            new(7, "Test a press", "Press a finger once to check the reader reads it.", true),
            new(8, "Attendance rules", "The school's rules come from IlmForge; choose how this screen counts scans.", false),
            new(9, "Offline storage", "Scans are saved on this computer first, encrypted, and sent when online.", true),
            new(10, "Test sync", "Checks in with IlmForge and downloads the school's fingerprints.", true),
            new(11, "Save securely", "Checks that the connector's key is stored protected by Windows.", true),
            new(12, "Finish", "A summary of every check.", true),
        };
        devices.StatusChanged += (_, _) => Ui.Post(OnReader);
        _erpUrl = settings.Current.ErpUrl;
        _connectorName = $"Fingerprint reader — {Environment.MachineName}";
    }

    public override string Title => "Set-up";

    public ObservableCollection<SetupStep> Steps { get; }
    public ObservableCollection<CampusChoice> Campuses { get; } = new();
    public ObservableCollection<CheckRow> Checks { get; } = new();

    public string[] Modes { get; } = { "Automatic (IlmForge decides in or out)", "Check-in only", "Check-out only" };

    [ObservableProperty]
    [NotifyPropertyChangedFor(nameof(Step), nameof(IsFirst), nameof(IsLast))]
    private int _index;

    public SetupStep Step => Steps[Index];
    public bool IsFirst => Index == 0;
    public bool IsLast => Index == Steps.Count - 1;

    // Step fields
    [ObservableProperty] private string _erpUrl;
    [ObservableProperty] private string _identifier = "";
    [ObservableProperty] private string _schoolCode = "";
    [ObservableProperty] private string? _signedInText;
    [ObservableProperty] private CampusChoice? _campus;
    [ObservableProperty] private string _connectorName;
    [ObservableProperty] private string? _encryptionText;
    [ObservableProperty] private string _readerLevel = "off";
    [ObservableProperty] private string _readerText = "";
    [ObservableProperty] private string? _readerDetail;
    [ObservableProperty] private bool _useSimulated;
    [ObservableProperty] private string _rulesText = "";
    [ObservableProperty] private string _mode = "";
    [ObservableProperty] private int _debounceSeconds = 60;
    [ObservableProperty] private string _storageText = "";
    [ObservableProperty] private bool _autoBackup = true;
    [ObservableProperty] private bool _startWithWindows = true;
    [ObservableProperty] private string _summary = "";
    [ObservableProperty] private bool _canFinish;

    public string Password { get; set; } = "";

    public override void OnShown()
    {
        var s = _settings.Current;
        ErpUrl = s.ErpUrl;
        UseSimulated = s.UseSimulatedReader;
        Mode = s.Mode switch { AttendanceMode.CheckInOnly => Modes[1], AttendanceMode.CheckOutOnly => Modes[2], _ => Modes[0] };
        DebounceSeconds = s.DebounceSeconds;
        AutoBackup = s.AutoBackup;
        StartWithWindows = s.StartWithWindows || Services.StartWithWindows.IsOn() || !s.Setup.Completed;
        foreach (var st in Steps)
            st.State = s.Setup.Steps.TryGetValue(st.Number.ToString(System.Globalization.CultureInfo.InvariantCulture), out var v) ? v : "";
        // Pairing is kept; a sign-in is not (it lives in memory only).
        if (!_session.IsSignedIn && !s.IsPaired) Steps[2].State = "";
        if (!s.IsPaired) Steps[3].State = "";
        var first = Steps.FirstOrDefault(x => !x.Passed && x.Number < 12);
        Go(first is null ? Steps.Count - 1 : Steps.IndexOf(first));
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
            case 3: SignedInText = _session.IsSignedIn ? $"Signed in as {_session.User?.Name ?? _session.User?.Email} ({_session.User?.Role}) — {_session.School?.Name}." : null; break;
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

    [RelayCommand]
    private async Task NextAsync()
    {
        var next = false;
        await RunAsync(() =>
        {
            switch (Step.Number)
            {
                case 1:
                    var url = ErpClient.NormalizeBaseUrl(ErpUrl).ToString().TrimEnd('/');
                    _settings.Update(x => x.ErpUrl = url);
                    ErpUrl = url;
                    Mark(1, "ok", $"Server: {url}");
                    break;
                case 8:
                    SaveRules();
                    break;
            }
            if (Step.Mandatory && !Step.Passed && Step.Number != 12)
                Error = "This step has not passed yet. " + (Step.Message ?? "Do what the step asks, then try again.");
            else
                next = true;
            return Task.CompletedTask;
        }, "Set-up");
        // Opened after the check has finished, so the next step can run its own checks.
        if (next && !IsLast) Go(Index + 1);
    }

    [RelayCommand]
    private void Open(SetupStep step)
    {
        // Steps can be opened in order only up to the first that has not passed.
        var firstOpen = Steps.FirstOrDefault(x => x.Mandatory && !x.Passed && x.Number < 12);
        if (firstOpen is not null && step.Number > firstOpen.Number) return;
        Go(step.Number - 1);
    }

    // ── 2 ──
    [RelayCommand]
    private Task TestConnectionAsync() => RunAsync(async () =>
    {
        _erp.BaseUri = ErpClient.NormalizeBaseUrl(_settings.Current.ErpUrl);
        Notice = "Connecting… a sleeping server can take up to a minute to wake.";
        try
        {
            var h = await _erp.CheckHealthAsync();
            Notice = null;
            if (h.Ok) Mark(2, "ok", $"{h.Message}{(h.Version is { } v ? $" (IlmForge {v})" : "")}");
            else Mark(2, "failed", h.Message);
        }
        catch (ErpException e)
        {
            Notice = null;
            Mark(2, "failed", e.Message);
            throw;
        }
    }, "Connection test");

    // ── 3 ──
    [RelayCommand]
    private Task SignInAsync() => RunAsync(async () =>
    {
        try
        {
            await _session.SignInAsync(Identifier, Password, SchoolCode);
        }
        catch (ErpException e)
        {
            Mark(3, "failed", e.StatusCode == 401 ? "The email/phone or password is not right." : e.Message);
            if (e.StatusCode == 401) { Error = Steps[2].Message; return; }
            throw;
        }
        finally
        {
            Password = "";
        }
        SignedInText = $"Signed in as {_session.User?.Name ?? _session.User?.Email} ({_session.User?.Role}) — {_session.School?.Name}.";
        Mark(3, "ok", SignedInText);
        Log.LogInformation("Set-up: administrator {Id} signed in", _session.User?.Id);
    }, "Sign-in");

    // ── 4 ──
    private Task LoadSchoolAsync() => RunAsync(async () =>
    {
        if (!_session.IsSignedIn)
        {
            if (_settings.Current.IsPaired) return;
            Error = "Sign in first (step 3).";
            return;
        }
        var token = await _session.GetAccessTokenAsync();
        var setup = await _erp.GetSetupAsync(token);
        Campuses.Clear();
        Campuses.Add(new CampusChoice(null, "All branches (students of every branch)"));
        foreach (var c in setup.Campuses) Campuses.Add(new CampusChoice(c.Id, c.Name + (c.IsMain ? " (main)" : "")));
        var current = _settings.Current.CampusId;
        Campus = Campuses.FirstOrDefault(c => c.Id == current) ?? Campuses[0];
        if (setup.Rules is not null) _settings.Update(x => { x.Rules = setup.Rules; x.TimeZone = setup.Rules.TimeZone; });
        EncryptionText = setup.Encryption?.Sealed == true
            ? "IlmForge seals fingerprints with the school's own key (BIOMETRIC_TEMPLATE_KEY)."
            : "IlmForge keeps fingerprints without its own sealing key" + (setup.Encryption?.Problem is { } p ? $" ({p})" : "") + ". They are still never shown by any page. Your IlmForge administrator can set BIOMETRIC_TEMPLATE_KEY on the server.";
        if (!setup.Formats.Contains("reader"))
            Error = "This IlmForge server does not accept this reader's fingerprints. Update IlmForge.";
    }, "Loading the school");

    [RelayCommand]
    private Task PairAsync() => RunAsync(async () =>
    {
        if (!_session.IsSignedIn) { Error = "Sign in first (step 3)."; return; }
        if (string.IsNullOrWhiteSpace(ConnectorName)) { Error = "Give this connector a name (for example: Main gate reader)."; return; }
        var s = _settings.Current;
        var replace = s.DeviceId is int id && s.SchoolId == _session.User?.SchoolId ? id : (int?)null;
        var token = await _session.GetAccessTokenAsync();
        var r = await _erp.PairAsync(token, new PairRequest(ConnectorName.Trim(), Environment.MachineName, _app.Version, Campus?.Id, replace));
        _store.SetSecret(Secrets.DeviceKey, r.Key);
        _settings.Update(x =>
        {
            x.DeviceId = r.Device.Id;
            x.DeviceName = r.Device.Name;
            x.CampusId = r.Device.CampusId;
            x.CampusName = Campus?.Id is null ? null : Campus.Name.Replace(" (main)", "", StringComparison.Ordinal);
            x.SchoolId = r.School?.Id ?? _session.User?.SchoolId;
            x.SchoolName = r.School?.Name ?? _session.School?.Name;
            x.SchoolSlug = r.School?.Slug ?? _session.School?.Slug;
            x.TemplatesSignature = null;
            x.TemplatesSinceUtc = null;
        });
        _sync.Repaired();
        Mark(4, "ok", $"Paired as \"{r.Device.Name}\" (#{r.Device.Id}) for {r.School?.Name ?? _session.School?.Name}{(Campus?.Id is null ? "" : " — " + Campus.Name)}.");
        Log.LogInformation("Set-up: paired as device {Id} (replace={Replace})", r.Device.Id, replace);
        Notice = Steps[3].Message;
    }, "Pairing");

    // ── 5 ──
    private void OnReader()
    {
        var d = _devices.Status;
        ReaderLevel = d.IsConnected ? (d.Info?.Simulated == true ? "warn" : "ok") : d.State is DeviceState.Searching or DeviceState.Connecting ? "warn" : "bad";
        ReaderText = d.Message;
        ReaderDetail = d.Detail;
        if (Steps.Count == 0) return;
        if (d.IsConnected && Steps[4].State != "ok") Mark(5, "ok", $"{d.Info?.DisplayName} connected.");
        else if (!d.IsConnected && Steps[4].State == "ok" && !_settings.Current.Setup.Completed) Mark(5, "", null);
    }

    partial void OnUseSimulatedChanged(bool value)
    {
        if (_settings.Current.UseSimulatedReader == value) return;
        _settings.Update(x => x.UseSimulatedReader = value);
        Log.LogWarning("Set-up: simulated reader {State}", value ? "ON" : "off");
        Mark(6, "", null);
        Mark(7, "", null);
    }

    [RelayCommand]
    private void Reconnect() => _devices.Reconnect();

    // ── 6 ──
    [RelayCommand]
    private Task CheckDriverAsync() => RunAsync(async () =>
    {
        Checks.Clear();
        var d = _devices.Status;
        if (d.Info?.Simulated == true)
        {
            Checks.Add(new CheckRow("Simulated reader", "Testing only: no driver or library is checked, and no real fingerprints are read.", "warn"));
            Mark(6, "skipped", "Simulated reader: no real driver or library was checked.");
            return;
        }
        var rows = await Task.Run(() =>
        {
            var list = new List<CheckRow>();
            var usb = d.Usb ?? _devices.LastUsbScan.FirstOrDefault(KnownReaders.IsKnown);
            list.Add(usb is null
                ? new CheckRow("Reader on USB", "No fingerprint reader is plugged in.", "bad")
                : new CheckRow("Reader on USB", $"{KnownReaders.VendorName(usb.VendorId)} — {usb.Name} ({usb.UsbId})", "ok"));
            if (usb is not null)
                list.Add(usb.DriverOk
                    ? new CheckRow("Windows driver", "Working (Device Manager shows no problem).", "ok")
                    : new CheckRow("Windows driver", $"Not working (Device Manager code {usb.ConfigManagerErrorCode}). Install the reader's driver from its maker.", "bad"));
            var adapter = usb is null ? null : _devices.Adapters.FirstOrDefault(a => !a.IsSimulated && a.Supports(usb));
            if (usb is not null && adapter is null)
                list.Add(new CheckRow("Supported", KnownReaders.NotSupportedMessage, "bad"));
            if (adapter is not null)
            {
                var sdk = adapter.CheckSdk();
                list.Add(new CheckRow("Maker's library (SDK)", sdk.Message, sdk.Available ? "ok" : "bad"));
            }
            list.Add(d.IsConnected
                ? new CheckRow("Reader opened", $"{d.Info?.DisplayName}, serial {d.Info?.SerialNumber ?? "—"}, {d.Info?.Sdk}.", "ok")
                : new CheckRow("Reader opened", d.Message, "bad"));
            return list;
        });
        foreach (var r in rows) Checks.Add(r);
        var ok = rows.All(r => r.Level == "ok");
        Mark(6, ok ? "ok" : "failed", ok ? "Driver and library are working." : rows.First(r => r.Level != "ok").Result);
    }, "Driver check");

    // ── 7 ──
    [RelayCommand]
    private Task TestPressAsync() => RunAsync(async () =>
    {
        Notice = "Press a finger on the reader now (30 seconds)…";
        var (ok, msg) = await _enrollment.TestCaptureAsync(TimeSpan.FromSeconds(30), CancellationToken.None);
        Notice = null;
        Mark(7, ok ? "ok" : "failed", msg);
        if (!ok) Error = msg;
    }, "Capture test");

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
            ? "The rules arrive from IlmForge with the first sync."
            : $"Students are late after {r.LateAfter ?? "—"}; staff after {r.StaffLateAfter ?? "—"}. A second scan within {r.GapMinutes} minutes is ignored by IlmForge. Time zone UTC{r.TimeZone}."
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
    private Task CheckStorageAsync() => RunAsync(async () =>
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
                var msg = $"Saved in {_store.DatabasePath}. Fingerprints are encrypted (AES-256-GCM) with a key protected by Windows for this user. {freeMb:N0} MB free. {counts.Pending} scan(s) waiting to send.";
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
    }, "Storage check");

    // ── 10 ──
    [RelayCommand]
    private Task TestSyncAsync() => RunAsync(async () =>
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
    }, "Sync test");

    // ── 11 ──
    [RelayCommand]
    private Task SaveSecurelyAsync() => RunAsync(async () =>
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
        Mark(11, "ok", "The key is stored protected by Windows (DPAPI) for this user; settings saved. Passwords and sign-in tokens are never stored.");
    }, "Saving");

    // ── 12 ──
    private void MakeSummary()
    {
        var failed = Steps.Where(s => s.Mandatory && s.Number < 12 && !s.Passed).ToList();
        CanFinish = failed.Count == 0;
        var s = _settings.Current;
        Summary = CanFinish
            ? $"Ready. {s.SchoolName}{(s.CampusName is { } c ? " — " + c : "")}, connector \"{s.DeviceName}\". "
              + (Steps[5].State == "skipped" ? "WARNING: the simulated reader is on — testing only." : "Attendance starts when you press Finish.")
            : $"Not finished: {string.Join(", ", failed.Select(f => $"step {f.Number} ({f.Title})"))} must pass first.";
    }

    [RelayCommand]
    private void Finish()
    {
        MakeSummary();
        if (!CanFinish) { Error = Summary; return; }
        _settings.Update(x => { x.Setup.Completed = true; x.Setup.Steps["12"] = "ok"; });
        Steps[11].State = "ok";
        Log.LogInformation("Set-up finished");
        _nav.Go("dashboard");
    }
}
