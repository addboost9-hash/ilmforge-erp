using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Attendance;

public enum ScanKind
{
    /// <summary>Saved here; being sent (or kept until the internet is back).</summary>
    Recorded,

    /// <summary>IlmForge marked it (present, late, checked out, already marked).</summary>
    Marked,

    /// <summary>IlmForge did not mark it (left the school, too old…).</summary>
    NotAccepted,

    /// <summary>The same person again within the debounce time: no new scan.</summary>
    AlreadyScanned,

    Unknown,
    PoorQuality,
    ReaderProblem,
    NotReady,

    /// <summary>A visitor's finger (kept by the Visitor Desk): visitors do not mark attendance.</summary>
    Visitor,
}

/// <summary>What the attendance screen shows after a press.</summary>
public sealed record ScanFeedback(
    ScanKind Kind,
    string Title,
    string Message,
    LocalPerson? Person,
    DateTimeOffset At,
    string? Status = null,
    string? EventId = null,
    bool Offline = false);

/// <summary>
/// A press on the reader, as attendance: whose finger it is (matched here, so
/// it works with no internet), then a scan written to this computer before the
/// screen says so, then sent to IlmForge, which marks it with the school's own
/// rules (present / late, check-in / check-out, the gap, staff shifts). The
/// same person pressing again within the debounce time is told "already
/// scanned" and no second scan is made.
/// </summary>
public sealed class AttendanceService
{
    private readonly TemplateLibrary _library;
    private readonly IConnectorStore _store;
    private readonly SettingsProvider _settings;
    private readonly SyncEngine _sync;
    private readonly DeviceManager _devices;
    private readonly TimeProvider _clock;
    private readonly ILogger _log;

    public AttendanceService(PressRouter router, TemplateLibrary library, IConnectorStore store, SettingsProvider settings, SyncEngine sync, DeviceManager devices, TimeProvider? clock = null, ILogger<AttendanceService>? log = null)
    {
        _library = library;
        _store = store;
        _settings = settings;
        _sync = sync;
        _devices = devices;
        _clock = clock ?? TimeProvider.System;
        _log = (ILogger?)log ?? NullLogger.Instance;
        router.AttendanceHandler = HandleAsync;
        router.PressedWhilePaused += (_, p) => OnPaused(p);
        _sync.EventResolved += (_, e) => OnResolved(e);
    }

    public event EventHandler<ScanFeedback>? Feedback;

    public ScanFeedback? Last { get; private set; }

