using System.Collections.ObjectModel;
using System.Globalization;
using System.Windows;
using System.Windows.Threading;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.App.Views;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Core.Visitors;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

/// <summary>
/// The attendance screen: "Place your finger", then who it was (name, ID or
/// roll number, class, section, time) and what happened: recorded, marked
/// present / late / checked out, already scanned, not recognised, poor scan,
/// reader disconnected. Presses are taken whatever page is open; this page
/// shows them big, optionally full screen. While IlmForge's Visitor Desk reads
/// a visitor's finger, it says so instead. A red line at the top says when scans
/// are kept here but not sent (connector removed or switched off on the website,
/// a wrong clock), and Windows is kept from sleeping while the screen is shown.
/// </summary>
public sealed partial class AttendanceViewModel : PageViewModel
{
    private readonly SettingsProvider _settings;
    private readonly DeviceManager _devices;
    private readonly SyncEngine _sync;
    private readonly IConnectorStore _store;
    private readonly DispatcherTimer _clock = new() { Interval = TimeSpan.FromSeconds(1) };
    private DateTime _clearAt = DateTime.MaxValue;
    private KioskWindow? _kiosk;

    private VisitorCapture? _visitor;

    public AttendanceViewModel(AttendanceService attendance, VisitorFingerService visitors, SettingsProvider settings, DeviceManager devices, SyncEngine sync, IConnectorStore store, ILogger<AttendanceViewModel> log)
        : base(log)
    {
        _settings = settings;
        _devices = devices;
        _sync = sync;
        _store = store;
        // A Visitor Desk request may already be running when this screen is made.
        _visitor = visitors.Current;
        attendance.Feedback += (_, f) => Ui.Post(() => Show(f));
        visitors.Changed += (_, c) => Ui.Post(() => ShowVisitor(c));
        devices.StatusChanged += (_, _) => Ui.Post(RefreshReader);
        sync.StatusChanged += (_, _) => Ui.Post(RefreshSync);
        _clock.Tick += (_, _) => Tick();
        _clock.Start();
        RefreshReader();
        RefreshSync();
        Tick();
    }

    public override string Title => "Attendance";

    [ObservableProperty] private string _now = "";
    [ObservableProperty] private string _today = "";
    [ObservableProperty] private bool _ready;
    [ObservableProperty] private string _prompt = "Place your finger on the reader";
    [ObservableProperty] private string _readerMessage = "";
    [ObservableProperty] private bool _showing;
    [ObservableProperty] private string _level = "ok";
    [ObservableProperty] private string _resultTitle = "";
    [ObservableProperty] private string _resultMessage = "";
    [ObservableProperty] private string? _personName;
    [ObservableProperty] private string? _personCode;
    [ObservableProperty] private string? _personClass;
    [ObservableProperty] private string? _personKind;
    [ObservableProperty] private string? _scanTime;
    [ObservableProperty] private string? _status;
    [ObservableProperty] private bool _offline;
    [ObservableProperty] private string _mode = "";
    [ObservableProperty] private int _scansToday;
    [ObservableProperty] private int _pending;
    [ObservableProperty] private bool _isFullScreen;
    [ObservableProperty] private string? _syncBanner;
    [ObservableProperty] private bool _showGuide;

    private string? _shownEventId;

    public ObservableCollection<ScanRow> Recent { get; } = new();

    public override void OnShown()
    {
        RefreshReader();
        RefreshSync();
        LoadRecent();
        PowerAndCrashes.KeepAwake("attendance page", true);
    }

    public override void OnHidden() => PowerAndCrashes.KeepAwake("attendance page", false);

    /// <summary>The red line: scans kept here but not sent, or a wrong clock (null: nothing to say).</summary>
    private void RefreshSync() => SyncBanner = SyncAlerts.Banner(_sync.Status);

    private void Tick()
    {
        var off = _settings.Current.SchoolOffset;
        var now = DateTimeOffset.UtcNow.ToOffset(off);
        Now = now.ToString("h:mm:ss tt", CultureInfo.InvariantCulture);
        Today = now.ToString("dddd, d MMMM yyyy", CultureInfo.InvariantCulture);
        if (Showing && DateTime.UtcNow >= _clearAt)
        {
            Showing = false;
            _shownEventId = null;
        }
    }

    private void RefreshReader()
    {
        var d = _devices.Status;
        var s = _settings.Current;
        Ready = d.IsConnected && s.IsPaired && s.Setup.Completed;
        Prompt = _visitor is { Active: true } v ? $"Visitor Desk: {v.Message}"
            : Ready ? "Place your finger on the reader" : !d.IsConnected ? "The fingerprint reader is not connected" : "Finish the set-up first";
        ReaderMessage = d.IsConnected ? (d.Info?.Simulated == true ? "SIMULATED READER — testing only" : "") : d.Message;
        // The driver is what is missing: the guide says how to install it.
        ShowGuide = d.State is DeviceState.SdkMissing or DeviceState.DriverMissing;
        Mode = s.Mode switch { AttendanceMode.CheckInOnly => "Check-in only", AttendanceMode.CheckOutOnly => "Check-out only", _ => "" };
    }

