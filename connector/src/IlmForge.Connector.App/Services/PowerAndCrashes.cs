using System.Runtime.InteropServices;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.Services;

/// <summary>
/// The reader's computer runs all day: Windows must not put it to sleep or turn
/// the screen off while the attendance screen waits for fingers, and a connector
/// that crashed (or was closed by a Windows update) comes back by itself.
/// </summary>
public static class PowerAndCrashes
{
    private const uint EsContinuous = 0x80000000;
    private const uint EsSystemRequired = 0x00000001;
    private const uint EsDisplayRequired = 0x00000002;

    private static readonly HashSet<string> Reasons = new(StringComparer.Ordinal);

    [DllImport("kernel32.dll")]
    private static extern uint SetThreadExecutionState(uint flags);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    private static extern int RegisterApplicationRestart([MarshalAs(UnmanagedType.LPWStr)] string commandLine, uint flags);

    /// <summary>
    /// Keep the computer and its screen awake while at least one reason holds (the
    /// attendance page shown, the full-screen window open). Windows ties this to the
    /// thread that asks, so it is always asked from the screen's thread.
    /// </summary>
    public static void KeepAwake(string reason, bool on)
    {
        lock (Reasons)
        {
            var changed = on ? Reasons.Add(reason) : Reasons.Remove(reason);
            if (changed) Apply();
        }
    }

    /// <summary>The program is closing: Windows may sleep again as it likes.</summary>
    public static void AllowSleep()
    {
        lock (Reasons)
        {
            Reasons.Clear();
            Apply();
        }
    }

    private static void Apply()
    {
        try { SetThreadExecutionState(Reasons.Count > 0 ? EsContinuous | EsSystemRequired | EsDisplayRequired : EsContinuous); }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException) { }
    }

    /// <summary>
    /// Ask Windows to start the connector again after a crash, a hang, or a restart
    /// for updates. Closing it on purpose does not start it again. ("--restarted":
    /// the new copy waits for the old one to be gone.)
    /// </summary>
    public static void RegisterRestart(ILogger? log)
    {
        try
        {
            var hr = RegisterApplicationRestart("--restarted", 0);
            if (hr != 0) log?.LogInformation("Windows did not take the restart request (0x{Code:X8})", hr);
        }
        catch (Exception e) when (e is DllNotFoundException or EntryPointNotFoundException)
        {
            log?.LogInformation("Restart after a crash is not available on this Windows");
        }
    }
}
