using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Devices;
using IlmForge.Connector.Devices.Simulated;
using IlmForge.Connector.Devices.ZkTeco;

namespace IlmForge.Connector.Tests;

/// <summary>
/// Finding the reader and every way it can fail, with fake USB lists and the
/// simulated reader. No real reader or ZKTeco library is used here.
/// </summary>
public class DeviceTests
{
    private static DeviceManager Manager(FakeUsb usb, params IFingerprintAdapter[] adapters)
        => new(adapters, usb, options: new DeviceManagerOptions
        {
            SearchInterval = TimeSpan.FromMilliseconds(50),
            StatusInterval = TimeSpan.FromMilliseconds(50),
            PollInterval = TimeSpan.FromMilliseconds(5),
            LiftTime = TimeSpan.Zero,
        });

    private static ZkTecoAdapter ZkWith(params string[] files) => new(candidates: () => files);

    [Fact]
    public async Task No_reader_plugged_in_is_reported()
    {
        var usb = new FakeUsb();
        usb.Devices.Add(FakeUsb.Device("046D", "C52B", name: "USB mouse"));
        using var m = Manager(usb, ZkWith());
        m.Start();
        await Wait.Until(() => m.Status.State == DeviceState.NotFound, "not found");
        Assert.Contains("No fingerprint reader is plugged in", m.Status.Message);
    }

    [Fact]
    public async Task A_reader_without_a_driver_is_reported()
    {
        var usb = new FakeUsb();
        usb.Devices.Add(FakeUsb.Device(KnownReaders.ZKTeco, code: 28, name: "Unknown device"));
        using var m = Manager(usb, ZkWith());
        m.Start();
        await Wait.Until(() => m.Status.State == DeviceState.DriverMissing, "driver missing");
        Assert.Contains("no working driver", m.Status.Message);
        Assert.Contains("28", m.Status.Detail);
    }

    [Fact]
    public async Task A_ZKTeco_reader_without_ZKTecos_library_is_reported()
    {
        using var dir = new TempDir();
        var usb = new FakeUsb();
        usb.Devices.Add(FakeUsb.Device(KnownReaders.ZKTeco, name: "ZKFinger Live20R"));
        using var m = Manager(usb, ZkWith(dir.File("System32-libzkfp.dll")));
        m.Start();
        await Wait.Until(() => m.Status.State == DeviceState.SdkMissing, "sdk missing");
        // Says what to install and where the help is, in words a school can follow.
        Assert.Contains("ZKFinger SDK, 64-bit", m.Status.Message);
        Assert.Contains("Open the setup guide", m.Status.Message);
    }

    [Fact]
    public void Only_a_32_bit_ZKTeco_library_is_reported_as_the_wrong_kind()
    {
        using var dir = new TempDir();
        var dll = dir.File("libzkfp.dll");
        WritePe(dll, Environment.Is64BitProcess ? (ushort)0x014C : (ushort)0x8664);
        var check = ZkWith(dll).CheckSdk();
        Assert.False(check.Available);
        Assert.Equal(DeviceErrorKind.SdkWrongArchitecture, check.Error);
        Assert.Contains(Environment.Is64BitProcess ? "64-bit" : "32-bit", check.Message);
    }

    [Fact]
    public void The_bitness_of_a_library_is_read_from_its_header()
    {
        using var dir = new TempDir();
        WritePe(dir.File("a.dll"), 0x8664);
        WritePe(dir.File("b.dll"), 0x014C);
        File.WriteAllText(dir.File("c.dll"), "not a dll");
        Assert.Equal(64, PeFile.Bits(dir.File("a.dll")));
        Assert.Equal(32, PeFile.Bits(dir.File("b.dll")));
        Assert.Equal(0, PeFile.Bits(dir.File("c.dll")));
        Assert.Equal(0, PeFile.Bits(dir.File("missing.dll")));
    }

