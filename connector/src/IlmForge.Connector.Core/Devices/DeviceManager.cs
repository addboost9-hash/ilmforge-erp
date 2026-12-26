using System.Collections.Concurrent;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Devices;

public sealed class DeviceManagerOptions
{
    /// <summary>How often USB devices are listed while no reader is open (each listing asks Windows, which takes a moment).</summary>
    public TimeSpan SearchInterval { get; init; } = TimeSpan.FromSeconds(5);
    public TimeSpan StatusInterval { get; init; } = TimeSpan.FromSeconds(2.5);
    public TimeSpan PollInterval { get; init; } = TimeSpan.FromMilliseconds(40);
    public int FailedReadsBeforeLost { get; init; } = 50;

    /// <summary>
    /// The reader must look empty this long before the next press counts. A real
    /// finger can lose contact for a look or two while it rolls or is dry: without
    /// this, one press would count twice.
    /// </summary>
    public TimeSpan LiftTime { get; init; } = TimeSpan.FromMilliseconds(250);

    /// <summary>
    /// Unclear looks for this long, with no clear one, are told as a poor press
    /// while the finger is still down. Shorter runs of unclear looks are only told
    /// when the finger is lifted without a clear look: the first look as a finger
    /// lands is often unclear, and the next one clear.
    /// </summary>
    public TimeSpan PoorPressAfter { get; init; } = TimeSpan.FromSeconds(1.2);

    /// <summary>Status checks in a row that must find no reader before it is taken as unplugged.</summary>
    public int StatusMissesBeforeLost { get; init; } = 2;
}

/// <summary>A reader that tests and the simulated adapter can "press" and "unplug".</summary>
public interface ISimulatedDevice
{
    void QueuePress(string finger);
    void SetPlugged(bool plugged);
}

/// <summary>
/// Finds the fingerprint reader, opens it with the right adapter, watches it
/// and reads presses from it, on one thread of its own: every call into a
/// manufacturer's library is made from that thread, one at a time. A reader
/// that is unplugged, missing its driver or library, or in use by another
/// program is reported (<see cref="Status"/>) and looked for again: nothing
/// here throws to the screens, and the program never stops because of a
/// reader.
/// </summary>
public sealed class DeviceManager : IDisposable
{
    private readonly IReadOnlyList<IFingerprintAdapter> _adapters;
    private readonly IUsbScanner _usb;
    private readonly ILogger _log;
    private readonly DeviceManagerOptions _opt;
    private readonly BlockingCollection<Action> _work = new();
    private Thread? _thread;
    private volatile bool _running;
    private volatile bool _reconnect;
    private volatile bool _useSimulated;
    private IFingerprintDevice? _device;
    private DeviceStatus _status = new(DeviceState.Stopped, "The fingerprint reader is not started.");
    private IReadOnlyList<UsbDevice> _lastScan = Array.Empty<UsbDevice>();
    private readonly Dictionary<int, int> _codes = new();
    private bool _stuck;

    public DeviceManager(IEnumerable<IFingerprintAdapter> adapters, IUsbScanner usb, ILogger<DeviceManager>? log = null, DeviceManagerOptions? options = null)
    {
        _adapters = adapters.ToList();
        _usb = usb;
        _log = (ILogger?)log ?? NullLogger.Instance;
        _opt = options ?? new DeviceManagerOptions();
    }

    /// <summary>The reader's state changed (raised on the reader thread).</summary>
    public event EventHandler<DeviceStatus>? StatusChanged;

    /// <summary>A finger was pressed (raised on the reader thread: handlers must return at once).</summary>
    public event EventHandler<FingerPress>? FingerPressed;

    /// <summary>A reader was opened (raised on the reader thread, before any press): load the fingerprints into it.</summary>
    public event EventHandler<IFingerprintDevice>? Connected;

    public DeviceStatus Status => _status;

    public IReadOnlyList<UsbDevice> LastUsbScan => _lastScan;

    public IReadOnlyList<IFingerprintAdapter> Adapters => _adapters;

    public bool IsRunning => _running;

    /// <summary>Use the simulated reader (testing only) instead of looking for a real one.</summary>
    public bool UseSimulated
    {
        get => _useSimulated;
        set
        {
            if (_useSimulated == value) return;
            _useSimulated = value;
            _reconnect = true;
        }
    }

    public void Start()
    {
        if (_running) return;
        _running = true;
        _thread = new Thread(Loop) { IsBackground = true, Name = "Fingerprint reader" };
        _thread.Start();
    }

