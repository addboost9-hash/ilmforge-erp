using System.Collections.ObjectModel;
using System.Globalization;
using System.Text;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;

namespace IlmForge.Connector.App.ViewModels;

/// <summary>Scans made on this computer, with what IlmForge did with each, and a CSV export.</summary>
public sealed partial class HistoryViewModel : PageViewModel
{
    private readonly IConnectorStore _store;
    private readonly SettingsProvider _settings;

    public HistoryViewModel(IConnectorStore store, SettingsProvider settings, ILogger<HistoryViewModel> log) : base(log)
    {
        _store = store;
        _settings = settings;
    }

    public override string Title => "History";

    public string[] Ranges { get; } = { "Today", "Yesterday", "Last 7 days", "Last 30 days", "Everything kept" };
    public string[] Kinds { get; } = { "Everyone", "Students", "Staff" };
    public string[] States { get; } = { "All", "Waiting to send", "Sent", "Not marked" };

    [ObservableProperty] private string _range = "Today";
    [ObservableProperty] private string _kind = "Everyone";
    [ObservableProperty] private string _state = "All";
    [ObservableProperty] private string _search = "";
    [ObservableProperty] private string _summary = "";

    public ObservableCollection<ScanRow> Rows { get; } = new();

    public override void OnShown() => Load();

    partial void OnRangeChanged(string value) => Load();
    partial void OnKindChanged(string value) => Load();
    partial void OnStateChanged(string value) => Load();

    [RelayCommand]
    private void Load()
    {
        try
        {
            var off = _settings.Current.SchoolOffset;
            var (todayStart, todayEnd) = Times.Today(off);
            var q = new EventQuery { Limit = 5000, Search = string.IsNullOrWhiteSpace(Search) ? null : Search };
            switch (Range)
            {
                case "Today": q.FromUtc = todayStart; q.ToUtc = todayEnd; break;
                case "Yesterday": q.FromUtc = todayStart.AddDays(-1); q.ToUtc = todayStart; break;
                case "Last 7 days": q.FromUtc = todayStart.AddDays(-6); q.ToUtc = todayEnd; break;
                case "Last 30 days": q.FromUtc = todayStart.AddDays(-29); q.ToUtc = todayEnd; break;
            }
            q.Kind = Kind switch { "Students" => "student", "Staff" => "staff", _ => null };
            q.State = State switch { "Waiting to send" => EventState.Pending, "Sent" => EventState.Synced, "Not marked" => EventState.Rejected, _ => null };
            var list = _store.Events(q);
            Rows.Clear();
            foreach (var e in list) Rows.Add(ScanRow.From(e, off));
            Summary = $"{list.Count} scan(s){(list.Count >= q.Limit ? " (the newest 5000)" : "")}. Times are in the school's time zone (UTC{(off >= TimeSpan.Zero ? "+" : "-")}{off:hh\\:mm}). Scans Daffodils ERP has are kept here for {_settings.Current.KeepFinishedDays} days; scans not yet sent are never deleted.";
        }
        catch (Exception e)
        {
            Log.LogError(e, "History not loaded");
            Error = "The history could not be read. The details are in Logs.";
        }
    }

    [RelayCommand]
    private void Export()
    {
        var dlg = new SaveFileDialog { Filter = "CSV file (*.csv)|*.csv", FileName = $"fingerprint-scans-{DateTime.Now:yyyy-MM-dd}.csv" };
        if (dlg.ShowDialog() != true) return;
        try
        {
            var sb = new StringBuilder("Time,Name,ID / Roll,Class,Type,Result,Sync,Message\r\n");
            foreach (var r in Rows)
                sb.Append(string.Join(",", new[] { r.Time, r.Name, r.Code, r.Class, r.Kind, r.Result, r.State, r.Message ?? "" }.Select(Csv))).Append("\r\n");
            File.WriteAllText(dlg.FileName, sb.ToString(), new UTF8Encoding(true));
            Notice = $"Saved {Rows.Count} row(s) to {dlg.FileName}.";
        }
        catch (Exception e)
        {
            Log.LogWarning(e, "CSV export failed");
            Error = "The file could not be saved: " + e.Message;
        }
    }

