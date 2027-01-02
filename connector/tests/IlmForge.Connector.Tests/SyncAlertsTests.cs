using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Sync;

namespace IlmForge.Connector.Tests;

/// <summary>
/// What the screens say about sending: never "sent when the internet is back"
/// when nothing will be sent until someone acts (removed or switched off on the
/// website, a wrong clock); updates offered by the server; fingerprints the
/// server cannot read; and presses while the set-up runs.
/// </summary>
public class SyncAlertsTests
{
    private static SyncStatus Status(ConnectionState state, int? clock = null, ErpErrorKind? kind = null)
        => new(state, "", null, null, 0, 0, null, clock, null, false, kind);

    [Theory]
    [InlineData(45, "45 s")]
    [InlineData(12 * 60 + 30, "12 min")]
    [InlineData(3 * 3600, "3 h")]
    [InlineData(3 * 3600 + 5 * 60, "3 h 5 min")]
    [InlineData(2 * 86400 + 4 * 3600, "2 d 4 h")]
    [InlineData(-(5 * 3600), "5 h")]
    public void Lengths_of_time_read_as_people_say_them(int seconds, string expected)
        => Assert.Equal(expected, SyncAlerts.Duration(TimeSpan.FromSeconds(seconds)));

    [Fact]
    public void A_clock_is_told_only_when_more_than_two_minutes_off_and_which_way()
    {
        Assert.Null(SyncAlerts.ClockOff(null));
        Assert.Null(SyncAlerts.ClockOff(120));
        Assert.Null(SyncAlerts.ClockOff(-90));
        // The offset is the server's time minus this computer's: negative means this computer is ahead.
        Assert.Equal("about 3 h fast", SyncAlerts.ClockOff(-3 * 3600));
        Assert.Equal("about 10 min slow", SyncAlerts.ClockOff(600));
    }

    [Fact]
    public void Removed_or_switched_off_on_the_website_is_never_called_waiting_for_the_internet()
    {
        foreach (var state in new[] { ConnectionState.Revoked, ConnectionState.SwitchedOff })
        {
            var s = Status(state);
            Assert.Contains("NOT sent", SyncAlerts.Banner(s));
            var (message, offline) = SyncAlerts.Recorded(s);
            Assert.Contains("NOT being sent", message);
            Assert.DoesNotContain("internet", message);
            Assert.False(offline);
        }
        Assert.Contains("Pair again", SyncAlerts.Banner(Status(ConnectionState.Revoked)));
        Assert.Contains("Attendance Tracker → Fingerprint Machines → Machines", SyncAlerts.Banner(Status(ConnectionState.SwitchedOff)));
    }

    [Fact]
    public void A_wrong_clock_says_how_far_and_how_to_fix_it()
    {
        var fast = SyncAlerts.Banner(Status(ConnectionState.Online, clock: -3 * 3600))!;
        Assert.Contains("about 3 h fast", fast);
        Assert.Contains("Set time automatically", fast);

        // The certificate could not be checked (a date years out): no offset is known, the fix is the same.
        var cert = Status(ConnectionState.Offline, kind: ErpErrorKind.Clock);
        Assert.Contains("date or time is wrong", SyncAlerts.Banner(cert));
        var (message, offline) = SyncAlerts.Recorded(cert);
        Assert.Contains("date and time", message);
        Assert.False(offline);
    }

    [Fact]
    public void A_network_in_the_way_is_not_called_a_wrong_clock()
    {
        var blocked = Status(ConnectionState.Offline, kind: ErpErrorKind.Blocked);
        var banner = SyncAlerts.Banner(blocked)!;
        Assert.Contains("blocking the secure connection", banner);
        Assert.Contains("Wi-Fi sign-in page", banner);
        Assert.Contains("Scans are kept and sent later", banner);
        Assert.DoesNotContain("date or time", banner);
        var (message, offline) = SyncAlerts.Recorded(blocked);
        Assert.Contains("network", message);
        Assert.True(offline);

        // The server found the clock clearly off before: the clock is what to fix first.
        var both = Status(ConnectionState.Offline, clock: -3 * 3600, kind: ErpErrorKind.Blocked);
        Assert.False(SyncAlerts.NetworkBlocked(both));
        Assert.Contains("date or time is wrong", SyncAlerts.Banner(both));
    }

    [Fact]
    public void A_clock_more_than_two_days_off_is_not_said_to_be_corrected()
    {
        Assert.Contains("corrects the scan times", SyncAlerts.Banner(Status(ConnectionState.Online, clock: -3 * 3600)));
        var ahead = SyncAlerts.Banner(Status(ConnectionState.Online, clock: -3 * 86400))!;
        Assert.Contains("NOT corrected", ahead);
        Assert.Contains("refused", ahead);
        Assert.DoesNotContain("corrects the scan times", ahead);
        var behind = SyncAlerts.Banner(Status(ConnectionState.Online, clock: 3 * 86400))!;
        Assert.Contains("NOT corrected", behind);
        Assert.Contains("wrong day", behind);
        // Two days exactly is still corrected, as on the server.
        Assert.Contains("corrects the scan times", SyncAlerts.Banner(Status(ConnectionState.Online, clock: 2 * 86400)));
    }

    [Fact]
    public void A_pairing_key_that_cannot_be_read_is_never_called_waiting_for_the_internet()
    {
        var s = Status(ConnectionState.KeyUnreadable);
        Assert.Contains("NOT sent", SyncAlerts.Banner(s));
        Assert.Contains("Pair again in Settings", SyncAlerts.Banner(s));
        var (message, offline) = SyncAlerts.Recorded(s);
        Assert.Contains("NOT being sent", message);
        Assert.False(offline);
    }