    public void Stop()
    {
        if (!_running) return;
        _running = false;
        try { _work.Add(() => { }); }
        catch (Exception e) when (e is ObjectDisposedException or InvalidOperationException) { }
        var t = _thread;
        if (t is not null && !t.Join(TimeSpan.FromSeconds(5)))
        {
            // A call into the reader's library is not coming back: leave the queue
            // to the thread (disposing it under the thread would end the program).
            _stuck = true;
            _log.LogWarning("The fingerprint reader's library did not answer within 5 seconds while stopping.");
        }
        _thread = null;
    }

    /// <summary>Close the reader and look for it again (the Reconnect reader button).</summary>
    public void Reconnect() => _reconnect = true;

    /// <summary>
    /// Run work on the open reader, on the reader thread. Fails with
    /// <see cref="DeviceErrorKind.NoDevice"/> if no reader is open.
    /// </summary>
    public Task<T> RunAsync<T>(Func<IFingerprintDevice, T> work, CancellationToken ct = default)
    {
        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        if (!_running)
        {
            tcs.SetException(new FingerprintDeviceException(DeviceErrorKind.NoDevice, "The fingerprint reader is not started."));
            return tcs.Task;
        }
        if (ct.CanBeCanceled) ct.Register(() => tcs.TrySetCanceled(ct));
        _work.Add(() =>
        {
            if (tcs.Task.IsCompleted) return;
            var d = _device;
            if (d is null || !d.IsConnected)
            {
                tcs.TrySetException(new FingerprintDeviceException(DeviceErrorKind.NoDevice, "The fingerprint reader is not connected."));
                return;
            }
            try { tcs.TrySetResult(work(d)); }
            catch (Exception e) { tcs.TrySetException(e); }
        });
        return tcs.Task;
    }

    public Task RunAsync(Action<IFingerprintDevice> work, CancellationToken ct = default)
        => RunAsync(d => { work(d); return true; }, ct);

    /// <summary>Press a finger on the simulated reader (testing only).</summary>
    public void SimulatePress(string finger) => _work.Add(() => { if (_device is ISimulatedDevice s) s.QueuePress(finger); });

    /// <summary>Unplug or plug the simulated reader (testing only).</summary>
    public void SimulatePlugged(bool plugged) => _work.Add(() =>
    {
        // The simulated adapter keeps the plugged state, also while no reader is open.
        if (_adapters.FirstOrDefault(a => a.IsSimulated) is ISimulatedDevice adapter) adapter.SetPlugged(plugged);
        else if (_device is ISimulatedDevice s) s.SetPlugged(plugged);
    });

