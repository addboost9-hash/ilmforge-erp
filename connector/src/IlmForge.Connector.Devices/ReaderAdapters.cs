using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Devices.Simulated;
using IlmForge.Connector.Devices.ZkTeco;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.Devices;

/// <summary>
/// The readers this version knows. To add a make: write an adapter against the
/// maker's official SDK (IFingerprintAdapter + IFingerprintDevice), test it on
/// the real reader, and add it here before the detection-only entry for it.
/// </summary>
public static class ReaderAdapters
{
    public static IReadOnlyList<IFingerprintAdapter> All(ILoggerFactory? logs = null) => new IFingerprintAdapter[]
    {
        new ZkTecoAdapter(logs?.CreateLogger<ZkTecoAdapter>()),
        DetectionOnlyAdapter.DigitalPersona(),
        DetectionOnlyAdapter.SecuGen(),
        new SimulatedAdapter(),
    };
}
