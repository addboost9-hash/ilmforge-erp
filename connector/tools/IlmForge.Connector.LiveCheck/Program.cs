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
// staff member, marks their attendance, reads a visitor's finger for the
// Visitor Desk (new, then found again), then removes the fingers again. Use it
// on a local or staging server: it refuses any other address unless
// --allow-remote is given. The server must run with BIOMETRIC_ALLOW_SIMULATED=1,
// or it refuses the simulated fingerprints (as the live server does).

using System.Collections.Concurrent;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Core.Visitors;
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
var app = new AppInfo("1.2.0-livecheck");
var sync = new SyncEngine(erp, store, library, settings, devices, app);
var attendance = new AttendanceService(router, library, store, settings, sync, devices);
var feedback = new ConcurrentQueue<ScanFeedback>();
attendance.Feedback += (_, f) => feedback.Enqueue(f);
var session = new AdminSession(erp, settings);
var enrollment = new EnrollmentService(router, devices, library, erp, session, store, settings) { PressTimeout = TimeSpan.FromSeconds(20) };
var visitors = new VisitorFingerService(router, devices, library, erp, store, settings) { Heartbeat = TimeSpan.FromSeconds(2) };
var visitorPresses = new Queue<string>();
visitors.Changed += (_, c) =>
{
    if (c.Active && !c.Message.StartsWith("Sending", StringComparison.Ordinal))
        lock (visitorPresses) if (visitorPresses.Count > 0) devices.SimulatePress(visitorPresses.Dequeue());
};
using var desk = new HttpClient { BaseAddress = baseUri, Timeout = TimeSpan.FromSeconds(60) };

// The Visitor Desk's own API (/api/v1/visitor-desk), as the website calls it.
async Task<(int Code, JsonElement Body)> Desk(HttpMethod method, string path, object? body = null)
{
    using var req = new HttpRequestMessage(method, "api/v1/visitor-desk/" + path);
    req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", await session.GetAccessTokenAsync());
    if (body is not null) req.Content = JsonContent.Create(body);
    using var res = await desk.SendAsync(req);
    var text = await res.Content.ReadAsStringAsync();
    JsonElement j;
    try { j = JsonDocument.Parse(text.Length == 0 ? "{}" : text).RootElement.Clone(); }
    catch (JsonException) { j = JsonDocument.Parse("{}").RootElement.Clone(); }
    return ((int)res.StatusCode, j);
}

string Msg(JsonElement j) => j.TryGetProperty("message", out var m) ? m.GetString() ?? "" : "";

// The desk asks for a finger; the connector (its loop) reads the presses; the desk polls the answer.
async Task<(string Status, JsonElement Data, string? Token)> ReadFinger(int deviceId, params string[] fingers)
{
    lock (visitorPresses) { visitorPresses.Clear(); foreach (var f in fingers) visitorPresses.Enqueue(f); }
    var (code, body) = await Desk(HttpMethod.Post, "fingerprint", new { deviceId, agreed = true });
    if (code != 201) return ($"http {code}: {Msg(body)}", default, null);
    var tok = body.GetProperty("data").GetProperty("token").GetString()!;
    var until = DateTime.UtcNow.AddSeconds(60);
    while (DateTime.UtcNow < until)
    {
        await Task.Delay(400);
        var (c2, b2) = await Desk(HttpMethod.Get, $"fingerprint/{tok}");
        if (c2 != 200) return ($"http {c2}: {Msg(b2)}", default, tok);
        var d = b2.GetProperty("data");
        var st = d.GetProperty("status").GetString() ?? "";
        if (st is not ("waiting" or "taken")) return (st, d, tok);
    }
    return ("timed out", default, tok);
}

