using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Data;
using Microsoft.Data.Sqlite;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.Tests;

public class BackupAndLogTests
{
    private static AttendanceEvent Scan() => new()
    {
        SchoolId = 7, DeviceId = 3, PersonKind = "student", PersonId = 42, Pin = "142", PersonName = "Ali",
        OccurredAtUtc = DateTimeOffset.UtcNow, CreatedAtUtc = DateTimeOffset.UtcNow,
    };

    [Fact]
    public void A_backup_holds_the_waiting_scans_and_can_be_restored()
    {
        using var dir = new TempDir();
        var db = dir.File("connector.db");
        var store = new SqliteConnectorStore(db, new DpapiProtector());
        var keep = Scan();
        store.AddEvent(keep);
        var backups = new BackupService(dir.Path);

        var file = backups.Create(store, dir.File("manual"));
        Assert.True(SqliteConnectorStore.CheckBackup(file).Ok);

        // Something happens after the backup…
        store.AddEvent(Scan());
        Assert.Equal(2, store.Events(new EventQuery()).Count);

        // …and the backup is restored at the next start.
        Assert.True(backups.ScheduleRestore(file).Ok);
        SqliteConnection.ClearAllPools();
        var msg = backups.ApplyPendingRestore(db);
        Assert.NotNull(msg);
        var restored = new SqliteConnectorStore(db, new DpapiProtector());
        Assert.Single(restored.Events(new EventQuery()));
        Assert.NotNull(restored.GetEvent(keep.EventId));
        Assert.Single(Directory.GetFiles(dir.Path, "before-restore-*.db"));
        Assert.Null(backups.ApplyPendingRestore(db));
    }

    [Fact]
    public void A_file_that_is_not_a_backup_is_refused()
    {
        using var dir = new TempDir();
        var bad = dir.File("bad.db");
        File.WriteAllText(bad, "not a database");
        Assert.False(SqliteConnectorStore.CheckBackup(bad).Ok);
        Assert.False(new BackupService(dir.Path).ScheduleRestore(bad).Ok);
    }

    [Fact]
    public void The_daily_backup_runs_once_a_day()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("connector.db"), new DpapiProtector());
        var settings = new SettingsProvider(store);
        var backups = new BackupService(dir.Path);
        Assert.NotNull(backups.AutoBackupIfDue(store, settings));
        Assert.Null(backups.AutoBackupIfDue(store, settings));
        Assert.Single(backups.AutoBackups());
        settings.Update(s => s.AutoBackup = false);
        settings.Update(s => s.LastAutoBackupUtc = DateTimeOffset.UtcNow.AddDays(-2));
        Assert.Null(backups.AutoBackupIfDue(store, settings));
    }

    [Fact]
    public void A_damaged_database_is_replaced_by_the_newest_backup()
    {
        using var dir = new TempDir();
        var db = dir.File("connector.db");
        var store = new SqliteConnectorStore(db, new DpapiProtector());
        var keep = Scan();
        store.AddEvent(keep);
        var settings = new SettingsProvider(store);
        var backups = new BackupService(dir.Path);
        backups.AutoBackupIfDue(store, settings);
        SqliteConnection.ClearAllPools();
        File.WriteAllText(db, new string('x', 4096));
        Assert.Throws<StoreCorruptException>(() => new SqliteConnectorStore(db, new DpapiProtector()));

        var msg = backups.RecoverCorrupt(db);

        Assert.Contains("restored", msg, StringComparison.OrdinalIgnoreCase);
        var back = new SqliteConnectorStore(db, new DpapiProtector());
        Assert.NotNull(back.GetEvent(keep.EventId));
        Assert.Single(Directory.GetFiles(dir.Path, "damaged-*.db"));
    }

    [Theory]
    [InlineData("key ifc_AbCdEf0123456789_-xyz sent", "ifc_AbCdEf")]
    [InlineData("token eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NSJ9.c2lnbmF0dXJlLXBhcnQ was used", "eyJhbGciOiJIUzI1NiJ9")]
    [InlineData("{\"password\":\"hunter22\"}", "hunter22")]
    [InlineData("Authorization: Bearer abc.def.ghi", "abc.def.ghi")]
    public void Logs_never_keep_keys_tokens_or_passwords(string line, string secret)
    {
        var s = Redactor.Scrub(line);
        Assert.DoesNotContain(secret, s);
    }

    [Fact]
    public void Logs_never_keep_a_fingerprint()
    {
        var template = Convert.ToBase64String(Enumerable.Range(0, 300).Select(i => (byte)i).ToArray());
        var s = Redactor.Scrub("enrol body " + template);
        Assert.DoesNotContain(template[..40], s);
        Assert.Contains("[data hidden]", s);
    }

    [Fact]
    public void The_log_file_is_written_and_read_back_without_secrets()
    {
        using var dir = new TempDir();
        var folder = dir.File("logs");
        using (var provider = new FileLoggerProvider(folder))
        {
            var log = provider.CreateLogger("IlmForge.Connector.Core.Sync.SyncEngine");
            log.LogInformation("Paired with key {Key}", "ifc_ThisMustNotBeLogged_0123");
            log.LogWarning(new InvalidOperationException("boom"), "Sync not done");
            log.LogDebug("not kept at Information level");
        }
        var entries = FileLoggerProvider.ReadRecent(folder, 10);
        Assert.Equal(2, entries.Count);
        Assert.Equal("Warning", entries[0].Level);
        Assert.Contains("boom", entries[0].Error);
        Assert.Equal("SyncEngine", entries[1].Category);
        Assert.DoesNotContain("ThisMustNotBeLogged", entries[1].Message);
    }
}
