using System.Management;
using System.Text.RegularExpressions;
using IlmForge.Connector.Core.Devices;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Devices;

/// <summary>
/// The USB devices Windows knows about (WMI, Win32_PnPEntity), with whether
/// each has a working driver: what Device Manager shows. Read-only; needs no
/// administrator rights.
/// </summary>
public sealed partial class WindowsUsbScanner : IUsbScanner
{
    private readonly ILogger _log;

    public WindowsUsbScanner(ILogger<WindowsUsbScanner>? log = null) => _log = (ILogger?)log ?? NullLogger.Instance;

    [GeneratedRegex(@"^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})", RegexOptions.IgnoreCase)]
    private static partial Regex UsbId();

    public IReadOnlyList<UsbDevice> Scan()
    {
        var rows = new List<UsbDevice>();
        var options = new System.Management.EnumerationOptions { Timeout = TimeSpan.FromSeconds(8), ReturnImmediately = false };
        using var searcher = new ManagementObjectSearcher(
            new ManagementScope(@"root\cimv2"),
            new ObjectQuery("SELECT DeviceID, Name, Manufacturer, ConfigManagerErrorCode FROM Win32_PnPEntity WHERE DeviceID LIKE 'USB%'"),
            options);
        using var results = searcher.Get();
        foreach (var o in results)
        {
            using (o)
            {
                var id = o["DeviceID"] as string;
                if (id is null) continue;
                var m = UsbId().Match(id);
                if (!m.Success) continue;
                var code = o["ConfigManagerErrorCode"] is uint c ? (int)c : 0;
                rows.Add(new UsbDevice(m.Groups[1].Value.ToUpperInvariant(), m.Groups[2].Value.ToUpperInvariant(),
                    o["Name"] as string ?? "USB device", o["Manufacturer"] as string, code, id));
            }
        }
        return Merge(rows);
    }

    /// <summary>
    /// One row per physical device: a device with several interfaces is
    /// listed once per interface (…&amp;MI_00); the device's own row is kept.
    /// </summary>
    public static IReadOnlyList<UsbDevice> Merge(IEnumerable<UsbDevice> rows)
        => rows.GroupBy(r => r.UsbId, StringComparer.OrdinalIgnoreCase)
            .Select(g => g.FirstOrDefault(r => !r.DeviceId.Contains("&MI_", StringComparison.OrdinalIgnoreCase)) ?? g.First())
            .ToList();
}
