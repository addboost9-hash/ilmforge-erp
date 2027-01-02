using System.Collections.Concurrent;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Attendance;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Matching;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Core.Sync;
using IlmForge.Connector.Core.Visitors;
using IlmForge.Connector.Data;
using IlmForge.Connector.Devices.Simulated;
using Microsoft.Data.Sqlite;

namespace IlmForge.Connector.Tests;

/// <summary>A temporary folder, deleted after the test.</summary>
public sealed class TempDir : IDisposable
{
    public TempDir()
    {
        Path = System.IO.Path.Combine(System.IO.Path.GetTempPath(), "ilmforge-connector-tests", Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(Path);
    }

    public string Path { get; }

    public string File(string name) => System.IO.Path.Combine(Path, name);

    public void Dispose()
    {
        SqliteConnection.ClearAllPools();
        try { Directory.Delete(Path, recursive: true); }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
    }
}

/// <summary>
/// The whole connector, as the program wires it, with the simulated reader,
/// a real SQLite store in a temporary folder, and a fake IlmForge server.
/// </summary>
public sealed class TestEnv : IDisposable
{
    public readonly TempDir Dir = new();
    public readonly FakeErp Erp = new();
    public readonly FakeUsb Usb = new();
    public readonly SimulatedAdapter Sim = new();
    public readonly SqliteConnectorStore Store;
    public readonly SettingsProvider Settings;
    public readonly DeviceManager Devices;
    public readonly TemplateLibrary Library;
    public readonly PressRouter Router;
    public readonly SyncEngine Sync;
    public readonly AttendanceService Attendance;
    public readonly AdminSession Session;
    public readonly EnrollmentService Enrollment;
    public readonly VisitorFingerService Visitors;
    public readonly ConcurrentQueue<ScanFeedback> Feedback = new();

    public TestEnv(bool paired = true, bool simulated = true, TimeProvider? clock = null)
    {
        Store = new SqliteConnectorStore(Dir.File("connector.db"), new DpapiProtector());
        Settings = new SettingsProvider(Store);
        if (paired)
        {
            Settings.Update(s => { s.SchoolId = 7; s.SchoolName = "Test School"; s.DeviceId = 3; s.DeviceName = "Front gate"; s.ErpUrl = "https://erp.test"; });
            Store.SetSecret(Secrets.DeviceKey, "ifc_test_key_0123456789abcdef");
        }
        Devices = new DeviceManager(new IFingerprintAdapter[] { Sim }, Usb, options: new DeviceManagerOptions
        {
            SearchInterval = TimeSpan.FromMilliseconds(50),
            StatusInterval = TimeSpan.FromMilliseconds(50),
            PollInterval = TimeSpan.FromMilliseconds(5),
            // The simulated reader lifts after one look: presses may follow at once.
            LiftTime = TimeSpan.Zero,
        });
        Devices.UseSimulated = simulated;
        Library = new TemplateLibrary(Devices, Store);
        Router = new PressRouter(Devices);
        Sync = new SyncEngine(Erp, Store, Library, Settings, Devices, new AppInfo("1.0.0-test"), clock);
        Attendance = new AttendanceService(Router, Library, Store, Settings, Sync, Devices);
        Attendance.Feedback += (_, f) => Feedback.Enqueue(f);
        Session = new AdminSession(Erp, Settings);
        Enrollment = new EnrollmentService(Router, Devices, Library, Erp, Session, Store, Settings, sync: Sync) { PressTimeout = TimeSpan.FromSeconds(10) };
        Visitors = new VisitorFingerService(Router, Devices, Library, Erp, Store, Settings)
        {
            PressTimeout = TimeSpan.FromSeconds(10),
            Heartbeat = TimeSpan.FromMilliseconds(200),
            RetryWait = TimeSpan.FromMilliseconds(50),
        };
    }

    public async Task StartReaderAsync()
    {
        Devices.Start();
        await Wait.Until(() => Devices.Status.IsConnected, "the simulated reader connects");
    }

    /// <summary>Press a simulated finger and wait for the attendance screen's answer.</summary>
    public async Task<ScanFeedback> PressAsync(string finger, Func<ScanFeedback, bool>? which = null)
    {
        while (Feedback.TryDequeue(out _)) { }
        Devices.SimulatePress(finger);
        ScanFeedback? got = null;
        await Wait.Until(() =>
        {
            while (Feedback.TryDequeue(out var f))
                if (which is null || which(f)) { got = f; return true; }
            return false;
        }, $"an answer to the press of {finger}");
        return got!;
    }

    public void Dispose()
    {
        Visitors.Dispose();
        Sync.Dispose();
        Devices.Dispose();
        Router.Dispose();
        Dir.Dispose();
    }
}

/// <summary>
/// This computer's clock, which the test can set wrong or right (Shift), over the real
/// steady clock, which nobody sets: as when someone changes the date and time in Windows.
/// </summary>
public sealed class SettableClock : TimeProvider
{
    public TimeSpan Shift { get; set; }

    public override DateTimeOffset GetUtcNow() => DateTimeOffset.UtcNow + Shift;
}

public static class Wait
{
    public static async Task Until(Func<bool> condition, string what, int timeoutMs = 10000)
    {
        var until = DateTime.UtcNow.AddMilliseconds(timeoutMs);
        while (DateTime.UtcNow < until)
        {
            if (condition()) return;
            await Task.Delay(10);
        }
        if (condition()) return;
        throw new TimeoutException($"Timed out waiting for {what}.");
    }
}
