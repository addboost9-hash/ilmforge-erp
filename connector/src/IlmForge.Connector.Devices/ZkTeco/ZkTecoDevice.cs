using System.Text;
using IlmForge.Connector.Core.Devices;
using Microsoft.Extensions.Logging;
using N = IlmForge.Connector.Devices.ZkTeco.ZkFingerNative;

namespace IlmForge.Connector.Devices.ZkTeco;

/// <summary>
/// One ZKTeco USB reader through libzkfp.dll. Called from the reader thread
/// only (DeviceManager). The calls follow ZKTeco's own demo: Init, OpenDevice,
/// a fingerprint cache (CreateDBCache), AcquireFingerprint in a loop, three
/// presses merged by GenRegTemplate, MatchFinger and Identify.
/// </summary>
internal sealed class ZkTecoDevice : IFingerprintDevice
{
    private readonly ILogger _log;
    private bool _initialized;
    private IntPtr _dev;
    private IntPtr _db;
    private byte[] _image = Array.Empty<byte>();
    private readonly byte[] _tmp = new byte[N.TemplateBuffer];
    private DeviceInfo? _info;
    private int _light;
    private DateTime _lightOff = DateTime.MaxValue;

    public ZkTecoDevice(ILogger log) => _log = log;

    public string TemplateFormat => "reader";

    public int EnrollmentSamples => 3;

    /// <summary>ZKTeco's demo takes any MatchFinger score above 0 as the same finger.</summary>
    public int MatchThreshold => 1;

    public bool IsConnected => _dev != IntPtr.Zero;

    public void Initialize()
    {
        if (_initialized) return;
        if (!N.IsLoaded)
            throw new FingerprintDeviceException(DeviceErrorKind.SdkMissing, "The ZKTeco fingerprint library is not loaded. Install ZKTeco's driver package (ZKFinger SDK).");
        int r;
        try { r = N.ZKFPM_Init(); }
        catch (DllNotFoundException e) { throw new FingerprintDeviceException(DeviceErrorKind.SdkMissing, "The ZKTeco fingerprint library (libzkfp.dll) could not be found. Install ZKTeco's driver package (ZKFinger SDK).", inner: e); }
        catch (BadImageFormatException e) { throw new FingerprintDeviceException(DeviceErrorKind.SdkWrongArchitecture, "The ZKTeco fingerprint library is for a different kind of Windows (32/64-bit). Install the 64-bit ZKFinger SDK.", inner: e); }
        catch (EntryPointNotFoundException e) { throw new FingerprintDeviceException(DeviceErrorKind.SdkMissing, "The installed ZKTeco library is a different version from ZKFinger SDK 5.x. Install the current ZKFinger SDK from ZKTeco.", inner: e); }
        if (r != N.Ok && r != N.AlreadyInitialized)
            throw new FingerprintDeviceException(DeviceErrorKind.InitializationFailed, "The ZKTeco fingerprint library did not start. Unplug the reader, plug it in again, and press Reconnect reader.", r);
        _initialized = true;
        _db = N.ZKFPM_CreateDBCache();
        if (_db == IntPtr.Zero)
            throw new FingerprintDeviceException(DeviceErrorKind.InitializationFailed, "The ZKTeco fingerprint library gave no memory for fingerprints. Restart the computer and try again.");
    }

    public void Connect()
    {
        if (!_initialized) Initialize();
        if (_dev != IntPtr.Zero) return;
        var count = N.ZKFPM_GetDeviceCount();
        if (count <= 0)
            throw new FingerprintDeviceException(DeviceErrorKind.NoDevice, "The ZKTeco library sees no reader. Unplug the reader and plug it in again, into a USB port on the computer itself (not a hub). If Device Manager lists it under Biometric devices with a Windows driver, install ZKTeco's driver from the ZKFinger SDK instead.", count);
        _dev = N.ZKFPM_OpenDevice(0);
        if (_dev == IntPtr.Zero)
            throw new FingerprintDeviceException(DeviceErrorKind.Busy, "The fingerprint reader could not be opened. If another program is using it (ZKTeco's demo, ZKBio, Daffodils ERP Desktop's USB reader), close it; otherwise unplug the reader and plug it in again. It is tried again by itself.");
        int w = 0, h = 0, dpi = 0;
        try { N.ZKFPM_GetCaptureParamsEx(_dev, ref w, ref h, ref dpi); }
        catch (EntryPointNotFoundException) { }
        var px = (long)w * h;
        _image = new byte[px > 0 && px <= 4_000_000 ? (int)px : 1024 * 1024];
        var serial = ReadSerial();
        _info = new DeviceInfo("ZKTeco", ModelFor(w, h), serial, w > 0 ? w : null, h > 0 ? h : null, dpi > 0 ? dpi : null,
            $"ZKFinger SDK ({Path.GetFileName(N.LoadedFrom) ?? "libzkfp.dll"})", TemplateFormat, false);
        _log.LogInformation("ZKTeco reader opened: {W}x{H} {Dpi}dpi", w, h, dpi);
    }

    // The library does not say the model (the USB name Windows shows is kept
    // beside it in the status); only the image size is reported.
    private static string ModelFor(int w, int h)
        => w > 0 && h > 0 ? $"USB fingerprint reader ({w}×{h})" : "USB fingerprint reader";

    private string? ReadSerial()
    {
        try
        {
            var b = new byte[64];
            var n = b.Length;
            if (N.ZKFPM_GetParameters(_dev, N.ParamSerial, b, ref n) != N.Ok) return null;
            var len = 0;
            while (len < b.Length && len < n && b[len] != 0) len++;
            var s = Encoding.ASCII.GetString(b, 0, len).Trim();
            return s.Length > 0 ? s : null;
        }
        catch (EntryPointNotFoundException) { return null; }
    }

