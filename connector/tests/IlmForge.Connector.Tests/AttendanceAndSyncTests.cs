using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Devices.Simulated;

namespace IlmForge.Connector.Tests;

/// <summary>
/// Presses on the simulated reader through the whole connector to a fake
/// IlmForge server: matching on this computer, saving, sending, and every
/// answer and failure.
/// </summary>
public class AttendanceAndSyncTests
{
    private static async Task<TestEnv> ReadyAsync(TimeProvider? clock = null)
    {
        var env = new TestEnv(clock: clock);
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddTemplate("142", 6, "ali-index");
        env.Erp.AddPerson("staff", 5, "Mrs Khan");
        env.Erp.AddTemplate("25", 5, "khan-thumb");
        await env.StartReaderAsync();
        Assert.True(await env.Sync.SyncNowAsync());
        await Wait.Until(() => env.Library.Loaded == 2, "fingerprints loaded");
        return env;
    }

    [Fact]
    public async Task Fingerprints_are_downloaded_and_loaded_into_the_reader()
    {
        using var env = await ReadyAsync();
        Assert.Equal(2, env.Store.TemplateCount("reader"));
        Assert.Equal(2, env.Library.Loaded);
        Assert.Equal(ConnectionState.Online, env.Sync.Status.State);
        Assert.Null(env.Erp.TemplateSince[0]);
    }

    [Fact]
    public async Task A_known_finger_is_recorded_then_marked_by_IlmForge()
    {
        using var env = await ReadyAsync();
        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        Assert.Equal("Ali Raza", f.Person!.Name);
        Assert.Equal("R-42", f.Person.Code);
        Assert.Equal("Class 5", f.Person.ClassName);
        var saved = env.Store.GetEvent(f.EventId!)!;
        Assert.Equal("142", saved.Pin);

        await env.Sync.SyncNowAsync();

        var done = env.Store.GetEvent(f.EventId!)!;
        Assert.Equal(EventState.Synced, done.State);
        Assert.Equal("present", done.Status);
        Assert.Single(env.Erp.Received);
        await Wait.Until(() => env.Feedback.Any(x => x.Kind == ScanKind.Marked && x.Title == "Marked present"), "marked feedback");
    }

    [Fact]
    public async Task Staff_are_matched_too()
    {
        using var env = await ReadyAsync();
        var f = await env.PressAsync("khan-thumb", x => x.Kind == ScanKind.Recorded);
        Assert.Equal("staff", f.Person!.Kind);
        Assert.Equal("25", env.Store.GetEvent(f.EventId!)!.Pin);
    }

    [Fact]
    public async Task An_unknown_finger_is_told_and_nothing_is_saved()
    {
        using var env = await ReadyAsync();
        var f = await env.PressAsync("stranger-thumb");
        Assert.Equal(ScanKind.Unknown, f.Kind);
        Assert.Empty(env.Store.Events(new EventQuery()));
    }

    [Fact]
    public async Task A_poor_press_is_told_and_nothing_is_saved()
    {
        using var env = await ReadyAsync();
        var f = await env.PressAsync(SimulatedDevice.PoorPress);
        Assert.Equal(ScanKind.PoorQuality, f.Kind);
        Assert.Empty(env.Store.Events(new EventQuery()));
    }

    [Fact]
    public async Task Pressing_again_at_once_is_already_scanned_not_a_second_scan()
    {
        using var env = await ReadyAsync();
        await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        var again = await env.PressAsync("ali-index");
        Assert.Equal(ScanKind.AlreadyScanned, again.Kind);
        Assert.Single(env.Store.Events(new EventQuery()));
    }

    [Fact]
    public async Task Many_people_in_a_row_are_each_recorded_once()
    {
        using var env = await ReadyAsync();
        for (var i = 0; i < 5; i++) env.Devices.SimulatePress(i % 2 == 0 ? "ali-index" : "khan-thumb");
        await Wait.Until(() => env.Feedback.Count(x => x.Kind is ScanKind.Recorded or ScanKind.AlreadyScanned) >= 5, "five answers");
        var events = env.Store.Events(new EventQuery());
        Assert.Equal(2, events.Count);
        Assert.Equal(new[] { "staff", "student" }, events.Select(e => e.PersonKind).OrderBy(k => k));
    }

    [Fact]
    public async Task Before_pairing_a_press_is_not_recorded()
    {
        using var env = new TestEnv(paired: false);
        await env.StartReaderAsync();
        var f = await env.PressAsync("ali-index");
        Assert.Equal(ScanKind.NotReady, f.Kind);
        Assert.Empty(env.Store.Events(new EventQuery()));
    }

    [Fact]
    public async Task Check_out_only_mode_sends_the_direction()
    {
        using var env = await ReadyAsync();
        env.Settings.Update(s => s.Mode = AttendanceMode.CheckOutOnly);
        var f = await env.PressAsync("khan-thumb", x => x.Kind == ScanKind.Recorded);
        await env.Sync.SyncNowAsync();
        Assert.Equal("out", env.Erp.Received[f.EventId!].Direction);
    }