    internal async Task HandleAsync(FingerPress press)
    {
        var s = _settings.Current;
        if (press.Outcome == CaptureOutcome.PoorQuality || press.Template is null)
        {
            Signal(false);
            Emit(new ScanFeedback(ScanKind.PoorQuality, "Poor scan", press.Message ?? "Press the finger again: flat, still and covering the reader.", null, press.At));
            return;
        }
        if (!s.IsPaired)
        {
            Emit(new ScanFeedback(ScanKind.NotReady, "Not set up yet", "This connector is not paired with Daffodils ERP: finish the set-up first.", null, press.At));
            return;
        }
        Identified? who;
        try { who = await _library.IdentifyAsync(press.Template).ConfigureAwait(false); }
        catch (FingerprintDeviceException ex)
        {
            Emit(new ScanFeedback(ScanKind.ReaderProblem, "Reader problem", ex.Message, null, press.At));
            return;
        }
        if (who is null)
        {
            Signal(false);
            var why = _library.Loaded == 0
                ? "No fingerprints are loaded yet: enrol people, or wait for the first sync with Daffodils ERP."
                : "Press again, flat and still. If it is still not recognised, ask the office to enrol this finger.";
            Emit(new ScanFeedback(ScanKind.Unknown, "Fingerprint not recognised", why, null, press.At));
            return;
        }

        var p = who.Person;
        if (Visitors.VisitorFingerService.IsVisitor(p))
        {
            // Kept so that the Visitor Desk finds them on their next visit; never attendance.
            Signal(false);
            Emit(new ScanFeedback(ScanKind.Visitor, "Visitor", $"{p.Name} is a visitor (kept by the Visitor Desk): visitors do not mark attendance. Check in at the desk.", p, press.At));
            return;
        }
        var last = _store.LastEventFor(p.Kind, p.PersonId);
        if (last is not null && press.At - last.OccurredAtUtc < TimeSpan.FromSeconds(Math.Clamp(s.DebounceSeconds, 5, 3600)) && press.At >= last.OccurredAtUtc)
        {
            Signal(true);
            var at = last.OccurredAtUtc.ToOffset(s.SchoolOffset).ToString("h:mm tt", System.Globalization.CultureInfo.InvariantCulture);
            Emit(new ScanFeedback(ScanKind.AlreadyScanned, "Already scanned", $"{p.Name} was scanned at {at}.", p, press.At, last.Status, last.EventId));
            return;
        }

        var e = new AttendanceEvent
        {
            EventId = Guid.NewGuid().ToString(),
            SchoolId = s.SchoolId!.Value,
            DeviceId = s.DeviceId!.Value,
            PersonKind = p.Kind,
            PersonId = p.PersonId,
            Pin = p.Pin,
            PersonName = p.Name,
            PersonCode = p.Code,
            ClassName = p.ClassName,
            SectionName = p.SectionName,
            OccurredAtUtc = press.At.ToUniversalTime(),
            // The time above is this computer's clock: how far off Daffodils ERP last found it goes
            // with the scan, so a scan kept offline is corrected by the clock as it was then.
            ClockOffsetSec = _sync.OffsetForScan(),
            Direction = s.Mode switch { AttendanceMode.CheckInOnly => "in", AttendanceMode.CheckOutOnly => "out", _ => null },
            Score = who.Score,
            State = EventState.Pending,
            CreatedAtUtc = _clock.GetUtcNow(),
        };
        try
        {
            _store.AddEvent(e);
        }
        catch (Exception ex)
        {
            _log.LogError(ex, "A scan could not be saved");
            Signal(false);
            Emit(new ScanFeedback(ScanKind.ReaderProblem, "Not saved", "The scan could not be saved on this computer. Press again; if it keeps failing, see Logs.", p, press.At));
            return;
        }
        Signal(true);
        // Said as it is: "sent when the internet is back" only when that is what waits.
        var (message, offline) = SyncAlerts.Recorded(_sync.Status);
        Emit(new ScanFeedback(ScanKind.Recorded, "Attendance recorded", message, p, press.At, null, e.EventId, offline));
        _sync.Trigger();
    }

    /// <summary>A press while the set-up runs: nothing is recorded, and the screen says why.</summary>
    private void OnPaused(FingerPress press)
    {
        Signal(false);
        Emit(new ScanFeedback(ScanKind.NotReady, "Set-up in progress", PausedMessage, null, press.At));
    }

    public const string PausedMessage = "Set-up in progress: attendance is paused.";

    private void OnResolved(AttendanceEvent e)
    {
        var p = new LocalPerson(e.Pin, e.PersonKind, e.PersonId, e.PersonName, e.PersonCode ?? "", e.ClassName ?? "", e.SectionName ?? "");
        var kind = e.State == EventState.Rejected ? ScanKind.NotAccepted : ScanKind.Marked;
        var title = e.State == EventState.Rejected
            ? "Not marked"
            : e.Result == "unlinked" ? "Kept for the office"
            : e.Action switch { "out" => "Checked out", "again" => "Already marked", _ => e.Status == "late" ? "Marked late" : "Marked present" };
        Emit(new ScanFeedback(kind, title, e.Message ?? "", p, e.OccurredAtUtc, e.Status, e.EventId));
    }

    private void Signal(bool ok)
    {
        if (!_devices.Status.IsConnected) return;
        _ = _devices.RunAsync(d => d.Signal(ok)).ContinueWith(t => _ = t.Exception, TaskContinuationOptions.OnlyOnFaulted);
    }

    private void Emit(ScanFeedback f)
    {
        Last = f;
        try { Feedback?.Invoke(this, f); }
        catch (Exception e) { _log.LogError(e, "A scan feedback handler failed"); }
    }
}
