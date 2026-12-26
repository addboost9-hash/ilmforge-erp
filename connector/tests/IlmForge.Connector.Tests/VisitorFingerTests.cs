using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Visitors;
using IlmForge.Connector.Devices.Simulated;

namespace IlmForge.Connector.Tests;

/// <summary>Visitors' fingerprints for IlmForge's Visitor Desk, with the simulated reader and the fake server.</summary>
public class VisitorFingerTests
{
    private static async Task<TestEnv> ReadyAsync(bool withReader = true)
    {
        var env = new TestEnv();
        env.Settings.Update(s => s.Setup.Completed = true);
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddPerson("staff", 5, "Mrs Khan");
        env.Erp.AddTemplate("142", 6, "ali-index");
        env.Erp.AddTemplate("25", 1, "khan-index");
        env.Erp.AddVisitor(9, "Bilal Ahmed", "bilal-thumb");
        if (withReader) await env.StartReaderAsync();
        await env.Sync.SyncNowAsync();
        return env;
    }

    private static JobDto Job(string id = "tok_abcdefghijklmnop") => new() { Id = id, Kind = "visitor-finger", Of = 3 };

    /// <summary>Press the given fingers one after another as the request asks for them.</summary>
    private static List<VisitorCapture> Pressing(TestEnv env, params string[] fingers)
    {
        var queue = new Queue<string>(fingers);
        var seen = new List<VisitorCapture>();
        env.Visitors.Changed += (_, c) =>
        {
            lock (seen) seen.Add(c);
            if (c.Active && !c.Message.StartsWith("Sending", StringComparison.Ordinal))
                lock (queue) if (queue.Count > 0) env.Devices.SimulatePress(queue.Dequeue());
        };
        return seen;
    }

    private static List<JobUpdate> Updates(TestEnv env) => env.Erp.JobUpdates.Select(u => u.Update).ToList();