    private static string Csv(string s)
    {
        // A cell starting with = + - @ is not run as a formula by spreadsheets.
        if (s.Length > 0 && "=+-@".Contains(s[0], StringComparison.Ordinal)) s = "'" + s;
        return s.IndexOfAny(new[] { ',', '"', '\n', '\r' }) >= 0 ? "\"" + s.Replace("\"", "\"\"", StringComparison.Ordinal) + "\"" : s;
    }
}

public sealed record SyncRow(string When, string What, string Result, string Level);

/// <summary>Sync with IlmForge: its state, Sync now, and what was sent and received.</summary>
public sealed partial class SyncViewModel : PageViewModel
{
    private readonly SyncEngine _sync;
    private readonly IConnectorStore _store;
    private readonly SettingsProvider _settings;

    public SyncViewModel(SyncEngine sync, IConnectorStore store, SettingsProvider settings, ILogger<SyncViewModel> log) : base(log)
    {
        _sync = sync;
        _store = store;
        _settings = settings;
        // Hidden, the page does not read the sync history on every change: it catches up when opened.
        sync.StatusChanged += (_, _) => Ui.Post(() => WhenShown(Refresh));
    }

    public override string Title => "Sync";

    [ObservableProperty] private string _level = "off";
    [ObservableProperty] private string _state = "";
    [ObservableProperty] private string _message = "";
    [ObservableProperty] private string _lastSuccess = "";
    [ObservableProperty] private string _lastAttempt = "";
    [ObservableProperty] private int _pending;
    [ObservableProperty] private int _rejected;
    [ObservableProperty] private string? _clock;
    [ObservableProperty] private string _server = "";
    [ObservableProperty] private bool _syncing;

    public ObservableCollection<SyncRow> Entries { get; } = new();

    public override void OnShown() => Refresh();

    private void Refresh()
    {
        var s = _sync.Status;
        var off = _settings.Current.SchoolOffset;
        Level = s.State switch { ConnectionState.Online => "ok", ConnectionState.Offline or ConnectionState.Connecting => "warn", _ => "bad" };
        State = s.State switch
        {
            ConnectionState.Online => "Connected",
            ConnectionState.Offline => "Offline",
            ConnectionState.Connecting => "Connecting",
            ConnectionState.NotPaired => "Not paired",
            ConnectionState.KeyUnreadable => "Pairing key unreadable: pair again (Settings)",
            ConnectionState.Revoked => "Removed on the Daffodils ERP website",
            ConnectionState.SwitchedOff => "Switched off on the Daffodils ERP website",
            _ => s.State.ToString(),
        };
        Message = s.Message;
        LastSuccess = $"{Times.DateTime(s.LastSuccessUtc, off)} ({Times.Ago(s.LastSuccessUtc)})";
        LastAttempt = Times.DateTime(s.LastAttemptUtc, off);
        Pending = s.Pending;
        Rejected = s.Rejected;
        Syncing = s.Syncing;
        Clock = SyncAlerts.ClockOff(s.ClockOffsetSec) is { } clockOff
            ? $"This computer's clock is {clockOff}. {SyncAlerts.ClockEffect(s.ClockOffsetSec)} Set the clock right (Windows Settings → Time & language → Date & time → Sync now)."
            : null;
        Server = _settings.Current.ErpUrl;
        try
        {
            Entries.Clear();
            foreach (var l in _store.RecentSyncLog(150))
            {
                var what = l.Kind switch { "hello" => "Check-in", "fingerprints" => "Fingerprints", "scans" => "Scans", _ => l.Kind };
                Entries.Add(new SyncRow(Times.DateTime(l.At, off), what, l.Message, l.Ok ? "ok" : "bad"));
            }
        }
        catch (Exception e) { Log.LogWarning(e, "Sync history not loaded"); }
    }

    [RelayCommand]
    private Task SyncNowAsync() => RunAsync(async () =>
    {
        var ok = await _sync.SyncNowAsync();
        Refresh();
        if (ok) Notice = "Synced: check-in, fingerprints and scans are up to date.";
        else Error = _sync.Status.Message;
    }, "Sync now");
}