    [Fact]
    public async Task With_no_internet_scans_wait_and_are_sent_when_it_is_back()
    {
        using var env = await ReadyAsync();
        env.Erp.FailWith = ErpErrorKind.Offline;
        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        Assert.False(await env.Sync.SyncNowAsync());
        Assert.Equal(ConnectionState.Offline, env.Sync.Status.State);
        Assert.Equal(1, env.Sync.Status.Pending);
        Assert.Equal(EventState.Pending, env.Store.GetEvent(f.EventId!)!.State);

        env.Erp.FailWith = null;
        Assert.True(await env.Sync.SyncNowAsync());
        Assert.Equal(EventState.Synced, env.Store.GetEvent(f.EventId!)!.State);
        Assert.Equal(0, env.Sync.Status.Pending);
    }

    [Fact]
    public async Task A_scan_sent_twice_is_marked_once()
    {
        using var env = await ReadyAsync();
        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        // The server marks it, but its answer is lost on the way back.
        env.Erp.LoseEventsAnswer = true;
        Assert.False(await env.Sync.SyncNowAsync());
        var waiting = env.Store.GetEvent(f.EventId!)!;
        Assert.Equal(EventState.Pending, waiting.State);
        Assert.Equal(1, waiting.Attempts);

        Assert.True(await env.Sync.SyncNowAsync());
        var done = env.Store.GetEvent(f.EventId!)!;
        Assert.Equal(EventState.Synced, done.State);
        Assert.Equal("duplicate", done.Result);
        Assert.Single(env.Erp.Received);
    }

    [Fact]
    public async Task Refused_scans_are_kept_as_not_marked_and_unanswered_ones_retried()
    {
        using var env = await ReadyAsync();
        var a = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        var b = await env.PressAsync("khan-thumb", x => x.Kind == ScanKind.Recorded);
        env.Erp.EventRule = e => e.EventId == a.EventId
            ? new EventResult { EventId = e.EventId, Result = "refused", Message = "Too old." }
            : new EventResult { EventId = "someone-else" };
        await env.Sync.SyncNowAsync();
        Assert.Equal(EventState.Rejected, env.Store.GetEvent(a.EventId!)!.State);
        var retry = env.Store.GetEvent(b.EventId!)!;
        Assert.Equal(EventState.Pending, retry.State);
        Assert.NotNull(retry.NextAttemptUtc);
        Assert.Equal(1, env.Sync.Status.Rejected);
        await Wait.Until(() => env.Feedback.Any(x => x.Kind == ScanKind.NotAccepted), "not accepted feedback");
    }

    [Fact]
    public async Task A_removed_connector_keeps_its_scans_and_stops_calling()
    {
        using var env = await ReadyAsync();
        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        env.Erp.FailWith = ErpErrorKind.Revoked;
        Assert.False(await env.Sync.SyncNowAsync());
        Assert.Equal(ConnectionState.Revoked, env.Sync.Status.State);
        Assert.Equal(EventState.Pending, env.Store.GetEvent(f.EventId!)!.State);

        var calls = env.Erp.HelloCalls;
        env.Sync.Trigger();
        env.Sync.Start();
        await Task.Delay(300);
        Assert.Equal(calls, env.Erp.HelloCalls);
        Assert.Equal(ConnectionState.Revoked, env.Sync.Status.State);
    }

    [Fact]
    public async Task A_connector_switched_off_in_IlmForge_says_so()
    {
        using var env = await ReadyAsync();
        env.Erp.FailWith = ErpErrorKind.Forbidden;
        Assert.False(await env.Sync.SyncNowAsync());
        Assert.Equal(ConnectionState.SwitchedOff, env.Sync.Status.State);
    }

    [Fact]
    public async Task Only_changed_fingerprints_are_downloaded_and_removed_ones_forgotten()
    {
        using var env = await ReadyAsync();
        var sara = env.Erp.AddPerson("student", 43, "Sara");
        env.Erp.AddTemplate(sara.Pin, 1, "sara-thumb");
        env.Erp.Templates.Remove(env.Erp.Templates.Values.Single(t => t.Pin == "25").Id);

        await env.Sync.SyncNowAsync();

        Assert.NotNull(env.Erp.TemplateSince.Last());
        Assert.Equal(2, env.Store.TemplateCount("reader"));
        await Wait.Until(() => env.Library.Loaded == 2, "library updated");
        Assert.Equal(ScanKind.Recorded, (await env.PressAsync("sara-thumb")).Kind);
        Assert.Equal(ScanKind.Unknown, (await env.PressAsync("khan-thumb")).Kind);
    }

    [Fact]
    public async Task A_reader_unplugged_and_plugged_back_has_its_fingerprints_again()
    {
        using var env = await ReadyAsync();
        env.Devices.SimulatePlugged(false);
        await Wait.Until(() => !env.Devices.Status.IsConnected, "unplugged");
        env.Devices.SimulatePlugged(true);
        await Wait.Until(() => env.Devices.Status.IsConnected && env.Library.Loaded == 2, "plugged back and loaded");
        Assert.Equal(ScanKind.Recorded, (await env.PressAsync("ali-index")).Kind);
    }

