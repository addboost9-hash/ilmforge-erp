using System.Collections.Concurrent;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.Tests;

/// <summary>
/// Presses as a real reader gives them: a finger stays on for many looks,
/// the first look as it lands is often unclear, a dry or rolling finger can
/// lose contact for a look, and the library can answer codes nobody expects.
/// A scripted reader plays those looks to the reader thread.
/// </summary>
public class ReaderTimingTests
{
    private static readonly byte[] Finger = Enumerable.Repeat((byte)7, 64).ToArray();
    private static CaptureResult Clear => new(CaptureOutcome.Captured, Finger);
    private static CaptureResult Unclear => new(CaptureOutcome.PoorQuality, SdkCode: -9, Message: "unclear");
    private static CaptureResult Empty => CaptureResult.None;

    private sealed class ScriptedDevice : IFingerprintDevice
    {
        public readonly ConcurrentQueue<CaptureResult> Looks = new();
        public volatile int StatusMisses;
        public bool IsConnected { get; private set; }
        public string TemplateFormat => "reader";
        public int EnrollmentSamples => 3;
        public int MatchThreshold => 1;
        public void Initialize() { }
        public void Connect() => IsConnected = true;
        public void Disconnect() => IsConnected = false;
        public CaptureResult CaptureFingerprint() => Looks.TryDequeue(out var r) ? r : CaptureResult.None;
        public DeviceInfo GetDeviceInformation() => new("Test", "Scripted reader", null, null, null, null, "none", "reader", true);
        public DeviceState CheckDeviceStatus()
        {
            if (StatusMisses <= 0) return DeviceState.Connected;
            StatusMisses--;
            return DeviceState.NotFound;
        }
        public byte[] CreateEnrollmentTemplate(IReadOnlyList<byte[]> samples) => samples[0];
        public int Match(byte[] first, byte[] second) => 50;
        public bool AddToCache(int id, byte[] template) => true;
        public void RemoveFromCache(int id) { }
        public void ClearCache() { }
        public IdentifyResult Identify(byte[] template) => IdentifyResult.NotFound;
        public void Signal(bool success) { }
        public void Dispose() => IsConnected = false;
    }

    private sealed class ScriptedAdapter : IFingerprintAdapter
    {
        public readonly ScriptedDevice Device = new();
        public string Vendor => "Test";
        public string Name => "Scripted reader";
        public bool IsSimulated => true;
        public bool Supports(UsbDevice usb) => false;
        public SdkCheck CheckSdk() => new(true, "none");
        public IFingerprintDevice Create() => Device;
    }

