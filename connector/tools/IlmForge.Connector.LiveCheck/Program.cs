// IlmForge Biometric Connector — live contract check.
//
// Runs the connector's real services (ERP client, encrypted store, sync,
// enrolment, attendance) against a running IlmForge server, using the
// SIMULATED reader (no fingerprint hardware is involved or tested).
//
//   set ILMFORGE_LIVECHECK_PASSWORD=<the admin's password>
//   dotnet run --project tools/IlmForge.Connector.LiveCheck -- --url http://127.0.0.1:5099 --user admin@school.pk [--school slug]
//
// It pairs a new connector, enrols simulated fingers for one student and one
// staff member, marks their attendance, then removes the fingers again. Use it
// on a local or staging server: it refuses any other address unless
// --allow-remote is given. The server must run with BIOMETRIC_ALLOW_SIMULATED=1,
// or it refuses the simulated fingerprints (as the live server does).

using System.Collections.Concurrent;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Data;
using IlmForge.Connector.Devices.Simulated;
using Microsoft.Data.Sqlite;

string? Arg(string name) { var i = Array.IndexOf(args, name); return i >= 0 && i + 1 < args.Length ? args[i + 1] : null; }

var url = Arg("--url");
var user = Arg("--user");
var school = Arg("--school");
var password = Environment.GetEnvironmentVariable("ILMFORGE_LIVECHECK_PASSWORD");
if (url is null || user is null || string.IsNullOrEmpty(password))
{
    Console.Error.WriteLine("usage: set ILMFORGE_LIVECHECK_PASSWORD, then: LiveCheck --url <server> --user <admin email or phone> [--school <slug>] [--allow-remote]");
    return 2;
}
var baseUri = ErpClient.NormalizeBaseUrl(url);
if (!baseUri.IsLoopback && !args.Contains("--allow-remote"))
{
    Console.Error.WriteLine($"{baseUri} is not on this computer. This check writes a connector, fingerprints and attendance to the server; use a local or staging server, or pass --allow-remote.");
    return 2;
}

var runId = Guid.NewGuid().ToString("N")[..8];
var home = Path.Combine(Path.GetTempPath(), "ilmforge-livecheck", runId);
Directory.CreateDirectory(home);
var failures = 0;
void Check(string name, bool ok, string? detail = null)
{
    Console.WriteLine($"{(ok ? "PASS" : "FAIL")}  {name}{(detail is null ? "" : "  — " + detail)}");
    if (!ok) failures++;
}

Console.WriteLine($"Live check {runId} against {baseUri} (simulated reader; data in {home})");

var store = new SqliteConnectorStore(Path.Combine(home, "connector.db"), new DpapiProtector());
var settings = new SettingsProvider(store);
settings.Update(s => s.ErpUrl = baseUri.ToString().TrimEnd('/'));
var erp = new ErpClient(new HttpClient { Timeout = TimeSpan.FromSeconds(100) }) { BaseUri = baseUri };
var sim = new SimulatedAdapter();
var devices = new DeviceManager(new IFingerprintAdapter[] { sim }, new NoUsb(), options: new DeviceManagerOptions
{
    SearchInterval = TimeSpan.FromMilliseconds(100),
    StatusInterval = TimeSpan.FromMilliseconds(200),
    PollInterval = TimeSpan.FromMilliseconds(10),
    LiftTime = TimeSpan.Zero,
}) { UseSimulated = true };
var library = new TemplateLibrary(devices, store);
var router = new PressRouter(devices);
var app = new AppInfo("1.0.0-livecheck");
var sync = new SyncEngine(erp, store, library, settings, devices, app);
var attendance = new AttendanceService(router, library, store, settings, sync, devices);
var feedback = new ConcurrentQueue<ScanFeedback>();
attendance.Feedback += (_, f) => feedback.Enqueue(f);
var session = new AdminSession(erp, settings);
var enrollment = new EnrollmentService(router, devices, library, erp, session, store, settings) { PressTimeout = TimeSpan.FromSeconds(20) };

async Task<ScanFeedback?> Press(string finger, Func<ScanFeedback, bool>? which = null)
{
    while (feedback.TryDequeue(out _)) { }
    devices.SimulatePress(finger);
    var until = DateTime.UtcNow.AddSeconds(15);
    while (DateTime.UtcNow < until)
    {
        while (feedback.TryDequeue(out var f)) if (which is null || which(f)) return f;
        await Task.Delay(20);
    }
    return null;
}

AttendanceEvent? EventOf(string? id) => id is null ? null : store.Events(new EventQuery()).FirstOrDefault(e => e.EventId == id);

