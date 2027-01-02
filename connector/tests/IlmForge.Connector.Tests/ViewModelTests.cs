using System.Text;
using System.Text.Json;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.App.ViewModels;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Storage;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Tests;

/// <summary>
/// The program's pages, driven without a window: enrolling (removing a finger,
/// choosing another person, searching again), the set-up (Next does the step,
/// a new server means pairing again, the password box), pairing again, the
/// sounds and the start-up setting. Questions are answered "yes" by the test.
/// </summary>
[Collection("View models")]
public class ViewModelTests
{
    public ViewModelTests() => AdminGate.Answer = (_, _) => true;

    /// <summary>The sign-in window is never needed: the tests sign in first.</summary>
    private sealed class NoServices : IServiceProvider
    {
        public object? GetService(Type serviceType) => null;
    }

    private static EnrollmentViewModel Enrolment(TestEnv env)
        => new(env.Enrollment, env.Erp, env.Session, new AdminGate(env.Session, new NoServices()), env.Devices, env.Settings, NullLogger<EnrollmentViewModel>.Instance);

    private static ErpPerson Person(int id, string name) => new() { Kind = "student", Id = id, Name = name };

    [Fact]
    public async Task The_enrol_page_says_enrolling_needs_the_internet_before_anyone_presses()
    {
        using var env = new TestEnv();
        await env.Sync.SyncNowAsync();
        var vm = Enrolment(env);
        vm.ShowPage();
        Assert.Null(vm.OfflineText);

        env.Erp.FailWith = ErpErrorKind.Offline;
        await env.Sync.SyncNowAsync();
        vm.ShowPage();
        Assert.Equal(EnrollmentService.NeedsInternetMessage, vm.OfflineText);
    }

    [Fact]
    public async Task Removing_a_finger_shows_what_is_left_at_once()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddTemplate("142", 6, "ali-index");
        env.Erp.AddTemplate("142", 1, "ali-ring");
        await env.Session.SignInAsync("head", "right", null);
        var vm = Enrolment(env);
        vm.SelectedPerson = Person(42, "Ali Raza");
        await Wait.Until(() => vm.FingerOptions[6].Enrolled && vm.FingerOptions[1].Enrolled, "both fingers shown");

        vm.PickFingerCommand.Execute(vm.FingerOptions[6]);
        await vm.RemoveFingerCommand.ExecuteAsync(null);

        Assert.False(vm.FingerOptions[6].Enrolled);
        Assert.True(vm.FingerOptions[1].Enrolled);
        Assert.Equal("Removed 1 fingerprint(s).", vm.Notice);

