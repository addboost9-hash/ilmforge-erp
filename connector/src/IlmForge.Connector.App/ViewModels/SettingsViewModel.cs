using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

/// <summary>
/// Settings: the IlmForge server and pairing, how the attendance screen
/// behaves, and how long scans are kept. Saving needs the administrator.
/// The attendance rules themselves (late after, gap, shifts) are IlmForge's.
/// </summary>
public sealed partial class SettingsViewModel : PageViewModel
{
    private readonly SettingsProvider _settings;
    private readonly IErpClient _erp;
    private readonly IConnectorStore _store;
    private readonly SyncEngine _sync;
    private readonly AdminGate _gate;
    private readonly Navigator _nav;

    public SettingsViewModel(SettingsProvider settings, IErpClient erp, IConnectorStore store, SyncEngine sync, AdminGate gate, Navigator nav, ILogger<SettingsViewModel> log) : base(log)
    {
        _settings = settings;
        _erp = erp;
        _store = store;
        _sync = sync;
        _gate = gate;
        _nav = nav;
    }

    public override string Title => "Settings";

    public string[] Modes { get; } = { "Automatic (Daffodils ERP decides in or out)", "Check-in only", "Check-out only" };

    [ObservableProperty] private string _erpUrl = "";
    [ObservableProperty] private string _school = "";
    [ObservableProperty] private string _branch = "";
    [ObservableProperty] private string _connector = "";
    [ObservableProperty] private string _rules = "";
    [ObservableProperty] private string _mode = "";
    [ObservableProperty] private int _debounceSeconds;
    [ObservableProperty] private bool _sound;
    [ObservableProperty] private bool _kioskFullScreen;
    [ObservableProperty] private bool _startWithWindows;
    [ObservableProperty] private int _keepFinishedDays;
    [ObservableProperty] private bool _autoBackup;

    public override void OnShown() => Load();

    private void Load()
    {
        var s = _settings.Current;
        ErpUrl = s.ErpUrl;
        School = s.SchoolName ?? "—";
        Branch = s.IsPaired ? s.CampusName ?? "All branches" : "—";
        Connector = s.IsPaired ? $"{s.DeviceName} (#{s.DeviceId})" : "Not paired";
        var r = s.Rules;
        Rules = r is null
            ? "Not received yet: they arrive with the first sync."
            : $"Students late after {r.LateAfter ?? "—"} · staff late after {r.StaffLateAfter ?? "—"} · a second scan within {r.GapMinutes} min is ignored · time zone UTC{r.TimeZone}"
              + (r.Shifts.Count > 0 ? $" · shifts: {string.Join(", ", r.Shifts.Select(x => $"{x.Name} {x.Start}"))}" : "");
        Mode = s.Mode switch { AttendanceMode.CheckInOnly => Modes[1], AttendanceMode.CheckOutOnly => Modes[2], _ => Modes[0] };
        DebounceSeconds = s.DebounceSeconds;
        Sound = s.Sound;
        KioskFullScreen = s.KioskFullScreen;
        StartWithWindows = Services.StartWithWindows.IsOn();
        KeepFinishedDays = s.KeepFinishedDays;
        AutoBackup = s.AutoBackup;
    }

    /// <summary>
    /// Saves. A new server address while paired means pairing again: the key belongs to
    /// the old server and is never sent to another one, so it is forgotten here and the
    /// set-up opens at the pairing. Scans waiting here are kept.
    /// </summary>
    [RelayCommand]
    private Task SaveAsync() => RunAsync(async () =>
    {
        if (!_gate.EnsureSignedIn()) return;
        if (DebounceSeconds is < 5 or > 3600) { Error = "'Already scanned' time must be between 5 and 3600 seconds."; return; }
        if (KeepFinishedDays is < 7 or > 3650) { Error = "Keep scans for 7 to 3650 days."; return; }
        var tidy = ErpClient.TidyBaseUrl(ErpUrl);
        var url = tidy.Address.ToString().TrimEnd('/');
        var s = _settings.Current;
        var moved = s.IsPaired && !SetupWizardViewModel.SameServer(url, s.ErpUrl);
        if (moved && !AdminGate.Confirm("Change the Daffodils ERP server address? This computer is paired with the current server, so it must be paired again with the new one. Scans waiting here are kept."))
            return;
        _settings.Update(x =>
        {
            x.ErpUrl = url;
            x.Mode = Mode == Modes[1] ? AttendanceMode.CheckInOnly : Mode == Modes[2] ? AttendanceMode.CheckOutOnly : AttendanceMode.Automatic;
            x.DebounceSeconds = DebounceSeconds;
            x.Sound = Sound;
            x.KioskFullScreen = KioskFullScreen;
            x.StartWithWindows = StartWithWindows;
            x.KeepFinishedDays = KeepFinishedDays;
            x.AutoBackup = AutoBackup;
        });
        Services.StartWithWindows.Set(StartWithWindows);
        Log.LogInformation("Settings saved");
        await Task.CompletedTask;
        if (moved)
        {
            Pairing.Forget(_settings, _store, Pairing.ServerChangedReason, serverChanged: true);
            Log.LogWarning("Server address changed while paired; pairing removed on this computer");
            _sync.Trigger();
            _nav.Go("setup");
            return;
        }
        Load();
        Notice = "Saved." + (tidy.Note is null ? "" : " " + tidy.Note);
    }, "Saving settings");

    /// <summary>Checks the address typed in the box; the address scans are sent to is not changed by a test.</summary>
    [RelayCommand]
    private Task TestServerAsync() => RunAsync(async () =>
    {
        var tidy = ErpClient.TidyBaseUrl(ErpUrl);
        var h = await _erp.CheckHealthAsync(tidy.Address);
        var note = tidy.Note is null ? "" : " " + tidy.Note;
        if (h.Ok) Notice = $"{h.Message}{(h.Version is { } v ? $" (Daffodils ERP {v})" : "")}{note}";
        else Error = h.Message + note;
    }, "Testing the server");

    /// <summary>
    /// Pair again or change the branch. What is set up (server, reader, rules, storage) is
    /// kept; only the sign-in and the pairing are done again, and attendance carries on with
    /// the current pairing until a new one replaces it.
    /// </summary>
    [RelayCommand]
    private void RunSetupAgain()
    {
        if (!_gate.EnsureSignedIn()) return;
        if (!AdminGate.Confirm("Pair this computer again or change its branch? Only the sign-in and the pairing are done again. Attendance carries on with the current pairing until then, and Cancel keeps it as it is. Scans waiting here are kept.")) return;
        Pairing.Reopen(_settings, signedIn: true);
        _nav.Go("setup");
    }

    [RelayCommand]
    private void Unpair()
    {
        if (!_gate.EnsureSignedIn()) return;
        var pending = _store.Counts(DateTimeOffset.UtcNow, DateTimeOffset.UtcNow).Pending;
        var warn = pending > 0 ? $"\n\n{pending} scan(s) have not been sent yet. They stay on this computer and are sent if it is paired again with the same school." : "";
        if (!AdminGate.Confirm($"Unpair this computer from Daffodils ERP? It stops sending attendance until it is paired again. Remove the connector in Daffodils ERP too ({Help.MachinesPage})." + warn)) return;
        Pairing.Forget(_settings, _store, Pairing.UnpairedReason, serverChanged: false);
        Log.LogWarning("Connector unpaired on this computer");
        _sync.Trigger();
        _nav.Go("setup");
    }
}
