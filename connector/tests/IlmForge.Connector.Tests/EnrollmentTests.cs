using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Devices.Simulated;

namespace IlmForge.Connector.Tests;

/// <summary>Enrolling fingers with the simulated reader against the fake IlmForge server.</summary>
public class EnrollmentTests
{
    private static async Task<TestEnv> ReadyAsync()
    {
        var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddPerson("student", 43, "Sara Ahmed");
        env.Erp.AddPerson("staff", 5, "Mrs Khan");
        await env.StartReaderAsync();
        await env.Sync.SyncNowAsync();
        await env.Session.SignInAsync("head@school.pk", "right", null);
        return env;
    }

    private static EnrollmentRequest Student(int id = 42, string name = "Ali Raza", int finger = 6, bool replace = false)
        => new("student", id, name, finger, replace, "Raza Khan", "father", true);

    private sealed class Steps : IProgress<EnrollmentProgress>
    {
        public readonly List<EnrollmentProgress> All = new();
        public Action<EnrollmentProgress>? On;

        public void Report(EnrollmentProgress value)
        {
            lock (All) All.Add(value);
            On?.Invoke(value);
        }
    }

    /// <summary>Press the given fingers one after another as the enrolment asks for them.</summary>
    private static Steps Pressing(TestEnv env, params string[] fingers)
    {
        var queue = new Queue<string>(fingers);
        var steps = new Steps();
        steps.On = p =>
        {
            if (p.Step is EnrollmentStep.WaitingForFinger or EnrollmentStep.PressAgain or EnrollmentStep.DifferentFinger or EnrollmentStep.PoorQuality)
                lock (queue) if (queue.Count > 0) env.Devices.SimulatePress(queue.Dequeue());
        };
        return steps;
    }

    [Fact]
    public async Task Three_presses_of_one_finger_are_enrolled_and_work_at_once()
    {
        using var env = await ReadyAsync();
        var steps = Pressing(env, "ali-index", "ali-index", "ali-index");

        var r = await env.Enrollment.EnrollAsync(Student(), steps, CancellationToken.None);

        Assert.Equal(EnrollmentResult.Saved, r.Result);
        var sent = env.Erp.Enrolled.Single();
        Assert.Equal("reader", sent.Format);
        Assert.Equal(6, sent.Finger);
        Assert.Equal("father", sent.Consent.Relation);
        Assert.Equal("Raza Khan", sent.Consent.By);
        Assert.True(sent.Consent.Confirmed);
        Assert.Equal("ali-index", SimulatedDevice.FingerOf(Convert.FromBase64String(sent.Template)));
        Assert.Equal(1, env.Store.TemplateCount("reader"));
        Assert.Contains(steps.All, s => s.Step == EnrollmentStep.Done);
        Assert.Empty(env.Store.Events(new EventQuery()));

        var f = await env.PressAsync("ali-index");
        Assert.Equal(ScanKind.Recorded, f.Kind);
        Assert.Equal("Ali Raza", f.Person!.Name);
    }

    [Fact]
    public async Task A_different_finger_in_the_middle_is_asked_again()
    {
        using var env = await ReadyAsync();
        var steps = Pressing(env, "ali-index", "ali-thumb", "ali-index", "ali-index");
        var r = await env.Enrollment.EnrollAsync(Student(), steps, CancellationToken.None);
        Assert.Equal(EnrollmentResult.Saved, r.Result);
        Assert.Contains(steps.All, s => s.Step == EnrollmentStep.DifferentFinger);
    }

    [Fact]
    public async Task A_poor_press_is_asked_again()
    {
        using var env = await ReadyAsync();
        var steps = Pressing(env, "ali-index", SimulatedDevice.PoorPress, "ali-index", "ali-index");
        var r = await env.Enrollment.EnrollAsync(Student(), steps, CancellationToken.None);
        Assert.Equal(EnrollmentResult.Saved, r.Result);
        Assert.Contains(steps.All, s => s.Step == EnrollmentStep.PoorQuality);
    }

    [Fact]
    public async Task One_finger_cannot_belong_to_two_people()
    {
        using var env = await ReadyAsync();
        Assert.Equal(EnrollmentResult.Saved, (await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None)).Result);

