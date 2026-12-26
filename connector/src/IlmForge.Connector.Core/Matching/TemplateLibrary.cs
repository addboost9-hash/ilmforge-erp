using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Storage;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Matching;

/// <summary>Whose finger was pressed.</summary>
public sealed record Identified(LocalPerson Person, int TemplateId, int Score);

/// <summary>
/// The school's fingerprints in the reader library's memory, so that a press
/// is matched on this computer (also with no internet), and the person each
/// one belongs to. Loaded whenever a reader is opened, and kept in step when
/// fingerprints are downloaded, enrolled or removed.
/// </summary>
public sealed class TemplateLibrary
{
    private readonly DeviceManager _devices;
    private readonly IConnectorStore _store;
    private readonly ILogger _log;
    private readonly object _gate = new();
    private Dictionary<int, LocalPerson> _byTemplate = new();

    public TemplateLibrary(DeviceManager devices, IConnectorStore store, ILogger<TemplateLibrary>? log = null)
    {
        _devices = devices;
        _store = store;
        _log = (ILogger?)log ?? NullLogger.Instance;
        _devices.Connected += (_, d) => LoadInto(d);
    }

    public event EventHandler? Changed;

    /// <summary>Fingerprints the reader library took.</summary>
    public int Loaded { get; private set; }

    /// <summary>Fingerprints the reader library refused (another algorithm, damaged).</summary>
    public int Failed { get; private set; }

    /// <summary>The template format of the open reader, or "reader" (ZKTeco) when none is open.</summary>
    public string Format => _devices.Status.Info?.TemplateFormat ?? "reader";

    private void LoadInto(IFingerprintDevice d)
    {
        var rows = _store.TemplatesWithPeople(d.TemplateFormat);
        d.ClearCache();
        var map = new Dictionary<int, LocalPerson>(rows.Count);
        var ok = 0;
        var bad = 0;
        foreach (var (t, p) in rows)
        {
            bool added;
            try { added = d.AddToCache(t.Id, t.Data); }
            catch (Exception e)
            {
                _log.LogWarning(e, "Fingerprint {Id} not loaded", t.Id);
                added = false;
            }
            if (added) { ok++; map[t.Id] = p; }
            else bad++;
        }
        lock (_gate) _byTemplate = map;
        Loaded = ok;
        Failed = bad;
        _log.LogInformation("Fingerprints loaded into the reader: {Ok} (refused {Bad})", ok, bad);
        Changed?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>Load everything again (after a restore, or when unsure).</summary>
    public Task ReloadAsync(CancellationToken ct = default)
        => _devices.Status.IsConnected ? _devices.RunAsync(LoadInto, ct) : Task.CompletedTask;

    /// <summary>Take in fingerprints that were downloaded or enrolled, and forget removed ones.</summary>
    public async Task ApplyAsync(IReadOnlyList<(LocalTemplate Template, LocalPerson Person)> changed, IReadOnlyCollection<int> removed, CancellationToken ct = default)
    {
        if (!_devices.Status.IsConnected)
        {
            // Loaded when a reader is opened.
            lock (_gate)
            {
                foreach (var id in removed) _byTemplate.Remove(id);
            }
            return;
        }
        try
        {
            await _devices.RunAsync(d =>
            {
                var fmt = d.TemplateFormat;
                var map = new Dictionary<int, LocalPerson>(_byTemplate);
                var ok = Loaded;
                var bad = Failed;
                foreach (var id in removed)
                {
                    if (map.Remove(id)) ok--;
                    d.RemoveFromCache(id);
                }
                foreach (var (t, p) in changed)
                {
                    if (!string.Equals(t.Format, fmt, StringComparison.Ordinal)) continue;
                    if (map.Remove(t.Id)) { ok--; d.RemoveFromCache(t.Id); }
                    if (d.AddToCache(t.Id, t.Data)) { map[t.Id] = p; ok++; }
                    else bad++;
                }
                lock (_gate) _byTemplate = map;
                Loaded = Math.Max(0, ok);
                Failed = bad;
            }, ct).ConfigureAwait(false);
            Changed?.Invoke(this, EventArgs.Empty);
        }
        catch (FingerprintDeviceException e) when (e.Kind == DeviceErrorKind.NoDevice)
        {
            // Unplugged meanwhile: everything is loaded when it is plugged in again.
        }
    }

    /// <summary>Whose finger this is (null: nobody whose fingerprint is loaded).</summary>
    public async Task<Identified?> IdentifyAsync(byte[] template, CancellationToken ct = default)
    {
        var loaded = Loaded;
        var r = await _devices.RunAsync(d => loaded == 0 ? IdentifyResult.NotFound : d.Identify(template), ct).ConfigureAwait(false);
        if (!r.Found)
        {
            _log.LogInformation("Finger not recognised among {Loaded} fingerprint(s)", loaded);
            return null;
        }
        LocalPerson? p;
        lock (_gate) _byTemplate.TryGetValue(r.Id, out p);
        p ??= _store.PersonForTemplate(r.Id);
        // Ids and scores only (never a template), to tune the reader on site.
        _log.LogInformation("Finger recognised: fingerprint #{Id}, score {Score}{Unknown}", r.Id, r.Score, p is null ? " (no person for it here)" : "");
        return p is null ? null : new Identified(p, r.Id, r.Score);
    }
}
