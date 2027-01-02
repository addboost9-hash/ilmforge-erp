namespace IlmForge.Connector.Core.Erp;

// What IlmForge's API sends and takes (backend/src/routes/biometricConnector.routes.js,
// connectorDevice.routes.js, auth.routes.js, biometric.routes.js GET /people).

public sealed class Envelope<T>
{
    public bool Success { get; set; }
    public T? Data { get; set; }
    public string? Message { get; set; }
    public string? Code { get; set; }
}

public sealed record HealthResult(bool Ok, string Message, string? Version);

public sealed class AdminUser
{
    public int Id { get; set; }
    public string? Name { get; set; }
    public string? Email { get; set; }
    public string? Phone { get; set; }
    public string Role { get; set; } = "";
    public int SchoolId { get; set; }
}

public sealed class SchoolRef
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Slug { get; set; }
}

public sealed class LoginResult
{
    public string AccessToken { get; set; } = "";
    public string? RefreshToken { get; set; }
    public AdminUser? User { get; set; }
    public SchoolRef? School { get; set; }
    public bool MustChangePassword { get; set; }

    /// <summary>Other schools the same email and password are an administrator of (asked with purpose "connector").</summary>
    public List<SchoolRef> AlsoIn { get; set; } = new();
}

public sealed class CampusRef
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public bool IsMain { get; set; }
}

public sealed class EncryptionInfo
{
    public bool Sealed { get; set; }
    public string? Problem { get; set; }
}

public sealed class ShiftInfo
{
    public string? Id { get; set; }
    public string? Name { get; set; }
    public string? Start { get; set; }
    public int GraceIn { get; set; }
}

/// <summary>The school's attendance rules (IlmForge website: Attendance Tracker → Fingerprint Machines → Rules).</summary>
public sealed class RulesInfo
{
    public string? LateAfter { get; set; }
    public string? StaffLateAfter { get; set; }
    public int GapMinutes { get; set; } = 30;
    public List<ShiftInfo> Shifts { get; set; } = new();
    public string TimeZone { get; set; } = "+05:00";
}

public sealed class SetupInfo
{
    public SchoolRef? School { get; set; }
    public List<CampusRef> Campuses { get; set; } = new();
    public List<string> Formats { get; set; } = new();
    public EncryptionInfo? Encryption { get; set; }
    public RulesInfo? Rules { get; set; }
}

public sealed record PairRequest(string Name, string Computer, string AppVersion, int? CampusId, int? ReplaceId);

public sealed class DeviceRef
{
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public int? CampusId { get; set; }
}

public sealed class PairResult
{
    public string Key { get; set; } = "";
    public DeviceRef Device { get; set; } = new();
    public SchoolRef? School { get; set; }

    /// <summary>Paired with a code (no sign-in): the school's branches, rules and fingerprint formats.</summary>
    public SetupInfo? Setup { get; set; }
}

/// <summary>A student or staff member from GET /biometric/people.</summary>
public sealed class ErpPerson
{
    public int Id { get; set; }
    public string Kind { get; set; } = "student";
    public string Name { get; set; } = "";
    public string? RollNo { get; set; }
    public string? FatherName { get; set; }
    public string? ClassName { get; set; }
    public string? SectionName { get; set; }
    public string? DevicePin { get; set; }
    public List<string> Pins { get; set; } = new();
    public int Fingers { get; set; }

    public string Display => string.Join(" · ", new[] { Name, RollNo, string.Join(" ", new[] { ClassName, SectionName }.Where(s => !string.IsNullOrWhiteSpace(s))) }.Where(s => !string.IsNullOrWhiteSpace(s)));
}

public sealed class PersonBrief
{
    public string Kind { get; set; } = "student";
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Code { get; set; }
    public string? ClassName { get; set; }
    public string? SectionName { get; set; }
    public bool Active { get; set; } = true;
    public string? DevicePin { get; set; }
}

