using System.Collections.Concurrent;
using System.Text;
using IlmForge.Connector.Core.Devices;

namespace IlmForge.Connector.Devices.Simulated;

/// <summary>
/// SIMULATED READER — FOR DEVELOPMENT AND TESTING ONLY.
/// It reads no real fingerprints: a "finger" is a name typed on the Device
/// page (or queued by a test), and two presses match when the names are the
/// same. It is used only when "Use the simulated reader" is switched on, is
/// never chosen by itself, and reports itself as simulated to IlmForge, which
/// shows a red warning on the machine's card.
/// </summary>
public sealed class SimulatedAdapter : IFingerprintAdapter, ISimulatedDevice
{
    private readonly SimulatedState _state = new();
    private SimulatedDevice? _current;

    public string Vendor => "Simulated";

    public string Name => "Simulated reader (testing only — reads no real fingerprints)";

    public bool IsSimulated => true;

    public bool Supports(UsbDevice usb) => false;

    public SdkCheck CheckSdk() => new(true, "The simulated reader needs no library (testing only).");

    public IFingerprintDevice Create() => _current = new SimulatedDevice(_state);

    /// <summary>"Unplug" or "plug in" the simulated reader; kept while no reader is open.</summary>
    public void SetPlugged(bool plugged) => _state.Plugged = plugged;

    public void QueuePress(string finger) => _current?.QueuePress(finger);
}

/// <summary>Whether the simulated reader is "plugged in", shared by the readers the adapter opens.</summary>
public sealed class SimulatedState
{
    public volatile bool Plugged = true;
}

/// <summary>The simulated reader itself (see <see cref="SimulatedAdapter"/>).</summary>
public sealed class SimulatedDevice : IFingerprintDevice, ISimulatedDevice
{
    /// <summary>Every simulated template starts with this, so one can never pass for a real fingerprint.</summary>
    public const string Marker = "ILMFORGE-SIMULATED-FINGERPRINT-TESTING-ONLY";

    /// <summary>Queue this as a "finger" to simulate a press that cannot be read.</summary>
    public const string PoorPress = "!poor";

    private readonly ConcurrentQueue<string> _presses = new();
    private readonly Dictionary<int, string> _cache = new();
    private readonly Dictionary<string, int> _counts = new(StringComparer.Ordinal);
    private readonly SimulatedState _state;
    private bool _open;
    private bool _onReader;

    public SimulatedDevice(SimulatedState? state = null) => _state = state ?? new SimulatedState();

    public string TemplateFormat => "reader";

    public int EnrollmentSamples => 3;

    public int MatchThreshold => 1;

    public bool IsConnected => _open && _state.Plugged;

    public int LastSignal { get; private set; }

    public void QueuePress(string finger)
    {
        if (!string.IsNullOrWhiteSpace(finger)) _presses.Enqueue(finger.Trim());
    }

    public void SetPlugged(bool plugged) => _state.Plugged = plugged;

    public void Initialize() { }

    public void Connect()
    {
        if (!_state.Plugged) throw new FingerprintDeviceException(DeviceErrorKind.NoDevice, "The simulated reader is unplugged.");
        _open = true;
    }

    public void Disconnect() => _open = false;

    public CaptureResult CaptureFingerprint()
    {
        if (!_state.Plugged) return new CaptureResult(CaptureOutcome.Disconnected, Message: "The simulated reader was unplugged.");
        if (!_open) return new CaptureResult(CaptureOutcome.Disconnected, Message: "The simulated reader is not open.");
        // A press, then the finger is lifted (one look with nothing on the reader).
        if (_onReader)
        {
            _onReader = false;
            return CaptureResult.None;
        }
        if (!_presses.TryDequeue(out var finger)) return CaptureResult.None;
        _onReader = true;
        if (finger == PoorPress)
            return new CaptureResult(CaptureOutcome.PoorQuality, Message: "The finger could not be read clearly (simulated).");
        _counts[finger] = _counts.TryGetValue(finger, out var n) ? n + 1 : 1;
        return new CaptureResult(CaptureOutcome.Captured, Make(finger, $"press{_counts[finger]}"));
    }

    public static byte[] Make(string finger, string part)
        => Encoding.UTF8.GetBytes($"{Marker}|{finger}|{part}|".PadRight(96, '.'));

    /// <summary>The finger's name in a simulated template, or null for anything else.</summary>
    public static string? FingerOf(byte[] template)
    {
        var s = Encoding.UTF8.GetString(template);
        if (!s.StartsWith(Marker + "|", StringComparison.Ordinal)) return null;
        var parts = s.Split('|');
        return parts.Length >= 3 ? parts[1] : null;
    }

    public DeviceInfo GetDeviceInformation()
        => new("Simulated", "Simulated reader (testing only)", "SIMULATED", 256, 360, 500, "none (simulation)", TemplateFormat, true);

    public DeviceState CheckDeviceStatus() => _state.Plugged ? (_open ? DeviceState.Connected : DeviceState.NotFound) : DeviceState.NotFound;

    public byte[] CreateEnrollmentTemplate(IReadOnlyList<byte[]> samples)
    {
        if (samples.Count != EnrollmentSamples)
            throw new FingerprintDeviceException(DeviceErrorKind.CaptureFailed, "Three presses of the same finger are needed.");
        var f = FingerOf(samples[0]);
        if (f is null || samples.Any(s => FingerOf(s) != f))
            throw new FingerprintDeviceException(DeviceErrorKind.CaptureFailed, "The three presses could not be joined into one fingerprint. Press the same finger three times.", -22);
        return Make(f, "enrolled");
    }

    public int Match(byte[] first, byte[] second)
    {
        var a = FingerOf(first);
        return a is not null && a == FingerOf(second) ? 90 : 0;
    }

    public bool AddToCache(int id, byte[] template)
    {
        var f = FingerOf(template);
        if (id <= 0 || f is null) return false;
        _cache[id] = f;
        return true;
    }

    public void RemoveFromCache(int id) => _cache.Remove(id);

    public void ClearCache() => _cache.Clear();

    public int CacheCount => _cache.Count;

    public IdentifyResult Identify(byte[] template)
    {
        var f = FingerOf(template);
        if (f is null) return IdentifyResult.NotFound;
        foreach (var kv in _cache)
            if (kv.Value == f) return new IdentifyResult(true, kv.Key, 90);
        return IdentifyResult.NotFound;
    }

    public void Signal(bool success) => LastSignal = success ? 1 : -1;

    public void Dispose() => _open = false;
}
