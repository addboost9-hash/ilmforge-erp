using IlmForge.Connector.Core.Devices;

namespace IlmForge.Connector.Devices;

/// <summary>
/// A make of reader that is recognised when plugged in but that this version
/// of the connector cannot drive (DigitalPersona, SecuGen). It says so with
/// the required message, and whether the maker's library looks installed, so
/// the school knows what is missing. It calls nothing in the maker's library:
/// an adapter for one is written and tested against the real reader and its
/// official SDK before it is offered (see docs/ARCHITECTURE.md, "Adding a reader").
/// </summary>
public sealed class DetectionOnlyAdapter : IFingerprintAdapter
{
    private readonly string _vendorId;
    private readonly string[] _libraries;
    private readonly string _sdkName;

    public DetectionOnlyAdapter(string vendor, string vendorId, string sdkName, params string[] libraries)
    {
        Vendor = vendor;
        _vendorId = vendorId;
        _sdkName = sdkName;
        _libraries = libraries;
    }

    public static DetectionOnlyAdapter DigitalPersona() => new("DigitalPersona", KnownReaders.DigitalPersona, "DigitalPersona U.are.U SDK", "dpfpdd.dll", "dpfj.dll");

    public static DetectionOnlyAdapter SecuGen() => new("SecuGen", KnownReaders.SecuGen, "SecuGen FDx SDK Pro", "sgfplib.dll");

    public string Vendor { get; }

    public string Name => $"{Vendor} readers — recognised only (no adapter in this version)";

    public bool IsSimulated => false;

    public bool Supports(UsbDevice usb) => string.Equals(usb.VendorId, _vendorId, StringComparison.OrdinalIgnoreCase);

    public SdkCheck CheckSdk()
    {
        var system = Environment.GetFolderPath(Environment.SpecialFolder.System);
        var found = _libraries.Select(l => Path.Combine(system, l)).FirstOrDefault(File.Exists);
        var detail = found is not null
            ? $"{Vendor} readers are recognised, but this version of the Daffodils Biometric Connector has no {Vendor} adapter yet (the {_sdkName} is installed: {found}). Use a ZKTeco USB reader (Live20R, SLK20R, ZK9500), or ask Daffodils ERP support."
            : $"{Vendor} readers are recognised, but this version of the Daffodils Biometric Connector has no {Vendor} adapter yet (the {_sdkName} is not installed). Use a ZKTeco USB reader (Live20R, SLK20R, ZK9500), or ask Daffodils ERP support.";
        return new SdkCheck(false, detail, found, Error: DeviceErrorKind.Unsupported);
    }

    public IFingerprintDevice Create()
        => throw new FingerprintDeviceException(DeviceErrorKind.Unsupported, KnownReaders.NotSupportedMessage);
}
