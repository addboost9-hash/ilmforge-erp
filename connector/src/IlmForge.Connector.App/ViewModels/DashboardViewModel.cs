using System.Collections.ObjectModel;
using System.Windows.Threading;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

/// <summary>A scan as the lists show it.</summary>
public sealed record ScanRow(string Time, string Name, string Code, string Class, string Kind, string Result, string State, string Level, string? Message, string EventId)
{
    public static ScanRow From(AttendanceEvent e, TimeSpan offset)
    {
        var cls = string.Join(" ", new[] { e.ClassName, e.SectionName }.Where(s => !string.IsNullOrWhiteSpace(s)));
        var (result, level) = e.State switch
        {
            EventState.Pending => ("Waiting to send", "warn"),
            EventState.Rejected => ("Not marked", "bad"),
            _ => e.Result switch
            {
                "unlinked" => ("Kept for the office", "info"),
                "duplicate" => ("Already received", "ok"),
                _ => (e.Action switch { "out" => "Checked out", "again" => "Already marked", _ => e.Status is { Length: > 0 } s ? char.ToUpperInvariant(s[0]) + s[1..] : "Marked" }, "ok"),
            },
        };
        var state = e.State switch { EventState.Pending => e.Attempts > 0 ? $"Waiting (tried {e.Attempts}×)" : "Waiting", EventState.Rejected => "Not marked", _ => "Sent" };
        return new ScanRow(Times.DateTime(e.OccurredAtUtc, offset), e.PersonName, e.PersonCode ?? e.Pin, cls, e.PersonKind == "staff" ? "Staff" : "Student", result, state, level,
            e.State == EventState.Pending ? e.LastError : e.Message, e.EventId);
    }
}

/// <summary>
/// The first page: is the reader connected, is IlmForge reachable, today's
/// numbers, what waits to be sent, and the last scans and problems, with the
/// buttons used most.
/// </summary>
public sealed partial class DashboardViewModel : PageViewModel
{
    private readonly DeviceManager _devices;
    private readonly SyncEngine _sync;
    private readonly IConnectorStore _store;
    private readonly SettingsProvider _settings;
    private readonly TemplateLibrary _library;
    private readonly Navigator _nav;
    private readonly AppInfo _app;
    private readonly DispatcherTimer _timer = new() { Interval = TimeSpan.FromSeconds(5) };

    public DashboardViewModel(DeviceManager devices, SyncEngine sync, IConnectorStore store, SettingsProvider settings, TemplateLibrary library, Navigator nav, AppInfo app, ILogger<DashboardViewModel> log)
        : base(log)
    {
        _devices = devices;
        _sync = sync;
        _store = store;
        _settings = settings;
        _library = library;
        _nav = nav;
        _app = app;
        _timer.Tick += (_, _) => Refresh();
        // Read only while the page is on the screen (it reads the database).
        devices.StatusChanged += (_, _) => Ui.Post(() => WhenShown(Refresh));
        sync.StatusChanged += (_, _) => Ui.Post(() => WhenShown(Refresh));
    }

    public override string Title => "Dashboard";

    [ObservableProperty] private string _readerLevel = "off";
    [ObservableProperty] private string _readerTitle = "";
    [ObservableProperty] private string _readerDetail = "";
    [ObservableProperty] private string _erpLevel = "off";
    [ObservableProperty] private string _erpTitle = "";
    [ObservableProperty] private string _erpDetail = "";
    [ObservableProperty] private string _syncLevel = "off";
    [ObservableProperty] private string _syncTitle = "";
    [ObservableProperty] private string _syncDetail = "";
    [ObservableProperty] private int _studentsToday;
    [ObservableProperty] private int _staffToday;
    [ObservableProperty] private int _scansToday;
    [ObservableProperty] private int _pending;
    [ObservableProperty] private int _rejected;
    [ObservableProperty] private int _enrolledPeople;
    [ObservableProperty] private int _fingerprintsLoaded;
    [ObservableProperty] private string _school = "";
    [ObservableProperty] private string _connector = "";
    [ObservableProperty] private string? _updateText;
    [ObservableProperty] private string? _syncBanner;

    public ObservableCollection<ScanRow> RecentScans { get; } = new();
    public ObservableCollection<string> Problems { get; } = new();

    public override void OnShown()
    {
        Refresh();
        _timer.Start();
    }

    public override void OnHidden() => _timer.Stop();

