using System.Diagnostics;
using System.Threading.Channels;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Visitors;

/// <summary>What this computer's screen shows while the Visitor Desk reads a visitor's finger.</summary>
public sealed record VisitorCapture(bool Active, string Message, int Step = 0, int Of = 0, bool? Ok = null, string? VisitorName = null);

/// <summary>How a Visitor Desk request ended here.</summary>
public enum VisitorJobOutcome
{
    /// <summary>The finger is a visitor's who came before.</summary>
    Found,

    /// <summary>A new fingerprint (three presses joined) went to IlmForge.</summary>
    New,

    /// <summary>Could not be done (no reader, busy, a student's or staff member's finger, nobody pressed…).</summary>
    Failed,

    /// <summary>The desk cancelled it, or it ended on the server meanwhile.</summary>
    Stopped,
}

/// <summary>
/// A visitor's fingerprint for IlmForge's Visitor Desk. A browser cannot reach
/// a USB reader, so the desk asks IlmForge, and this connector (waiting for
/// such work all the time it is paired) takes the reader, asks the visitor to
/// press, and answers: the visitor whose finger it is (matched here, among the
/// visitors' fingerprints downloaded with everyone else's), or, for a new
/// visitor, the same finger pressed three times and joined into one template,
/// which IlmForge keeps with the visit when the desk saves it.
/// The reader belongs to the request while it runs, so the press is never
/// taken as attendance; a student's or staff member's finger is refused.
/// Nothing is kept on this computer: the visitor's fingerprint comes back with
/// the next download, once the desk has saved the visit.
/// </summary>
public sealed class VisitorFingerService : IDisposable
{
    /// <summary>The kind of person a visitor's fingerprint belongs to (pin V&lt;id&gt;).</summary>
    public const string VisitorKind = "visitor";

    private const string Purpose = "a visitor's fingerprint (Visitor Desk)";
    private readonly PressRouter _router;
    private readonly DeviceManager _devices;
    private readonly TemplateLibrary _library;
    private readonly IErpClient _erp;
    private readonly IConnectorStore _store;
    private readonly SettingsProvider _settings;
    private readonly ILogger _log;
    private readonly CancellationTokenSource _stop = new();
    private Task? _loop;

    public VisitorFingerService(PressRouter router, DeviceManager devices, TemplateLibrary library, IErpClient erp, IConnectorStore store, SettingsProvider settings, ILogger<VisitorFingerService>? log = null)
    {
        _router = router;
        _devices = devices;
        _library = library;
        _erp = erp;
        _store = store;
        _settings = settings;
        _log = (ILogger?)log ?? NullLogger.Instance;
    }

    public static bool IsVisitor(LocalPerson? p) => p is not null && string.Equals(p.Kind, VisitorKind, StringComparison.Ordinal);

    /// <summary>How long to wait for each press.</summary>
    public TimeSpan PressTimeout { get; set; } = TimeSpan.FromSeconds(60);

    /// <summary>While waiting for a press, how often to ask IlmForge whether the desk still wants it.</summary>
    public TimeSpan Heartbeat { get; set; } = TimeSpan.FromSeconds(8);

    /// <summary>The longest a request runs here (IlmForge ends it after three minutes).</summary>
    public TimeSpan MaxRun { get; set; } = TimeSpan.FromSeconds(170);

    /// <summary>How long IlmForge holds a request for work open.</summary>
    public TimeSpan PollWait { get; set; } = TimeSpan.FromSeconds(25);

    /// <summary>Between tries when not paired, offline or refused (grows with failures, up to a minute).</summary>
    public TimeSpan RetryWait { get; set; } = TimeSpan.FromSeconds(5);

    /// <summary>An IlmForge without the Visitor Desk's fingerprints: asked again after this long.</summary>
    public TimeSpan OldServerWait { get; set; } = TimeSpan.FromMinutes(10);

    public event EventHandler<VisitorCapture>? Changed;

    public VisitorCapture? Current { get; private set; }

    public void Start()
    {
        if (_loop is not null) return;
        _loop = Task.Run(() => LoopAsync(_stop.Token));
    }

