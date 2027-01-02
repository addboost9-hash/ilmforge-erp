using System.Runtime.InteropServices;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Sync;

public enum ConnectionState
{
    NotPaired,
    Connecting,
    Online,
    Offline,

    /// <summary>The connector was removed in IlmForge: sign in to pair it again.</summary>
    Revoked,

    /// <summary>Switched off on the IlmForge website (Attendance Tracker → Fingerprint Machines → Machines).</summary>
    SwitchedOff,

    /// <summary>
    /// Paired, but the pairing key kept on this computer cannot be opened (an administrator
    /// reset the Windows password, or the data was copied from another computer): nothing is
    /// sent until it is paired again. Scans are kept.
    /// </summary>
    KeyUnreadable,
}

public sealed record SyncStatus(
    ConnectionState State,
    string Message,
    DateTimeOffset? LastSuccessUtc,
    DateTimeOffset? LastAttemptUtc,
    int Pending,
    int Rejected,
    string? LastError,
    int? ClockOffsetSec,
    UpdateInfo? Update,
    bool Syncing,
    ErpErrorKind? ErrorKind = null);

public sealed class SyncOptions
{
    public TimeSpan HelloEvery { get; init; } = TimeSpan.FromSeconds(60);
    public TimeSpan TemplatesEvery { get; init; } = TimeSpan.FromMinutes(30);
    public TimeSpan IdleWait { get; init; } = TimeSpan.FromSeconds(15);
    public TimeSpan BusyWait { get; init; } = TimeSpan.FromSeconds(3);
    public TimeSpan MaxOfflineWait { get; init; } = TimeSpan.FromSeconds(60);
    /// <summary>Scans per request: small enough that a slow database link answers well within the time limit.</summary>
    public int BatchSize { get; init; } = 25;
}

/// <summary>
/// Keeps the connector and IlmForge in step, in the background: says it is
/// alive (version, reader, scans waiting) and learns the school's rules,
/// downloads the fingerprints when they change, and sends the scans kept on
/// this computer, oldest first. With no internet everything waits and is
/// tried again (each scan later and later, up to ten minutes apart); a scan
/// is forgotten only once IlmForge has answered for it, and IlmForge receives
/// each scan once whatever is sent twice (its eventId).
/// </summary>
public sealed class SyncEngine : IDisposable
{
    private readonly IErpClient _erp;
    private readonly IConnectorStore _store;
    private readonly TemplateLibrary _library;
    private readonly SettingsProvider _settings;
    private readonly DeviceManager _devices;
    private readonly AppInfo _app;
    private readonly TimeProvider _clock;
    private readonly ILogger _log;
    private readonly SyncOptions _opt;
    private readonly SemaphoreSlim _cycle = new(1, 1);
    private readonly SemaphoreSlim _wake = new(0, 1);
    private readonly CancellationTokenSource _stop = new();
    private Task? _loop;
    private DateTimeOffset? _lastHello;
    private DateTimeOffset? _lastTemplates;
    private bool _templatesDue = true;
    private int _failures;
    private string? _revokedKey;
    private DateTimeOffset _lastPurge = DateTimeOffset.MinValue;
    private SyncStatus _status;

    public SyncEngine(IErpClient erp, IConnectorStore store, TemplateLibrary library, SettingsProvider settings, DeviceManager devices, AppInfo app, TimeProvider? clock = null, ILogger<SyncEngine>? log = null, SyncOptions? options = null)
    {
        _erp = erp;
        _store = store;
        _library = library;
        _settings = settings;
        _devices = devices;
        _app = app;
        _clock = clock ?? TimeProvider.System;
        _log = (ILogger?)log ?? NullLogger.Instance;
        _opt = options ?? new SyncOptions();
        _status = new SyncStatus(ConnectionState.Connecting, "Starting…", null, null, 0, 0, null, null, null, false);
    }

    public event EventHandler<SyncStatus>? StatusChanged;

    /// <summary>IlmForge answered for a scan (raised off the screen thread).</summary>
    public event EventHandler<AttendanceEvent>? EventResolved;

    /// <summary>Fingerprints were downloaded.</summary>
    public event EventHandler? TemplatesUpdated;

    public SyncStatus Status => _status;

    public void Start()
    {
        if (_loop is not null) return;
        _loop = Task.Run(() => LoopAsync(_stop.Token));
    }

    /// <summary>Sync soon (a new scan, the internet came back, Sync now).</summary>
    public void Trigger()
    {
        try { _wake.Release(); }
        catch (SemaphoreFullException) { }
    }

