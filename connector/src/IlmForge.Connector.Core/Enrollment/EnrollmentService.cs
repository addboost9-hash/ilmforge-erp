using System.Threading.Channels;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Enrollment;

public static class Fingers
{
    /// <summary>Finger numbers as IlmForge and ZKTeco number them (0 = left little … 9 = right little).</summary>
    public static readonly string[] Names =
    {
        "Left little", "Left ring", "Left middle", "Left index", "Left thumb",
        "Right thumb", "Right index", "Right middle", "Right ring", "Right little",
    };

    public static string Name(int finger) => finger >= 0 && finger < Names.Length ? Names[finger] : $"Finger {finger}";
}

public sealed record EnrollmentRequest(
    string PersonKind,
    int PersonId,
    string PersonName,
    int Finger,
    bool Replace,
    string? ConsentBy,
    string? ConsentRelation,
    bool ConsentConfirmed);

public enum EnrollmentStep
{
    WaitingForFinger,
    PressAgain,
    DifferentFinger,
    PoorQuality,
    Saving,
    Done,
    Failed,
}

public sealed record EnrollmentProgress(EnrollmentStep Step, int Done, int Of, string Message);

public enum EnrollmentResult
{
    Saved,
    Cancelled,
    TimedOut,
    AlreadyEnrolled,
    DuplicateFinger,
    ConsentMissing,
    NoReader,
    MergeFailed,
    ServerRefused,
    Offline,
    SignInEnded,
}

public sealed record EnrollmentOutcome(EnrollmentResult Result, string Message, EnrolResult? Saved = null, LocalPerson? Owner = null);

/// <summary>
/// Enrolling one finger, as ZKTeco's own enrolment does it: the same finger
/// pressed three times (each press checked against the first), the first
/// press checked against every fingerprint already kept so that one finger
/// never belongs to two people, then the three joined by the reader library
/// into the template that is kept. The template goes to IlmForge with the
/// recorded agreement, then into this computer's store and the reader's
/// memory, so the person can mark attendance at once.
/// The reader belongs to the enrolment while it runs: no press is taken as
/// attendance meanwhile. Needs the administrator signed in and the internet.
/// </summary>
public sealed class EnrollmentService
{
    private readonly PressRouter _router;
    private readonly DeviceManager _devices;
    private readonly TemplateLibrary _library;
    private readonly IErpClient _erp;
    private readonly AdminSession _session;
    private readonly IConnectorStore _store;
    private readonly SettingsProvider _settings;
    private readonly SyncEngine? _sync;
    private readonly ILogger _log;

    public EnrollmentService(PressRouter router, DeviceManager devices, TemplateLibrary library, IErpClient erp, AdminSession session, IConnectorStore store, SettingsProvider settings, ILogger<EnrollmentService>? log = null, SyncEngine? sync = null)
    {
        _router = router;
        _devices = devices;
        _library = library;
        _erp = erp;
        _session = session;
        _store = store;
        _settings = settings;
        _sync = sync;
        _log = (ILogger?)log ?? NullLogger.Instance;
    }

    /// <summary>How long to wait for each press.</summary>
    public TimeSpan PressTimeout { get; set; } = TimeSpan.FromSeconds(60);

    /// <summary>How long the quick check waits for the server when the sync says there is no connection.</summary>
    public TimeSpan ConnectionCheckTimeout { get; set; } = TimeSpan.FromSeconds(10);

    /// <summary>Said before any press when there is no internet: the presses would only be thrown away at the end.</summary>
    public const string NeedsInternetMessage = "Enrolling needs the internet: connect first. Attendance scans still work offline.";

    /// <summary>
    /// The sync's last try found no way to Daffodils ERP (no internet, a network in the way, a
    /// certificate refused): the Enrol page says so before anyone presses a finger. Null when
    /// enrolling can go ahead.
    /// </summary>
    public string? OfflineNow => _sync?.Status is { State: ConnectionState.Offline, ErrorKind: ErpErrorKind.Offline or ErpErrorKind.Blocked or ErpErrorKind.Clock } ? NeedsInternetMessage : null;

