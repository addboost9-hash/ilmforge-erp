using System.Diagnostics;
using System.Globalization;
using System.Media;
using System.Net.NetworkInformation;
using System.Windows;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Core.Visitors;
using IlmForge.Connector.Data;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;

namespace IlmForge.Connector.App.Services;

/// <summary>Runs work on the screen's thread (events come from the reader and sync threads).</summary>
public static class Ui
{
    public static void Post(Action action)
    {
        var d = Application.Current?.Dispatcher;
        if (d is null) return;
        if (d.CheckAccess()) action();
        else d.BeginInvoke(action);
    }
}

/// <summary>Moves between pages.</summary>
public sealed class Navigator
{
    public event Action<string>? Requested;

    public void Go(string page) => Requested?.Invoke(page);
}

/// <summary>Times shown in the school's own time zone.</summary>
public static class Times
{
    public static string Time(DateTimeOffset? utc, TimeSpan offset)
        => utc is DateTimeOffset t ? t.ToOffset(offset).ToString("h:mm:ss tt", CultureInfo.InvariantCulture) : "—";

    public static string DateTime(DateTimeOffset? utc, TimeSpan offset)
        => utc is DateTimeOffset t ? t.ToOffset(offset).ToString("d MMM yyyy, h:mm tt", CultureInfo.InvariantCulture) : "—";

    public static string Ago(DateTimeOffset? utc)
    {
        if (utc is not DateTimeOffset t) return "never";
        var d = DateTimeOffset.UtcNow - t;
        if (d < TimeSpan.FromSeconds(45)) return "just now";
        if (d < TimeSpan.FromMinutes(60)) return $"{(int)d.TotalMinutes} min ago";
        if (d < TimeSpan.FromHours(24)) return $"{(int)d.TotalHours} h ago";
        return $"{(int)d.TotalDays} days ago";
    }

    /// <summary>The start and end of today in the school's time zone, in UTC.</summary>
    public static (DateTimeOffset Start, DateTimeOffset End) Today(TimeSpan offset)
    {
        var local = DateTimeOffset.UtcNow.ToOffset(offset);
        var start = new DateTimeOffset(local.Year, local.Month, local.Day, 0, 0, 0, offset);
        return (start.ToUniversalTime(), start.AddDays(1).ToUniversalTime());
    }
}

/// <summary>"Start with Windows" for this Windows user (HKCU\…\Run): no administrator rights needed.</summary>
public static class StartWithWindows
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string Name = "IlmForgeBiometricConnector";

    public static bool IsOn()
    {
        using var k = Registry.CurrentUser.OpenSubKey(RunKey);
        return k?.GetValue(Name) is string;
    }

    public static void Set(bool on)
    {
        using var k = Registry.CurrentUser.CreateSubKey(RunKey);
        if (on)
        {
            var exe = Environment.ProcessPath ?? Process.GetCurrentProcess().MainModule?.FileName;
            if (exe is null) return;
            k.SetValue(Name, $"\"{exe}\" --minimized");
        }
        else if (k.GetValue(Name) is not null)
        {
            k.DeleteValue(Name, false);
        }
    }
}

/// <summary>Opens web links (https only) and folders with Windows.</summary>
public static class Shell
{
    public static bool OpenUrl(string? url)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttps) return false;
        Process.Start(new ProcessStartInfo(u.ToString()) { UseShellExecute = true });
        return true;
    }

    public static void OpenFolder(string folder)
    {
        Directory.CreateDirectory(folder);
        Process.Start(new ProcessStartInfo("explorer.exe", $"\"{folder}\"") { UseShellExecute = true });
    }

    /// <summary>The setup guide (PDF) in the browser.</summary>
    public static bool OpenGuide() => OpenUrl(Help.GuideUrl);

    /// <summary>
    /// Close and start again (after a backup is restored). The new copy is started by
    /// App.OnExit once this one has let go of its lock; started here, it would find this
    /// copy still running and stop, and the connector would stay closed.
    /// </summary>
    public static void Restart()
    {
        App.RestartOnExit = true;
        App.ClosingOnPurpose = true;
        Application.Current.Shutdown();
    }
}

/// <summary>Where the program keeps its files.</summary>
public sealed record AppPaths(string Folder, string Database, string Logs)
{
    public static AppPaths Default()
    {
        var folder = SqliteConnectorStore.AppFolder;
        return new AppPaths(folder, SqliteConnectorStore.DefaultPath, Path.Combine(folder, "logs"));
    }
}