    [Fact]
    public async Task A_visitor_who_came_before_is_found_with_one_press()
    {
        using var env = await ReadyAsync();
        var seen = Pressing(env, "bilal-thumb");

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Found, r);
        var last = Updates(env).Last();
        Assert.Equal("found", last.State);
        Assert.Equal(9, last.VisitorId);
        Assert.Null(last.Template); // the fingerprint itself never goes back for a match
        Assert.Contains(seen, c => !c.Active && c.Ok == true && c.VisitorName == "Bilal Ahmed");
        Assert.False(env.Router.IsExclusive);
        Assert.Empty(env.Store.Events(new EventQuery())); // never attendance
    }

    [Fact]
    public async Task A_new_visitor_presses_three_times_and_the_joined_fingerprint_goes_to_IlmForge()
    {
        using var env = await ReadyAsync();
        Pressing(env, "guest-index", "guest-index", "guest-index");

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.New, r);
        var all = Updates(env);
        Assert.Equal("progress", all[0].State);
        Assert.Equal(0, all[0].Step);
        Assert.Contains(all, u => u.State == "progress" && u.Step == 2 && u.Of == 3);
        var last = all.Last();
        Assert.Equal("new", last.State);
        Assert.Equal("reader", last.Format);
        Assert.Equal("guest-index", SimulatedDevice.FingerOf(Convert.FromBase64String(last.Template!)));
        Assert.False(env.Router.IsExclusive);
        Assert.Empty(env.Store.Events(new EventQuery()));
    }

    [Fact]
    public async Task A_different_finger_in_the_middle_is_asked_again()
    {
        using var env = await ReadyAsync();
        var seen = Pressing(env, "guest-index", "guest-thumb", "guest-index", "guest-index");

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.New, r);
        Assert.Contains(seen, c => c.Message.Contains("did not match the first press"));
    }

    [Fact]
    public async Task A_poor_press_is_asked_again()
    {
        using var env = await ReadyAsync();
        Pressing(env, SimulatedDevice.PoorPress, "bilal-thumb");
        Assert.Equal(VisitorJobOutcome.Found, await env.Visitors.RunAsync("key", Job(), CancellationToken.None));
    }

    [Fact]
    public async Task A_students_or_staff_members_finger_is_not_kept_as_a_visitors()
    {
        using var env = await ReadyAsync();
        Pressing(env, "khan-index");

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Failed, r);
        var last = Updates(env).Last();
        Assert.Equal("failed", last.State);
        Assert.Contains("Mrs Khan, staff", last.Message);
        Assert.Empty(env.Store.Events(new EventQuery())); // and no attendance either
    }

    [Fact]
    public async Task The_desk_cancelling_stops_it_and_frees_the_reader()
    {
        using var env = await ReadyAsync();
        env.Erp.JobStatus = u => u.State == "progress" ? "cancelled" : "done";

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Stopped, r);
        Assert.False(env.Router.IsExclusive);
        // A press now is attendance again.
        var f = await env.PressAsync("ali-index");
        Assert.Equal(ScanKind.Recorded, f.Kind);
    }

    [Fact]
    public async Task While_waiting_for_a_press_it_asks_whether_the_desk_still_wants_it()
    {
        using var env = await ReadyAsync();
        var asked = 0;
        env.Erp.JobStatus = u => u.State != "progress" ? "done" : Interlocked.Increment(ref asked) >= 3 ? "cancelled" : "taken";

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Stopped, r);
        Assert.True(asked >= 3);
    }

    [Fact]
    public async Task Nobody_pressing_ends_it_with_a_message()
    {
        using var env = await ReadyAsync();
        env.Visitors.PressTimeout = TimeSpan.FromMilliseconds(500);

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Failed, r);
        Assert.Contains("Nobody pressed", Updates(env).Last().Message);
        Assert.False(env.Router.IsExclusive);
    }

    [Fact]
    public async Task No_reader_says_so_at_once()
    {
        using var env = await ReadyAsync(withReader: false);

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Failed, r);
        Assert.Contains("not connected", Updates(env).Single().Message);
    }

    [Fact]
    public async Task A_reader_busy_with_an_enrolment_says_so()
    {
        using var env = await ReadyAsync();
        using var hold = env.Router.BeginExclusive(System.Threading.Channels.Channel.CreateUnbounded<Core.Devices.FingerPress>().Writer, "Ali Raza's enrolment");

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Failed, r);
        Assert.Contains("busy with Ali Raza's enrolment", Updates(env).Single().Message);
    }

    [Fact]
    public async Task IlmForge_refusing_the_fingerprint_is_shown()
    {
        using var env = await ReadyAsync();
        env.Erp.JobStatus = u => u.State == "new" ? "failed" : "taken";
        var seen = Pressing(env, "guest-index", "guest-index", "guest-index");

        var r = await env.Visitors.RunAsync("key", Job(), CancellationToken.None);

        Assert.Equal(VisitorJobOutcome.Failed, r);
        Assert.Contains(seen, c => !c.Active && c.Ok == false);
    }

    [Fact]
    public async Task A_visitor_pressing_for_attendance_is_told_visitors_do_not_mark_it()
    {
        using var env = await ReadyAsync();

        var f = await env.PressAsync("bilal-thumb");

        Assert.Equal(ScanKind.Visitor, f.Kind);
        Assert.Equal("Bilal Ahmed", f.Person!.Name);
        Assert.Empty(env.Store.Events(new EventQuery()));
    }

    [Fact]
    public async Task Enrolling_a_finger_kept_as_a_visitors_is_refused_with_what_to_do()
    {
        using var env = await ReadyAsync();
        await env.Session.SignInAsync("head@school.pk", "right", null);
        env.Erp.AddPerson("student", 43, "Sara Ahmed");
        var queue = new Queue<string>(new[] { "bilal-thumb" });
        var steps = new SyncProgress(p => { if (p.Step == EnrollmentStep.WaitingForFinger) lock (queue) if (queue.Count > 0) env.Devices.SimulatePress(queue.Dequeue()); });

        var r = await env.Enrollment.EnrollAsync(new EnrollmentRequest("student", 43, "Sara Ahmed", 6, false, "Ahmed", "father", true), steps, CancellationToken.None);

        Assert.Equal(EnrollmentResult.DuplicateFinger, r.Result);
        Assert.Contains("Visitor Desk", r.Message);
        Assert.Empty(env.Erp.Enrolled);
    }

    [Fact]
    public async Task The_loop_takes_work_from_IlmForge_and_answers_it()
    {
        using var env = await ReadyAsync();
        Pressing(env, "bilal-thumb");
        env.Erp.Jobs.Enqueue(Job("tok_from_the_loop_1234"));

        env.Visitors.Start();

        await Wait.Until(() => env.Erp.JobUpdates.Any(u => u.Id == "tok_from_the_loop_1234" && u.Update.State == "found"), "the loop answers the request");
    }

    [Fact]
    public async Task An_older_IlmForge_without_visitor_work_is_not_asked_again_and_again()
    {
        using var env = await ReadyAsync();
        env.Erp.FailJobsWith = ErpErrorKind.NotFound;

        env.Visitors.Start();
        await Wait.Until(() => env.Erp.JobPolls >= 1, "the first ask");
        await Task.Delay(300);

        Assert.Equal(1, env.Erp.JobPolls);
    }

    [Fact]
    public async Task Not_paired_or_not_set_up_asks_nothing()
    {
        using var env = new TestEnv(paired: false);
        env.Visitors.Start();
        await Task.Delay(300);
        Assert.Equal(0, env.Erp.JobPolls);
    }

    [Fact]
    public async Task The_server_is_asked_for_visitors_fingerprints_too()
    {
        using var env = await ReadyAsync();
        Assert.Equal(3, env.Store.TemplateCount("reader"));
        Assert.Equal(VisitorFingerService.VisitorKind, env.Store.PersonForTemplate(1_000_000_009)!.Kind);
    }

    /// <summary>Progress reported on the calling thread (Progress&lt;T&gt; posts it later).</summary>
    private sealed class SyncProgress : IProgress<EnrollmentProgress>
    {
        private readonly Action<EnrollmentProgress> _on;
        public SyncProgress(Action<EnrollmentProgress> on) => _on = on;
        public void Report(EnrollmentProgress value) => _on(value);
    }
}