    [Fact]
    public void A_file_that_is_not_ZKTecos_library_is_refused()
    {
        // A real 64-bit Windows DLL that is not libzkfp.dll: found, loaded, refused.
        var other = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.System), "version.dll");
        if (!File.Exists(other) || !Environment.Is64BitProcess) return;
        var check = ZkWith(other).CheckSdk();
        Assert.False(check.Available);
        Assert.Equal(DeviceErrorKind.SdkMissing, check.Error);
        Assert.Contains("ZKFinger", check.Message);
    }

    [Theory]
    [InlineData(KnownReaders.DigitalPersona)]
    [InlineData(KnownReaders.SecuGen)]
    public async Task Readers_without_an_adapter_get_the_not_supported_message(string vendor)
    {
        var usb = new FakeUsb();
        usb.Devices.Add(FakeUsb.Device(vendor, "000A"));
        using var m = Manager(usb, ReaderAdapters.All().ToArray());
        m.Start();
        await Wait.Until(() => m.Status.State == DeviceState.Unsupported, "unsupported");
        Assert.StartsWith("Fingerprint device is not supported. Please install the correct driver or SDK.", m.Status.Message);
        Assert.Contains("works only with ZKTeco USB readers", m.Status.Message);
        Assert.Contains("no", m.Status.Detail);
    }

    [Fact]
    public async Task A_failing_USB_listing_does_not_stop_the_program()
    {
        var usb = new FakeUsb { Throw = true };
        using var m = Manager(usb, ZkWith());
        m.Start();
        await Wait.Until(() => m.Status.State == DeviceState.NotFound, "not found");
        Assert.True(m.IsRunning);
    }

    [Fact]
    public async Task The_simulated_reader_is_found_again_after_it_is_unplugged()
    {
        var sim = new SimulatedAdapter();
        using var m = Manager(new FakeUsb(), sim);
        m.UseSimulated = true;
        m.Start();
        await Wait.Until(() => m.Status.IsConnected, "connected");
        Assert.True(m.Status.Info!.Simulated);
        Assert.Contains("testing only", m.Status.Message);

        m.SimulatePlugged(false);
        await Wait.Until(() => m.Status.State == DeviceState.NotFound, "lost");
        await Task.Delay(200);
        Assert.False(m.Status.IsConnected);

        m.SimulatePlugged(true);
        await Wait.Until(() => m.Status.IsConnected, "connected again");
    }

    [Fact]
    public async Task Work_on_a_reader_that_is_not_there_fails_cleanly()
    {
        using var m = Manager(new FakeUsb(), ZkWith());
        m.Start();
        await Wait.Until(() => m.Status.State == DeviceState.NotFound, "not found");
        var e = await Assert.ThrowsAsync<FingerprintDeviceException>(() => m.RunAsync(d => d.GetDeviceInformation()));
        Assert.Equal(DeviceErrorKind.NoDevice, e.Kind);
    }

    [Fact]
    public async Task One_finger_on_the_reader_is_one_press()
    {
        var sim = new SimulatedAdapter();
        using var m = Manager(new FakeUsb(), sim);
        var presses = new List<FingerPress>();
        m.FingerPressed += (_, p) => { lock (presses) presses.Add(p); };
        m.UseSimulated = true;
        m.Start();
        await Wait.Until(() => m.Status.IsConnected, "connected");
        m.SimulatePress("ali-index");
        m.SimulatePress(SimulatedDevice.PoorPress);
        m.SimulatePress("ali-index");
        await Wait.Until(() => { lock (presses) return presses.Count == 3; }, "three presses");
        await Task.Delay(100);
        lock (presses)
        {
            Assert.Equal(3, presses.Count);
            Assert.Equal(CaptureOutcome.Captured, presses[0].Outcome);
            Assert.Equal(CaptureOutcome.PoorQuality, presses[1].Outcome);
            Assert.Null(presses[1].Template);
        }
    }

    [Fact]
    public void Simulated_templates_are_marked_and_never_match_real_ones()
    {
        var d = new SimulatedDevice();
        var t = SimulatedDevice.Make("ali-index", "enrolled");
        Assert.StartsWith(SimulatedDevice.Marker, System.Text.Encoding.UTF8.GetString(t));
        Assert.False(d.AddToCache(5, new byte[] { 1, 2, 3, 4 }));
        Assert.True(d.AddToCache(6, t));
        Assert.Equal(6, d.Identify(SimulatedDevice.Make("ali-index", "press1")).Id);
        Assert.False(d.Identify(SimulatedDevice.Make("sara-thumb", "press1")).Found);
        Assert.True(64 <= Convert.ToBase64String(t).Length);
    }

    [Fact]
    public void USB_rows_of_one_device_are_merged()
    {
        var rows = new[]
        {
            new UsbDevice("1B55", "0120", "Interface", null, 0, @"USB\VID_1B55&PID_0120&MI_00\7&1"),
            new UsbDevice("1B55", "0120", "ZKFinger", null, 0, @"USB\VID_1B55&PID_0120\5&2"),
            new UsbDevice("046D", "C52B", "Mouse", null, 0, @"USB\VID_046D&PID_C52B\6&3"),
        };
        var merged = WindowsUsbScanner.Merge(rows);
        Assert.Equal(2, merged.Count);
        Assert.Equal("ZKFinger", merged.Single(r => r.VendorId == "1B55").Name);
    }

    private static void WritePe(string path, ushort machine)
    {
        var b = new byte[512];
        b[0] = (byte)'M';
        b[1] = (byte)'Z';
        BitConverter.GetBytes(0x80).CopyTo(b, 0x3C);
        b[0x80] = (byte)'P';
        b[0x81] = (byte)'E';
        BitConverter.GetBytes(machine).CopyTo(b, 0x84);
        File.WriteAllBytes(path, b);
    }
}