    public void Disconnect()
    {
        if (_dev == IntPtr.Zero) return;
        LightOff();
        try { N.ZKFPM_CloseDevice(_dev); }
        finally { _dev = IntPtr.Zero; }
    }

    public CaptureResult CaptureFingerprint()
    {
        if (_dev == IntPtr.Zero) return new CaptureResult(CaptureOutcome.Disconnected, Message: "The fingerprint reader is not open.");
        if (_light != 0 && DateTime.UtcNow >= _lightOff) LightOff();
        var size = _tmp.Length;
        var r = N.ZKFPM_AcquireFingerprint(_dev, _image, (uint)_image.Length, _tmp, ref size);
        if (r == N.Ok && size > 0 && size <= _tmp.Length)
        {
            var t = new byte[size];
            Array.Copy(_tmp, t, size);
            Array.Clear(_tmp);
            return new CaptureResult(CaptureOutcome.Captured, t);
        }
        return r switch
        {
            N.ErrCapture => CaptureResult.None,
            N.ErrExtract => new CaptureResult(CaptureOutcome.PoorQuality, SdkCode: r, Message: "The finger could not be read clearly. Clean the reader, press the finger flat and still, and try again."),
            N.ErrInvalidHandle or N.ErrNotOpened or N.ErrNoDevice => new CaptureResult(CaptureOutcome.Disconnected, SdkCode: r, Message: "The fingerprint reader was unplugged."),
            _ => new CaptureResult(CaptureOutcome.Failed, SdkCode: r, Message: $"The reader did not answer (library code {r})."),
        };
    }

    public DeviceInfo GetDeviceInformation()
        => _info ?? throw new FingerprintDeviceException(DeviceErrorKind.NoDevice, "The fingerprint reader is not open.");

    public DeviceState CheckDeviceStatus()
    {
        if (_dev == IntPtr.Zero) return DeviceState.NotFound;
        return N.ZKFPM_GetDeviceCount() > 0 ? DeviceState.Connected : DeviceState.NotFound;
    }

    public byte[] CreateEnrollmentTemplate(IReadOnlyList<byte[]> samples)
    {
        if (samples.Count != 3)
            throw new FingerprintDeviceException(DeviceErrorKind.CaptureFailed, "Three presses of the same finger are needed.");
        var reg = new byte[N.TemplateBuffer];
        var size = reg.Length;
        var r = N.ZKFPM_GenRegTemplate(_db, samples[0], samples[1], samples[2], reg, ref size);
        if (r != N.Ok || size <= 0 || size > reg.Length)
            throw new FingerprintDeviceException(DeviceErrorKind.CaptureFailed, "The three presses could not be joined into one fingerprint. Press the same finger three times, flat and still.", r);
        var done = new byte[size];
        Array.Copy(reg, done, size);
        Array.Clear(reg);
        return done;
    }

    public int Match(byte[] first, byte[] second)
        => N.ZKFPM_MatchFinger(_db, first, (uint)first.Length, second, (uint)second.Length);

    public bool AddToCache(int id, byte[] template)
        => id > 0 && N.ZKFPM_AddRegTemplateToDBCache(_db, (uint)id, template, (uint)template.Length) == N.Ok;

    public void RemoveFromCache(int id)
    {
        if (id > 0) N.ZKFPM_DelRegTemplateFromDBCache(_db, (uint)id);
    }

    public void ClearCache()
    {
        if (_db != IntPtr.Zero) N.ZKFPM_ClearDBCache(_db);
    }

    public IdentifyResult Identify(byte[] template)
    {
        int fid = 0, score = 0;
        var r = N.ZKFPM_Identify(_db, template, (uint)template.Length, ref fid, ref score);
        return r == N.Ok && fid > 0 ? new IdentifyResult(true, fid, score) : IdentifyResult.NotFound;
    }

    public void Signal(bool success)
    {
        if (_dev == IntPtr.Zero) return;
        var code = success ? N.ParamGreenLight : N.ParamRedLight;
        try
        {
            if (_light != 0 && _light != code) SetLight(_light, false);
            SetLight(code, true);
            _light = code;
            _lightOff = DateTime.UtcNow.AddMilliseconds(700);
        }
        catch (EntryPointNotFoundException) { }
    }

    private void LightOff()
    {
        if (_light == 0 || _dev == IntPtr.Zero) return;
        try { SetLight(_light, false); }
        catch (EntryPointNotFoundException) { }
        _light = 0;
        _lightOff = DateTime.MaxValue;
    }

    private void SetLight(int code, bool on)
    {
        var v = new byte[] { (byte)(on ? 1 : 0), 0, 0, 0 };
        N.ZKFPM_SetParameters(_dev, code, v, 4);
    }

    public void Dispose()
    {
        try { Disconnect(); }
        catch (Exception e) { _log.LogWarning(e, "Closing the ZKTeco reader failed"); }
        if (_db != IntPtr.Zero)
        {
            try { N.ZKFPM_CloseDBCache(_db); }
            catch (Exception e) { _log.LogWarning(e, "Freeing the fingerprint cache failed"); }
            _db = IntPtr.Zero;
        }
        if (_initialized)
        {
            // Started again on the next Connect: some library versions only see a
            // reader plugged in later once started again.
            try { N.ZKFPM_Terminate(); }
            catch (Exception e) { _log.LogWarning(e, "Stopping the ZKTeco library failed"); }
            _initialized = false;
        }
    }
}