    [Fact]
    public async Task A_scan_keeps_the_clock_offset_of_the_last_check_in_and_sends_it_even_after_the_clock_is_fixed()
    {
        using var env = await ReadyAsync();
        // The check-in found this computer 5 hours fast.
        env.Erp.HelloClockOffset = -5 * 3600;
        Assert.True(await env.Sync.SyncNowAsync());

        // The internet goes; scans are kept, each with the offset known when it was taken.
        env.Erp.FailWith = ErpErrorKind.Offline;
        Assert.False(await env.Sync.SyncNowAsync());
        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        Assert.Equal(-5 * 3600, env.Store.GetEvent(f.EventId!)!.ClockOffsetSec);

        // The clock is set right and the internet comes back: the check-in now says 0, but the
        // scan still carries the offset of its own time, so the server corrects it rightly.
        env.Erp.HelloClockOffset = 0;
        env.Erp.FailWith = null;
        Assert.True(await env.Sync.SyncNowAsync());
        Assert.Equal(-5 * 3600, env.Erp.Received[f.EventId!].ClockOffsetSec);
        Assert.Equal(EventState.Synced, env.Store.GetEvent(f.EventId!)!.State);
    }

    [Fact]
    public async Task Once_the_clock_is_changed_a_scan_keeps_no_offset_and_the_server_uses_the_next_check_in()
    {
        var clock = new SettableClock { Shift = TimeSpan.FromHours(5) };
        using var env = await ReadyAsync(clock);
        env.Erp.HelloClockOffset = -5 * 3600;
        Assert.True(await env.Sync.SyncNowAsync());
        Assert.Equal(-5 * 3600, env.Sync.OffsetForScan());

        // A few seconds of drift change nothing.
        clock.Shift += TimeSpan.FromSeconds(20);
        Assert.Equal(-5 * 3600, env.Sync.OffsetForScan());

        // Someone sets the clock right while the internet is down: the old offset is not true any more.
        env.Erp.FailWith = ErpErrorKind.Offline;
        clock.Shift = TimeSpan.Zero;
        Assert.Null(env.Sync.OffsetForScan());
        var f = await env.PressAsync("khan-thumb", x => x.Kind == ScanKind.Recorded);
        Assert.Null(env.Store.GetEvent(f.EventId!)!.ClockOffsetSec);

        env.Erp.FailWith = null;
        Assert.True(await env.Sync.SyncNowAsync());
        Assert.Null(env.Erp.Received[f.EventId!].ClockOffsetSec);
    }

    [Fact]
    public async Task A_pairing_key_that_cannot_be_read_says_so_and_scans_are_kept_not_sent()
    {
        using var env = await ReadyAsync();
        // As after a Windows password reset: the key is there but cannot be opened.
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        using (var c = new Microsoft.Data.Sqlite.SqliteConnection($"Data Source={env.Store.DatabasePath};Pooling=False"))
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE meta SET value = 'AAAAAAAA' WHERE key = 'secret:deviceKey'";
            cmd.ExecuteNonQuery();
        }

        Assert.False(await env.Sync.SyncNowAsync());
        Assert.Equal(ConnectionState.KeyUnreadable, env.Sync.Status.State);
        Assert.Equal(SyncEngine.KeyUnreadableText, env.Sync.Status.Message);
        Assert.DoesNotContain("Not paired", env.Sync.Status.Message);
        Assert.Contains("Pair again in Settings", SyncAlerts.Banner(env.Sync.Status));

        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        Assert.Contains("NOT being sent", f.Message);
        Assert.Equal(EventState.Pending, env.Store.GetEvent(f.EventId!)!.State);
    }

    [Fact]
    public async Task Not_paired_at_all_is_still_not_paired()
    {
        using var env = new TestEnv(paired: false);
        Assert.False(await env.Sync.SyncNowAsync());
        Assert.Equal(ConnectionState.NotPaired, env.Sync.Status.State);
    }

    [Fact]
    public async Task Fingerprints_are_matched_with_no_internet_from_the_start()
    {
        TestEnv first = await ReadyAsync();
        var path = first.Store.DatabasePath;
        first.Dispose();
        // The same computer later, offline: it still knows the fingerprints.
        using var env = new TestEnv();
        Assert.NotEqual(path, env.Store.DatabasePath);
        env.Erp.FailWith = ErpErrorKind.Offline;
        env.Store.ApplyTemplates("reader",
            new[] { new LocalTemplate(9, "142", 6, SimulatedDevice.Make("ali-index", "enrolled"), DateTimeOffset.UtcNow, "reader") },
            new[] { 9 }, new[] { new LocalPerson("142", "student", 42, "Ali Raza", "R-42", "Class 5", "A") });
        await env.StartReaderAsync();
        await Wait.Until(() => env.Library.Loaded == 1, "loaded from this computer");
        var f = await env.PressAsync("ali-index");
        Assert.Equal(ScanKind.Recorded, f.Kind);
        Assert.True(f.Offline);
        // No check-in in this run: no offset is known, and none is kept (the server uses its next one).
        Assert.Null(env.Store.GetEvent(f.EventId!)!.ClockOffsetSec);
    }
}
