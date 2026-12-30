using System.Text.Json;
using System.Text.Json.Serialization;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Core.Storage;

namespace IlmForge.Connector.Core.Config;

public enum AttendanceMode
{
    /// <summary>IlmForge decides: first scan of the day is the arrival, a later one (after the gap) the departure.</summary>
    Automatic,

    /// <summary>Every scan is an arrival (a gate used only in the morning).</summary>
    CheckInOnly,

    /// <summary>Every scan is a departure (a gate used only at home time).</summary>
    CheckOutOnly,
}

/// <summary>The steps of the first-time set-up and how each went.</summary>
public sealed class SetupProgress
{
    public bool Completed { get; set; }
    public Dictionary<string, string> Steps { get; set; } = new();

    /// <summary>
    /// The set-up was opened again on a computer that is set up and paired
    /// ("Pair again / change branch"): only the sign-in and the pairing are done
    /// again, attendance carries on with the current pairing meanwhile, and the
    /// set-up can be cancelled to keep things as they are.
    /// </summary>
    public bool Rerun { get; set; }

    /// <summary>Why the set-up is open (shown at its top), or null.</summary>
    public string? Reason { get; set; }
}

/// <summary>Everything the connector remembers that is not secret (secrets go through the store, encrypted).</summary>
public sealed class ConnectorSettings
{
    public const string DefaultErpUrl = "https://ilmforge-erp.onrender.com";

    public string ErpUrl { get; set; } = DefaultErpUrl;
    public int? DeviceId { get; set; }
    public string? DeviceName { get; set; }
    public int? SchoolId { get; set; }
    public string? SchoolName { get; set; }
    public string? SchoolSlug { get; set; }

    /// <summary>The email or phone last signed in with, offered next time (never the password).</summary>
    public string? LastSignIn { get; set; }

    public int? CampusId { get; set; }
    public string? CampusName { get; set; }

    public AttendanceMode Mode { get; set; } = AttendanceMode.Automatic;

    /// <summary>The same person again within this many seconds is not a new scan.</summary>
    public int DebounceSeconds { get; set; } = 60;

    public bool Sound { get; set; } = true;

    /// <summary>
    /// Open the attendance screen full screen when the connector starts. Off unless
    /// chosen: saved under a new name, because 1.1 saved "kioskFullScreen" = true for
    /// everyone without ever using it, and those computers must not change by surprise.
    /// </summary>
    [JsonPropertyName("fullScreenAtStart")]
    public bool KioskFullScreen { get; set; }

    public bool StartWithWindows { get; set; }

    /// <summary>Testing only: the simulated reader instead of a real one.</summary>
    public bool UseSimulatedReader { get; set; }

    /// <summary>Scans IlmForge has are kept here this many days for the history.</summary>
    public int KeepFinishedDays { get; set; } = 90;

    public bool AutoBackup { get; set; } = true;
    public DateTimeOffset? LastAutoBackupUtc { get; set; }

    /// <summary>The school's time zone ("+05:00"): times are shown in it.</summary>
    public string TimeZone { get; set; } = "+05:00";

    public RulesInfo? Rules { get; set; }
    public DateTimeOffset? TemplatesSinceUtc { get; set; }
    public string? TemplatesSignature { get; set; }
    public string? TemplatesFormat { get; set; }

    public SetupProgress Setup { get; set; } = new();

    public bool IsPaired => DeviceId is not null && SchoolId is not null;

    public TimeSpan SchoolOffset => ParseOffset(TimeZone);

    public static TimeSpan ParseOffset(string? tz)
    {
        if (string.IsNullOrWhiteSpace(tz) || tz.Length != 6 || (tz[0] != '+' && tz[0] != '-')) return TimeSpan.FromHours(5);
        if (!int.TryParse(tz.AsSpan(1, 2), out var h) || !int.TryParse(tz.AsSpan(4, 2), out var m) || h > 14 || m > 59) return TimeSpan.FromHours(5);
        var t = new TimeSpan(h, m, 0);
        return tz[0] == '-' ? -t : t;
    }

    public ConnectorSettings Clone() => JsonSerializer.Deserialize<ConnectorSettings>(JsonSerializer.Serialize(this, Json.Options), Json.Options)!;
}

/// <summary>The settings as they are now, and the one way to change them (saved at once).</summary>
public sealed class SettingsProvider
{
    private readonly IConnectorStore _store;
    private readonly object _gate = new();
    private ConnectorSettings _current;

    public SettingsProvider(IConnectorStore store)
    {
        _store = store;
        _current = store.LoadSettings();
    }

    public event EventHandler<ConnectorSettings>? Changed;

    /// <summary>A copy: change settings through <see cref="Update"/>.</summary>
    public ConnectorSettings Current
    {
        get { lock (_gate) return _current; }
    }

    public ConnectorSettings Update(Action<ConnectorSettings> change)
    {
        ConnectorSettings next;
        lock (_gate)
        {
            next = _current.Clone();
            change(next);
            _store.SaveSettings(next);
            _current = next;
        }
        Changed?.Invoke(this, next);
        return next;
    }

    /// <summary>Read the settings again (after restoring a backup).</summary>
    public void Reload()
    {
        ConnectorSettings next;
        lock (_gate)
        {
            next = _store.LoadSettings();
            _current = next;
        }
        Changed?.Invoke(this, next);
    }
}