    /// <summary>
    /// Whether enrolling would fail for want of a connection. The sync's status may be a minute
    /// old (the internet just came back), so the server is asked once before saying no.
    /// </summary>
    private async Task<string?> NoConnectionAsync(CancellationToken ct)
    {
        if (OfflineNow is null) return null;
        try
        {
            using var quick = CancellationTokenSource.CreateLinkedTokenSource(ct);
            quick.CancelAfter(ConnectionCheckTimeout);
            await _erp.CheckHealthAsync(quick.Token).ConfigureAwait(false);
            _sync?.Trigger();
            return null;
        }
        catch (ErpException e) when (e.Kind is ErpErrorKind.Blocked or ErpErrorKind.Clock)
        {
            return $"{e.Message} Enrolling needs a working connection to Daffodils ERP. Attendance scans still work offline.";
        }
        catch (ErpException)
        {
            return NeedsInternetMessage;
        }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        {
            return NeedsInternetMessage;
        }
    }

    public async Task<EnrollmentOutcome> EnrollAsync(EnrollmentRequest req, IProgress<EnrollmentProgress>? progress, CancellationToken ct)
    {
        if (req.Finger is < 0 or > 9) return new EnrollmentOutcome(EnrollmentResult.ServerRefused, "Choose the finger.");
        var student = req.PersonKind == "student";
        if (!req.ConsentConfirmed || (student && (string.IsNullOrWhiteSpace(req.ConsentBy) || string.IsNullOrWhiteSpace(req.ConsentRelation))))
        {
            return new EnrollmentOutcome(EnrollmentResult.ConsentMissing, student
                ? "A parent or guardian must agree before a student's fingerprint is kept: enter who agreed and tick the box."
                : "The staff member must agree before their fingerprint is kept: tick the box.");
        }
        if (!_session.IsSignedIn) return new EnrollmentOutcome(EnrollmentResult.SignInEnded, "Sign in as the school's administrator first.");
        if (!_devices.Status.IsConnected) return new EnrollmentOutcome(EnrollmentResult.NoReader, "The fingerprint reader is not connected: plug it in and wait until it shows Connected.");
        // Told before the three presses, not after them (they would be thrown away).
        string? offline;
        try { offline = await NoConnectionAsync(ct).ConfigureAwait(false); }
        catch (OperationCanceledException) when (ct.IsCancellationRequested) { return new EnrollmentOutcome(EnrollmentResult.Cancelled, "Cancelled. Nothing was saved."); }
        if (offline is not null) return new EnrollmentOutcome(EnrollmentResult.Offline, offline);

        int samples, threshold;
        string format;
        try
        {
            (samples, threshold, format) = await _devices.RunAsync(d => (d.EnrollmentSamples, d.MatchThreshold, d.TemplateFormat), ct).ConfigureAwait(false);
        }
        catch (FingerprintDeviceException e)
        {
            return new EnrollmentOutcome(EnrollmentResult.NoReader, e.Message);
        }

        var presses = Channel.CreateUnbounded<FingerPress>();
        IDisposable hold;
        try { hold = _router.BeginExclusive(presses.Writer, $"{req.PersonName}'s enrolment"); }
        catch (InvalidOperationException e) { return new EnrollmentOutcome(EnrollmentResult.Cancelled, e.Message); }

        using (hold)
        using (var watch = new ReaderWatch(_devices))
        {
            var taken = new List<byte[]>();
            var finger = Fingers.Name(req.Finger).ToLowerInvariant();
            progress?.Report(new EnrollmentProgress(EnrollmentStep.WaitingForFinger, 0, samples, $"Press {req.PersonName}'s {finger} on the reader."));
            while (taken.Count < samples)
            {
                FingerPress press;
                using (var wait = CancellationTokenSource.CreateLinkedTokenSource(ct, watch.Lost))
                {
                    wait.CancelAfter(PressTimeout);
                    try { press = await presses.Reader.ReadAsync(wait.Token).ConfigureAwait(false); }
                    catch (OperationCanceledException) when (ct.IsCancellationRequested)
                    {
                        return new EnrollmentOutcome(EnrollmentResult.Cancelled, "Cancelled. Nothing was saved.");
                    }
                    catch (OperationCanceledException) when (watch.IsLost)
                    {
                        return new EnrollmentOutcome(EnrollmentResult.NoReader, ReaderWatch.LostMessage);
                    }
                    catch (OperationCanceledException)
                    {
                        return new EnrollmentOutcome(EnrollmentResult.TimedOut, "Nobody pressed the finger for a minute: start again. Nothing was saved.");
                    }
                }
                if (press.Outcome == CaptureOutcome.PoorQuality || press.Template is null)
                {
                    progress?.Report(new EnrollmentProgress(EnrollmentStep.PoorQuality, taken.Count, samples, press.Message ?? "That press was not clear: press the finger flat and still, covering the reader."));
                    continue;
                }
                var t = press.Template;
                try
                {
                    if (taken.Count == 0)
                    {
                        // One finger, one person: is it kept for anyone already?
                        var who = await _library.IdentifyAsync(t, ct).ConfigureAwait(false);
                        if (who is not null)
                        {
                            var sameSlot = who.Person.Kind == req.PersonKind && who.Person.PersonId == req.PersonId && IsFinger(who.TemplateId, req.Finger);
                            if (!(sameSlot && req.Replace))
                            {
                                _ = _devices.RunAsync(d => d.Signal(false));
                                var mine = who.Person.Kind == req.PersonKind && who.Person.PersonId == req.PersonId;
                                if (Visitors.VisitorFingerService.IsVisitor(who.Person))
                                {
                                    return new EnrollmentOutcome(EnrollmentResult.DuplicateFinger,
                                        $"This finger is kept as a visitor's ({who.Person.Name}, Visitor Desk). A finger can belong to one person only: an administrator removes it on the Visitor Desk (open the visit, Remove fingerprint), then enrol again.", null, who.Person);
                                }
                                return new EnrollmentOutcome(EnrollmentResult.DuplicateFinger, mine
                                    ? $"This finger is already enrolled for {req.PersonName}{(sameSlot ? "" : " as another finger")}. Choose Re-enrol to replace it, or enrol a different finger."
                                    : $"This finger is already enrolled for {who.Person.Name}. A finger can belong to one person only.", null, who.Person);
                            }
                        }
                    }
                    else
                    {
                        var score = await _devices.RunAsync(d => d.Match(taken[0], t), ct).ConfigureAwait(false);
                        _log.LogInformation("Enrolment press {Press} of {Of}: match with the first press scored {Score} (needs {Threshold})", taken.Count + 1, samples, score, threshold);
                        if (score < threshold)
                        {
                            _ = _devices.RunAsync(d => d.Signal(false));
                            progress?.Report(new EnrollmentProgress(EnrollmentStep.DifferentFinger, taken.Count, samples, $"That did not match the first press. Press the same finger ({finger}) again."));
                            continue;
                        }
                    }
                }
                catch (FingerprintDeviceException e)
                {
                    return new EnrollmentOutcome(EnrollmentResult.NoReader, $"{e.Message} Nothing was saved.");
                }
                taken.Add(t);
                _ = _devices.RunAsync(d => d.Signal(true));
                if (taken.Count < samples)
                    progress?.Report(new EnrollmentProgress(EnrollmentStep.PressAgain, taken.Count, samples, $"Good. Lift the finger and press it again ({taken.Count} of {samples} done)."));
            }

            progress?.Report(new EnrollmentProgress(EnrollmentStep.Saving, samples, samples, "Saving the fingerprint in Daffodils ERP…"));
            byte[] template;
            try { template = await _devices.RunAsync(d => d.CreateEnrollmentTemplate(taken), ct).ConfigureAwait(false); }
            catch (FingerprintDeviceException e)
            {
                _log.LogWarning("Enrolment merge failed: {Kind} {Code}", e.Kind, e.SdkCode);
                return new EnrollmentOutcome(EnrollmentResult.MergeFailed, $"{e.Message} Start again, pressing the finger flat and still each time.");
            }

            EnrolResult saved;
            try
            {
                var token = await _session.GetAccessTokenAsync(ct).ConfigureAwait(false);
                var consent = student
                    ? new ConsentRequest(req.ConsentBy?.Trim(), req.ConsentRelation, req.ConsentConfirmed)
                    : new ConsentRequest(req.ConsentBy?.Trim(), "self", req.ConsentConfirmed);
                saved = await _erp.EnrolAsync(token, _settings.Current.DeviceId,
                    new EnrolRequest(req.PersonKind, req.PersonId, req.Finger, Convert.ToBase64String(template), format, consent, req.Replace), ct).ConfigureAwait(false);
            }
            catch (ErpException e) when (e.Code == "enrolled")
            {
                return new EnrollmentOutcome(EnrollmentResult.AlreadyEnrolled, e.Message);
            }
            catch (ErpException e) when (e.Code == "consent")
            {
                return new EnrollmentOutcome(EnrollmentResult.ConsentMissing, e.Message);
            }
            catch (ErpException e) when (e.Kind == ErpErrorKind.Unauthorized)
            {
                _session.Expired();
                return new EnrollmentOutcome(EnrollmentResult.SignInEnded, "Your sign-in has ended: sign in again and enrol again. Nothing was saved.");
            }
            catch (ErpException e) when (e.IsTransient)
            {
                return new EnrollmentOutcome(EnrollmentResult.Offline, $"{e.Message} Enrolling needs the internet: nothing was saved, try again when online.");
            }
            catch (ErpException e)
            {
                return new EnrollmentOutcome(EnrollmentResult.ServerRefused, e.Message);
            }

            // Ready for attendance at once, on this computer.
            var person = new LocalPerson(saved.Pin, req.PersonKind, req.PersonId, saved.Person?.Name ?? req.PersonName, saved.Person?.Code ?? "", saved.Person?.ClassName ?? "", saved.Person?.SectionName ?? "");
            var local = new LocalTemplate(saved.TemplateId, saved.Pin, req.Finger, template, DateTimeOffset.UtcNow, format);
            try
            {
                var before = _store.RemoveTemplatesFor(req.PersonKind, req.PersonId, req.Finger);
                _store.UpsertTemplate(local, person);
                await _library.ApplyAsync(new[] { (local, person) }, before.Where(id => id != local.Id).ToList(), ct).ConfigureAwait(false);
            }
            catch (Exception e)
            {
                // Saved in IlmForge: the next sync brings it here anyway.
                _log.LogWarning(e, "Enrolled fingerprint not kept locally; the next sync brings it");
            }
            progress?.Report(new EnrollmentProgress(EnrollmentStep.Done, samples, samples, $"Saved: {person.Name}'s {finger}."));
            return new EnrollmentOutcome(EnrollmentResult.Saved, $"Saved: {person.Name}'s {finger}. A press on the reader now marks their attendance.", saved);
        }
    }

