using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Matching;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

public sealed record UsbRow(string Name, string UsbId, string Vendor, string Driver, string Level);

public sealed record SdkRow(string Reader, string Result, string? Library, string Level);

/// <summary>
/// The fingerprint reader: its state and details, the USB devices Windows
/// sees, whether each make's library (SDK) is installed, a capture test,
/// Reconnect reader, the setup guide, and the simulated reader for testing (clearly marked).
/// </summary>
public sealed partial class DeviceViewModel : PageViewModel
{
    private readonly DeviceManager _devices;
    private readonly EnrollmentService _enrollment;
    private readonly SettingsProvider _settings;
    private readonly TemplateLibrary _library;
    private readonly AdminGate _gate;

    public DeviceViewModel(DeviceManager devices, EnrollmentService enrollment, SettingsProvider settings, TemplateLibrary library, AdminGate gate, ILogger<DeviceViewModel> log) : base(log)
    {
        _devices = devices;
        _enrollment = enrollment;
        _settings = settings;
        _library = library;
        _gate = gate;
        // Hidden, the page does not redraw on every reader change: it catches up when opened.
        devices.StatusChanged += (_, _) => Ui.Post(() => WhenShown(Refresh));
    }

    public override string Title => "Fingerprint reader";

    [ObservableProperty] private string _level = "off";
    [ObservableProperty] private string _stateText = "";
    [ObservableProperty] private string _message = "";
    [ObservableProperty] private string? _detail;
    [ObservableProperty] private string? _vendor;
    [ObservableProperty] private string? _model;
    [ObservableProperty] private string? _serial;
    [ObservableProperty] private string? _image;
    [ObservableProperty] private string? _sdk;
    [ObservableProperty] private string? _format;
    [ObservableProperty] private string _loaded = "";
    [ObservableProperty] private bool _simulatedOn;
    [ObservableProperty] private string _simFinger = "ali-index";
    [ObservableProperty] private string? _testResult;
    [ObservableProperty] private string _testLevel = "info";

    public ObservableCollection<UsbRow> Usb { get; } = new();
    public ObservableCollection<SdkRow> Sdks { get; } = new();

    public override void OnShown()
    {
        Refresh();
        _ = CheckSdksAsync();
    }

    private void Refresh()
    {
        var s = _devices.Status;
        Level = s.State switch
        {
            DeviceState.Connected => s.Info?.Simulated == true ? "warn" : "ok",
            DeviceState.Searching or DeviceState.Connecting => "warn",
            _ => "bad",
        };
        StateText = s.State switch
        {
            DeviceState.Connected => "Connected",
            DeviceState.Searching => "Looking for the reader",
            DeviceState.Connecting => "Connecting",
            DeviceState.NotFound => "Not connected",
            DeviceState.DriverMissing => "Driver missing",
            DeviceState.SdkMissing => "Library (SDK) missing",
            DeviceState.Unsupported => "Not supported",
            DeviceState.Busy => "In use by another program",
            DeviceState.Stopped => "Stopped",
            _ => "Problem",
        };
        Message = s.Message;
        Detail = s.Detail;
        var i = s.Info;
        Vendor = i?.Vendor ?? (s.Usb is null ? null : KnownReaders.VendorName(s.Usb.VendorId));
        Model = i?.Model ?? s.Usb?.Name;
        Serial = i?.SerialNumber;
        Image = i?.Width is int w && i.Height is int h ? $"{w} × {h}{(i.Dpi is int d ? $" at {d} dpi" : "")}" : null;
        Sdk = i?.Sdk;
        Format = i?.TemplateFormat;
        Loaded = $"{_library.Loaded} fingerprint(s) loaded into the reader" + (_library.Failed > 0 ? $", {_library.Failed} refused (made by another kind of reader)" : "");
        SimulatedOn = _settings.Current.UseSimulatedReader;
        Usb.Clear();
        foreach (var u in _devices.LastUsbScan.OrderByDescending(KnownReaders.IsKnown))
        {
            var known = KnownReaders.VendorName(u.VendorId);
            Usb.Add(new UsbRow(u.Name, u.UsbId, known ?? "—", u.DriverOk ? "Working" : $"Problem (code {u.ConfigManagerErrorCode})",
                known is null ? "off" : u.DriverOk ? "ok" : "bad"));
        }
    }

    [RelayCommand]
    private Task CheckSdksAsync() => RunAsync(async () =>
    {
        var rows = await Task.Run(() => _devices.Adapters.Where(a => !a.IsSimulated).Select(a =>
        {
            try
            {
                var c = a.CheckSdk();
                return new SdkRow(a.Name, c.Message, c.LibraryPath, c.Available ? "ok" : c.Error == DeviceErrorKind.Unsupported ? "off" : "bad");
            }
            catch (Exception e)
            {
                Log.LogWarning(e, "SDK check failed for {Vendor}", a.Vendor);
                return new SdkRow(a.Name, "The check failed: see Logs.", null, "bad");
            }
        }).ToList());
        Sdks.Clear();
        foreach (var r in rows) Sdks.Add(r);
    }, "Checking the reader libraries");

    [RelayCommand]
    private void OpenGuide()
    {
        if (!Shell.OpenGuide()) Error = $"The guide could not be opened. It is at {Help.GuideUrl}";
    }

    [RelayCommand]
    private void Reconnect()
    {
        _devices.Reconnect();
        Notice = "Looking for the reader again…";
    }

    [RelayCommand]
    private Task TestAsync() => RunAsync(async () =>
    {
        TestLevel = "info";
        TestResult = "Press a finger on the reader now (30 seconds)…";
        var (ok, msg) = await _enrollment.TestCaptureAsync(TimeSpan.FromSeconds(30), CancellationToken.None);
        TestLevel = ok ? "ok" : "bad";
        TestResult = msg;
    }, "Capture test");

    [RelayCommand]
    private void ToggleSimulated()
    {
        var on = !_settings.Current.UseSimulatedReader;
        if (on)
        {
            if (!_gate.EnsureSignedIn()) return;
            if (!AdminGate.Confirm("Switch on the SIMULATED reader? It reads no real fingerprints and is for testing only. Any attendance it records is not real. The real reader is not used while it is on.", "Simulated reader")) return;
        }
        _settings.Update(s => s.UseSimulatedReader = on);
        Log.LogWarning("Simulated reader switched {State}", on ? "ON" : "off");
        Refresh();
    }

    [RelayCommand]
    private void SimPress()
    {
        if (!string.IsNullOrWhiteSpace(SimFinger)) _devices.SimulatePress(SimFinger.Trim());
    }

    [RelayCommand]
    private void SimPoor() => _devices.SimulatePress(IlmForge.Connector.Devices.Simulated.SimulatedDevice.PoorPress);

    [RelayCommand]
    private void SimUnplug() => _devices.SimulatePlugged(false);

    [RelayCommand]
    private void SimPlug() => _devices.SimulatePlugged(true);
}