async Task<EnrollmentOutcome> Enrol(string kind, ErpPerson p, int finger, string simFinger)
{
    var presses = new Queue<string>(new[] { simFinger, simFinger, simFinger });
    var progress = new Progress(step =>
    {
        if (step.Step is EnrollmentStep.WaitingForFinger or EnrollmentStep.PressAgain or EnrollmentStep.DifferentFinger or EnrollmentStep.PoorQuality)
            lock (presses) if (presses.Count > 0) devices.SimulatePress(presses.Dequeue());
    });
    return await enrollment.EnrollAsync(new EnrollmentRequest(kind, p.Id, p.Name, finger, false, "Live Check Guardian", "father", true), progress, CancellationToken.None);
}

try
{
    // 1–2: server and connection
    var health = await erp.CheckHealthAsync();
    Check("Server answers /health", health.Ok, $"{health.Message} {health.Version}");

    // 3: administrator sign-in
    await session.SignInAsync(user, password, school);
    Check("Administrator signs in", session.IsSignedIn, $"{session.User?.Role} of {session.School?.Name}");
    var token = await session.GetAccessTokenAsync();

    // 4: school, branches, rules, encryption; pairing
    var setup = await erp.GetSetupAsync(token);
    Check("Setup lists the reader format", setup.Formats.Contains("reader"), string.Join(",", setup.Formats));
    Check("Setup lists branches and rules", setup.Rules is not null, $"{setup.Campuses.Count} branch(es); late after {setup.Rules?.LateAfter}; UTC{setup.Rules?.TimeZone}");
    Console.WriteLine($"      server sealing key: {(setup.Encryption?.Sealed == true ? "set" : "not set")}");

    var pair = await erp.PairAsync(token, new PairRequest($"Live check {runId}", Environment.MachineName, app.Version, null, null));
    Check("Pairing returns a connector key", pair.Key.StartsWith("ifc_", StringComparison.Ordinal) && pair.Device.Id > 0, $"device #{pair.Device.Id}");
    store.SetSecret(Secrets.DeviceKey, pair.Key);
    settings.Update(s =>
    {
        s.DeviceId = pair.Device.Id;
        s.DeviceName = pair.Device.Name;
        s.SchoolId = pair.School?.Id ?? session.User?.SchoolId;
        s.SchoolName = pair.School?.Name ?? session.School?.Name;
        s.Setup.Completed = true;
    });
    sync.Repaired();

    // 5–7: reader (simulated) and first sync
    devices.Start();
    for (var i = 0; i < 100 && !devices.Status.IsConnected; i++) await Task.Delay(50);
    Check("Simulated reader connects", devices.Status.IsConnected, devices.Status.Message);
    var synced = await sync.SyncNowAsync();
    Check("First sync (hello + fingerprints)", synced, $"{sync.Status.Message}; {store.TemplateCount("reader")} fingerprint(s) here");

    // Enrolment: one student, one staff member
    var students = await erp.SearchPeopleAsync(token, "students", "");
    var staffList = await erp.SearchPeopleAsync(token, "staff", "");
    var student = students.FirstOrDefault(p => p.Fingers == 0) ?? students.FirstOrDefault();
    var staff = staffList.FirstOrDefault(p => p.Fingers == 0) ?? staffList.FirstOrDefault();
    Check("People search finds students and staff", student is not null && staff is not null, $"{students.Count} students, {staffList.Count} staff");
    if (student is null || staff is null) return Finish();

    var sFinger = $"lc-{runId}-student";
    var tFinger = $"lc-{runId}-staff";
    var enrolled = await Enrol("student", student, 6, sFinger);
    Check("Student enrolled (3 presses)", enrolled.Result == EnrollmentResult.Saved, $"{student.Name}: {enrolled.Message}");

    var info = await erp.GetEnrolmentAsync(token, "student", student.Id);
    Check("Server shows the enrolled finger", info.Fingers.Any(f => f.Finger == 6), $"pin {info.Pin}, fingers [{string.Join(",", info.Fingers.Select(f => f.Finger))}]");
    Check("Enrolment history names the admin", info.History.Any(h => h.Finger == 6 && (h.By ?? "").Length > 0), info.History.FirstOrDefault() is { } h0 ? $"{h0.Action} by {h0.By}" : "no history");
    Check("Consent was recorded", info.Consent?.By == "Live Check Guardian", $"{info.Consent?.By} ({info.Consent?.Relation})");

    var dl = await erp.GetTemplatesAsync(pair.Key, "reader", null);
    var mine = dl.Templates.FirstOrDefault(t => t.Pin == info.Pin && t.Finger == 6);
    var back = mine?.Data is { } d ? SimulatedDevice.FingerOf(Convert.FromBase64String(d)) : null;
    Check("Downloaded fingerprint is the one enrolled (server seal/open round trip)", back == sFinger, mine is null ? "not in the download" : $"template #{mine.Id}");

    // Attendance
    var f1 = await Press(sFinger);
    Check("Student press is recognised and saved", f1?.Kind == ScanKind.Recorded && f1.Person?.PersonId == student.Id, f1 is null ? "no answer" : $"{f1.Kind}: {f1.Title}");
    await sync.SyncNowAsync();
    var e1 = EventOf(f1?.EventId);
    Check("Server marks the student's scan", e1?.State == EventState.Synced && e1.Result == "marked", e1 is null ? "event missing" : $"{e1.State} {e1.Result} {e1.Action} {e1.Status} {e1.Message}");

    var f2 = await Press(sFinger);
    Check("A second press at once is 'already scanned'", f2?.Kind == ScanKind.AlreadyScanned, f2?.Kind.ToString() ?? "no answer");

    if (e1 is not null)
    {
        var again = await erp.SendEventsAsync(pair.Key, new[] { new EventDto(e1.EventId, e1.Pin, e1.OccurredAtUtc, null) });
        Check("Re-sending the same scan is idempotent", again.Count == 1 && again[0].Result == "duplicate", again.FirstOrDefault()?.Result);
    }

    var staffEnrolled = await Enrol("staff", staff, 1, tFinger);
    Check("Staff member enrolled", staffEnrolled.Result == EnrollmentResult.Saved, $"{staff.Name}: {staffEnrolled.Message}");
    var f3 = await Press(tFinger);
    await sync.SyncNowAsync();
    var e3 = EventOf(f3?.EventId);
    Check("Server marks the staff scan", e3?.State == EventState.Synced && e3.Result == "marked", e3 is null ? "event missing" : $"{e3.Result} {e3.Action} {e3.Status} {e3.Message}");

    var f4 = await Press($"lc-{runId}-nobody");
    Check("An unknown finger is not accepted", f4?.Kind == ScanKind.Unknown, f4?.Kind.ToString() ?? "no answer");
    var f5 = await Press(SimulatedDevice.PoorPress);
    Check("A poor press asks to press again", f5?.Kind == ScanKind.PoorQuality, f5?.Kind.ToString() ?? "no answer");

    // Removal and consent withdrawal
    var removed = await enrollment.RemoveAsync("student", student.Id, 6, false, CancellationToken.None);
    Check("Student's finger removed", removed.Removed >= 1, $"removed {removed.Removed}");
    await sync.SyncNowAsync();
    var f6 = await Press(sFinger);
    Check("The removed finger no longer matches", f6?.Kind == ScanKind.Unknown, f6?.Kind.ToString() ?? "no answer");
    var withdrawn = await enrollment.RemoveAsync("staff", staff.Id, null, true, CancellationToken.None);
    Check("Staff consent withdrawn (all fingers removed)", withdrawn.Removed >= 1, $"removed {withdrawn.Removed}");
    var staffInfo = await erp.GetEnrolmentAsync(token, "staff", staff.Id);
    Check("Server shows no fingers and no consent after withdrawal", staffInfo.Fingers.Count == 0 && staffInfo.Consent?.By is null, $"{staffInfo.Fingers.Count} finger(s)");

    // Re-pairing replaces the old key
    var repair = await erp.PairAsync(token, new PairRequest($"Live check {runId} (re-paired)", Environment.MachineName, app.Version, null, pair.Device.Id));
    Check("Re-pairing keeps the same connector", repair.Device.Id == pair.Device.Id && repair.Key != pair.Key, $"device #{repair.Device.Id}");
    var hello = new HelloRequest(Environment.MachineName, app.Version, Environment.OSVersion.ToString(), new ReaderReport("Simulated", "Simulated", null, null, true, true), 0, 0, 0, null, DateTimeOffset.UtcNow);
    ErpErrorKind? oldKey = null;
    try { await erp.HelloAsync(pair.Key, hello); }
    catch (ErpException e) { oldKey = e.Kind; }
    Check("The old key is refused after re-pairing", oldKey == ErpErrorKind.Revoked, oldKey?.ToString() ?? "accepted");
    var h2 = await erp.HelloAsync(repair.Key, hello);
    Check("The new key is accepted", h2.Device?.Id == pair.Device.Id, $"update offered: {h2.Update?.Version ?? "none"}");
}
catch (ErpException e)
{
    Check("No server error", false, $"{e.Kind} {e.StatusCode}: {e.Message}");
}
finally
{
    sync.Dispose();
    devices.Dispose();
    router.Dispose();
    SqliteConnection.ClearAllPools();
    try { Directory.Delete(home, true); } catch (IOException) { } catch (UnauthorizedAccessException) { }
}
return Finish();

int Finish()
{
    Console.WriteLine(failures == 0 ? "ALL CHECKS PASSED (simulated reader — no hardware was tested)" : $"{failures} CHECK(S) FAILED");
    return failures == 0 ? 0 : 1;
}

internal sealed class NoUsb : IUsbScanner
{
    public IReadOnlyList<UsbDevice> Scan() => Array.Empty<UsbDevice>();
}

internal sealed class Progress : IProgress<EnrollmentProgress>
{
    private readonly Action<EnrollmentProgress> _on;
    public Progress(Action<EnrollmentProgress> on) => _on = on;
    public void Report(EnrollmentProgress value) => _on(value);
}
