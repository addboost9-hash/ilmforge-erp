using System.Globalization;
using IlmForge.Connector.Core.Config;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Data;

/// <summary>
/// Copies of the connector's database: one a day by itself (the last seven
/// kept), any time by hand, and restoring one. A backup holds the scans
/// waiting to be sent, the fingerprints (encrypted) and the settings; it can
/// be restored only on the same Windows account of the same computer, because
/// its keys are protected by Windows (DPAPI).
/// Restoring is done at the next start, before the database is opened: the
/// current file is kept beside it first, so a restore can be undone.
/// </summary>
public sealed class BackupService
{
    private const string Pending = "restore-pending.db";
    private readonly string _folder;
    private readonly ILogger _log;

    public BackupService(string appFolder, ILogger<BackupService>? log = null)
    {
        _folder = appFolder;
        _log = (ILogger?)log ?? NullLogger.Instance;
    }

    public string AutoFolder => Path.Combine(_folder, "backups");

    public static string DefaultManualFolder => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.MyDocuments), "IlmForge Connector Backups");

    public static string FileName(DateTimeOffset at) => $"connector-backup-{at.ToLocalTime():yyyyMMdd-HHmmss}.db";

    /// <summary>A backup into a folder; returns the file.</summary>
    public string Create(SqliteConnectorStore store, string folder)
    {
        var file = Path.Combine(folder, FileName(DateTimeOffset.Now));
        store.Backup(file);
        _log.LogInformation("Backup made: {File}", file);
        return file;
    }

    /// <summary>The daily backup, if a day has passed; keeps the last seven.</summary>
    public string? AutoBackupIfDue(SqliteConnectorStore store, SettingsProvider settings)
    {
        var s = settings.Current;
        if (!s.AutoBackup) return null;
        if (s.LastAutoBackupUtc is DateTimeOffset last && DateTimeOffset.UtcNow - last < TimeSpan.FromHours(23)) return null;
        var file = Create(store, AutoFolder);
        settings.Update(x => x.LastAutoBackupUtc = DateTimeOffset.UtcNow);
        foreach (var old in Directory.GetFiles(AutoFolder, "connector-backup-*.db").OrderByDescending(f => f, StringComparer.Ordinal).Skip(7))
        {
            try { File.Delete(old); }
            catch (IOException e) { _log.LogWarning(e, "Old backup not deleted: {File}", old); }
        }
        return file;
    }

    public IReadOnlyList<FileInfo> AutoBackups()
        => Directory.Exists(AutoFolder)
            ? new DirectoryInfo(AutoFolder).GetFiles("connector-backup-*.db").OrderByDescending(f => f.Name, StringComparer.Ordinal).ToList()
            : new List<FileInfo>();

    /// <summary>Check a backup and set it to be restored at the next start.</summary>
    public (bool Ok, string Message) ScheduleRestore(string backupFile)
    {
        var check = SqliteConnectorStore.CheckBackup(backupFile);
        if (!check.Ok) return check;
        Directory.CreateDirectory(_folder);
        File.Copy(backupFile, Path.Combine(_folder, Pending), overwrite: true);
        _log.LogInformation("Restore scheduled from {File}", backupFile);
        return (true, "The backup is ready to restore. The connector restarts to restore it.");
    }

    /// <summary>
    /// At start, before the database is opened: put a scheduled backup in
    /// place, keeping the current database as before-restore-….db. Returns a
    /// message for the screens, or null.
    /// </summary>
    public string? ApplyPendingRestore(string databasePath)
    {
        var pending = Path.Combine(_folder, Pending);
        if (!File.Exists(pending)) return null;
        SqliteConnection.ClearAllPools();
        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
        if (File.Exists(databasePath))
        {
            var keep = Path.Combine(_folder, $"before-restore-{stamp}.db");
            File.Copy(databasePath, keep, overwrite: true);
            foreach (var side in new[] { databasePath + "-wal", databasePath + "-shm" })
                if (File.Exists(side)) File.Delete(side);
        }
        File.Copy(pending, databasePath, overwrite: true);
        File.Delete(pending);
        _log.LogInformation("Backup restored; the previous database kept as before-restore-{Stamp}.db", stamp);
        return $"The backup was restored. The database from before is kept as before-restore-{stamp}.db.";
    }

    /// <summary>
    /// A damaged database at start: kept aside (for recovery by hand) and
    /// replaced by the newest daily backup, or by a new empty database.
    /// </summary>
    public string RecoverCorrupt(string databasePath)
    {
        SqliteConnection.ClearAllPools();
        var stamp = DateTime.Now.ToString("yyyyMMdd-HHmmss", CultureInfo.InvariantCulture);
        var aside = Path.Combine(_folder, $"damaged-{stamp}.db");
        foreach (var (from, to) in new[] { (databasePath, aside), (databasePath + "-wal", aside + "-wal"), (databasePath + "-shm", aside + "-shm") })
            if (File.Exists(from)) File.Move(from, to, overwrite: true);
        var newest = AutoBackups().FirstOrDefault(f => SqliteConnectorStore.CheckBackup(f.FullName).Ok);
        if (newest is not null)
        {
            File.Copy(newest.FullName, databasePath, overwrite: true);
            _log.LogWarning("Damaged database replaced by the backup {File}; kept as {Aside}", newest.Name, aside);
            return $"The connector's database was damaged. It was restored from the backup of {newest.LastWriteTime:d MMM yyyy h:mm tt}; scans made after that backup may need to be checked in Daffodils ERP. The damaged file is kept as {Path.GetFileName(aside)}.";
        }
        _log.LogWarning("Damaged database kept as {Aside}; no backup, starting empty", aside);
        return $"The connector's database was damaged and there was no backup. It starts empty: pair it again. The damaged file is kept as {Path.GetFileName(aside)}.";
    }
}
