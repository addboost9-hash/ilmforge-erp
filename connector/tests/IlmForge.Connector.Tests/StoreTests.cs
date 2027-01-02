using System.Text;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Data;
using Microsoft.Data.Sqlite;

namespace IlmForge.Connector.Tests;

public class StoreTests
{
    private static AttendanceEvent Scan(string pin = "142", int person = 42, DateTimeOffset? at = null, string kind = "student") => new()
    {
        SchoolId = 7,
        DeviceId = 3,
        PersonKind = kind,
        PersonId = person,
        Pin = pin,
        PersonName = "Ali Raza",
        PersonCode = "R-42",
        ClassName = "Class 5",
        SectionName = "A",
        OccurredAtUtc = at ?? DateTimeOffset.UtcNow,
        CreatedAtUtc = DateTimeOffset.UtcNow,
    };

    [Fact]
    public void A_scan_is_kept_after_the_program_closes()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var e = Scan();
        new SqliteConnectorStore(path, new DpapiProtector()).AddEvent(e);
        SqliteConnection.ClearAllPools();

        var again = new SqliteConnectorStore(path, new DpapiProtector());
        var got = again.GetEvent(e.EventId);
        Assert.NotNull(got);
        Assert.Equal(EventState.Pending, got!.State);
        Assert.Equal("Ali Raza", got.PersonName);
        Assert.Equal(e.OccurredAtUtc.ToUnixTimeMilliseconds(), got.OccurredAtUtc.ToUnixTimeMilliseconds());
    }

    [Fact]
    public void The_same_scan_cannot_be_written_twice()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var e = Scan();
        store.AddEvent(e);
        Assert.Throws<SqliteException>(() => store.AddEvent(e));
        Assert.Single(store.Events(new EventQuery()));
    }

    [Fact]
    public void Scans_due_are_oldest_first_and_wait_after_a_failure()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var now = DateTimeOffset.UtcNow;
        var late = Scan(at: now.AddMinutes(-1));
        var early = Scan(at: now.AddMinutes(-5));
        store.AddEvent(late);
        store.AddEvent(early);

        Assert.Equal(new[] { early.EventId, late.EventId }, store.PendingDue(now, 10).Select(x => x.EventId));

        store.MarkRetry(early.EventId, "offline", now.AddMinutes(1));
        Assert.Equal(new[] { late.EventId }, store.PendingDue(now, 10).Select(x => x.EventId));
        Assert.Equal(2, store.PendingDue(now.AddMinutes(2), 10).Count);
        var failed = store.GetEvent(early.EventId)!;
        Assert.Equal(1, failed.Attempts);
        Assert.Equal("offline", failed.LastError);

        store.MarkResult(late.EventId, EventState.Synced, "marked", "in", "present", "Marked present.", now);
        var done = store.GetEvent(late.EventId)!;
        Assert.Equal(EventState.Synced, done.State);
        Assert.Equal("present", done.Status);
        Assert.DoesNotContain(store.PendingDue(now.AddDays(1), 10), x => x.EventId == late.EventId);
    }

    [Fact]
    public void Clearing_old_scans_never_deletes_one_IlmForge_does_not_have()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var old = DateTimeOffset.UtcNow.AddDays(-400);
        var pending = Scan(at: old);
        var synced = Scan(at: old);
        var rejected = Scan(at: old);
        var recent = Scan();
        foreach (var e in new[] { pending, synced, rejected, recent }) store.AddEvent(e);
        store.MarkResult(synced.EventId, EventState.Synced, "marked", "in", "present", null, DateTimeOffset.UtcNow);
        store.MarkResult(rejected.EventId, EventState.Rejected, "refused", null, null, null, DateTimeOffset.UtcNow);
        store.MarkResult(recent.EventId, EventState.Synced, "marked", "in", "present", null, DateTimeOffset.UtcNow);

        var removed = store.PurgeFinished(DateTimeOffset.UtcNow.AddDays(-90));

        Assert.Equal(2, removed);
        Assert.NotNull(store.GetEvent(pending.EventId));
        Assert.NotNull(store.GetEvent(recent.EventId));
        Assert.Null(store.GetEvent(synced.EventId));
    }

    [Fact]
    public void Counts_show_today_and_what_waits()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        store.AddEvent(Scan(person: 1));
        store.AddEvent(Scan(person: 1));
        store.AddEvent(Scan(person: 2));
        store.AddEvent(Scan(pin: "25", person: 5, kind: "staff"));
        var c = store.Counts(DateTimeOffset.UtcNow.AddHours(-1), DateTimeOffset.UtcNow.AddHours(1));
        Assert.Equal(4, c.Pending);
        Assert.Equal(2, c.StudentsToday);
        Assert.Equal(1, c.StaffToday);
        Assert.Equal(4, c.ScansToday);
    }

    [Fact]
    public void Fingerprints_and_the_key_are_encrypted_on_disk()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var store = new SqliteConnectorStore(path, new DpapiProtector());
        var plain = Encoding.ASCII.GetBytes("FINGERPRINT-TEMPLATE-PLAINTEXT-0123456789-FINGERPRINT-TEMPLATE");
        store.UpsertTemplate(new LocalTemplate(11, "142", 6, plain, DateTimeOffset.UtcNow, "reader"), new LocalPerson("142", "student", 42, "Ali Raza", "R-42", "Class 5", "A"));
        store.SetSecret(Secrets.DeviceKey, "ifc_SECRET_KEY_VALUE_123456");

        var back = store.TemplatesWithPeople("reader").Single();
        Assert.Equal(plain, back.Template.Data);
        Assert.Equal("ifc_SECRET_KEY_VALUE_123456", store.GetSecret(Secrets.DeviceKey));

        SqliteConnection.ClearAllPools();
        var raw = File.ReadAllBytes(path);
        var wal = File.Exists(path + "-wal") ? File.ReadAllBytes(path + "-wal") : Array.Empty<byte>();
        foreach (var bytes in new[] { raw, wal })
        {
            var text = Encoding.ASCII.GetString(bytes);
            Assert.DoesNotContain("FINGERPRINT-TEMPLATE-PLAINTEXT", text);
            Assert.DoesNotContain("ifc_SECRET_KEY_VALUE", text);
        }
    }

    [Fact]
    public void Downloaded_fingerprints_replace_the_old_ones_in_one_go()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var ali = new LocalPerson("142", "student", 42, "Ali", "R-42", "5", "A");
        var sara = new LocalPerson("143", "student", 43, "Sara", "R-43", "5", "A");
        store.ApplyTemplates("reader", new[]
        {
            new LocalTemplate(1, "142", 6, new byte[] { 1, 2, 3 }, DateTimeOffset.UtcNow, "reader"),
            new LocalTemplate(2, "143", 6, new byte[] { 4, 5, 6 }, DateTimeOffset.UtcNow, "reader"),
            new LocalTemplate(3, "143", 1, new byte[] { 7, 8, 9 }, DateTimeOffset.UtcNow, "reader"),
        }, new[] { 1, 2, 3 }, new[] { ali, sara });
        Assert.Equal(3, store.TemplateCount("reader"));
        Assert.Equal(2, store.PeopleWithTemplates("reader"));

        store.ApplyTemplates("reader", Array.Empty<LocalTemplate>(), new[] { 2, 3 }, new[] { sara });
        Assert.Equal(new[] { 2, 3 }, store.TemplateIds("reader").OrderBy(x => x));
        Assert.Equal("Sara", store.PersonForTemplate(2)!.Name);

        var gone = store.RemoveTemplatesFor("student", 43, 1);
        Assert.Equal(new[] { 3 }, gone);
        Assert.Equal(new[] { 2 }, store.TemplateIds("reader"));
    }

    [Fact]
    public void A_damaged_database_is_reported_not_used()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        File.WriteAllBytes(path, Encoding.ASCII.GetBytes(new string('x', 8192)));
        Assert.Throws<StoreCorruptException>(() => new SqliteConnectorStore(path, new DpapiProtector()));
    }

    [Fact]
    public void Data_from_a_newer_version_is_left_alone_not_treated_as_damage()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var store = new SqliteConnectorStore(path, new DpapiProtector());
        store.SetSecret("kept", "yes");
        // A newer connector moved the data on to a schema this version does not know.
        using (var c = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE meta SET value = '99' WHERE key = 'schemaVersion'";
            cmd.ExecuteNonQuery();
        }
        SqliteConnection.ClearAllPools();

        var e = Assert.Throws<StoreTooNewException>(() => new SqliteConnectorStore(path, new DpapiProtector()));
        Assert.Equal(99, e.SchemaVersion);
        Assert.Contains("newer version", e.Message);
        Assert.IsNotType<StoreCorruptException>(e);

        // Nothing was changed: the newer version still finds its data, where it was.
        SqliteConnection.ClearAllPools();
        using (var c = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "SELECT value FROM meta WHERE key = 'schemaVersion'";
            Assert.Equal("99", cmd.ExecuteScalar());
        }
        Assert.True(File.Exists(path));
        Assert.Empty(Directory.GetFiles(dir.Path, "*corrupt*"));
    }

    [Fact]
    public void A_scan_keeps_the_clock_offset_known_when_it_was_taken()
    {
        using var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var fast = Scan();
        fast.ClockOffsetSec = -5 * 3600;
        var unknown = Scan(person: 43);
        store.AddEvent(fast);
        store.AddEvent(unknown);

        Assert.Equal(-5 * 3600, store.GetEvent(fast.EventId)!.ClockOffsetSec);
        Assert.Null(store.GetEvent(unknown.EventId)!.ClockOffsetSec);
        Assert.Equal(-5 * 3600, store.PendingDue(DateTimeOffset.UtcNow.AddMinutes(1), 10).Single(x => x.EventId == fast.EventId).ClockOffsetSec);
    }

    [Fact]
    public void A_database_from_before_1_4_0_gets_the_clock_offset_in_place_and_an_older_connector_can_still_use_it()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var kept = Scan();
        new SqliteConnectorStore(path, new DpapiProtector()).AddEvent(kept);
        // The file as connector 1.3.0 left it: no clock offset column.
        using (var c = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "ALTER TABLE events DROP COLUMN clock_offset_sec";
            cmd.ExecuteNonQuery();
        }
        SqliteConnection.ClearAllPools();

        var store = new SqliteConnectorStore(path, new DpapiProtector());
        Assert.Null(store.GetEvent(kept.EventId)!.ClockOffsetSec);
        Assert.Equal(EventState.Pending, store.GetEvent(kept.EventId)!.State);
        var later = Scan(person: 43);
        later.ClockOffsetSec = 600;
        store.AddEvent(later);
        Assert.Equal(600, store.GetEvent(later.EventId)!.ClockOffsetSec);

        // A connector before 1.4.0 (installed again) still opens and writes it: the same schema
        // version, and it names its own columns.
        SqliteConnection.ClearAllPools();
        using (var c = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "SELECT value FROM meta WHERE key = 'schemaVersion'";
            Assert.Equal("1", cmd.ExecuteScalar());
            cmd.CommandText = "INSERT INTO events (event_id, school_id, device_id, person_kind, person_id, pin, person_name, occurred_at, created_at) VALUES ('old-1', 7, 3, 'student', 44, '144', 'Old', '2027-01-01T08:00:00.000Z', '2027-01-01T08:00:00.000Z')";
            cmd.ExecuteNonQuery();
        }
        Assert.Null(store.GetEvent("old-1")!.ClockOffsetSec);
        Assert.True(SqliteConnectorStore.CheckBackup(path).Ok);
    }

    [Fact]
    public void A_key_that_cannot_be_opened_is_told_apart_from_no_key()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var store = new SqliteConnectorStore(path, new DpapiProtector());
        Assert.False(store.SecretUnreadable(Secrets.DeviceKey));
        store.SetSecret(Secrets.DeviceKey, "ifc_SECRET_KEY_VALUE_123456");
        Assert.False(store.SecretUnreadable(Secrets.DeviceKey));

        // As after a Windows password reset, or a copy from another computer.
        SqliteConnection.ClearAllPools();
        using (var c = new SqliteConnection($"Data Source={path};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE meta SET value = 'AAAAAAAA' WHERE key = 'secret:deviceKey'";
            cmd.ExecuteNonQuery();
        }
        Assert.Null(store.GetSecret(Secrets.DeviceKey));
        Assert.True(store.SecretUnreadable(Secrets.DeviceKey));
    }

    [Fact]
    public void Settings_are_saved()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var store = new SqliteConnectorStore(path, new DpapiProtector());
        var s = new Core.Config.SettingsProvider(store);
        s.Update(x => { x.DebounceSeconds = 90; x.Mode = Core.Config.AttendanceMode.CheckOutOnly; });
        SqliteConnection.ClearAllPools();
        var again = new Core.Config.SettingsProvider(new SqliteConnectorStore(path, new DpapiProtector()));
        Assert.Equal(90, again.Current.DebounceSeconds);
        Assert.Equal(Core.Config.AttendanceMode.CheckOutOnly, again.Current.Mode);
    }
}
