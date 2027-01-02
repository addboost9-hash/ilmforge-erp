using System.Collections.ObjectModel;
using System.Reflection;
using System.Windows;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Data;
using Microsoft.Extensions.Logging;
using Microsoft.Win32;

namespace IlmForge.Connector.App.ViewModels;

public sealed record LogRow(string When, string Level, string Category, string Message, string? Error, string Color);

/// <summary>The diagnostic log, for support. Keys, tokens, passwords and fingerprints are never in it.</summary>
public sealed partial class LogsViewModel : PageViewModel
{
    private readonly AppPaths _paths;

    public LogsViewModel(AppPaths paths, ILogger<LogsViewModel> log) : base(log) => _paths = paths;

    public override string Title => "Logs";

    public string[] Levels { get; } = { "Everything", "Warnings and errors", "Errors only" };

    [ObservableProperty] private string _level = "Everything";
    [ObservableProperty] private string _search = "";
    [ObservableProperty] private LogRow? _selected;

    public string Folder => _paths.Logs;

    public ObservableCollection<LogRow> Rows { get; } = new();

    public override void OnShown() => Load();

    partial void OnLevelChanged(string value) => Load();

    [RelayCommand]
    private void Load()
    {
        var min = Level switch { "Warnings and errors" => LogLevel.Warning, "Errors only" => LogLevel.Error, _ => LogLevel.Information };
        Rows.Clear();
        foreach (var e in FileLoggerProvider.ReadRecent(_paths.Logs, 1000, min))
        {
            if (Search.Length > 0 && !(e.Message.Contains(Search, StringComparison.OrdinalIgnoreCase) || e.Category.Contains(Search, StringComparison.OrdinalIgnoreCase))) continue;
            var color = e.Level switch { "Error" or "Critical" => "bad", "Warning" => "warn", _ => "off" };
            Rows.Add(new LogRow(e.At.ToLocalTime().ToString("d MMM HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture), e.Level, e.Category, e.Message, e.Error, color));
        }
    }

    [RelayCommand]
    private void OpenFolder() => Shell.OpenFolder(_paths.Logs);

    [RelayCommand]
    private void Copy()
    {
        var r = Selected;
        if (r is null) return;
        try
        {
            Clipboard.SetText($"{r.When} {r.Level} {r.Category}: {r.Message}{(r.Error is null ? "" : Environment.NewLine + r.Error)}");
            Notice = "Copied.";
        }
        catch (Exception e) { Log.LogDebug(e, "Clipboard busy"); }
    }
}

public sealed record BackupRow(string Name, string When, string Size, string Path);

/// <summary>Backups of the connector's data (scans waiting, fingerprints, settings) and restoring one.</summary>
public sealed partial class BackupViewModel : PageViewModel
{
    private readonly BackupService _backups;
    private readonly SqliteConnectorStore _store;
    private readonly AdminGate _gate;
    private readonly AppPaths _paths;

    public BackupViewModel(BackupService backups, SqliteConnectorStore store, AdminGate gate, AppPaths paths, ILogger<BackupViewModel> log) : base(log)
    {
        _backups = backups;
        _store = store;
        _gate = gate;
        _paths = paths;
    }

    public override string Title => "Backup & restore";

    [ObservableProperty] private BackupRow? _selected;

    public string DataFolder => _paths.Folder;

    public ObservableCollection<BackupRow> Auto { get; } = new();

    public override void OnShown() => Load();

    private void Load()
    {
        Auto.Clear();
        foreach (var f in _backups.AutoBackups())
            Auto.Add(new BackupRow(f.Name, f.LastWriteTime.ToString("d MMM yyyy, h:mm tt", System.Globalization.CultureInfo.InvariantCulture), $"{f.Length / 1024.0:0} KB", f.FullName));
    }

    [RelayCommand]
    private Task BackupNowAsync() => RunAsync(async () =>
    {
        var dlg = new OpenFolderDialog { Title = "Choose where to save the backup", InitialDirectory = BackupService.DefaultManualFolder };
        Directory.CreateDirectory(BackupService.DefaultManualFolder);
        if (dlg.ShowDialog() != true) return;
        var file = await Task.Run(() => _backups.Create(_store, dlg.FolderName));
        Notice = $"Backup saved: {file}. It can be restored only on this computer, by this Windows user (its keys are protected by Windows).";
    }, "Backup");

    [RelayCommand]
    private void RestoreSelected()
    {
        if (Selected is null) { Error = "Choose a daily backup first."; return; }
        Restore(Selected.Path);
    }

    [RelayCommand]
    private void RestoreFromFile()
    {
        var dlg = new OpenFileDialog { Title = "Choose a connector backup", Filter = "Connector backup (*.db)|*.db", InitialDirectory = BackupService.DefaultManualFolder };
        if (dlg.ShowDialog() != true) return;
        Restore(dlg.FileName);
    }

    private void Restore(string file)
    {
        Error = null;
        if (!_gate.EnsureSignedIn()) return;
        var check = SqliteConnectorStore.CheckBackup(file);
        if (!check.Ok) { Error = check.Message; return; }
        if (!AdminGate.Confirm("Restore this backup? The connector restarts. The data from now is kept beside it (before-restore-….db), and scans made after the backup that were already sent are still in Daffodils ERP.")) return;
        var r = _backups.ScheduleRestore(file);
        if (!r.Ok) { Error = r.Message; return; }
        Log.LogWarning("Restore scheduled from {File}; restarting", Path.GetFileName(file));
        Shell.Restart();
    }

    [RelayCommand]
    private void OpenFolder() => Shell.OpenFolder(_paths.Folder);
}

/// <summary>The version, updates offered by the school's IlmForge server, privacy, and where data is kept.</summary>
public sealed partial class AboutViewModel : PageViewModel
{
    private readonly SyncEngine _sync;
    private readonly AppPaths _paths;
    private readonly SettingsProvider _settings;

    public AboutViewModel(SyncEngine sync, AppPaths paths, AppInfo app, SettingsProvider settings, ILogger<AboutViewModel> log) : base(log)
    {
        _sync = sync;
        _paths = paths;
        _settings = settings;
        Version = app.Version;
        sync.StatusChanged += (_, _) => Ui.Post(() => WhenShown(Refresh));
    }

    public override string Title => "About & updates";

    public string Version { get; }

    public string Runtime => $".NET {Environment.Version} · {(Environment.Is64BitProcess ? "64" : "32")}-bit · {Environment.OSVersion.VersionString}";

    public string DataFolder => _paths.Folder;

    [ObservableProperty] private string _updateText = "";
    [ObservableProperty] private Uri? _updateUrl;
    [ObservableProperty] private bool _updateAvailable;
    [ObservableProperty] private string _downloadLabel = "Download the update";

    public override void OnShown() => Refresh();

    private void Refresh()
    {
        var u = _sync.Status.Update;
        if (u?.Version is { } v && UpdateOffer.IsNewer(v, Version))
        {
            // The link comes from the server's answer: only IlmForge's own places are opened.
            var link = UpdateOffer.SafeDownload(u.Url, _settings.Current.ErpUrl);
            UpdateAvailable = true;
            UpdateUrl = link;
            DownloadLabel = link is null ? "Download the update" : $"Download from {link.Host}";
            UpdateText = link is null
                ? $"Version {v} is available (this is {Version}), but its download link is not one of Daffodils ERP's, so it is not opened. Ask Daffodils ERP support (WhatsApp {Help.SupportWhatsApp}) for the installer."
                : $"Version {v} is available (this is {Version}). Download it and run the installer: it closes the connector by itself and offers to open it again at the end. Settings, fingerprints and waiting scans are kept.";
        }
        else
        {
            UpdateAvailable = false;
            UpdateUrl = null;
            UpdateText = _sync.Status.LastSuccessUtc is null ? "Updates are checked with Daffodils ERP once the connector is online." : $"This is the newest version offered by {_settings.Current.SchoolName ?? "Daffodils ERP"}.";
        }
    }

    [RelayCommand]
    private void Download()
    {
        if (UpdateUrl is null || !Shell.OpenUrl(UpdateUrl.AbsoluteUri))
            Error = $"The download link from Daffodils ERP is not one of Daffodils ERP's own, so it was not opened. Ask Daffodils ERP support (WhatsApp {Help.SupportWhatsApp}) for the installer.";
    }

    [RelayCommand]
    private Task CheckAsync() => RunAsync(async () =>
    {
        await _sync.SyncNowAsync();
        Refresh();
    }, "Checking for updates");

    [RelayCommand]
    private void OpenFolder() => Shell.OpenFolder(_paths.Folder);
}