        await vm.RemoveAllCommand.ExecuteAsync(null);
        Assert.All(vm.FingerOptions, f => Assert.False(f.Enrolled));
        Assert.Equal("No fingers enrolled yet.", vm.EnrolledText);
    }

    [Fact]
    public async Task Choosing_another_person_never_shows_the_previous_persons_fingers()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddTemplate("142", 6, "ali-index");
        env.Erp.AddPerson("student", 43, "Sara");
        await env.Session.SignInAsync("head", "right", null);
        var vm = Enrolment(env);
        vm.SelectedPerson = Person(42, "Ali Raza");
        await Wait.Until(() => vm.FingerOptions[6].Enrolled, "Ali's finger shown");

        var hold = new TaskCompletionSource();
        env.Erp.BeforeEnrolment = (_, id) => id == 43 ? hold.Task : Task.CompletedTask;
        vm.SelectedPerson = Person(43, "Sara");

        // While Sara's answer is on its way, nothing of Ali's shows.
        Assert.All(vm.FingerOptions, f => Assert.False(f.Enrolled));
        Assert.Equal("Loading…", vm.EnrolledText);
        hold.SetResult();
        await Wait.Until(() => vm.EnrolledText == "No fingers enrolled yet.", "Sara's fingers shown");
    }

    [Fact]
    public async Task A_slow_answer_for_the_person_chosen_before_is_dropped()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        env.Erp.AddTemplate("142", 6, "ali-index");
        env.Erp.AddPerson("student", 43, "Sara");
        await env.Session.SignInAsync("head", "right", null);
        var vm = Enrolment(env);

        var slow = new TaskCompletionSource();
        env.Erp.BeforeEnrolment = (_, id) => id == 42 ? slow.Task : Task.CompletedTask;
        vm.SelectedPerson = Person(42, "Ali Raza");
        vm.SelectedPerson = Person(43, "Sara");
        await Wait.Until(() => vm.EnrolledText == "No fingers enrolled yet.", "Sara's fingers shown");

        slow.SetResult();
        await Task.Delay(200);
        Assert.Equal("No fingers enrolled yet.", vm.EnrolledText);
        Assert.False(vm.FingerOptions[6].Enrolled);
    }

    [Fact]
    public async Task Searching_again_keeps_the_person_chosen_when_they_are_still_found()
    {
        using var env = new TestEnv();
        await env.Session.SignInAsync("head", "right", null);
        var vm = Enrolment(env);
        var ali = Person(42, "Ali Raza");
        vm.ShowResults(new[] { Person(41, "Aliya"), ali });
        vm.SelectedPerson = ali;

        vm.ShowResults(new[] { Person(44, "Alishba"), Person(42, "Ali Raza"), Person(45, "Ali Khan") });

        Assert.Same(ali, vm.SelectedPerson);
        Assert.Equal(new[] { 44, 42, 45 }, vm.Results.Select(p => p.Id));
        Assert.Same(ali, vm.Results[1]);

        vm.ShowResults(new[] { Person(46, "Bilal") });
        Assert.Equal(new[] { 46 }, vm.Results.Select(p => p.Id));
    }

    [Fact]
    public void Unpairing_forgets_the_key_but_keeps_what_the_school_set_up()
    {
        using var env = new TestEnv();
        env.Settings.Update(s =>
        {
            s.Setup.Completed = true;
            for (var i = 1; i <= 12; i++) s.Setup.Steps[i.ToString(System.Globalization.CultureInfo.InvariantCulture)] = "ok";
        });

        Pairing.Forget(env.Settings, env.Store, Pairing.UnpairedReason, serverChanged: false);

        var s = env.Settings.Current;
        Assert.Null(env.Store.GetSecret(Secrets.DeviceKey));
        Assert.False(s.IsPaired);
        Assert.False(s.Setup.Completed);
        Assert.Equal(Pairing.UnpairedReason, s.Setup.Reason);
        Assert.Equal(new[] { "1", "2", "5", "6", "7", "8", "9" }, s.Setup.Steps.Keys.OrderBy(int.Parse));
    }

    [Fact]
    public void A_new_server_also_needs_its_connection_tested_again()
    {
        using var env = new TestEnv();
        env.Settings.Update(s => { for (var i = 1; i <= 12; i++) s.Setup.Steps[i.ToString(System.Globalization.CultureInfo.InvariantCulture)] = "ok"; });
        Pairing.Forget(env.Settings, env.Store, Pairing.ServerChangedReason, serverChanged: true);
        Assert.DoesNotContain("2", env.Settings.Current.Setup.Steps.Keys);
        Assert.Equal(Pairing.ServerChangedReason, env.Settings.Current.Setup.Reason);
    }

    [Fact]
    public void Pairing_again_keeps_attendance_on_until_a_new_key_replaces_the_old_one()
    {
        using var env = new TestEnv();
        env.Settings.Update(s =>
        {
            s.Setup.Completed = true;
            for (var i = 1; i <= 12; i++) s.Setup.Steps[i.ToString(System.Globalization.CultureInfo.InvariantCulture)] = "ok";
        });

        Pairing.Reopen(env.Settings, signedIn: true);
        var s = env.Settings.Current;
        Assert.True(s.Setup.Completed);
        Assert.True(s.Setup.Rerun);
        Assert.True(s.IsPaired);
        Assert.NotNull(env.Store.GetSecret(Secrets.DeviceKey));
        Assert.Equal("ok", s.Setup.Steps["3"]);
        Assert.DoesNotContain("4", s.Setup.Steps.Keys);

        Pairing.CancelRerun(env.Settings);
        s = env.Settings.Current;
        Assert.False(s.Setup.Rerun);
        Assert.Null(s.Setup.Reason);
        Assert.Equal("ok", s.Setup.Steps["4"]);
        Assert.Equal("ok", s.Setup.Steps["12"]);
    }

    private static (SetupWizardViewModel Vm, Navigator Nav) Wizard(TestEnv env)
    {
        var nav = new Navigator();
        var paths = new AppPaths(env.Dir.Path, env.Store.DatabasePath, Path.Combine(env.Dir.Path, "logs"));
        var vm = new SetupWizardViewModel(env.Settings, env.Erp, env.Session, env.Devices, env.Enrollment, env.Sync, env.Store, env.Library,
            new AppInfo("1.2.0-test"), paths, nav, new AdminGate(env.Session, new NoServices()), env.Router, NullLogger<SetupWizardViewModel>.Instance);
        return (vm, nav);
    }

    [Fact]
    public async Task A_new_server_address_in_the_set_up_means_pairing_again_and_tests_the_new_one()
    {
        using var env = new TestEnv();
        var (vm, _) = Wizard(env);
        vm.ShowPage();
        Assert.Equal(1, vm.Step.Number);
        env.Erp.BaseUri = new Uri("https://erp.test/");

        vm.ErpUrl = "http://other.school.pk/login";
        await vm.NextCommand.ExecuteAsync(null);

        // Tidied and explained; the old server's key is gone; the new address is the one tested.
        Assert.Equal("https://other.school.pk", env.Settings.Current.ErpUrl);
        Assert.NotNull(vm.ServerNote);
        Assert.Null(env.Store.GetSecret(Secrets.DeviceKey));
        Assert.Equal(Pairing.ServerChangedReason, vm.ReasonText);
        await Wait.Until(() => env.Erp.HealthChecked.Count > 0, "the connection test");
        Assert.Equal("https://other.school.pk/", env.Erp.HealthChecked[0].ToString());
        // A test never moves where scans are sent.
        Assert.Equal("https://erp.test/", env.Erp.BaseUri!.ToString());
        await Wait.Until(() => !vm.Busy && vm.Step.Number == 2 && vm.Step.Passed, "step 2 passed");
    }

    [Fact]
    public async Task Next_signs_in_and_pairs_and_the_password_box_is_emptied_each_time()
    {
        using var env = new TestEnv(paired: false);
        var (vm, _) = Wizard(env);
        env.Settings.Update(s => { s.Setup.Steps["1"] = "ok"; s.Setup.Steps["2"] = "ok"; });
        vm.ShowPage();
        Assert.Equal(3, vm.Step.Number);
        bool? refused = null;
        vm.PasswordReset += r => refused = r;
        Assert.True(vm.UseCode); // a pairing code is offered first
        vm.UseSignIn = true;

        vm.Identifier = "head";
        vm.Password = "wrong";
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(3, vm.Step.Number);
        Assert.True(refused);
        Assert.Equal("", vm.Password);
        // Said once, in the step's own box (not again as "Not passed yet").
        Assert.Null(vm.Error);
        Assert.Equal("failed", vm.Step.State);
        Assert.StartsWith(SignInText.WrongPassword, vm.Step.Message);

        vm.Password = "right";
        await vm.NextCommand.ExecuteAsync(null);
        Assert.False(refused);
        Assert.Equal("", vm.Password);
        Assert.Equal(4, vm.Step.Number);
        await Wait.Until(() => !vm.Busy, "the school loaded");

        // Next on "School and branch" pairs (no separate click needed).
        await vm.NextCommand.ExecuteAsync(null);
        Assert.True(env.Settings.Current.IsPaired);
        Assert.Equal("ifc_test_key_0123456789abcdef", env.Store.GetSecret(Secrets.DeviceKey));
        Assert.Equal(5, vm.Step.Number);
    }

    [Fact]
    public async Task A_pairing_code_from_the_website_pairs_with_no_password()
    {
        using var env = new TestEnv(paired: false);
        var (vm, _) = Wizard(env);
        env.Settings.Update(s => { s.Setup.Steps["1"] = "ok"; s.Setup.Steps["2"] = "ok"; });
        vm.ShowPage();
        Assert.Equal(3, vm.Step.Number);
        Assert.True(vm.UseCode);

        vm.PairCode = " k7m4 qx9p ";
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(4, vm.Step.Number);
        Assert.Equal("ok", env.Settings.Current.Setup.Steps["3"]);
        Assert.Contains("Test School", vm.Steps[2].Message);
        Assert.False(env.Session.IsSignedIn);
        await Wait.Until(() => !vm.Busy, "the school loaded from the code");
        Assert.Equal(new[] { "All branches (students of every branch)", "Main (main)", "Girls branch" }, vm.Campuses.Select(c => c.Name));
        vm.Campus = vm.Campuses[2];

        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(5, vm.Step.Number);
        var s = env.Settings.Current;
        Assert.True(s.IsPaired);
        Assert.Equal((7, 9, 5, "Girls branch"), (s.SchoolId!.Value, s.DeviceId!.Value, s.CampusId!.Value, s.CampusName));
        Assert.Equal("ifc_code_key_0123456789abcdef", env.Store.GetSecret(Secrets.DeviceKey));
        Assert.Equal("08:15", s.Rules?.LateAfter);
        Assert.Single(env.Erp.CodePairs);
        Assert.True(env.Erp.CodeUsed);
    }

    [Fact]
    public async Task A_wrong_short_or_used_pairing_code_says_what_to_do()
    {
        using var env = new TestEnv(paired: false);
        var (vm, _) = Wizard(env);
        env.Settings.Update(s => { s.Setup.Steps["1"] = "ok"; s.Setup.Steps["2"] = "ok"; });
        vm.ShowPage();

        vm.PairCode = "K7M4";
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(3, vm.Step.Number);
        Assert.Contains("8 letters and numbers; this has 4", vm.Step.Message);

        vm.PairCode = "AAAA-BBBB";
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(3, vm.Step.Number);
        Assert.Contains("not right, or it has expired", vm.Step.Message);

        // Checked, then used up elsewhere (or expired) before pairing: back to step 3 for a new one.
        vm.PairCode = "K7M4-QX9P";
        await vm.NextCommand.ExecuteAsync(null);
        await Wait.Until(() => !vm.Busy, "the school loaded");
        env.Erp.CodeUsed = true;
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(4, vm.Step.Number);
        Assert.False(env.Settings.Current.IsPaired);
        Assert.Equal("failed", env.Settings.Current.Setup.Steps["3"]);
        Assert.Contains("expired", vm.Error);
    }

    [Fact]
    public async Task Moving_to_another_school_never_sends_the_old_schools_scans_there()
    {
        using var env = new TestEnv(paired: false);
        var (vm, _) = Wizard(env);
        // Set up for school 3 before, then unpaired: one scan of school 3 was never sent.
        env.Settings.Update(s => { s.SchoolId = 3; s.SchoolName = "Old School"; s.Setup.Steps["1"] = "ok"; s.Setup.Steps["2"] = "ok"; });
        env.Store.AddEvent(new AttendanceEvent { EventId = "old-1", SchoolId = 3, DeviceId = 1, PersonId = 42, Pin = "142", PersonName = "Ali", OccurredAtUtc = DateTimeOffset.UtcNow, CreatedAtUtc = DateTimeOffset.UtcNow });
        string? asked = null;
        AdminGate.Answer = (q, _) => { asked = q; return false; };
        vm.ShowPage();

        vm.PairCode = "K7M4QX9P";
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Contains("set up for Old School. Move it to Test School?", asked);
        Assert.Contains("1 scan(s) not sent yet are kept aside", asked);
        Assert.Equal(3, vm.Step.Number);
        Assert.Contains("Not moved", vm.Step.Message);

        AdminGate.Answer = (_, _) => true;
        await vm.NextCommand.ExecuteAsync(null);
        await Wait.Until(() => !vm.Busy, "the school loaded");
        await vm.NextCommand.ExecuteAsync(null);
        Assert.Equal(7, env.Settings.Current.SchoolId);
        var old = env.Store.GetEvent("old-1")!;
        Assert.Equal(EventState.Rejected, old.State);
        Assert.Equal("other_school", old.Result);
        Assert.Empty(env.Store.PendingDue(DateTimeOffset.UtcNow.AddYears(1), 10));
    }

    [Fact]
    public async Task The_set_up_cannot_be_finished_with_the_simulated_reader_on()
    {
        using var env = new TestEnv();
        env.Settings.Update(s =>
        {
            s.UseSimulatedReader = true;
            for (var i = 1; i <= 11; i++) s.Setup.Steps[i.ToString(System.Globalization.CultureInfo.InvariantCulture)] = "ok";
        });
        await env.Session.SignInAsync("head", "right", null);
        var (vm, nav) = Wizard(env);
        string? went = null;
        nav.Requested += p => went = p;
        vm.ShowPage();
        Assert.Equal(12, vm.Step.Number);
        Assert.False(vm.CanFinish);
        Assert.Equal(SetupWizardViewModel.SimulatedBlocksFinish, vm.Summary);

        vm.FinishCommand.Execute(null);
        Assert.Null(went);
        Assert.False(env.Settings.Current.Setup.Completed);
    }

    [Theory]
    [InlineData("https://ilmforge-erp.onrender.com", "ilmforge-erp.onrender.com/api/v1", true)]
    [InlineData("https://ilmforge-erp.onrender.com", "http://ilmforge-erp.onrender.com", true)]
    [InlineData("https://ilmforge-erp.onrender.com", "https://erp.school.pk", false)]
    [InlineData("https://erp.school.pk:8443", "https://erp.school.pk", false)]
    public void The_same_server_is_recognised_however_it_was_typed(string a, string b, bool same)
        => Assert.Equal(same, SetupWizardViewModel.SameServer(a, b));

    [Fact]
    public void The_full_screen_start_is_off_unless_chosen_with_the_new_setting()
    {
        // 1.1 saved "kioskFullScreen": true for everyone; it no longer opens full screen by itself.
        var old = JsonSerializer.Deserialize<ConnectorSettings>("{\"kioskFullScreen\":true}", Json.Options)!;
        Assert.False(old.KioskFullScreen);
        var chosen = JsonSerializer.Deserialize<ConnectorSettings>("{\"fullScreenAtStart\":true}", Json.Options)!;
        Assert.True(chosen.KioskFullScreen);
        Assert.False(new ConnectorSettings().KioskFullScreen);
    }

    [Fact]
    public void The_sounds_are_short_valid_wave_files()
    {
        foreach (var wav in new[] { Tones.Chime(), Tones.Buzz() })
        {
            Assert.Equal("RIFF", Encoding.ASCII.GetString(wav, 0, 4));
            Assert.Equal(wav.Length - 8, BitConverter.ToInt32(wav, 4));
            Assert.Equal("WAVE", Encoding.ASCII.GetString(wav, 8, 4));
            Assert.Equal(1, BitConverter.ToInt16(wav, 20));   // PCM
            Assert.Equal(1, BitConverter.ToInt16(wav, 22));   // mono
            Assert.Equal(16, BitConverter.ToInt16(wav, 34));  // 16-bit
            Assert.Equal("data", Encoding.ASCII.GetString(wav, 36, 4));
            Assert.Equal(wav.Length - 44, BitConverter.ToInt32(wav, 40));
            var rate = BitConverter.ToInt32(wav, 24);
            var seconds = (wav.Length - 44) / 2.0 / rate;
            Assert.InRange(seconds, 0.2, 0.6);
            Assert.Contains(Enumerable.Range(0, (wav.Length - 44) / 2), i => BitConverter.ToInt16(wav, 44 + i * 2) != 0);
        }
    }
}