/// <summary>
/// The connector running in the background: the reader, sync with IlmForge,
/// the daily backup, sync when the internet comes back, and the attendance
/// sounds. Started once the window is shown, stopped when the program closes.
/// </summary>
public sealed class ConnectorRuntime : IDisposable
{
    private readonly DeviceManager _devices;
    private readonly SyncEngine _sync;
    private readonly SettingsProvider _settings;
    private readonly PressRouter _router;
    private readonly BackupService _backups;
    private readonly SqliteConnectorStore _store;
    private readonly AttendanceService _attendance;
    private readonly VisitorFingerService _visitors;
    private readonly ILogger _log;
    private readonly CancellationTokenSource _stop = new();
    private readonly object _soundGate = new();
    private SoundPlayer? _okSound;
    private SoundPlayer? _noSound;

    public ConnectorRuntime(DeviceManager devices, SyncEngine sync, SettingsProvider settings, PressRouter router, BackupService backups, SqliteConnectorStore store, AttendanceService attendance, VisitorFingerService visitors, ILogger<ConnectorRuntime> log)
    {
        _devices = devices;
        _sync = sync;
        _settings = settings;
        _router = router;
        _backups = backups;
        _store = store;
        _attendance = attendance;
        _visitors = visitors;
        _log = log;
    }

    public void Start()
    {
        Apply(_settings.Current);
        _settings.Changed += (_, s) => Apply(s);
        NetworkChange.NetworkAvailabilityChanged += OnNetwork;
        SystemEvents.PowerModeChanged += OnPower;
        _attendance.Feedback += (_, f) => Sound(f);
        _visitors.Changed += (_, c) => Sound(c);
        _devices.Start();
        _sync.Start();
        _visitors.Start();
        _ = Task.Run(() => BackupLoopAsync(_stop.Token));
        _log.LogInformation("Connector started");
    }

    private void Apply(ConnectorSettings s)
    {
        _devices.UseSimulated = s.UseSimulatedReader;
        // Before the set-up is finished a press is never attendance.
        _router.AttendanceEnabled = s.Setup.Completed && s.IsPaired;
    }

    private void OnNetwork(object? sender, NetworkAvailabilityEventArgs e)
    {
        if (e.IsAvailable)
        {
            _log.LogInformation("The network is back: syncing");
            _sync.Trigger();
        }
    }

    /// <summary>
    /// The computer woke from sleep: the reader's USB connection and the network were
    /// cut while it slept, so the reader is opened again and a sync runs now.
    /// </summary>
    private void OnPower(object? sender, PowerModeChangedEventArgs e)
    {
        if (e.Mode != PowerModes.Resume) return;
        _log.LogInformation("The computer woke up: reconnecting the reader and syncing");
        _devices.Reconnect();
        _sync.Trigger();
    }

    private void Sound(ScanFeedback f)
    {
        switch (f.Kind)
        {
            // Already scanned is not a mistake: the scan is there. Same happy sound.
            case ScanKind.Recorded:
            case ScanKind.AlreadyScanned:
                Play(ok: true);
                break;
            case ScanKind.Unknown:
            case ScanKind.Visitor:
            case ScanKind.PoorQuality:
            case ScanKind.ReaderProblem:
            case ScanKind.NotAccepted:
            case ScanKind.NotReady:
                Play(ok: false);
                break;
        }
    }

    private void Sound(VisitorCapture c)
    {
        if (c.Active || c.Ok is null) return;
        Play(c.Ok == true);
    }

    private void Play(bool ok)
    {
        if (!_settings.Current.Sound) return;
        try
        {
            lock (_soundGate)
            {
                var player = ok ? (_okSound ??= Load(Tones.Chime())) : (_noSound ??= Load(Tones.Buzz()));
                player.Play();
            }
        }
        catch (Exception e) { _log.LogDebug(e, "No sound"); }
    }

    private static SoundPlayer Load(byte[] wave)
    {
        var p = new SoundPlayer(new MemoryStream(wave));
        p.Load();
        return p;
    }

    private async Task BackupLoopAsync(CancellationToken ct)
    {
        await Task.Delay(TimeSpan.FromMinutes(2), ct).ConfigureAwait(false);
        while (!ct.IsCancellationRequested)
        {
            try { _backups.AutoBackupIfDue(_store, _settings); }
            catch (Exception e) { _log.LogWarning(e, "The daily backup failed"); }
            try { await Task.Delay(TimeSpan.FromHours(1), ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { break; }
        }
    }

    public void Dispose()
    {
        // The reader, sync and press router are stopped by the host, which owns them.
        if (_stop.IsCancellationRequested) return;
        NetworkChange.NetworkAvailabilityChanged -= OnNetwork;
        SystemEvents.PowerModeChanged -= OnPower;
        _stop.Cancel();
        lock (_soundGate)
        {
            _okSound?.Dispose();
            _noSound?.Dispose();
        }
        _log.LogInformation("Connector stopping");
    }
}