        var r = await env.Enrollment.EnrollAsync(Student(43, "Sara Ahmed"), Pressing(env, "ali-index"), CancellationToken.None);

        Assert.Equal(EnrollmentResult.DuplicateFinger, r.Result);
        Assert.Equal("Ali Raza", r.Owner!.Name);
        Assert.Single(env.Erp.Enrolled);
    }

    [Fact]
    public async Task The_same_finger_again_needs_re_enrol()
    {
        using var env = await ReadyAsync();
        await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);

        var refused = await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index"), CancellationToken.None);
        Assert.Equal(EnrollmentResult.DuplicateFinger, refused.Result);

        var replaced = await env.Enrollment.EnrollAsync(Student(replace: true), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);
        Assert.Equal(EnrollmentResult.Saved, replaced.Result);
        Assert.True(replaced.Saved!.Replaced);
        Assert.Equal(1, env.Store.TemplateCount("reader"));
    }

    [Fact]
    public async Task A_student_needs_a_parents_agreement()
    {
        using var env = await ReadyAsync();
        var r = await env.Enrollment.EnrollAsync(new EnrollmentRequest("student", 42, "Ali Raza", 6, false, "", "father", true), null, CancellationToken.None);
        Assert.Equal(EnrollmentResult.ConsentMissing, r.Result);
        r = await env.Enrollment.EnrollAsync(new EnrollmentRequest("student", 42, "Ali Raza", 6, false, "Raza Khan", "father", false), null, CancellationToken.None);
        Assert.Equal(EnrollmentResult.ConsentMissing, r.Result);
        Assert.Empty(env.Erp.Enrolled);
    }

    [Fact]
    public async Task Staff_agree_for_themselves()
    {
        using var env = await ReadyAsync();
        var r = await env.Enrollment.EnrollAsync(new EnrollmentRequest("staff", 5, "Mrs Khan", 5, false, null, null, true), Pressing(env, "khan-thumb", "khan-thumb", "khan-thumb"), CancellationToken.None);
        Assert.Equal(EnrollmentResult.Saved, r.Result);
        Assert.Equal("self", env.Erp.Enrolled.Single().Consent.Relation);
    }

    [Fact]
    public async Task Without_signing_in_nothing_is_enrolled()
    {
        using var env = await ReadyAsync();
        env.Session.SignOut();
        var r = await env.Enrollment.EnrollAsync(Student(), null, CancellationToken.None);
        Assert.Equal(EnrollmentResult.SignInEnded, r.Result);
    }

    [Fact]
    public async Task Nobody_pressing_times_out_and_attendance_works_again()
    {
        using var env = await ReadyAsync();
        env.Enrollment.PressTimeout = TimeSpan.FromMilliseconds(300);
        var r = await env.Enrollment.EnrollAsync(Student(), null, CancellationToken.None);
        Assert.Equal(EnrollmentResult.TimedOut, r.Result);
        Assert.False(env.Router.IsExclusive);
    }

    [Fact]
    public async Task Cancelling_saves_nothing()
    {
        using var env = await ReadyAsync();
        using var cts = new CancellationTokenSource(200);
        var r = await env.Enrollment.EnrollAsync(Student(), null, cts.Token);
        Assert.Equal(EnrollmentResult.Cancelled, r.Result);
        Assert.Empty(env.Erp.Enrolled);
    }

    [Fact]
    public async Task Presses_during_an_enrolment_are_never_attendance()
    {
        using var env = await ReadyAsync();
        env.Erp.AddTemplate("143", 1, "sara-thumb");
        await env.Sync.SyncNowAsync();
        await Wait.Until(() => env.Library.Loaded == 1, "loaded");
        env.Enrollment.PressTimeout = TimeSpan.FromMilliseconds(600);
        var run = env.Enrollment.EnrollAsync(Student(), null, CancellationToken.None);
        await Wait.Until(() => env.Router.IsExclusive, "enrolment holds the reader");
        env.Devices.SimulatePress("ali-index");
        await run;
        Assert.Empty(env.Store.Events(new EventQuery()));
        Assert.DoesNotContain(env.Feedback, f => f.Kind == ScanKind.Recorded);
    }

    [Fact]
    public async Task Already_enrolled_in_IlmForge_is_told()
    {
        using var env = await ReadyAsync();
        env.Erp.EnrolError = new ErpException(ErpErrorKind.Validation, "This finger is already enrolled.", 409, "enrolled");
        var r = await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);
        Assert.Equal(EnrollmentResult.AlreadyEnrolled, r.Result);
        Assert.Equal(0, env.Store.TemplateCount("reader"));
    }

    [Fact]
    public async Task Enrolling_needs_the_internet_and_keeps_nothing_offline()
    {
        using var env = await ReadyAsync();
        env.Erp.EnrolError = new ErpException(ErpErrorKind.Offline, "No internet.");
        var r = await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);
        Assert.Equal(EnrollmentResult.Offline, r.Result);
        Assert.Equal(0, env.Store.TemplateCount("reader"));
    }

    [Fact]
    public async Task With_no_internet_the_enrolment_says_so_before_any_press()
    {
        using var env = await ReadyAsync();
        env.Erp.FailWith = ErpErrorKind.Offline;
        Assert.False(await env.Sync.SyncNowAsync());
        Assert.Equal(EnrollmentService.NeedsInternetMessage, env.Enrollment.OfflineNow);

        var steps = new Steps();
        var r = await env.Enrollment.EnrollAsync(Student(), steps, CancellationToken.None);

        Assert.Equal(EnrollmentResult.Offline, r.Result);
        Assert.Equal(EnrollmentService.NeedsInternetMessage, r.Message);
        Assert.Contains("Attendance scans still work offline", r.Message);
        // Nobody was asked to press: the reader was never taken from attendance.
        Assert.Empty(steps.All);
        Assert.False(env.Router.IsExclusive);
        Assert.Empty(env.Erp.Enrolled);
    }

    [Fact]
    public async Task An_offline_status_a_minute_old_does_not_stop_the_enrolment_once_the_internet_is_back()
    {
        using var env = await ReadyAsync();
        env.Erp.FailWith = ErpErrorKind.Offline;
        Assert.False(await env.Sync.SyncNowAsync());
        // The internet came back; the sync has not tried again yet.
        env.Erp.FailWith = null;

        var r = await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);

        Assert.Equal(EnrollmentResult.Saved, r.Result);
        Assert.Single(env.Erp.Enrolled);
    }

    [Fact]
    public async Task A_sign_in_that_ended_is_told()
    {
        using var env = await ReadyAsync();
        env.Erp.EnrolError = new ErpException(ErpErrorKind.Unauthorized, "expired", 401);
        var r = await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);
        Assert.Equal(EnrollmentResult.SignInEnded, r.Result);
        Assert.False(env.Session.IsSignedIn);
    }

    [Fact]
    public async Task Removing_a_finger_forgets_it_here_and_in_IlmForge()
    {
        using var env = await ReadyAsync();
        await env.Enrollment.EnrollAsync(Student(), Pressing(env, "ali-index", "ali-index", "ali-index"), CancellationToken.None);
        var r = await env.Enrollment.RemoveAsync("student", 42, null, withdraw: true, CancellationToken.None);
        Assert.Equal(1, r.Removed);
        Assert.True(env.Erp.Removed.Single().Withdraw);
        Assert.Equal(0, env.Store.TemplateCount("reader"));
        Assert.Equal(ScanKind.Unknown, (await env.PressAsync("ali-index")).Kind);
    }

    [Fact]
    public async Task The_capture_test_reads_a_finger_and_keeps_nothing()
    {
        using var env = await ReadyAsync();
        var run = env.Enrollment.TestCaptureAsync(TimeSpan.FromSeconds(5), CancellationToken.None);
        await Wait.Until(() => env.Router.IsExclusive, "test holds the reader");
        env.Devices.SimulatePress("anyone");
        var (ok, msg) = await run;
        Assert.True(ok, msg);
        Assert.Empty(env.Store.Events(new EventQuery()));
    }
}
