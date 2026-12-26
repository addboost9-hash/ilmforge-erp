using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Devices;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Devices.ZkTeco;

/// <summary>
/// ZKTeco USB readers (Live20R, SLK20R, ZK9500 and others of USB
/// vendor 1B55), through ZKTeco's libzkfp.dll. The library is NOT shipped
/// with the connector: it comes with ZKTeco's driver package (ZKFinger SDK),
/// which the school installs from ZKTeco (see docs/DEVICE-SETUP.md).
/// </summary>
public sealed class ZkTecoAdapter : IFingerprintAdapter
{
    public const string LibraryName = "libzkfp.dll";

    /// <summary>Set to the full path of libzkfp.dll to use one outside Windows\System32.</summary>
    public const string PathVariable = "ILMFORGE_ZKFP_DLL";

    private readonly ILogger _log;
    private readonly Func<IEnumerable<string>> _candidates;

    public ZkTecoAdapter(ILogger<ZkTecoAdapter>? log = null, Func<IEnumerable<string>>? candidates = null)
    {
        _log = (ILogger?)log ?? NullLogger.Instance;
        _candidates = candidates ?? DefaultCandidates;
    }

    public string Vendor => "ZKTeco";

    public string Name => "ZKTeco USB readers (Live20R, SLK20R, ZK9500) — ZKFinger SDK";

    public bool IsSimulated => false;

    public bool Supports(UsbDevice usb) => string.Equals(usb.VendorId, KnownReaders.ZKTeco, StringComparison.OrdinalIgnoreCase);

    public static IEnumerable<string> DefaultCandidates()
    {
        var env = Environment.GetEnvironmentVariable(PathVariable);
        if (!string.IsNullOrWhiteSpace(env)) yield return env.Trim().Trim('"');
        var root = Environment.GetFolderPath(Environment.SpecialFolder.Windows);
        yield return Path.Combine(root, "System32", LibraryName);
        yield return Path.Combine(root, "SysWOW64", LibraryName);
    }

    public SdkCheck CheckSdk()
    {
        var want = Environment.Is64BitProcess ? 64 : 32;
        string? wrong = null;
        int? wrongBits = null;
        foreach (var file in _candidates())
        {
            int bits;
            try { bits = PeFile.Bits(file); }
            catch (Exception e) when (e is IOException or UnauthorizedAccessException)
            {
                _log.LogWarning(e, "Could not read {File}", file);
                continue;
            }
            if (bits == 0) continue;
            if (bits != want)
            {
                wrong ??= file;
                wrongBits ??= bits;
                continue;
            }
            var problem = ZkFingerNative.Load(file);
            if (problem is not null)
            {
                _log.LogWarning("ZKFinger library not usable: {Problem}", problem);
                return new SdkCheck(false, $"The ZKTeco fingerprint library was found but could not be used: {problem} Reinstall ZKTeco's driver package (ZKFinger SDK).", file, bits, DeviceErrorKind.SdkMissing);
            }
            return new SdkCheck(true, $"ZKTeco fingerprint library found ({bits}-bit): {file}", file, bits);
        }
        if (wrong is not null)
        {
            return new SdkCheck(false,
                $"Only the {wrongBits}-bit ZKTeco driver is installed ({wrong}); this connector is {want}-bit and needs the {want}-bit libzkfp.dll in Windows\\System32. Install ZKFinger SDK for Windows, {(want == 64 ? "64-bit (x64)" : "32-bit (x86)")}, from the reader's CD or the seller. {Help.GuidePointer}",
                wrong, wrongBits, DeviceErrorKind.SdkWrongArchitecture);
        }
        return new SdkCheck(false,
            "ZKTeco's driver (ZKFinger SDK, 64-bit) is not installed on this computer. Install it from the reader's CD or the seller; the connector then finds the reader by itself. " + Help.GuidePointer,
            Error: DeviceErrorKind.SdkMissing);
    }

    public IFingerprintDevice Create() => new ZkTecoDevice(_log);
}

/// <summary>Reads whether a Windows DLL is 32- or 64-bit (its PE header), without loading it.</summary>
public static class PeFile
{
    /// <summary>64, 32, or 0 when the file is missing or not a Windows DLL.</summary>
    public static int Bits(string file)
    {
        if (!File.Exists(file)) return 0;
        using var fs = new FileStream(file, FileMode.Open, FileAccess.Read, FileShare.ReadWrite);
        var b = new byte[1024];
        var n = fs.Read(b, 0, b.Length);
        if (n < 64 || BitConverter.ToUInt16(b, 0) != 0x5A4D) return 0;
        var pe = BitConverter.ToInt32(b, 0x3C);
        if (pe < 0 || pe + 6 > n || BitConverter.ToUInt32(b, pe) != 0x00004550) return 0;
        var machine = BitConverter.ToUInt16(b, pe + 4);
        return machine switch
        {
            0x8664 => 64,
            0x014C => 32,
            _ => 0,
        };
    }
}
