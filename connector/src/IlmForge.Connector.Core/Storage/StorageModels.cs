namespace IlmForge.Connector.Core.Storage;

public enum EventState
{
    /// <summary>Kept on this computer, not yet accepted by IlmForge.</summary>
    Pending,

    /// <summary>IlmForge has it (marked, received before, or kept until its user number is linked).</summary>
    Synced,

    /// <summary>IlmForge will not mark it and sending it again changes nothing (kept for the record).</summary>
    Rejected,
}

/// <summary>One fingerprint scan, kept here until IlmForge has it (and after, for the history).</summary>
public sealed class AttendanceEvent
{
    public string EventId { get; set; } = Guid.NewGuid().ToString();
    public int SchoolId { get; set; }
    public int DeviceId { get; set; }
    public string PersonKind { get; set; } = "student";
    public int PersonId { get; set; }
    public string Pin { get; set; } = "";
    public string PersonName { get; set; } = "";
    public string? PersonCode { get; set; }
    public string? ClassName { get; set; }
    public string? SectionName { get; set; }
    public DateTimeOffset OccurredAtUtc { get; set; }

    /// <summary>
    /// This computer's clock as Daffodils ERP last found it when the scan was taken (the
    /// server's time minus this computer's, in seconds; from the check-in of this run), or
    /// null when not known. Sent with the scan: a scan kept offline is corrected by the clock
    /// as it was then, even if the clock was set right before the internet came back.
    /// </summary>
    public int? ClockOffsetSec { get; set; }

    /// <summary>"in" or "out" when the screen is set to check-in or check-out only; null lets IlmForge decide.</summary>
    public string? Direction { get; set; }

    public string Type { get; set; } = "fingerprint";
    public int Score { get; set; }
    public EventState State { get; set; } = EventState.Pending;
    public int Attempts { get; set; }
    public DateTimeOffset? NextAttemptUtc { get; set; }
    public string? LastError { get; set; }

    /// <summary>IlmForge's answer: marked, duplicate, unlinked, refused, invalid.</summary>
    public string? Result { get; set; }

    /// <summary>in, out or again (marked only).</summary>
    public string? Action { get; set; }

    /// <summary>present, late, checked out… (marked only).</summary>
    public string? Status { get; set; }

    public string? Message { get; set; }
    public DateTimeOffset CreatedAtUtc { get; set; }
    public DateTimeOffset? SyncedAtUtc { get; set; }
}

/// <summary>A person whose fingerprint is kept, as the connector shows them.</summary>
public sealed record LocalPerson(string Pin, string Kind, int PersonId, string Name, string Code, string ClassName, string SectionName);

/// <summary>A fingerprint template (decrypted in memory only).</summary>
public sealed record LocalTemplate(int Id, string Pin, int Finger, byte[] Data, DateTimeOffset UpdatedAt, string Format);

public sealed record SyncLogEntry(DateTimeOffset At, string Kind, bool Ok, int Sent, int Accepted, int Rejected, string Message);

public sealed record EventCounts(int Pending, int Rejected, int StudentsToday, int StaffToday, int ScansToday);

public sealed class EventQuery
{
    public DateTimeOffset? FromUtc { get; set; }
    public DateTimeOffset? ToUtc { get; set; }
    public EventState? State { get; set; }
    public string? Kind { get; set; }
    public string? Search { get; set; }
    public int Limit { get; set; } = 500;
}

/// <summary>The local database is damaged (a power cut in the middle of a write, a failing disk).</summary>
public sealed class StoreCorruptException : Exception
{
    public StoreCorruptException(string message, Exception? inner = null) : base(message, inner) { }
}

/// <summary>
/// The database was made by a newer version of the connector. It is not
/// damaged and must never be "recovered" (moved aside, replaced by a backup):
/// the newer version still reads it. Nothing is changed; the school installs
/// that version again.
/// </summary>
public sealed class StoreTooNewException : Exception
{
    public const string Explanation = "This computer has data from a newer version of the connector. Install that version again (or a newer one); nothing was changed.";

    public StoreTooNewException(int schemaVersion) : base(Explanation) => SchemaVersion = schemaVersion;

    public int SchemaVersion { get; }
}
