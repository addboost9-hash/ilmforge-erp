using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Reflection;
using System.Windows;
using System.Windows.Threading;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.App.ViewModels;
using IlmForge.Connector.App.Views;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Core.Visitors;
using IlmForge.Connector.Data;
using IlmForge.Connector.Devices;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App;

/// <summary>
/// Start-up: one copy of the program per Windows user, the diagnostic log,
/// a backup restored or a damaged database recovered before anything opens
/// it, then the services (dependency injection) and the window. No problem
/// ends the program with a crash: it is logged and explained.
/// </summary>
public partial class App : Application
{
    private const string InstanceName = @"Local\IlmForge.BiometricConnector";

    /// <summary>Set by the installer before an upgrade: the connector closes at once, without asking.</summary>
    public const string QuitSignalName = InstanceName + ".Quit";

    private Mutex? _single;
    private bool _ownsSingle;
    private EventWaitHandle? _showSignal;
    private EventWaitHandle? _quitSignal;
    private IHost? _host;
    private FileLoggerProvider? _logs;
    private ILogger? _log;

    public static IServiceProvider Services => ((App)Current)._host!.Services;

    /// <summary>
    /// The connector is closing because something asked it to (a restart after a
    /// restore, the installer upgrading it, Windows signing out): the window does not
    /// ask "Close the connector?", which would stop all of these.
    /// </summary>
    public static bool ClosingOnPurpose { get; set; }

    /// <summary>
    /// Start the connector again as it closes (after a backup is restored). The new
    /// copy is started only once this one has let go of its single-copy lock: started
    /// earlier, it would find this copy still running and stop.
    /// </summary>
    public static bool RestartOnExit { get; set; }

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        if (!TakeSingleCopy(e.Args.Contains("--restarted")))
        {
            // Already running: bring that window forward and stop here.
            try { EventWaitHandle.OpenExisting(InstanceName + ".Show").Set(); }
            catch (WaitHandleCannotBeOpenedException) { }
            Shutdown();
            return;
        }

        var paths = AppPaths.Default();
        Directory.CreateDirectory(paths.Folder);
        _logs = new FileLoggerProvider(paths.Logs);
        var bootLogs = LoggerFactory.Create(b => b.AddProvider(_logs).SetMinimumLevel(LogLevel.Information));
        _log = bootLogs.CreateLogger("Startup");
        HookErrors();
        BindingProblems.LogTo(_log);
        var version = Assembly.GetExecutingAssembly().GetName().Version?.ToString(3) ?? "1.0.0";
        _log.LogInformation("Daffodils Biometric Connector {Version} starting on {Os} ({Bits}-bit)", version, Environment.OSVersion, Environment.Is64BitProcess ? 64 : 32);

        string? note = null;
        SqliteConnectorStore store;
        var backups = new BackupService(paths.Folder, bootLogs.CreateLogger<BackupService>());
        try
        {
            note = backups.ApplyPendingRestore(paths.Database);
            store = OpenStore(paths, backups, ref note);
            if (store.TemplatesWereReset)
            {
                _log.LogWarning("The fingerprint key belongs to another Windows user or computer: local fingerprints cleared, to be downloaded again");
                note = (note is null ? "" : note + "\n\n")
                    + "This data was made on another computer or by another Windows user, so the fingerprints kept here could not be opened. "
                    + "They are downloaded again from Daffodils ERP at the next sync; scans waiting to be sent are kept. "
                    + "If the connector says it is not paired, pair it again (Settings → Pair again).";
            }
        }
        catch (StoreTooNewException ex)
        {
            // Not damaged: a newer connector made it. Nothing is moved or replaced.
            _log.LogCritical("The local database has schema {Schema}, newer than this version reads", ex.SchemaVersion);
            MessageBox.Show(ex.Message + "\n\nDaffodils ERP support (WhatsApp): " + Help.SupportWhatsApp, "Daffodils Biometric Connector", MessageBoxButton.OK, MessageBoxImage.Warning);
            Shutdown(2);
            return;
        }
        catch (Exception ex)
        {
            _log.LogCritical(ex, "The local database could not be opened");
            MessageBox.Show("The connector's database on this computer could not be opened. Close other copies of the program and try again; if it keeps happening, contact Daffodils ERP support with the files in:\n\n" + paths.Logs,
                "Daffodils Biometric Connector", MessageBoxButton.OK, MessageBoxImage.Error);
            Shutdown(2);
            return;
        }