    private void Refresh()
    {
        try
        {
            var s = _settings.Current;
            var offset = s.SchoolOffset;
            var d = _devices.Status;
            (ReaderLevel, ReaderTitle) = d.State switch
            {
                DeviceState.Connected when d.Info?.Simulated == true => ("warn", "Simulated reader (testing only)"),
                DeviceState.Connected => ("ok", d.Info?.DisplayName ?? "Reader connected"),
                DeviceState.Searching or DeviceState.Connecting => ("warn", "Looking for the reader…"),
                _ => ("bad", "Reader not ready"),
            };
            ReaderDetail = d.Message;

            var st = _sync.Status;
            (ErpLevel, ErpTitle) = st.State switch
            {
                ConnectionState.Online => ("ok", "Connected to Daffodils ERP"),
                ConnectionState.Offline => ("warn", "Offline"),
                ConnectionState.Connecting => ("warn", "Connecting…"),
                _ => ("bad", st.State switch
                {
                    ConnectionState.Revoked => "Removed in Daffodils ERP",
                    ConnectionState.SwitchedOff => "Switched off in Daffodils ERP",
                    ConnectionState.KeyUnreadable => "Pairing key unreadable: pair again",
                    _ => "Not paired",
                }),
            };
            ErpDetail = st.Message;

            var c = _store.Counts(Times.Today(offset).Start, Times.Today(offset).End);
            // "Waiting for the internet" only when the internet is what they wait for.
            (SyncLevel, SyncTitle) = c.Pending == 0 ? ("ok", "Everything sent")
                : SyncAlerts.NotSending(st) ? ("bad", $"{c.Pending} kept here, not sent")
                : st.State != ConnectionState.Online && st.ErrorKind == ErpErrorKind.Clock ? ("bad", $"{c.Pending} waiting: clock wrong")
                : SyncAlerts.NetworkBlocked(st) ? ("warn", $"{c.Pending} waiting: the network is blocking the connection")
                : st.State == ConnectionState.Online ? ("warn", $"{c.Pending} sending…")
                : ("warn", $"{c.Pending} waiting for the internet");
            SyncDetail = $"Last sync {Times.Ago(st.LastSuccessUtc)}" + (SyncAlerts.ClockOff(st.ClockOffsetSec) is { } off ? $" · This computer's clock is {off}: correct it ({Help.ClockFix})." : "");
            SyncBanner = SyncAlerts.Banner(st);
            StudentsToday = c.StudentsToday;
            StaffToday = c.StaffToday;
            ScansToday = c.ScansToday;
            Pending = c.Pending;
            Rejected = c.Rejected;
            EnrolledPeople = _store.PeopleWithTemplates(_library.Format);
            FingerprintsLoaded = _library.Loaded;
            School = s.IsPaired ? $"{s.SchoolName}{(s.CampusName is { Length: > 0 } b ? " · " + b : " · all branches")}" : "Not paired";
            Connector = s.IsPaired ? $"{s.DeviceName} (#{s.DeviceId})" : "—";
            UpdateText = st.Update?.Version is { } v && UpdateOffer.IsNewer(v, _app.Version) ? $"Version {v} of the connector is available: see About & updates." : null;

            var recent = _store.Events(new EventQuery { Limit = 8 });
            Replace(RecentScans, recent.Select(e => ScanRow.From(e, offset)));
            var problems = new List<string>();
            if (!d.IsConnected) problems.Add($"Reader: {d.Message}");
            if (st.LastError is { Length: > 0 } err && st.State != ConnectionState.Online) problems.Add($"Daffodils ERP: {err}");
            if (_library.Failed > 0) problems.Add($"{_library.Failed} fingerprint(s) could not be loaded into the reader (made by another kind of reader).");
            problems.AddRange(_store.RecentSyncLog(20).Where(l => !l.Ok).Take(3).Select(l => $"{Times.DateTime(l.At, offset)} — {l.Message}"));
            Replace(Problems, problems.Distinct());
        }
        catch (Exception e)
        {
            Log.LogWarning(e, "Dashboard refresh failed");
        }
    }

    private static void Replace<T>(ObservableCollection<T> list, IEnumerable<T> items)
    {
        list.Clear();
        foreach (var i in items) list.Add(i);
    }

    [RelayCommand] private void Connect() { _devices.Reconnect(); Notice = "Looking for the reader again…"; }
    [RelayCommand] private void StartAttendance() => _nav.Go("attendance");
    [RelayCommand] private void Register() => _nav.Go("enrol");
    [RelayCommand] private void ViewAttendance() => _nav.Go("history");
    [RelayCommand] private void OpenSettings() => _nav.Go("settings");
    [RelayCommand] private void OpenLogs() => _nav.Go("logs");

    [RelayCommand]
    private Task SyncNowAsync() => RunAsync(async () =>
    {
        var ok = await _sync.SyncNowAsync();
        Refresh();
        if (ok) Notice = "Synced with Daffodils ERP.";
        else Error = _sync.Status.Message;
    }, "Sync now");
}