    private void Loop()
    {
        var nextSearch = DateTimeOffset.MinValue;
        var nextCheck = DateTimeOffset.MinValue;
        // A press: the first clear look after the reader has been empty for
        // LiftTime. "armed" = the next clear look is a new press.
        var armed = true;
        DateTimeOffset? poorSince = null;
        string? poorMessage = null;
        int? poorCode = null;
        var lastContact = DateTimeOffset.MinValue;
        var failedReads = 0;
        var statusMisses = 0;
        int? lastFailCode = null;

        void RaisePoor(DateTimeOffset at)
        {
            _log.LogInformation("Unclear press (library code {Code})", poorCode);
            Raise(new FingerPress(null, at, CaptureOutcome.PoorQuality, poorMessage));
            poorSince = null;
        }

        SetStatus(new DeviceStatus(DeviceState.Searching, "Looking for the fingerprint reader…"));
        while (_running)
        {
            try
            {
                while (_work.TryTake(out var job)) RunJob(job);
                if (!_running) break;
                if (_reconnect)
                {
                    _reconnect = false;
                    CloseDevice();
                    SetStatus(new DeviceStatus(DeviceState.Searching, "Looking for the fingerprint reader…"));
                    nextSearch = DateTimeOffset.MinValue;
                }
                var now = DateTimeOffset.UtcNow;
                var device = _device;
                if (device is null)
                {
                    if (now >= nextSearch)
                    {
                        Search();
                        nextSearch = DateTimeOffset.UtcNow + _opt.SearchInterval;
                        armed = true;
                        poorSince = null;
                        failedReads = 0;
                        statusMisses = 0;
                        lastFailCode = null;
                    }
                    Wait(100);
                    continue;
                }
                if (now >= nextCheck)
                {
                    nextCheck = now + _opt.StatusInterval;
                    DeviceState st;
                    try { st = device.CheckDeviceStatus(); }
                    catch (Exception e) { _log.LogWarning(e, "Reader status check failed"); st = DeviceState.Error; }
                    if (st == DeviceState.Connected) statusMisses = 0;
                    else if (++statusMisses >= Math.Max(1, _opt.StatusMissesBeforeLost))
                    {
                        Lost("The fingerprint reader was unplugged or stopped answering. Plug it in again: it is found by itself.", $"status check: {st}, {statusMisses} time(s) in a row");
                        nextSearch = DateTimeOffset.UtcNow + TimeSpan.FromSeconds(1);
                        continue;
                    }
                    else _log.LogInformation("Reader status check found no reader ({State}); checking again before treating it as unplugged", st);
                }
                CaptureResult r;
                try { r = device.CaptureFingerprint(); }
                catch (FingerprintDeviceException e) when (e.Kind == DeviceErrorKind.Disconnected)
                {
                    Lost(e.Message);
                    continue;
                }
                catch (Exception e)
                {
                    r = new CaptureResult(CaptureOutcome.Failed, Message: e.Message);
                }
                switch (r.Outcome)
                {
                    case CaptureOutcome.Captured:
                        failedReads = 0;
                        lastContact = now;
                        // One finger on the reader is one press, however long it stays.
                        if (armed && r.Template is { Length: > 0 })
                        {
                            Raise(new FingerPress(r.Template, now));
                            armed = false;
                        }
                        poorSince = null;
                        break;
                    case CaptureOutcome.PoorQuality:
                        failedReads = 0;
                        lastContact = now;
                        if (armed)
                        {
                            if (poorSince is null)
                            {
                                poorSince = now;
                                poorMessage = r.Message;
                                poorCode = r.SdkCode;
                            }
                            else if (now - poorSince.Value >= _opt.PoorPressAfter)
                            {
                                RaisePoor(now);
                                armed = false;
                            }
                        }
                        break;
                    case CaptureOutcome.NoFinger:
                        failedReads = 0;
                        if (now - lastContact >= _opt.LiftTime)
                        {
                            // Lifted. Only unclear looks since it landed: a poor press.
                            if (armed && poorSince is not null) RaisePoor(now);
                            poorSince = null;
                            armed = true;
                        }
                        break;
                    case CaptureOutcome.Disconnected:
                        Lost(r.Message ?? "The fingerprint reader was unplugged.", r.SdkCode is int dc ? $"library code {dc}" : null);
                        continue;
                    default:
                        NoteCode(r);
                        lastFailCode = r.SdkCode;
                        // Anything else for about two seconds on end: the reader is gone
                        // (some library versions still count an unplugged reader).
                        if (++failedReads >= _opt.FailedReadsBeforeLost)
                        {
                            Lost("The fingerprint reader stopped answering. It is looked for again.", $"library code {lastFailCode?.ToString() ?? "none"}, {failedReads} looks in a row");
                            continue;
                        }
                        break;
                }
                Wait((int)_opt.PollInterval.TotalMilliseconds);
            }
            catch (Exception e)
            {
                _log.LogError(e, "Unexpected error in the reader loop");
                Thread.Sleep(500);
            }
        }
        CloseDevice();
        SetStatus(new DeviceStatus(DeviceState.Stopped, "The fingerprint reader is stopped."));
        try { while (_work.TryTake(out var job)) RunJob(job); }
        catch (ObjectDisposedException) { }
    }

    /// <summary>
    /// A library answer the connector does not expect: written to the log the
    /// first time (and every 500th time), so the code can be looked up.
    /// </summary>
    private void NoteCode(CaptureResult r)
    {
        var code = r.SdkCode ?? int.MinValue;
        _codes.TryGetValue(code, out var n);
        _codes[code] = ++n;
        if (n == 1 || n % 500 == 0)
            _log.LogWarning("Reader answered library code {Code} ({Count} time(s) so far): {Message}", r.SdkCode, n, r.Message);
    }

    private void Wait(int ms)
    {
        if (_work.TryTake(out var job, Math.Max(1, ms))) RunJob(job);
    }

    private void RunJob(Action job)
    {
        try { job(); }
        catch (Exception e) { _log.LogError(e, "Reader work failed"); }
    }

    private void Raise(FingerPress press)
    {
        try { FingerPressed?.Invoke(this, press); }
        catch (Exception e) { _log.LogError(e, "A press handler failed"); }
    }