        _host = BuildHost(store, backups, paths, version);
        var runtime = _host.Services.GetRequiredService<ConnectorRuntime>();
        var window = _host.Services.GetRequiredService<MainWindow>();
        MainWindow = window;
        // In the morning the computer starts and the connector opens on the attendance
        // screen, ready for the first finger: never minimised, so nobody has to find it.
        // ("--minimized" from older start-up entries is accepted and no longer hides it.)
        window.Show();
        runtime.Start();
        PowerAndCrashes.RegisterRestart(_log);
        WatchSignals(window);

        if (note is not null)
            MessageBox.Show(window, note, "Daffodils Biometric Connector", MessageBoxButton.OK, MessageBoxImage.Information);

        var settings = _host.Services.GetRequiredService<SettingsProvider>().Current;
        if (settings.Setup.Completed && settings.StartWithWindows) RestoreStartWithWindows();
        if (settings.Setup.Completed && settings.KioskFullScreen)
            _host.Services.GetRequiredService<AttendanceViewModel>().FullScreenCommand.Execute(null);
    }

    /// <summary>
    /// "Start with Windows" is on in the settings: write the Windows entry again. Uninstalling
    /// removes it, so a reinstall (or a repair) lost it, and the connector no longer opened in
    /// the morning; written again, it also points at where the program is now.
    /// </summary>
    private void RestoreStartWithWindows()
    {
        try { StartWithWindows.Set(true); }
        catch (Exception ex) { _log?.LogWarning(ex, "Start with Windows could not be written again"); }
    }

    /// <summary>
    /// One copy per Windows user. Started again after a restore, a crash or a Windows
    /// update ("--restarted"), the copy before may still be closing: wait for it.
    /// </summary>
    private bool TakeSingleCopy(bool restarted)
    {
        _single = new Mutex(false, InstanceName);
        try
        {
            _ownsSingle = _single.WaitOne(restarted ? TimeSpan.FromSeconds(30) : TimeSpan.Zero);
        }
        catch (AbandonedMutexException)
        {
            // The copy before ended without letting go (it crashed): the lock is ours now.
            _ownsSingle = true;
        }
        return _ownsSingle;
    }

    private SqliteConnectorStore OpenStore(AppPaths paths, BackupService backups, ref string? note)
    {
        try
        {
            return new SqliteConnectorStore(paths.Database, new DpapiProtector());
        }
        catch (StoreCorruptException ex)
        {
            _log!.LogError(ex, "The local database is damaged: recovering");
            note = backups.RecoverCorrupt(paths.Database);
            return new SqliteConnectorStore(paths.Database, new DpapiProtector());
        }
    }

    private IHost BuildHost(SqliteConnectorStore store, BackupService backups, AppPaths paths, string version)
    {
        var b = Host.CreateApplicationBuilder(new HostApplicationBuilderSettings { DisableDefaults = true, ApplicationName = "IlmForgeBiometricConnector" });
        b.Logging.ClearProviders();
        b.Logging.AddProvider(_logs!);
        b.Logging.SetMinimumLevel(LogLevel.Information);
        var s = b.Services;

        s.AddSingleton(paths);
        s.AddSingleton(new AppInfo(version));
        s.AddSingleton(store);
        s.AddSingleton<IConnectorStore>(store);
        s.AddSingleton(backups);
        s.AddSingleton(_logs!);
        s.AddSingleton<SettingsProvider>();
        s.AddSingleton<IErpClient>(_ =>
        {
            // Notes why a certificate was refused (never accepts one Windows refuses), so a wrong
            // clock is told apart from a Wi-Fi sign-in page or a firewall in the way.
            var certificates = new CertificateWatch();
            var handler = new SocketsHttpHandler
            {
                PooledConnectionLifetime = TimeSpan.FromMinutes(5),
                AutomaticDecompression = DecompressionMethods.All,
                ConnectTimeout = TimeSpan.FromSeconds(20),
            };
            handler.SslOptions.RemoteCertificateValidationCallback = certificates.Check;
            var http = new HttpClient(handler);
            http.DefaultRequestHeaders.UserAgent.ParseAdd($"IlmForgeBiometricConnector/{version}");
            return new ErpClient(http, certificates);
        });

        // Readers: ZKTeco (real), DigitalPersona and SecuGen (recognised only), simulated (testing only).
        s.AddSingleton<IUsbScanner, WindowsUsbScanner>();
        s.AddSingleton<IReadOnlyList<IFingerprintAdapter>>(sp => ReaderAdapters.All(sp.GetRequiredService<ILoggerFactory>()));
        s.AddSingleton(sp => new DeviceManager(sp.GetRequiredService<IReadOnlyList<IFingerprintAdapter>>(), sp.GetRequiredService<IUsbScanner>(), sp.GetRequiredService<ILogger<DeviceManager>>()));
        s.AddSingleton(sp => new TemplateLibrary(sp.GetRequiredService<DeviceManager>(), store, sp.GetRequiredService<ILogger<TemplateLibrary>>()));
        s.AddSingleton(sp => new PressRouter(sp.GetRequiredService<DeviceManager>(), sp.GetRequiredService<ILogger<PressRouter>>()));
        s.AddSingleton(sp => new SyncEngine(sp.GetRequiredService<IErpClient>(), store, sp.GetRequiredService<TemplateLibrary>(), sp.GetRequiredService<SettingsProvider>(),
            sp.GetRequiredService<DeviceManager>(), sp.GetRequiredService<AppInfo>(), log: sp.GetRequiredService<ILogger<SyncEngine>>()));
        s.AddSingleton(sp => new AttendanceService(sp.GetRequiredService<PressRouter>(), sp.GetRequiredService<TemplateLibrary>(), store, sp.GetRequiredService<SettingsProvider>(),
            sp.GetRequiredService<SyncEngine>(), sp.GetRequiredService<DeviceManager>(), log: sp.GetRequiredService<ILogger<AttendanceService>>()));
        s.AddSingleton(sp => new AdminSession(sp.GetRequiredService<IErpClient>(), sp.GetRequiredService<SettingsProvider>()));
        s.AddSingleton(sp => new EnrollmentService(sp.GetRequiredService<PressRouter>(), sp.GetRequiredService<DeviceManager>(), sp.GetRequiredService<TemplateLibrary>(),
            sp.GetRequiredService<IErpClient>(), sp.GetRequiredService<AdminSession>(), store, sp.GetRequiredService<SettingsProvider>(), sp.GetRequiredService<ILogger<EnrollmentService>>(),
            sp.GetRequiredService<SyncEngine>()));
        // Visitors' fingerprints for IlmForge's Visitor Desk (asked for through the server).
        s.AddSingleton(sp => new VisitorFingerService(sp.GetRequiredService<PressRouter>(), sp.GetRequiredService<DeviceManager>(), sp.GetRequiredService<TemplateLibrary>(),
            sp.GetRequiredService<IErpClient>(), store, sp.GetRequiredService<SettingsProvider>(), sp.GetRequiredService<ILogger<VisitorFingerService>>()));
        s.AddSingleton<ConnectorRuntime>();

        // Screens
        s.AddSingleton<Navigator>();
        s.AddSingleton<AdminGate>();
        s.AddTransient<SignInViewModel>();
        s.AddSingleton<MainViewModel>();
        s.AddSingleton<MainWindow>();
        s.AddSingleton<DashboardViewModel>();
        s.AddSingleton<AttendanceViewModel>();
        s.AddSingleton<EnrollmentViewModel>();
        s.AddSingleton<HistoryViewModel>();
        s.AddSingleton<SyncViewModel>();
        s.AddSingleton<DeviceViewModel>();
        s.AddSingleton<SettingsViewModel>();
        s.AddSingleton<LogsViewModel>();
        s.AddSingleton<BackupViewModel>();
        s.AddSingleton<AboutViewModel>();
        s.AddSingleton<SetupWizardViewModel>();
        return b.Build();
    }

    /// <summary>
    /// Signals from outside: a second start brings this window forward; the installer,
    /// before an upgrade, asks the connector to close without a question.
    /// </summary>
    private void WatchSignals(MainWindow window)
    {
        _showSignal = new EventWaitHandle(false, EventResetMode.AutoReset, InstanceName + ".Show");
        _quitSignal = new EventWaitHandle(false, EventResetMode.AutoReset, QuitSignalName);
        Watch(_showSignal, "Second start", () => Dispatcher.BeginInvoke(window.BringToFront));
        Watch(_quitSignal, "Installer", () => Dispatcher.BeginInvoke(() =>
        {
            _log?.LogInformation("Asked to close by the installer (upgrade)");
            ClosingOnPurpose = true;
            Shutdown();
        }));
    }

    private static void Watch(EventWaitHandle signal, string name, Action then)
    {
        var t = new Thread(() =>
        {
            try
            {
                while (signal.WaitOne()) then();
            }
            catch (ObjectDisposedException) { }
        }) { IsBackground = true, Name = name };
        t.Start();
    }

    /// <summary>Windows is signing out or shutting down: it must not wait for a question.</summary>
    protected override void OnSessionEnding(SessionEndingCancelEventArgs e)
    {
        ClosingOnPurpose = true;
        base.OnSessionEnding(e);
    }

    private void HookErrors()
    {
        DispatcherUnhandledException += (_, e) =>
        {
            _log?.LogError(e.Exception, "Unhandled error on the screen thread");
            e.Handled = true;
            MessageBox.Show("Something went wrong, but the connector keeps running and scans are kept. The details are in Logs.",
                "Daffodils Biometric Connector", MessageBoxButton.OK, MessageBoxImage.Warning);
        };
        AppDomain.CurrentDomain.UnhandledException += (_, e) => _log?.LogCritical(e.ExceptionObject as Exception, "Unhandled error (terminating={Terminating})", e.IsTerminating);
        TaskScheduler.UnobservedTaskException += (_, e) =>
        {
            _log?.LogError(e.Exception, "Unobserved background error");
            e.SetObserved();
        };
    }

    protected override void OnExit(ExitEventArgs e)
    {
        PowerAndCrashes.AllowSleep();
        try
        {
            // Disposes every service it made: the runtime, sync, the reader, the press router.
            _host?.Dispose();
        }
        catch (Exception ex) { _log?.LogWarning(ex, "Closing"); }
        _showSignal?.Dispose();
        _quitSignal?.Dispose();
        var restart = RestartOnExit && _ownsSingle;
        if (restart) _log?.LogInformation("Starting again");
        _logs?.Dispose();
        if (_ownsSingle)
        {
            try { _single?.ReleaseMutex(); } catch (ApplicationException) { }
        }
        _single?.Dispose();
        // Only now that the lock is free can the new copy start for good.
        if (restart) StartAgain();
        base.OnExit(e);
    }

    private static void StartAgain()
    {
        try
        {
            var exe = Environment.ProcessPath;
            if (exe is not null) Process.Start(new ProcessStartInfo(exe, "--restarted") { UseShellExecute = true });
        }
        catch (Exception)
        {
            // Nothing more can be done while closing; it is opened again from the Start menu.
        }
    }
}
