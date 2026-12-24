using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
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

    public string[] Modes { get; } = { "Automatic (IlmForge decides in or out)", "Check-in only", "Check-out only" };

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

    [RelayCommand]
    private Task SaveAsync() => RunAsync(async () =>
    {
        if (!_gate.EnsureSignedIn()) return;
        var url = ErpClient.NormalizeBaseUrl(ErpUrl).ToString().TrimEnd('/');
        var s = _settings.Current;
        if (s.IsPaired && !string.Equals(url, ErpClient.NormalizeBaseUrl(s.ErpUrl).ToString().TrimEnd('/'), StringComparison.OrdinalIgnoreCase)
            && !AdminGate.Confirm("Change the IlmForge server address? This connector is paired with the current server; with another address it must be set up again."))
            return;
        if (DebounceSeconds is < 5 or > 3600) { Error = "'Already scanned' time must be between 5 and 3600 seconds."; return; }
        if (KeepFinishedDays is < 7 or > 3650) { Error = "Keep scans for 7 to 3650 days."; return; }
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
        Notice = "Saved.";
        await Task.CompletedTask;
        Load();
    }, "Saving settings");

    [RelayCommand]
    private Task TestServerAsync() => RunAsync(async () =>
    {
        _erp.BaseUri = ErpClient.NormalizeBaseUrl(ErpUrl);
        var h = await _erp.CheckHealthAsync();
        if (h.Ok) Notice = $"{h.Message}{(h.Version is { } v ? $" (IlmForge {v})" : "")}";
        else Error = h.Message;
        _erp.BaseUri = ErpClient.NormalizeBaseUrl(_settings.Current.ErpUrl);
    }, "Testing the server");

    [RelayCommand]
    private void RunSetupAgain()
    {
        if (!_gate.EnsureSignedIn()) return;
        if (!AdminGate.Confirm("Run the set-up again? Use it to pair this computer again (for example after it was removed in IlmForge) or to change its branch. Scans waiting here are kept.")) return;
        _settings.Update(x => { x.Setup = new SetupProgress(); });
        _nav.Go("setup");
    }

    [RelayCommand]
    private void Unpair()
    {
        if (!_gate.EnsureSignedIn()) return;
        var pending = _store.Counts(DateTimeOffset.UtcNow, DateTimeOffset.UtcNow).Pending;
        var warn = pending > 0 ? $"\n\n{pending} scan(s) have not been sent yet. They stay on this computer and are sent if it is paired again with the same school." : "";
        if (!AdminGate.Confirm("Unpair this computer from IlmForge? It stops sending attendance until it is set up again. Remove the connector in IlmForge too (Attendance → Fingerprint machines)." + warn)) return;
        _store.SetSecret(Secrets.DeviceKey, null);
        _settings.Update(x =>
        {
            x.DeviceId = null;
            x.DeviceName = null;
            x.Setup = new SetupProgress();
            x.TemplatesSignature = null;
            x.TemplatesSinceUtc = null;
        });
        Log.LogWarning("Connector unpaired on this computer");
        _sync.Trigger();
        _nav.Go("setup");
    }
}
