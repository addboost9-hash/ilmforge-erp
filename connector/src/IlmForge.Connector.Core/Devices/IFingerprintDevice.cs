namespace IlmForge.Connector.Core.Devices;

/// <summary>
/// One fingerprint reader, driven through its manufacturer's own library.
/// Every call is made from one thread (DeviceManager's), so an adapter does
/// not have to be thread-safe. Methods throw <see cref="FingerprintDeviceException"/>
/// with a message school staff can act on; they never return half-done work.
/// </summary>
public interface IFingerprintDevice : IDisposable
{
    /// <summary>Load and start the manufacturer's library.</summary>
    void Initialize();

    /// <summary>Open the reader (the first one plugged in).</summary>
    void Connect();

    /// <summary>Close the reader; the library stays loaded until Dispose.</summary>
    void Disconnect();

    bool IsConnected { get; }

    /// <summary>
    /// Look at the reader once, without waiting: the finger's template if one
    /// is on it, <see cref="CaptureOutcome.NoFinger"/> if not.
    /// </summary>
    CaptureResult CaptureFingerprint();

    DeviceInfo GetDeviceInformation();

    /// <summary>Connected, NotFound (unplugged) or Error.</summary>
    DeviceState CheckDeviceStatus();

    /// <summary>The template format the server keeps for this algorithm ("reader" for ZKTeco ZKFinger 10).</summary>
    string TemplateFormat { get; }

    /// <summary>How many presses of the same finger make one enrolment (3 for ZKTeco).</summary>
    int EnrollmentSamples { get; }

    /// <summary>The lowest <see cref="Match"/> score that means "the same finger".</summary>
    int MatchThreshold { get; }

    /// <summary>Join the presses of one finger into the template that is kept.</summary>
    byte[] CreateEnrollmentTemplate(IReadOnlyList<byte[]> samples);

    /// <summary>How alike two templates are: 0 or less is "not the same finger".</summary>
    int Match(byte[] first, byte[] second);

    /// <summary>Load a kept fingerprint into the library's memory, under an id.</summary>
    bool AddToCache(int id, byte[] template);

    void RemoveFromCache(int id);

    void ClearCache();

    /// <summary>Whose finger this is, among those loaded.</summary>
    IdentifyResult Identify(byte[] template);

    /// <summary>The reader's green or red light, where it has one.</summary>
    void Signal(bool success);
}

/// <summary>
/// A make of reader: which USB devices it drives, whether its library is
/// installed, and how to open one.
/// </summary>
public interface IFingerprintAdapter
{
    string Vendor { get; }

    /// <summary>For the screens: the make and the models it is written for.</summary>
    string Name { get; }

    /// <summary>The simulated reader for testing (never chosen by itself).</summary>
    bool IsSimulated { get; }

    /// <summary>Whether this adapter drives that USB device (by its vendor id).</summary>
    bool Supports(UsbDevice usb);

    SdkCheck CheckSdk();

    IFingerprintDevice Create();
}

/// <summary>The USB devices Windows sees (Win32_PnPEntity), for finding readers.</summary>
public interface IUsbScanner
{
    IReadOnlyList<UsbDevice> Scan();
}