    private sealed class Lines : ILogger<DeviceManager>
    {
        public readonly ConcurrentQueue<string> All = new();
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel logLevel) => true;
        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
            => All.Enqueue($"{logLevel}: {formatter(state, exception)}");
    }

    private sealed class Rig : IDisposable
    {
        public readonly ScriptedAdapter Adapter = new();
        public readonly Lines Log = new();
        public readonly DeviceManager Manager;
        public readonly List<FingerPress> Presses = new();

        public Rig(TimeSpan? statusInterval = null)
        {
            Manager = new DeviceManager(new IFingerprintAdapter[] { Adapter }, new FakeUsb(), Log, new DeviceManagerOptions
            {
                SearchInterval = TimeSpan.FromMilliseconds(50),
                StatusInterval = statusInterval ?? TimeSpan.FromSeconds(30),
                PollInterval = TimeSpan.FromMilliseconds(5),
                LiftTime = TimeSpan.FromMilliseconds(150),
                PoorPressAfter = TimeSpan.FromMilliseconds(400),
            }) { UseSimulated = true };
            Manager.FingerPressed += (_, p) => { lock (Presses) Presses.Add(p); };
        }

        public async Task StartAsync()
        {
            Manager.Start();
            await Wait.Until(() => Manager.Status.IsConnected, "connected");
        }

        public void Play(params CaptureResult[] looks)
        {
            foreach (var l in looks) Adapter.Device.Looks.Enqueue(l);
        }

        public async Task PlayedAsync()
        {
            await Wait.Until(() => Adapter.Device.Looks.IsEmpty, "looks played");
            await Task.Delay(400); // longer than the lift time: whatever follows is decided
        }

        public FingerPress[] Snapshot()
        {
            lock (Presses) return Presses.ToArray();
        }

        public void Dispose() => Manager.Dispose();
    }

    [Fact]
    public async Task An_unclear_first_look_does_not_hide_the_clear_one_after_it()
    {
        using var rig = new Rig();
        await rig.StartAsync();
        rig.Play(Unclear, Unclear, Clear, Clear, Clear);
        await rig.PlayedAsync();

        var p = Assert.Single(rig.Snapshot());
        Assert.Equal(CaptureOutcome.Captured, p.Outcome);
        Assert.NotNull(p.Template);
    }

    [Fact]
    public async Task One_empty_look_in_the_middle_of_a_press_is_not_a_second_press()
    {
        using var rig = new Rig();
        await rig.StartAsync();
        rig.Play(Clear, Clear, Empty, Clear, Clear, Empty, Empty, Clear);
        await rig.PlayedAsync();

        Assert.Single(rig.Snapshot());
    }

    [Fact]
    public async Task Lifting_and_pressing_again_is_a_second_press()
    {
        using var rig = new Rig();
        await rig.StartAsync();
        rig.Play(Clear, Clear);
        await rig.PlayedAsync(); // the reader stays empty for longer than the lift time
        rig.Play(Clear);
        await rig.PlayedAsync();

        Assert.Equal(2, rig.Snapshot().Length);
    }

    [Fact]
    public async Task A_finger_lifted_after_only_unclear_looks_is_told_once()
    {
        using var rig = new Rig();
        await rig.StartAsync();
        rig.Play(Unclear, Unclear, Unclear);
        await rig.PlayedAsync();

        var p = Assert.Single(rig.Snapshot());
        Assert.Equal(CaptureOutcome.PoorQuality, p.Outcome);
        Assert.Null(p.Template);
        Assert.Contains(rig.Log.All, l => l.Contains("Unclear press (library code -9)"));
    }

    [Fact]
    public async Task A_finger_held_unclear_is_told_while_still_down_and_only_once()
    {
        using var rig = new Rig();
        await rig.StartAsync();
        // About 0.8 s of unclear looks (5 ms apart, at least): longer than PoorPressAfter.
        rig.Play(Enumerable.Repeat(Unclear, 160).ToArray());
        await Wait.Until(() => rig.Snapshot().Length > 0, "a poor press while the finger is down", 5000);
        await rig.PlayedAsync();

        var p = Assert.Single(rig.Snapshot());
        Assert.Equal(CaptureOutcome.PoorQuality, p.Outcome);
    }

    [Fact]
    public async Task An_unexpected_library_code_is_written_to_the_log_once()
    {
        using var rig = new Rig();
        await rig.StartAsync();
        var odd = new CaptureResult(CaptureOutcome.Failed, SdkCode: -10, Message: "The reader did not answer (library code -10).");
        rig.Play(odd, odd, odd, Clear);
        await rig.PlayedAsync();

        Assert.Single(rig.Log.All, l => l.Contains("library code -10") && l.Contains("time(s) so far"));
        Assert.Single(rig.Snapshot()); // and the press after it still counts
        Assert.True(rig.Manager.Status.IsConnected);
    }

    [Fact]
    public async Task One_status_check_that_misses_the_reader_does_not_unplug_it()
    {
        using var rig = new Rig(statusInterval: TimeSpan.FromMilliseconds(60));
        await rig.StartAsync();
        DeviceStatus? lost = null;
        rig.Manager.StatusChanged += (_, s) => { if (s.State == DeviceState.NotFound) Interlocked.CompareExchange(ref lost, s, null); };

        rig.Adapter.Device.StatusMisses = 1;
        await Task.Delay(400);
        Assert.Null(lost);
        Assert.True(rig.Manager.Status.IsConnected);

        rig.Adapter.Device.StatusMisses = 2;
        await Wait.Until(() => Volatile.Read(ref lost) is not null, "unplugged after two misses in a row");
        Assert.Contains("unplugged", lost!.Message);
        Assert.Contains("2 time(s) in a row", lost.Detail);
    }

    [Fact]
    public async Task Unplugging_during_an_enrolment_ends_it_at_once()
    {
        using var env = new TestEnv();
        env.Erp.AddPerson("student", 42, "Ali Raza");
        await env.StartReaderAsync();
        await env.Sync.SyncNowAsync();
        await env.Session.SignInAsync("head@school.pk", "right", null);
        env.Enrollment.PressTimeout = TimeSpan.FromSeconds(30);

        var started = DateTime.UtcNow;
        var run = env.Enrollment.EnrollAsync(new EnrollmentRequest("student", 42, "Ali Raza", 6, false, "Raza Khan", "father", true), null, CancellationToken.None);
        await Task.Delay(150);
        env.Devices.SimulatePlugged(false);
        var r = await run;

        Assert.Equal(EnrollmentResult.NoReader, r.Result);
        Assert.Contains("unplugged", r.Message);
        Assert.True(DateTime.UtcNow - started < TimeSpan.FromSeconds(10), "ended long before the press timeout");
        Assert.Empty(env.Erp.Enrolled);
        Assert.False(env.Router.IsExclusive);
    }

    [Fact]
    public async Task Unplugging_during_the_capture_test_ends_it_at_once()
    {
        using var env = new TestEnv();
        await env.StartReaderAsync();
        var run = env.Enrollment.TestCaptureAsync(TimeSpan.FromSeconds(30), CancellationToken.None);
        await Task.Delay(150);
        env.Devices.SimulatePlugged(false);
        var (ok, message) = await run;

        Assert.False(ok);
        Assert.Contains("unplugged", message);
    }
}
