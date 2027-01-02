using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Sync;
using Microsoft.Extensions.DependencyInjection;

namespace IlmForge.Connector.App.ViewModels;

public sealed record NavItem(string Key, string Icon, string Label);

/// <summary>
/// The window: the menu, the page shown, and the state of the reader and of
/// IlmForge at a glance (green / yellow / red). Until the set-up is finished
/// only the set-up is shown.
/// </summary>
public sealed partial class MainViewModel : ObservableObject
{
    private readonly IServiceProvider _services;
    private readonly DeviceManager _devices;
    private readonly SyncEngine _sync;
    private readonly SettingsProvider _settings;
    private readonly AdminSession _session;
    private readonly AdminGate _gate;
    private readonly Dictionary<string, Type> _pages = new()
    {
        ["dashboard"] = typeof(DashboardViewModel),
        ["attendance"] = typeof(AttendanceViewModel),
        ["enrol"] = typeof(EnrollmentViewModel),
        ["history"] = typeof(HistoryViewModel),
        ["sync"] = typeof(SyncViewModel),
        ["device"] = typeof(DeviceViewModel),
        ["settings"] = typeof(SettingsViewModel),
        ["logs"] = typeof(LogsViewModel),
        ["backup"] = typeof(BackupViewModel),
        ["about"] = typeof(AboutViewModel),
        ["setup"] = typeof(SetupWizardViewModel),
    };

    public MainViewModel(IServiceProvider services, DeviceManager devices, SyncEngine sync, SettingsProvider settings, AdminSession session, AdminGate gate, Navigator nav)
    {
        _services = services;
        _devices = devices;
        _sync = sync;
        _settings = settings;
        _session = session;
        _gate = gate;
        nav.Requested += Go;
        devices.StatusChanged += (_, _) => Ui.Post(RefreshStatus);
        sync.StatusChanged += (_, _) => Ui.Post(RefreshStatus);
        settings.Changed += (_, _) => Ui.Post(RefreshStatus);
        session.Changed += (_, _) => Ui.Post(RefreshStatus);
        RefreshStatus();
        // Opened on the attendance screen: in the morning it is ready for the first finger.
        Go(settings.Current.Setup.Completed ? "attendance" : "setup");
    }

    public ObservableCollection<NavItem> Menu { get; } = new()
    {
        new("dashboard", "\uE80F", "Dashboard"),
        new("attendance", "\uE928", "Attendance"),
        new("enrol", "\uE8FA", "Enrol fingerprints"),
        new("history", "\uE81C", "History"),
        new("sync", "\uE895", "Sync"),
        new("device", "\uE88E", "Fingerprint reader"),
        new("settings", "\uE713", "Settings"),
        new("logs", "\uE9D9", "Logs"),
        new("backup", "\uE777", "Backup & restore"),
        new("about", "\uE946", "About & updates"),
    };

    [ObservableProperty]
    private PageViewModel? _current;

    [ObservableProperty]
    private string _currentKey = "dashboard";

    [ObservableProperty]
    private bool _inSetup;

    [ObservableProperty]
    private string _readerLevel = "off";

    [ObservableProperty]
    private string _readerText = "";

    [ObservableProperty]
    private string _erpLevel = "off";

    [ObservableProperty]
    private string _erpText = "";

    [ObservableProperty]
    private int _pending;

    [ObservableProperty]
    private bool _simulated;

    [ObservableProperty]
    private string? _signedInAs;

    [ObservableProperty]
    private string _schoolLine = "";

    public void Go(string key)
    {
        if (!_pages.TryGetValue(key, out var type)) return;
        if (key != "setup" && !_settings.Current.Setup.Completed) key = "setup";
        type = _pages[key];
        var next = (PageViewModel)_services.GetRequiredService(type);
        if (ReferenceEquals(next, Current)) return;
        Current?.HidePage();
        Current = next;
        CurrentKey = key;
        InSetup = key == "setup";
        next.ShowPage();
    }

    [RelayCommand]
    private void Navigate(string key) => Go(key);

    [RelayCommand]
    private void SignIn()
    {
        _gate.EnsureSignedIn();
        RefreshStatus();
    }

    [RelayCommand]
    private void SignOut()
    {
        _session.SignOut();
        RefreshStatus();
    }

    /// <summary>Every half minute: an idle sign-in ends by itself.</summary>
    public void Tick() => RefreshStatus();

    private void RefreshStatus()
    {
        var d = _devices.Status;
        Simulated = d.IsConnected && d.Info?.Simulated == true;
        (ReaderLevel, ReaderText) = d.State switch
        {
            DeviceState.Connected => (Simulated ? "warn" : "ok", Simulated ? "Simulated reader" : $"{d.Info?.Vendor} reader connected"),
            DeviceState.Searching or DeviceState.Connecting => ("warn", "Looking for the reader…"),
            DeviceState.NotFound => ("bad", "Reader not connected"),
            DeviceState.DriverMissing => ("bad", "Reader driver missing"),
            DeviceState.SdkMissing => ("bad", "Reader library missing"),
            DeviceState.Unsupported => ("bad", "Reader not supported"),
            DeviceState.Busy => ("bad", "Reader in use elsewhere"),
            DeviceState.Stopped => ("off", "Reader stopped"),
            _ => ("bad", "Reader problem"),
        };
        var s = _sync.Status;
        (ErpLevel, ErpText) = s.State switch
        {
            ConnectionState.Online => ("ok", "Daffodils ERP connected"),
            ConnectionState.Connecting => ("warn", "Connecting to Daffodils ERP…"),
            ConnectionState.Offline when s.ErrorKind == ErpErrorKind.Clock => ("bad", "Clock wrong — scans kept, not sent"),
            ConnectionState.Offline when s.ErrorKind == ErpErrorKind.Blocked => ("warn", "Network blocking the connection — scans are kept"),
            ConnectionState.Offline => ("warn", "Offline — scans are kept"),
            ConnectionState.NotPaired => ("bad", "Not paired"),
            ConnectionState.KeyUnreadable => ("bad", "Pair again — scans kept, not sent"),
            ConnectionState.Revoked => ("bad", "Removed on the website — scans not sent"),
            ConnectionState.SwitchedOff => ("bad", "Switched off on the website — scans not sent"),
            _ => ("warn", s.Message),
        };
        Pending = s.Pending;
        SignedInAs = _session.IsSignedIn ? _session.User?.Name ?? _session.User?.Email ?? "Administrator" : null;
        var st = _settings.Current;
        SchoolLine = st.IsPaired ? $"{st.SchoolName}{(st.CampusName is { Length: > 0 } c ? " · " + c : "")}" : "Not set up yet";
        if (!st.Setup.Completed && !InSetup && Current is not null) Go("setup");
    }
}