    private void Search()
    {
        if (_useSimulated)
        {
            var sim = _adapters.FirstOrDefault(a => a.IsSimulated);
            if (sim is null)
            {
                SetStatus(new DeviceStatus(DeviceState.NotFound, "This build has no simulated reader."));
                return;
            }
            Open(sim, null);
            return;
        }

        IReadOnlyList<UsbDevice> usbs;
        try { usbs = _usb.Scan(); }
        catch (Exception e)
        {
            _log.LogWarning(e, "Listing USB devices failed");
            usbs = Array.Empty<UsbDevice>();
        }
        _lastScan = usbs;
        var readers = usbs.Where(KnownReaders.IsKnown).OrderByDescending(u => u.DriverOk).ToList();
        if (readers.Count == 0)
        {
            SetStatus(new DeviceStatus(DeviceState.NotFound, "No fingerprint reader is plugged in. Plug the USB reader into this computer: it is found by itself."));
            return;
        }
        var usb = readers[0];
        var vendor = KnownReaders.VendorName(usb.VendorId) ?? "unknown";
        if (!usb.DriverOk)
        {
            SetStatus(new DeviceStatus(
                DeviceState.DriverMissing,
                $"A {vendor} fingerprint reader is plugged in, but Windows has no working driver for it. Install the reader's driver from {vendor}, then unplug the reader and plug it in again. {Help.GuidePointer}",
                Usb: usb,
                Detail: $"Device Manager code {usb.ConfigManagerErrorCode} for {usb.Name} ({usb.UsbId})."));
            return;
        }
        var adapter = _adapters.FirstOrDefault(a => !a.IsSimulated && a.Supports(usb));
        if (adapter is null)
        {
            SetStatus(new DeviceStatus(DeviceState.Unsupported, KnownReaders.NotSupportedMessage, Usb: usb,
                Detail: $"{vendor} reader {usb.Name} ({usb.UsbId}): this version of the connector has no adapter for it."));
            return;
        }
        var sdk = adapter.CheckSdk();
        if (!sdk.Available)
        {
            var unsupported = sdk.Error == DeviceErrorKind.Unsupported;
            SetStatus(new DeviceStatus(unsupported ? DeviceState.Unsupported : DeviceState.SdkMissing,
                unsupported ? KnownReaders.NotSupportedMessage : sdk.Message, Usb: usb, Detail: sdk.Message));
            return;
        }
        Open(adapter, usb);
    }

    private void Open(IFingerprintAdapter adapter, UsbDevice? usb)
    {
        SetStatus(new DeviceStatus(DeviceState.Connecting, $"Connecting to the {adapter.Vendor} fingerprint reader…", Usb: usb));
        IFingerprintDevice? d = null;
        try
        {
            d = adapter.Create();
            d.Initialize();
            d.Connect();
            var info = d.GetDeviceInformation();
            _device = d;
            SetStatus(new DeviceStatus(DeviceState.Connected,
                info.Simulated ? "Simulated reader connected (testing only: no real fingerprints are read)." : $"{info.Vendor} {info.Model} connected.",
                info, usb));
            _log.LogInformation("Reader connected: {Reader} ({Sdk}) simulated={Simulated}", info.DisplayName, info.Sdk, info.Simulated);
            try { Connected?.Invoke(this, d); }
            catch (Exception e) { _log.LogError(e, "Loading fingerprints into the reader failed"); }
        }
        catch (FingerprintDeviceException e)
        {
            SafeDispose(d);
            _device = null;
            var state = e.Kind switch
            {
                DeviceErrorKind.Busy or DeviceErrorKind.AccessDenied => DeviceState.Busy,
                DeviceErrorKind.SdkMissing or DeviceErrorKind.SdkWrongArchitecture => DeviceState.SdkMissing,
                DeviceErrorKind.Unsupported => DeviceState.Unsupported,
                DeviceErrorKind.NoDevice => DeviceState.NotFound,
                _ => DeviceState.Error,
            };
            SetStatus(new DeviceStatus(state, e.Message, Usb: usb, Detail: e.SdkCode is int c ? $"Library code {c}" : null));
            _log.LogWarning("Reader not opened: {Kind} code={Code} {Message}", e.Kind, e.SdkCode, e.Message);
        }
        catch (Exception e)
        {
            SafeDispose(d);
            _device = null;
            SetStatus(new DeviceStatus(DeviceState.Error, "The fingerprint reader could not be started. See Logs for the details.", Usb: usb, Detail: e.Message));
            _log.LogError(e, "Reader not opened");
        }
    }

    private void Lost(string message, string? detail = null)
    {
        CloseDevice();
        SetStatus(new DeviceStatus(DeviceState.NotFound, message, Detail: detail));
        _log.LogWarning("Reader lost: {Message} ({Detail})", message, detail ?? "no detail");
    }

    private void CloseDevice()
    {
        var d = _device;
        _device = null;
        if (d is null) return;
        try { d.Disconnect(); }
        catch (Exception e) { _log.LogWarning(e, "Closing the reader failed"); }
        SafeDispose(d);
    }

    private void SafeDispose(IFingerprintDevice? d)
    {
        if (d is null) return;
        try { d.Dispose(); }
        catch (Exception e) { _log.LogWarning(e, "Releasing the reader library failed"); }
    }

    private void SetStatus(DeviceStatus s)
    {
        var old = _status;
        _status = s with { At = DateTimeOffset.UtcNow };
        if (old.State == s.State && old.Message == s.Message && old.Detail == s.Detail) return;
        try { StatusChanged?.Invoke(this, _status); }
        catch (Exception e) { _log.LogError(e, "A reader status handler failed"); }
    }

    public void Dispose()
    {
        Stop();
        if (!_stuck) _work.Dispose();
    }
}