    private bool IsFinger(int templateId, int finger)
        => _store.TemplatesWithPeople(_library.Format).Any(x => x.Template.Id == templateId && x.Template.Finger == finger);

    /// <summary>Press once to check the reader works (set-up step 7): nothing is kept.</summary>
    public async Task<(bool Ok, string Message)> TestCaptureAsync(TimeSpan timeout, CancellationToken ct)
    {
        if (!_devices.Status.IsConnected) return (false, "The fingerprint reader is not connected.");
        var presses = Channel.CreateUnbounded<FingerPress>();
        IDisposable hold;
        try { hold = _router.BeginExclusive(presses.Writer, "the capture test"); }
        catch (InvalidOperationException e) { return (false, e.Message); }
        using (hold)
        using (var watch = new ReaderWatch(_devices))
        {
            using var wait = CancellationTokenSource.CreateLinkedTokenSource(ct, watch.Lost);
            wait.CancelAfter(timeout);
            try
            {
                var p = await presses.Reader.ReadAsync(wait.Token).ConfigureAwait(false);
                if (p.Outcome == CaptureOutcome.PoorQuality || p.Template is null) return (false, p.Message ?? "The press was not clear: press again, flat and still.");
                _ = _devices.RunAsync(d => d.Signal(true));
                return (true, $"The reader read the finger ({p.Template.Length} bytes of template). Nothing was kept.");
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested && watch.IsLost)
            {
                return (false, ReaderWatch.LostMessage);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return (false, "No finger was pressed. Press a finger on the reader within the time.");
            }
        }
    }

    /// <summary>Remove a person's fingerprints (one finger or all) from IlmForge and this computer.</summary>
    public async Task<RemoveResult> RemoveAsync(string kind, int personId, int? finger, bool withdraw, CancellationToken ct)
    {
        var token = await _session.GetAccessTokenAsync(ct).ConfigureAwait(false);
        var r = await _erp.RemoveFingersAsync(token, kind, personId, finger, withdraw, ct).ConfigureAwait(false);
        var removed = _store.RemoveTemplatesFor(kind, personId, finger);
        await _library.ApplyAsync(Array.Empty<(LocalTemplate, LocalPerson)>(), removed, ct).ConfigureAwait(false);
        return r;
    }
}
