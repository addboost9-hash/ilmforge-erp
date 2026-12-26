namespace IlmForge.Connector.Core.Devices;

/// <summary>
/// USB vendor ids of fingerprint reader makers. A reader is recognised by its
/// vendor id only: each maker has many models, and the product id says the
/// model, not whether the maker's library drives it.
/// </summary>
public static class KnownReaders
{
    /// <summary>ZKTeco (Live20R, SLK20R, ZK9500): driven by ZKTeco's libzkfp.dll.</summary>
    public const string ZKTeco = "1B55";

    /// <summary>DigitalPersona / HID (U.are.U 4500, 5100, 5300): detected; no adapter in this version.</summary>
    public const string DigitalPersona = "05BA";

    /// <summary>SecuGen (Hamster Pro 20, Hamster IV): detected; no adapter in this version.</summary>
    public const string SecuGen = "1162";

    private static readonly Dictionary<string, string> Names = new(StringComparer.OrdinalIgnoreCase)
    {
        [ZKTeco] = "ZKTeco",
        [DigitalPersona] = "DigitalPersona",
        [SecuGen] = "SecuGen",
    };

    public static string? VendorName(string vendorId) => Names.TryGetValue(vendorId, out var n) ? n : null;

    public static bool IsKnown(UsbDevice usb) => Names.ContainsKey(usb.VendorId);

    /// <summary>The message the specification asks for when a reader cannot be used.</summary>
    public const string NotSupportedMessage = "Fingerprint device is not supported. Please install the correct driver or SDK."
        + " This version works only with ZKTeco USB readers (Live20R, SLK20R, ZK9500); a DigitalPersona or SecuGen reader cannot be used, whatever driver is installed.";
}