    private void Show(ScanFeedback f)
    {
        // An answer from IlmForge for an earlier scan updates that scan only.
        if (f.Kind is ScanKind.Marked or ScanKind.NotAccepted)
        {
            LoadRecent();
            if (_shownEventId is null || f.EventId != _shownEventId) return;
        }
        var off = _settings.Current.SchoolOffset;
        Level = f.Kind switch
        {
            ScanKind.Recorded or ScanKind.Marked => "ok",
            ScanKind.AlreadyScanned => "warn",
            ScanKind.NotReady => "warn",
            ScanKind.Visitor => "warn",
            _ => "bad",
        };
        ResultTitle = f.Kind switch
        {
            ScanKind.Unknown => "Fingerprint not recognised",
            ScanKind.PoorQuality => "Poor scan — press again",
            ScanKind.ReaderProblem => "Reader problem",
            _ => f.Title,
        };
        ResultMessage = f.Message;
        PersonName = f.Person?.Name;
        PersonCode = f.Person is null ? null : string.IsNullOrWhiteSpace(f.Person.Code) ? $"PIN {f.Person.Pin}" : f.Person.Code;
        PersonClass = f.Person is null ? null : string.Join(" · ", new[] { f.Person.ClassName, f.Person.SectionName }.Where(x => !string.IsNullOrWhiteSpace(x)));
        PersonKind = f.Person is null ? null : f.Person.Kind switch { "staff" => "Staff", VisitorFingerService.VisitorKind => "Visitor", _ => "Student" };
        ScanTime = f.At.ToOffset(off).ToString("h:mm:ss tt", CultureInfo.InvariantCulture);
        Status = f.Status is { Length: > 0 } s ? char.ToUpperInvariant(s[0]) + s[1..] : null;
        Offline = f.Offline;
        Showing = true;
        _shownEventId = f.EventId;
        _clearAt = DateTime.UtcNow.AddSeconds(f.Kind is ScanKind.Recorded or ScanKind.Marked ? 6 : 5);
        if (f.Kind is ScanKind.Recorded or ScanKind.AlreadyScanned) LoadRecent();
    }

    /// <summary>The Visitor Desk reading a visitor's finger here: what to do, then how it ended.</summary>
    private void ShowVisitor(VisitorCapture c)
    {
        _visitor = c;
        RefreshReader();
        if (c.Active || c.Ok is null) return;
        Level = c.Ok == true ? "ok" : "bad";
        ResultTitle = c.Ok == true ? "Visitor Desk: fingerprint read" : "Visitor Desk: not read";
        ResultMessage = c.Message;
        PersonName = c.VisitorName;
        PersonCode = null;
        PersonClass = null;
        PersonKind = c.VisitorName is null ? null : "Visitor";
        ScanTime = DateTimeOffset.UtcNow.ToOffset(_settings.Current.SchoolOffset).ToString("h:mm:ss tt", CultureInfo.InvariantCulture);
        Status = null;
        Offline = false;
        Showing = true;
        _shownEventId = null;
        _clearAt = DateTime.UtcNow.AddSeconds(6);
    }

    private void LoadRecent()
    {
        try
        {
            var off = _settings.Current.SchoolOffset;
            var (start, end) = Times.Today(off);
            var c = _store.Counts(start, end);
            ScansToday = c.ScansToday;
            Pending = c.Pending;
            Recent.Clear();
            foreach (var e in _store.Events(new EventQuery { Limit = 8 })) Recent.Add(ScanRow.From(e, off));
        }
        catch (Exception e)
        {
            Log.LogWarning(e, "Recent scans not loaded");
        }
    }

    [RelayCommand]
    private void FullScreen()
    {
        if (_kiosk is not null) { _kiosk.Activate(); return; }
        _kiosk = new KioskWindow { DataContext = this, Owner = Application.Current.MainWindow };
        _kiosk.Closed += (_, _) =>
        {
            _kiosk = null;
            IsFullScreen = false;
            PowerAndCrashes.KeepAwake("full screen", false);
        };
        IsFullScreen = true;
        PowerAndCrashes.KeepAwake("full screen", true);
        _kiosk.Show();
        RefreshSync();
        LoadRecent();
    }

    [RelayCommand]
    private void OpenGuide()
    {
        if (!Shell.OpenGuide()) Error = $"The guide could not be opened. It is at {Help.GuideUrl}";
    }

    [RelayCommand]
    private void ExitFullScreen() => _kiosk?.Close();

    [RelayCommand]
    private void Reconnect() => _devices.Reconnect();

    [RelayCommand]
    private Task SyncNowAsync() => RunAsync(async () =>
    {
        await _sync.SyncNowAsync();
        LoadRecent();
    });
}
