namespace IlmForge.Connector.Core.Devices;

/// <summary>Why a fingerprint reader could not be used.</summary>
public enum DeviceErrorKind
{
    None,
    NoDevice,
    DriverMissing,
    SdkMissing,
    SdkWrongArchitecture,
    Unsupported,
    Busy,
    AccessDenied,
    InitializationFailed,
    Timeout,
    Disconnected,
    CaptureFailed,
    Unknown,
}

/// <summary>A reader problem, with a message a school's staff can act on.</summary>
public sealed class FingerprintDeviceException : Exception
{
    public FingerprintDeviceException(DeviceErrorKind kind, string message, int? sdkCode = null, Exception? inner = null)
        : base(message, inner)
    {
        Kind = kind;
        SdkCode = sdkCode;
    }

    public DeviceErrorKind Kind { get; }

    /// <summary>The manufacturer library's own return code, for the diagnostic log.</summary>
    public int? SdkCode { get; }
}

/// <summary>A USB device as Windows lists it (Win32_PnPEntity).</summary>
public sealed record UsbDevice(string VendorId, string ProductId, string Name, string? Manufacturer, int ConfigManagerErrorCode, string DeviceId)
{
    /// <summary>Windows has a working driver for it (Device Manager shows no warning).</summary>
    public bool DriverOk => ConfigManagerErrorCode == 0;

    public string UsbId => $"{VendorId}:{ProductId}";
}

/// <summary>What the open reader says about itself.</summary>
public sealed record DeviceInfo(
    string Vendor,
    string Model,
    string? SerialNumber,
    int? Width,
    int? Height,
    int? Dpi,
    string Sdk,
    string TemplateFormat,
    bool Simulated)
{
    /// <summary>Make and model for people to read, without the make twice ("Simulated Simulated reader").</summary>
    public string DisplayName => Model.StartsWith(Vendor, StringComparison.OrdinalIgnoreCase) ? Model : $"{Vendor} {Model}".Trim();
}

public enum DeviceState
{
    Stopped,
    Searching,
    NotFound,
    DriverMissing,
    SdkMissing,
    Unsupported,
    Connecting,
    Connected,
    Busy,
    Error,
}

/// <summary>The reader's state as the screens show it.</summary>
public sealed record DeviceStatus(
    DeviceState State,
    string Message,
    DeviceInfo? Info = null,
    UsbDevice? Usb = null,
    string? Detail = null,
    DateTimeOffset At = default)
{
    public bool IsConnected => State == DeviceState.Connected;
}

/// <summary>Whether a manufacturer's library (SDK) is installed and usable from this program.</summary>
public sealed record SdkCheck(bool Available, string Message, string? LibraryPath = null, int? Bits = null, DeviceErrorKind Error = DeviceErrorKind.None);

public enum CaptureOutcome
{
    Captured,
    NoFinger,
    PoorQuality,
    Disconnected,
    Failed,
}

/// <summary>One look at the reader: a finger's template, nothing, or why not.</summary>
public sealed record CaptureResult(CaptureOutcome Outcome, byte[]? Template = null, int? SdkCode = null, string? Message = null)
{
    public static readonly CaptureResult None = new(CaptureOutcome.NoFinger);
}

/// <summary>The fingerprint found among those loaded into the reader library, by its id.</summary>
public sealed record IdentifyResult(bool Found, int Id, int Score)
{
    public static readonly IdentifyResult NotFound = new(false, 0, 0);
}

/// <summary>A finger pressed on the reader (one press, however long the finger stays).</summary>
public sealed record FingerPress(byte[]? Template, DateTimeOffset At, CaptureOutcome Outcome = CaptureOutcome.Captured, string? Message = null);