    private async Task LoopAsync(CancellationToken ct)
    {
        var failures = 0;
        while (!ct.IsCancellationRequested)
        {
            var pause = TimeSpan.Zero;
            try
            {
                var s = _settings.Current;
                var key = _store.GetSecret(Secrets.DeviceKey);
                if (key is null || !s.IsPaired || !s.Setup.Completed)
                {
                    pause = TimeSpan.FromSeconds(15);
                }
                else
                {
                    _erp.BaseUri = ErpClient.NormalizeBaseUrl(s.ErpUrl);
                    var watch = Stopwatch.StartNew();
                    var job = await _erp.NextJobAsync(key, PollWait, ct).ConfigureAwait(false);
                    failures = 0;
                    if (job is not null) await RunAsync(key, job, ct).ConfigureAwait(false);
                    // Answered at once with nothing (a proxy that does not hold): not a busy loop.
                    else if (watch.Elapsed < TimeSpan.FromSeconds(1)) pause = RetryWait;
                }
            }
            catch (OperationCanceledException) when (ct.IsCancellationRequested)
            {
                break;
            }
            catch (ErpException e) when (e.Kind == ErpErrorKind.NotFound)
            {
                _log.LogInformation("This Daffodils ERP server does not ask for visitors' fingerprints yet (older version); asking again in {Minutes} min", OldServerWait.TotalMinutes);
                pause = OldServerWait;
            }
            catch (ErpException e) when (e.Kind is ErpErrorKind.Revoked or ErpErrorKind.Forbidden)
            {
                pause = TimeSpan.FromMinutes(2); // the sync shows why
            }
            catch (ErpException e)
            {
                failures++;
                _log.LogDebug("Visitor Desk work not asked for ({Kind}): {Message}", e.Kind, e.Message);
                pause = Backoff(failures);
            }
            catch (Exception e)
            {
                failures++;
                _log.LogWarning(e, "Asking Daffodils ERP for Visitor Desk work failed");
                pause = Backoff(failures);
            }
            if (pause <= TimeSpan.Zero) continue;
            try { await Task.Delay(pause, ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { break; }
        }
    }

    private TimeSpan Backoff(int failures)
        => TimeSpan.FromSeconds(Math.Min(60, RetryWait.TotalSeconds * Math.Pow(2, Math.Min(failures - 1, 4))));

    /// <summary>Read the visitor's finger for one request from the desk, and answer it.</summary>
    internal async Task<VisitorJobOutcome> RunAsync(string key, JobDto job, CancellationToken ct)
    {
        var id = job.Id.Length > 6 ? job.Id[..6] : job.Id;
        _log.LogInformation("Visitor Desk: reading a visitor's finger (request {Id}…)", id);
        using var run = CancellationTokenSource.CreateLinkedTokenSource(ct);
        run.CancelAfter(MaxRun);
        var computer = Environment.MachineName;

        if (!_devices.Status.IsConnected)
            return await FailAsync(key, job, $"The fingerprint reader on {computer} is not connected: plug it in, wait until the connector shows Connected, and read again.", ct).ConfigureAwait(false);

        int samples, threshold;
        string format;
        try
        {
            (samples, threshold, format) = await _devices.RunAsync(d => (d.EnrollmentSamples, d.MatchThreshold, d.TemplateFormat), run.Token).ConfigureAwait(false);
        }
        catch (FingerprintDeviceException e)
        {
            return await FailAsync(key, job, e.Message, ct).ConfigureAwait(false);
        }
        samples = Math.Clamp(samples, 1, 10);

        var presses = Channel.CreateUnbounded<FingerPress>();
        IDisposable hold;
        try { hold = _router.BeginExclusive(presses.Writer, Purpose); }
        catch (InvalidOperationException)
        {
            return await FailAsync(key, job, $"The reader on {computer} is busy with {_router.ExclusiveFor ?? "something else"}: read again when it is done.", ct).ConfigureAwait(false);
        }

        using (hold)
        using (var watch = new ReaderWatch(_devices))
        {
            try
            {
                var taken = new List<byte[]>();
                var message = "Ask the visitor to press a finger on the reader.";
                Announce(new VisitorCapture(true, message, 0, samples));
                if (!await ProgressAsync(key, job, 0, samples, message, run.Token).ConfigureAwait(false)) return Stopped();

                while (taken.Count < samples)
                {
                    // A press, asking IlmForge now and then whether the desk still wants it.
                    FingerPress? press = null;
                    var waiting = Stopwatch.StartNew();
                    while (press is null)
                    {
                        using var wait = CancellationTokenSource.CreateLinkedTokenSource(run.Token, watch.Lost);
                        wait.CancelAfter(Heartbeat);
                        try { press = await presses.Reader.ReadAsync(wait.Token).ConfigureAwait(false); }
                        catch (OperationCanceledException) when (ct.IsCancellationRequested) { throw; }
                        catch (OperationCanceledException) when (watch.IsLost)
                        {
                            return await FailAsync(key, job, "The fingerprint reader was unplugged or stopped answering: plug it in and read again.", ct).ConfigureAwait(false);
                        }
                        catch (OperationCanceledException) when (run.IsCancellationRequested)
                        {
                            return await FailAsync(key, job, "It took too long: read the finger again.", ct).ConfigureAwait(false);
                        }
                        catch (OperationCanceledException)
                        {
                            if (waiting.Elapsed >= PressTimeout)
                                return await FailAsync(key, job, "Nobody pressed a finger for a minute: read it again.", ct).ConfigureAwait(false);
                            if (!await ProgressAsync(key, job, taken.Count, samples, null, run.Token).ConfigureAwait(false)) return Stopped();
                        }
                    }

                    if (press.Outcome == CaptureOutcome.PoorQuality || press.Template is null)
                    {
                        Signal(false);
                        message = press.Message ?? "That press was not clear: press the finger flat and still, covering the reader.";
                        Announce(new VisitorCapture(true, message, taken.Count, samples));
                        if (!await ProgressAsync(key, job, taken.Count, samples, message, run.Token).ConfigureAwait(false)) return Stopped();
                        continue;
                    }

                    var t = press.Template;
                    if (taken.Count == 0)
                    {
                        // Whose finger: a visitor who came before, or someone enrolled for attendance?
                        var who = await _library.IdentifyAsync(t, run.Token).ConfigureAwait(false);
                        if (who is not null && IsVisitor(who.Person))
                        {
                            Signal(true);
                            _log.LogInformation("Visitor Desk: the finger is visitor #{Id}'s (score {Score})", who.Person.PersonId, who.Score);
                            return await EndAsync(key, job, new JobUpdate("found", VisitorId: who.Person.PersonId),
                                new VisitorCapture(false, $"Came before: {who.Person.Name}. Their details are on the desk.", Ok: true, VisitorName: who.Person.Name), VisitorJobOutcome.Found, ct).ConfigureAwait(false);
                        }
                        if (who is not null)
                        {
                            Signal(false);
                            var kind = who.Person.Kind == "staff" ? "staff" : "student";
                            return await FailAsync(key, job, $"This finger is enrolled for attendance ({who.Person.Name}, {kind}), so it is not kept as a visitor's.", ct).ConfigureAwait(false);
                        }
                    }
                    else
                    {
                        var score = await _devices.RunAsync(d => d.Match(taken[0], t), run.Token).ConfigureAwait(false);
                        _log.LogInformation("Visitor Desk press {Press} of {Of}: match with the first press scored {Score} (needs {Threshold})", taken.Count + 1, samples, score, threshold);
                        if (score < threshold)
                        {
                            Signal(false);
                            message = "That did not match the first press. Press the same finger again.";
                            Announce(new VisitorCapture(true, message, taken.Count, samples));
                            if (!await ProgressAsync(key, job, taken.Count, samples, message, run.Token).ConfigureAwait(false)) return Stopped();
                            continue;
                        }
                    }

                    taken.Add(t);
                    Signal(true);
                    if (taken.Count < samples)
                    {
                        message = $"Good. Lift the finger and press it again ({taken.Count} of {samples} done).";
                        Announce(new VisitorCapture(true, message, taken.Count, samples));
                        if (!await ProgressAsync(key, job, taken.Count, samples, message, run.Token).ConfigureAwait(false)) return Stopped();
                    }
                }

                Announce(new VisitorCapture(true, "Sending the fingerprint to Daffodils ERP…", samples, samples));
                var template = await _devices.RunAsync(d => d.CreateEnrollmentTemplate(taken), run.Token).ConfigureAwait(false);
                return await EndAsync(key, job, new JobUpdate("new", Template: Convert.ToBase64String(template), Format: format),
                    new VisitorCapture(false, "Fingerprint read: it is kept with the visit when the desk checks the visitor in.", Ok: true), VisitorJobOutcome.New, ct).ConfigureAwait(false);
            }
            catch (FingerprintDeviceException e)
            {
                _log.LogWarning("Visitor Desk: the reader failed: {Kind} {Code}", e.Kind, e.SdkCode);
                return await FailAsync(key, job, $"{e.Message} Read it again, pressing the finger flat and still each time.", ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) when (!ct.IsCancellationRequested)
            {
                return await FailAsync(key, job, "It took too long: read the finger again.", ct).ConfigureAwait(false);
            }
        }
    }

    /// <summary>Tell IlmForge how far it got: false when the desk does not want it any more.</summary>
    private async Task<bool> ProgressAsync(string key, JobDto job, int step, int of, string? message, CancellationToken ct)
    {
        try
        {
            var ack = await _erp.UpdateJobAsync(key, job.Id, new JobUpdate("progress", step, of, message), ct).ConfigureAwait(false);
            if (ack.Status == "taken") return true;
            _log.LogInformation("Visitor Desk: the request ended on the server ({Status})", ack.Status);
            return false;
        }
        catch (ErpException e) when (e.Kind == ErpErrorKind.NotFound)
        {
            return false;
        }
        catch (ErpException e)
        {
            // Offline for a moment: carry on; the answer at the end says if it still counts.
            _log.LogDebug("Visitor Desk progress not sent ({Kind})", e.Kind);
            return true;
        }
    }

    private Task<VisitorJobOutcome> FailAsync(string key, JobDto job, string message, CancellationToken ct)
    {
        _log.LogInformation("Visitor Desk: not read: {Message}", message);
        return EndAsync(key, job, new JobUpdate("failed", Message: message), new VisitorCapture(false, message, Ok: false), VisitorJobOutcome.Failed, ct);
    }

    /// <summary>The answer, tried a few times when the internet drops for a moment.</summary>
    private async Task<VisitorJobOutcome> EndAsync(string key, JobDto job, JobUpdate update, VisitorCapture screen, VisitorJobOutcome outcome, CancellationToken ct)
    {
        for (var attempt = 1; ; attempt++)
        {
            try
            {
                var ack = await _erp.UpdateJobAsync(key, job.Id, update, ct).ConfigureAwait(false);
                if (outcome != VisitorJobOutcome.Failed && ack.Status != "done")
                {
                    // IlmForge did not take it (cancelled meanwhile, or refused): say why.
                    var why = ack.Status == "failed" && !string.IsNullOrWhiteSpace(ack.Message) ? ack.Message! : "The Visitor Desk cancelled the request.";
                    Announce(new VisitorCapture(false, why, Ok: false));
                    return ack.Status == "failed" ? VisitorJobOutcome.Failed : VisitorJobOutcome.Stopped;
                }
                Announce(screen);
                return outcome;
            }
            catch (ErpException e) when (e.IsTransient && attempt < 3 && !ct.IsCancellationRequested)
            {
                try { await Task.Delay(TimeSpan.FromSeconds(2 * attempt), ct).ConfigureAwait(false); }
                catch (OperationCanceledException) { break; }
            }
            catch (ErpException e)
            {
                _log.LogWarning("Visitor Desk answer not sent ({Kind}): {Message}", e.Kind, e.Message);
                Announce(new VisitorCapture(false, $"Could not answer the Visitor Desk: {e.Message}", Ok: false));
                return VisitorJobOutcome.Failed;
            }
        }
        Announce(new VisitorCapture(false, "Could not answer the Visitor Desk.", Ok: false));
        return VisitorJobOutcome.Failed;
    }

    private VisitorJobOutcome Stopped()
    {
        Announce(new VisitorCapture(false, "The Visitor Desk cancelled the request.", Ok: null));
        return VisitorJobOutcome.Stopped;
    }

    private void Signal(bool ok)
    {
        if (!_devices.Status.IsConnected) return;
        _ = _devices.RunAsync(d => d.Signal(ok)).ContinueWith(t => _ = t.Exception, TaskContinuationOptions.OnlyOnFaulted);
    }

    private void Announce(VisitorCapture c)
    {
        Current = c;
        try { Changed?.Invoke(this, c); }
        catch (Exception e) { _log.LogError(e, "A Visitor Desk screen handler failed"); }
    }

    public void Dispose()
    {
        if (_stop.IsCancellationRequested) return;
        _stop.Cancel();
        try { _loop?.Wait(TimeSpan.FromSeconds(2)); }
        catch (AggregateException) { }
    }
}