int? VisitorIdOf(JsonElement d) => d.ValueKind == JsonValueKind.Object && d.TryGetProperty("visitorId", out var v) && v.ValueKind == JsonValueKind.Number ? v.GetInt32() : null;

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

    // Visitor Desk (1.1.0): a visitor's fingerprint, asked for by the website through the server
    visitors.Start();
    var (rc, rb) = await Desk(HttpMethod.Get, "readers");
    var me = rc == 200 ? rb.GetProperty("data").EnumerateArray().FirstOrDefault(r => r.GetProperty("id").GetInt32() == pair.Device.Id) : default;
    Check("Visitor Desk lists this connector as able and online", me.ValueKind == JsonValueKind.Object && me.GetProperty("supports").GetBoolean() && me.GetProperty("online").GetBoolean(),
        me.ValueKind == JsonValueKind.Object ? $"version {me.GetProperty("version").GetString()}" : $"http {rc}: {Msg(rb)}");
    var vFinger = $"lc-{runId}-visitor";
    var (s1, d1, tok1) = await ReadFinger(pair.Device.Id, vFinger, vFinger, vFinger);
    Check("A new visitor's finger is read (3 presses)", s1 == "done" && VisitorIdOf(d1) is null, s1);
    var vName = $"Live check visitor {runId}";
    var (vc, vb) = await Desk(HttpMethod.Post, "visits", new { visitor = new { name = vName }, fingerprintToken = tok1 });
    var visitorId = vc == 201 ? vb.GetProperty("data").GetProperty("visit").GetProperty("visitorId").GetInt32() : 0;
    Check("A visit with only a name is saved, with the fingerprint", vc == 201 && visitorId > 0, vc == 201 ? $"visitor #{visitorId}: {Msg(vb)}" : $"http {vc}: {Msg(vb)}");
    var (uc, ub) = await Desk(HttpMethod.Post, "visits", new { visitor = new { name = vName }, fingerprintToken = tok1 });
    Check("The same read fingerprint cannot be saved twice", uc is 400 or 409, $"http {uc}: {Msg(ub)}");

    await sync.SyncNowAsync();
    var kept = store.TemplatesWithPeople("reader").Any(x => x.Person.Kind == VisitorFingerService.VisitorKind && x.Person.PersonId == visitorId);
    Check("The visitor's fingerprint comes down with the next sync", kept, $"{store.TemplateCount("reader")} fingerprint(s) here");

    var (s2, d2, tok2) = await ReadFinger(pair.Device.Id, vFinger);
    Check("The visitor is found again with one press", s2 == "done" && VisitorIdOf(d2) == visitorId, $"{s2}: {Msg(d2)}");
    var (v2c, v2b) = await Desk(HttpMethod.Post, "visits", new { visitor = new { name = vName }, fingerprintToken = tok2 });
    Check("The second visit goes on the same visitor's record", v2c == 201 && v2b.GetProperty("data").GetProperty("visit").GetProperty("visitorId").GetInt32() == visitorId, $"http {v2c}: {Msg(v2b)}");

    var (s3, d3, _) = await ReadFinger(pair.Device.Id, tFinger);
    var m3 = d3.ValueKind == JsonValueKind.Object ? Msg(d3) : "";
    Check("A staff member's finger is not kept as a visitor's", s3 == "failed" && m3.Contains("enrolled for attendance", StringComparison.Ordinal), $"{s3}: {m3}");

    var f7 = await Press(vFinger);
    Check("A visitor's press for attendance makes no scan", f7?.Kind == ScanKind.Visitor && f7.EventId is null, f7 is null ? "no answer" : $"{f7.Kind}: {f7.Message}");
    var asScan = await erp.SendEventsAsync(pair.Key, new[] { new EventDto(Guid.NewGuid().ToString(), $"V{visitorId}", DateTimeOffset.UtcNow, null) });
    Check("The server refuses a visitor's PIN as attendance", asScan.Count == 1 && asScan[0].Result is "refused" or "invalid", $"{asScan.FirstOrDefault()?.Result}: {asScan.FirstOrDefault()?.Message}");

    lock (visitorPresses) visitorPresses.Clear();
    var (cc, cb) = await Desk(HttpMethod.Post, "fingerprint", new { deviceId = pair.Device.Id, agreed = true });
    var tok4 = cc == 201 ? cb.GetProperty("data").GetProperty("token").GetString() : null;
    for (var i = 0; i < 100 && !router.IsExclusive; i++) await Task.Delay(100);
    var heldBefore = router.IsExclusive;
    if (tok4 is not null) await Desk(HttpMethod.Delete, $"fingerprint/{tok4}");
    for (var i = 0; i < 100 && router.IsExclusive; i++) await Task.Delay(100);
    Check("The desk cancelling frees the reader", heldBefore && !router.IsExclusive, $"held: {heldBefore}, still held: {router.IsExclusive}");

    var (dc, db) = await Desk(HttpMethod.Delete, $"visitors/{visitorId}/fingerprint");
    await sync.SyncNowAsync();
    var gone = !store.TemplatesWithPeople("reader").Any(x => x.Person.Kind == VisitorFingerService.VisitorKind && x.Person.PersonId == visitorId);
    Check("The admin removes the visitor's fingerprint, and it leaves this computer", dc == 200 && gone, $"http {dc}: {Msg(db)}");
    visitors.Dispose();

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
    visitors.Dispose();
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