    [Fact]
    public void Offline_and_online_say_what_really_happens()
    {
        Assert.Null(SyncAlerts.Banner(Status(ConnectionState.Online)));
        Assert.Null(SyncAlerts.Banner(Status(ConnectionState.Offline, kind: ErpErrorKind.Offline)));
        Assert.Equal(("Sending to Daffodils ERP…", false), SyncAlerts.Recorded(Status(ConnectionState.Online)));
        var (message, offline) = SyncAlerts.Recorded(Status(ConnectionState.Offline, kind: ErpErrorKind.Offline));
        Assert.Contains("internet is back", message);
        Assert.True(offline);
    }

    [Theory]
    [InlineData("1.3.0", "1.2.0", true)]
    [InlineData("v1.3.0", "1.2.0", true)]
    [InlineData("1.2.0", "1.2.0", false)]
    [InlineData("1.1.9", "1.2.0", false)]
    [InlineData("soon", "1.2.0", false)]
    [InlineData(null, "1.2.0", false)]
    public void Only_a_newer_version_is_offered(string? offered, string current, bool newer)
        => Assert.Equal(newer, UpdateOffer.IsNewer(offered, current));

    [Theory]
    [InlineData("https://ilmforge-erp.vercel.app/downloads/IlmForgeBiometricConnectorSetup.exe", true)]
    [InlineData("https://github.com/addboost9-hash/ilmforge/releases/download/v1.3.0/Setup.exe", true)]
    [InlineData("https://objects.githubusercontent.com/github-production-release-asset/1/2", true)]
    [InlineData("https://erp.school.pk/downloads/setup.exe", true)]
    [InlineData("http://ilmforge-erp.vercel.app/setup.exe", false)]
    [InlineData("https://github.com/someone-else/fake/releases/download/Setup.exe", false)]
    [InlineData("https://evil.example/setup.exe", false)]
    [InlineData("https://user:pw@ilmforge-erp.vercel.app/setup.exe", false)]
    [InlineData("file:///C:/setup.exe", false)]
    [InlineData(null, false)]
    public void An_update_link_opens_only_if_it_is_one_of_IlmForges(string? url, bool opens)
        => Assert.Equal(opens, UpdateOffer.SafeDownload(url, "https://erp.school.pk") is not null);

    [Fact]
    public async Task Fingerprints_the_server_cannot_read_do_not_download_everything_on_every_refresh()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddTemplate("142", 6, "ali-index");
        await env.StartReaderAsync();
        Assert.True(await env.Sync.SyncNowAsync());

        // The server's fingerprint key changed: a finger enrolled since cannot be read there.
        var sara = env.Erp.AddPerson("student", 43, "Sara");
        var lost = env.Erp.AddTemplate(sara.Pin, 1, "sara-thumb");
        env.Erp.Unreadable.Add(lost.Id);
        env.Erp.TemplateSince.Clear();

        Assert.True(await env.Sync.SyncNowAsync());
        Assert.True(await env.Sync.SyncNowAsync());

        // Two refreshes, two changes-only downloads: never a full one for what cannot be read.
        Assert.Equal(2, env.Erp.TemplateSince.Count);
        Assert.All(env.Erp.TemplateSince, since => Assert.NotNull(since));
        Assert.Equal(1, env.Store.TemplateCount("reader"));
        Assert.Contains("Enrol those fingers again", env.Sync.Status.Message);
    }

    [Fact]
    public async Task A_fingerprint_missing_here_for_another_reason_still_brings_everything_again()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        var ali = env.Erp.AddTemplate("142", 6, "ali-index");
        env.Erp.AddPerson("staff", 5, "Mrs Khan");
        env.Erp.AddTemplate("25", 5, "khan-thumb");
        await env.StartReaderAsync();
        Assert.True(await env.Sync.SyncNowAsync());

        // One readable fingerprint lost on this computer (an old backup restored), one unreadable on the server.
        env.Store.RemoveTemplatesFor("student", 42, 6);
        var sara = env.Erp.AddPerson("student", 43, "Sara");
        env.Erp.Unreadable.Add(env.Erp.AddTemplate(sara.Pin, 1, "sara-thumb").Id);
        env.Erp.TemplateSince.Clear();

        Assert.True(await env.Sync.SyncNowAsync());

        Assert.Equal(2, env.Erp.TemplateSince.Count);
        Assert.Null(env.Erp.TemplateSince[1]);
        Assert.Contains(ali.Id, env.Store.TemplateIds("reader"));
        Assert.Equal(2, env.Store.TemplateCount("reader"));
    }

    [Fact]
    public async Task A_finger_pressed_during_the_set_up_is_answered_not_ignored()
    {
        using var env = new TestEnv();
        await env.StartReaderAsync();
        env.Router.AttendanceEnabled = false;
        var f = await env.PressAsync("anyone");
        Assert.Equal(ScanKind.NotReady, f.Kind);
        Assert.Equal(AttendanceService.PausedMessage, f.Message);
    }

    [Fact]
    public async Task A_scan_on_a_removed_connector_says_it_is_not_being_sent()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddTemplate("142", 6, "ali-index");
        await env.StartReaderAsync();
        Assert.True(await env.Sync.SyncNowAsync());
        await Wait.Until(() => env.Library.Loaded == 1, "fingerprint loaded");
        env.Erp.FailWith = ErpErrorKind.Revoked;
        Assert.False(await env.Sync.SyncNowAsync());

        var f = await env.PressAsync("ali-index", x => x.Kind == ScanKind.Recorded);
        Assert.Contains("NOT being sent", f.Message);
        Assert.False(f.Offline);
    }
}