    /// <summary>Forget the "removed" state after pairing again, and sync everything at once.</summary>
    public void Repaired()
    {
        _revokedKey = null;
        _lastHello = null;
        _templatesDue = true;
        _failures = 0;
        Trigger();
    }

    /// <summary>The Sync now button: say hello, download fingerprints and send scans, now.</summary>
    public Task<bool> SyncNowAsync(CancellationToken ct = default) => CycleAsync(force: true, ct);

    private async Task LoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested)
        {
            try { await CycleAsync(false, ct).ConfigureAwait(false); }
            catch (OperationCanceledException) when (ct.IsCancellationRequested) { break; }
            catch (Exception e) { _log.LogError(e, "Sync cycle failed"); }
            var wait = _status.State switch
            {
                ConnectionState.Offline => TimeSpan.FromSeconds(Math.Min(_opt.MaxOfflineWait.TotalSeconds, 5 * Math.Pow(2, Math.Min(_failures, 4)))),
                ConnectionState.Online when _status.Pending > 0 => _opt.BusyWait,
                _ => _opt.IdleWait,
            };
            try { await _wake.WaitAsync(wait, ct).ConfigureAwait(false); }
            catch (OperationCanceledException) { break; }
        }
    }

    private async Task<bool> CycleAsync(bool force, CancellationToken ct)
    {
        await _cycle.WaitAsync(ct).ConfigureAwait(false);
        try
        {
            var s = _settings.Current;
            var key = _store.GetSecret(Secrets.DeviceKey);
            if (key is null && s.IsPaired && _store.SecretUnreadable(Secrets.DeviceKey))
            {
                SetStatus(ConnectionState.KeyUnreadable, KeyUnreadableText, syncing: false);
                return false;
            }
            if (key is null || !s.IsPaired)
            {
                SetStatus(ConnectionState.NotPaired, "Not paired with Daffodils ERP yet: finish the set-up.", syncing: false);
                return false;
            }
            if (_revokedKey == key && !force)
            {
                SetStatus(ConnectionState.Revoked, "This connector was removed on the Daffodils ERP website. Pair it again (Settings → Pair again); scans waiting here are kept.", syncing: false);
                return false;
            }
            _erp.BaseUri = ErpClient.NormalizeBaseUrl(s.ErpUrl);
            SetStatus(_status.State, _status.Message, syncing: true);
            var now = _clock.GetUtcNow();
            if (force || _lastHello is null || now - _lastHello >= _opt.HelloEvery) await HelloAsync(key, ct).ConfigureAwait(false);
            if (force || _templatesDue || _lastTemplates is null || now - _lastTemplates >= _opt.TemplatesEvery) await RefreshTemplatesAsync(key, ct).ConfigureAwait(false);
            await SendPendingAsync(key, force, ct).ConfigureAwait(false);
            _failures = 0;
            _revokedKey = null;
            Housekeeping();
            var connected = $"Connected to {_settings.Current.SchoolName ?? "Daffodils ERP"}.";
            SetStatus(ConnectionState.Online, _unreadableMissing > 0 ? $"{connected} {UnreadableText(_unreadableMissing)}" : connected, syncing: false, success: true);
            return true;
        }
        catch (ErpException e) when (e.Kind == ErpErrorKind.Revoked)
        {
            _revokedKey = _store.GetSecret(Secrets.DeviceKey);
            _log.LogWarning("Connector key refused: {Message}", e.Message);
            SetStatus(ConnectionState.Revoked, $"{e.Message} Scans waiting here are kept.", syncing: false, error: e.Message, kind: e.Kind);
            return false;
        }
        catch (ErpException e) when (e.Kind == ErpErrorKind.Forbidden)
        {
            SetStatus(ConnectionState.SwitchedOff, e.Message, syncing: false, error: e.Message, kind: e.Kind);
            return false;
        }
        catch (ErpException e)
        {
            _failures++;
            var kind = e.Kind;
            var text = e.Message;
            // A network in the way, on a computer whose clock the server found clearly off:
            // the clock is what to fix first (it is told with how far off it is).
            if (kind == ErpErrorKind.Blocked && SyncAlerts.ClockOff(_clockOffset) is not null)
            {
                kind = ErpErrorKind.Clock;
                text = ErpClient.ClockMessage;
            }
            // What was refused (the certificate's dates and issuer) goes to the log only.
            if (e.Kind is ErpErrorKind.Clock or ErpErrorKind.Blocked)
                _log.LogInformation("Sync not done ({Kind}): {Message} ({Detail})", kind, text, e.InnerException?.Message);
            else
                _log.LogInformation("Sync not done ({Kind}): {Message}", kind, text);
            var message = kind == ErpErrorKind.Clock ? $"{text} Scans are kept and sent once it is right."
                : kind == ErpErrorKind.Blocked ? $"{text} Scans are kept and sent later."
                : e.IsTransient ? $"Offline: {text} Scans are kept and sent later." : text;
            SetStatus(ConnectionState.Offline, message, syncing: false, error: text, kind: kind);
            return false;
        }
        catch (OperationCanceledException) when (ct.IsCancellationRequested)
        {
            throw;
        }
        catch (Exception e)
        {
            _failures++;
            _log.LogError(e, "Sync failed");
            SetStatus(ConnectionState.Offline, "Sync failed: see Logs. Scans are kept and sent later.", syncing: false, error: e.Message);
            return false;
        }
        finally
        {
            _cycle.Release();
        }
    }

    private async Task HelloAsync(string key, CancellationToken ct)
    {
        var st = _devices.Status;
        var info = st.Info;
        var counts = SafeCounts();
        var reader = new ReaderReport(
            info?.Vendor ?? (st.Usb is null ? null : KnownReaders.VendorName(st.Usb.VendorId)),
            info?.Model ?? st.Usb?.Name,
            info?.SerialNumber,
            info?.Sdk,
            st.IsConnected,
            info?.Simulated ?? false);
        // The clock sent, and the steady clock at that moment: the server's offset is measured against it.
        var sentAt = _clock.GetUtcNow();
        var sentTick = _clock.GetTimestamp();
        var req = new HelloRequest(Environment.MachineName, _app.Version, RuntimeInformation.OSDescription, reader, counts.Pending, counts.Rejected, _library.Loaded,
            st.IsConnected ? null : st.Message, sentAt);
        var h = await _erp.HelloAsync(key, req, ct).ConfigureAwait(false);
        _offsetKnown = h.ClockOffsetSec is int known ? new KnownOffset(known, sentAt, sentTick) : null;
        _lastHello = _clock.GetUtcNow();
        var s = _settings.Current;
        var sig = h.Templates?.Signature;
        if (sig is not null && sig != s.TemplatesSignature) _templatesDue = true;
        _settings.Update(x =>
        {
            if (h.School is not null) { x.SchoolId = h.School.Id; x.SchoolName = h.School.Name; }
            if (h.Device is not null) { x.DeviceId = h.Device.Id; x.DeviceName = h.Device.Name; x.CampusId = h.Device.CampusId; }
            if (h.Rules is not null) { x.Rules = h.Rules; x.TimeZone = h.Rules.TimeZone; }
        });
        _clockOffset = h.ClockOffsetSec;
        _update = h.Update?.Version is null ? null : h.Update;
        AddLog("hello", true, 0, 0, 0, SyncAlerts.ClockOff(_clockOffset) is { } off ? $"Connected. This computer's clock is {off}: set it right ({Help.ClockFix})." : "Connected.");
    }

    private int? _clockOffset;
    private UpdateInfo? _update;

    /// <summary>The offset of the last check-in of this run, with this computer's clock and the steady clock when it was measured.</summary>
    private sealed record KnownOffset(int Seconds, DateTimeOffset At, long Tick);

    private volatile KnownOffset? _offsetKnown;

    /// <summary>A clock moved by more than this since the check-in makes its offset unknown.</summary>
    internal static readonly TimeSpan ClockMovedBy = TimeSpan.FromSeconds(60);

    /// <summary>
    /// The clock offset to keep with a scan taken now: the one Daffodils ERP gave at the last
    /// check-in of this run (the server's time minus this computer's, in seconds), or null when
    /// none was given yet. Null too once this computer's clock was changed since (set right, or
    /// wrong): that offset is not true any more, and the server then uses the one it learns
    /// next. A change is seen by comparing the clock with the steady clock, which nobody sets.
    /// </summary>
    public int? OffsetForScan()
    {
        var k = _offsetKnown;
        if (k is null) return null;
        var moved = (_clock.GetUtcNow() - k.At) - _clock.GetElapsedTime(k.Tick);
        return moved.Duration() > ClockMovedBy ? null : k.Seconds;
    }

    /// <summary>What the sync says while the pairing key on this computer cannot be opened.</summary>
    public const string KeyUnreadableText = "The pairing key on this computer can't be read (the Windows password was reset, or the data was copied from another computer). Pair again in Settings; waiting scans are kept.";

    /// <summary>Fingerprints IlmForge lists but cannot read (its key changed) that this computer does not have.</summary>
    private int _unreadableMissing;

    private static int MissingHere(TemplatesResult res, IReadOnlyCollection<int> local) => res.Templates.Count(t => t.Data is null && !local.Contains(t.Id));

    /// <summary>What the sync status says while some fingerprints cannot be downloaded at all.</summary>
    public static string UnreadableText(int count)
        => $"{count} fingerprint(s) cannot be downloaded: Daffodils ERP cannot read them since its fingerprint key changed. Enrol those fingers again.";

    private async Task RefreshTemplatesAsync(string key, CancellationToken ct)
    {
        var format = _library.Format;
        var s = _settings.Current;
        var local = _store.TemplateIds(format);
        DateTimeOffset? since = local.Count > 0 && s.TemplatesFormat == format ? s.TemplatesSinceUtc : null;
        var res = await _erp.GetTemplatesAsync(key, format, since, ct).ConfigureAwait(false);
        // Listed without data but not here (the database was restored, or lost): everything again.
        // IlmForge also lists, without data, the fingerprints it cannot read itself (only after its
        // fingerprint key was lost or changed; they are counted in Unreadable). Those are not here
        // and never will be: downloading everything again for them would happen on every refresh.
        if (since is not null && MissingHere(res, local) > res.Unreadable)
            res = await _erp.GetTemplatesAsync(key, format, null, ct).ConfigureAwait(false);
        var unreadableMissing = Math.Min(res.Unreadable, MissingHere(res, local));
        if (unreadableMissing != _unreadableMissing)
        {
            if (unreadableMissing > 0)
                _log.LogWarning("Daffodils ERP cannot read {Count} fingerprint(s) this computer does not have (its fingerprint key changed); they are skipped", unreadableMissing);
            _unreadableMissing = unreadableMissing;
        }

        var people = new Dictionary<string, LocalPerson>(StringComparer.Ordinal);
        foreach (var p in res.People)
            people[p.Pin] = new LocalPerson(p.Pin, p.Kind, p.Id, p.Name, p.Code ?? "", p.ClassName ?? "", p.SectionName ?? "");
        var upserts = new List<LocalTemplate>();
        var keep = new HashSet<int>();
        var broken = 0;
        foreach (var t in res.Templates)
        {
            if (!people.ContainsKey(t.Pin)) continue;
            if (t.Data is null) { if (local.Contains(t.Id)) keep.Add(t.Id); continue; }
            byte[] data;
            try { data = Convert.FromBase64String(t.Data); }
            catch (FormatException) { broken++; continue; }
            upserts.Add(new LocalTemplate(t.Id, t.Pin, t.Finger, data, t.UpdatedAt, format));
            keep.Add(t.Id);
        }
        var removed = local.Where(id => !keep.Contains(id)).ToList();
        _store.ApplyTemplates(format, upserts, keep, people.Values);
        await _library.ApplyAsync(upserts.Select(t => (t, people[t.Pin])).ToList(), removed, ct).ConfigureAwait(false);
        _settings.Update(x =>
        {
            x.TemplatesSinceUtc = res.ServerTime;
            x.TemplatesSignature = res.Signature;
            x.TemplatesFormat = format;
        });
        _lastTemplates = _clock.GetUtcNow();
        _templatesDue = false;
        var msg = $"Fingerprints: {keep.Count} kept ({upserts.Count} new or changed, {removed.Count} removed).";
        if (broken + res.Unreadable > 0) msg += $" {broken + res.Unreadable} could not be read.";
        if (unreadableMissing > 0) msg += " " + UnreadableText(unreadableMissing);
        AddLog("fingerprints", true, 0, upserts.Count, removed.Count, msg);
        TemplatesUpdated?.Invoke(this, EventArgs.Empty);
    }

    private async Task SendPendingAsync(string key, bool force, CancellationToken ct)
    {
        // Sync now sends every scan waiting, also those whose next try is later.
        var everything = force;
        while (!ct.IsCancellationRequested)
        {
            var now = _clock.GetUtcNow();
            var due = _store.PendingDue(everything ? now.AddYears(10) : now, _opt.BatchSize);
            if (due.Count == 0) return;
            var dtos = due.Select(e => new EventDto(e.EventId, e.Pin, e.OccurredAtUtc, e.Direction, e.ClockOffsetSec)).ToList();
            IReadOnlyList<EventResult> results;
            try
            {
                results = await _erp.SendEventsAsync(key, dtos, ct).ConfigureAwait(false);
            }
            catch (ErpException e) when (e.IsTransient)
            {
                // Nothing was marked for certain: all of them are tried again.
                foreach (var ev in due) _store.MarkRetry(ev.EventId, e.Message, now + Backoff(ev.Attempts + 1));
                AddLog("scans", false, due.Count, 0, 0, e.Message);
                throw;
            }
            var byId = new Dictionary<string, EventResult>(StringComparer.Ordinal);
            foreach (var r in results) byId[r.EventId] = r;
            int accepted = 0, rejected = 0, retry = 0;
            foreach (var ev in due)
            {
                if (!byId.TryGetValue(ev.EventId, out var r))
                {
                    _store.MarkRetry(ev.EventId, "Daffodils ERP did not answer for this scan.", now + Backoff(ev.Attempts + 1));
                    retry++;
                    continue;
                }
                switch (r.Result)
                {
                    case "marked":
                    case "duplicate":
                    case "unlinked":
                        _store.MarkResult(ev.EventId, EventState.Synced, r.Result, r.Action, r.Status, r.Message, _clock.GetUtcNow());
                        accepted++;
                        break;
                    case "refused":
                    case "invalid":
                        _store.MarkResult(ev.EventId, EventState.Rejected, r.Result, r.Action, r.Status, r.Message, _clock.GetUtcNow());
                        rejected++;
                        break;
                    default:
                        _store.MarkRetry(ev.EventId, r.Message ?? "Daffodils ERP could not mark it now.", now + Backoff(ev.Attempts + 1));
                        retry++;
                        continue;
                }
                var done = _store.GetEvent(ev.EventId);
                if (done is not null)
                {
                    try { EventResolved?.Invoke(this, done); }
                    catch (Exception e) { _log.LogError(e, "A scan result handler failed"); }
                }
            }
            AddLog("scans", true, due.Count, accepted, rejected, $"Sent {due.Count}: {accepted} accepted, {rejected} not marked{(retry > 0 ? $", {retry} to try again" : "")}.");
            if (due.Count < _opt.BatchSize || retry == due.Count) return;
        }
    }

    /// <summary>Wait before trying a scan again: 10 s, 20 s, 40 s … up to 10 minutes.</summary>
    internal static TimeSpan Backoff(int attempts) => TimeSpan.FromSeconds(Math.Min(600, 5 * Math.Pow(2, Math.Clamp(attempts, 1, 7))));

    private void Housekeeping()
    {
        var now = _clock.GetUtcNow();
        if (now - _lastPurge < TimeSpan.FromHours(6)) return;
        _lastPurge = now;
        var days = Math.Clamp(_settings.Current.KeepFinishedDays, 7, 3650);
        try
        {
            var n = _store.PurgeFinished(now - TimeSpan.FromDays(days));
            if (n > 0) _log.LogInformation("Removed {Count} scans older than {Days} days that Daffodils ERP has", n, days);
        }
        catch (Exception e) { _log.LogWarning(e, "Clearing old scans failed"); }
    }

    private EventCounts SafeCounts()
    {
        try
        {
            var now = _clock.GetUtcNow();
            return _store.Counts(now.AddDays(-1), now);
        }
        catch (Exception e)
        {
            _log.LogWarning(e, "Counting scans failed");
            return new EventCounts(0, 0, 0, 0, 0);
        }
    }

    private void AddLog(string kind, bool ok, int sent, int accepted, int rejected, string message)
    {
        try { _store.AddSyncLog(new SyncLogEntry(_clock.GetUtcNow(), kind, ok, sent, accepted, rejected, message)); }
        catch (Exception e) { _log.LogWarning(e, "Writing the sync history failed"); }
    }

    private void SetStatus(ConnectionState state, string message, bool syncing, bool success = false, string? error = null, ErpErrorKind? kind = null)
    {
        var counts = SafeCounts();
        var now = _clock.GetUtcNow();
        var old = _status;
        _status = new SyncStatus(
            state,
            message,
            success ? now : old.LastSuccessUtc,
            syncing ? now : old.LastAttemptUtc,
            counts.Pending,
            counts.Rejected,
            success ? null : error ?? old.LastError,
            _clockOffset,
            _update,
            syncing,
            // What went wrong last (a wrong clock is told apart from no internet); cleared by a good sync.
            success ? null : kind ?? (error is null ? old.ErrorKind : null));
        try { StatusChanged?.Invoke(this, _status); }
        catch (Exception e) { _log.LogError(e, "A sync status handler failed"); }
    }

    public void Dispose()
    {
        _stop.Cancel();
        try { _loop?.Wait(TimeSpan.FromSeconds(5)); }
        catch (AggregateException) { }
        _stop.Dispose();
    }
}