public sealed class EnrolledFinger
{
    public int Finger { get; set; }
    public string? FingerName { get; set; }
    public DateTimeOffset? EnrolledAt { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

public sealed class ConsentInfo
{
    public string? By { get; set; }
    public string? Relation { get; set; }
    public DateTimeOffset? At { get; set; }
}

public sealed class EnrolmentHistoryItem
{
    public string Action { get; set; } = "";
    public DateTimeOffset At { get; set; }
    public int? Finger { get; set; }
    public string? FingerName { get; set; }
    public string? By { get; set; }
    public int? Removed { get; set; }
}

public sealed class EnrolmentInfo
{
    public PersonBrief Person { get; set; } = new();
    public string Pin { get; set; } = "";
    public List<EnrolledFinger> Fingers { get; set; } = new();
    public ConsentInfo? Consent { get; set; }
    public List<EnrolmentHistoryItem> History { get; set; } = new();
}

public sealed record ConsentRequest(string? By, string? Relation, bool Confirmed);

public sealed record EnrolRequest(string PersonType, int PersonId, int Finger, string Template, string Format, ConsentRequest Consent, bool Replace);

public sealed class EnrolResult
{
    public int TemplateId { get; set; }
    public string Pin { get; set; } = "";
    public int Finger { get; set; }
    public string? FingerName { get; set; }
    public bool Replaced { get; set; }
    public PersonBrief? Person { get; set; }
}

public sealed class RemoveResult
{
    public int Removed { get; set; }
    public bool Withdrawn { get; set; }
}

public sealed record ReaderReport(string? Vendor, string? Model, string? Serial, string? Sdk, bool Connected, bool Simulated);

public sealed record HelloRequest(string Computer, string AppVersion, string Os, ReaderReport Reader, int Pending, int Rejected, int Fingers, string? LastError, DateTimeOffset ClockUtc);

public sealed class TemplatesInfo
{
    public string? Signature { get; set; }
    public List<string> Formats { get; set; } = new();
}

public sealed class UpdateInfo
{
    public string? Version { get; set; }
    public string? Url { get; set; }
}

public sealed class HelloResult
{
    public DateTimeOffset ServerTime { get; set; }
    public SchoolRef? School { get; set; }
    public DeviceRef? Device { get; set; }
    public RulesInfo? Rules { get; set; }
    public TemplatesInfo? Templates { get; set; }
    public bool Encryption { get; set; }
    public int? ClockOffsetSec { get; set; }
    public UpdateInfo? Update { get; set; }
}

public sealed class RemotePerson
{
    public string Pin { get; set; } = "";
    public string Kind { get; set; } = "student";
    public int Id { get; set; }
    public string Name { get; set; } = "";
    public string? Code { get; set; }
    public string? ClassName { get; set; }
    public string? SectionName { get; set; }
}

public sealed class RemoteTemplate
{
    public int Id { get; set; }
    public string Pin { get; set; } = "";
    public int Finger { get; set; }
    public DateTimeOffset UpdatedAt { get; set; }
    public string? Data { get; set; }
}

public sealed class TemplatesResult
{
    public DateTimeOffset ServerTime { get; set; }
    public string Format { get; set; } = "reader";
    public string? Signature { get; set; }
    public List<RemotePerson> People { get; set; } = new();
    public List<RemoteTemplate> Templates { get; set; } = new();
    public int Unreadable { get; set; }
}

/// <summary>
/// A scan as sent. ClockOffsetSec (1.4.0) is the clock offset known when it was taken; left
/// out when not known, and then the server uses the one of the last check-in, as before.
/// </summary>
public sealed record EventDto(string EventId, string Pin, DateTimeOffset At, string? Direction, int? ClockOffsetSec = null);

public sealed class EventsBody
{
    public List<EventResult> Results { get; set; } = new();
}

public sealed class EventResult
{
    public string EventId { get; set; } = "";
    public string Result { get; set; } = "";
    public string? Action { get; set; }
    public string? Status { get; set; }
    public DateTimeOffset? MarkedAt { get; set; }
    public string? Message { get; set; }
    public PersonBrief? Person { get; set; }
}

// Work from IlmForge's Visitor Desk (GET/POST /machine/connector/v1/jobs).

/// <summary>A request to read a visitor's finger on this computer's reader.</summary>
public sealed class JobDto
{
    public string Id { get; set; } = "";
    public string Kind { get; set; } = "";
    public int Of { get; set; } = 3;
    public DateTimeOffset? At { get; set; }
}

public sealed class JobPoll
{
    public JobDto? Job { get; set; }
}

/// <summary>
/// How far a job got, or how it ended: progress (step, of, message), found
/// (visitorId), new (template, format) or failed (message).
/// </summary>
public sealed record JobUpdate(string State, int? Step = null, int? Of = null, string? Message = null, int? VisitorId = null, string? Template = null, string? Format = null);

/// <summary>The job's status on the server: anything but "taken" means stop.</summary>
public sealed class JobAck
{
    public string Status { get; set; } = "";
    public string? Message { get; set; }
}
