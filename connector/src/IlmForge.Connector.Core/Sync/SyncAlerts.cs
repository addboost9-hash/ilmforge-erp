using IlmForge.Connector.Core.Erp;

namespace IlmForge.Connector.Core.Sync;

/// <summary>
/// What the screens say about sending scans, worked out from the sync state in
/// one place, so the attendance screen, the full-screen window and the
/// dashboard never disagree. "Sent when the internet is back" is said only when
/// that is true: a connector removed or switched off on the website, or a
/// computer with a wrong clock, keeps its scans but sends nothing until someone
/// acts, and the screen must say so.
/// </summary>
public static class SyncAlerts
{
    /// <summary>A clock this far from the server's is told (IlmForge corrects smaller differences quietly).</summary>
    public const int ClockToleranceSeconds = 120;

    /// <summary>A length of time as people say it: "12 min", "3 h 5 min", "2 d 4 h".</summary>
    public static string Duration(TimeSpan t)
    {
        t = t.Duration();
        if (t < TimeSpan.FromMinutes(1)) return $"{(int)t.TotalSeconds} s";
        if (t < TimeSpan.FromHours(1)) return $"{(int)t.TotalMinutes} min";
        if (t < TimeSpan.FromDays(1)) return t.Minutes > 0 ? $"{(int)t.TotalHours} h {t.Minutes} min" : $"{(int)t.TotalHours} h";
        return t.Hours > 0 ? $"{(int)t.TotalDays} d {t.Hours} h" : $"{(int)t.TotalDays} d";
    }

    /// <summary>
    /// "about 3 h fast" when this computer's clock is more than two minutes from
    /// the server's, else null. The offset is the server's time minus this
    /// computer's: positive means this computer is behind (slow).
    /// </summary>
    public static string? ClockOff(int? offsetSeconds)
        => offsetSeconds is int s && Math.Abs(s) > ClockToleranceSeconds
            ? $"about {Duration(TimeSpan.FromSeconds(s))} {(s > 0 ? "slow" : "fast")}"
            : null;

    /// <summary>This computer's date or time is wrong: the server said so, or its certificate could not be checked.</summary>
    public static bool ClockWrong(SyncStatus s)
        => ClockOff(s.ClockOffsetSec) is not null || (s.ErrorKind == ErpErrorKind.Clock && s.State != ConnectionState.Online);

    /// <summary>Scans are kept here and nothing is sent until someone acts on the website.</summary>
    public static bool NotSending(SyncStatus s) => s.State is ConnectionState.Revoked or ConnectionState.SwitchedOff;

    /// <summary>The red line at the top of the attendance screen, or null when all is well.</summary>
    public static string? Banner(SyncStatus s)
    {
        if (s.State == ConnectionState.Revoked)
            return "Scans are saved on this computer but NOT sent: this connector was removed on the IlmForge website. Ask the administrator to pair it again (Settings → Pair again).";
        if (s.State == ConnectionState.SwitchedOff)
            return $"Scans are saved on this computer but NOT sent: this connector is switched off on the IlmForge website ({Help.MachinesPath}).";
        if (ClockWrong(s))
        {
            var off = ClockOff(s.ClockOffsetSec);
            return $"This computer's date or time is wrong{(off is null ? "" : $" ({off})")}. Fix it: {Help.ClockFix}. Scans are timed by this clock.";
        }
        return null;
    }

    /// <summary>What "Attendance recorded" adds, and whether the scan is only waiting for the internet.</summary>
    public static (string Message, bool Offline) Recorded(SyncStatus s)
    {
        if (NotSending(s)) return ("Saved on this computer. It is NOT being sent: see the message at the top.", false);
        if (s.State != ConnectionState.Online && s.ErrorKind == ErpErrorKind.Clock)
            return ("Saved on this computer. It is sent once this computer's date and time are right: see the message at the top.", false);
        if (s.State == ConnectionState.Online) return ("Sending to IlmForge…", false);
        return ("Saved on this computer: it is sent to IlmForge when the internet is back.", true);
    }
}
