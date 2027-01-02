using IlmForge.Connector.Core.Config;

namespace IlmForge.Connector.Core.Storage;

/// <summary>Names of the secrets kept (encrypted) by the store.</summary>
public static class Secrets
{
    /// <summary>The connector's own key from pairing (ifc_…).</summary>
    public const string DeviceKey = "deviceKey";
}

/// <summary>
/// The connector's offline storage: settings, secrets, scans waiting to be
/// sent, the school's fingerprints and the people they belong to. Scans are
/// written durably before the screen says "recorded", and a scan IlmForge
/// does not have yet is never deleted.
/// </summary>
public interface IConnectorStore
{
    string DatabasePath { get; }

    ConnectorSettings LoadSettings();

    void SaveSettings(ConnectorSettings settings);

    string? GetSecret(string name);

    /// <summary>
    /// A secret is kept under this name but cannot be opened by this Windows user (an
    /// administrator reset the Windows password, or the data was copied from another
    /// computer or user). <see cref="GetSecret"/> then gives null, as if nothing were kept.
    /// </summary>
    bool SecretUnreadable(string name);

    void SetSecret(string name, string? value);

    // Scans
    void AddEvent(AttendanceEvent e);

    IReadOnlyList<AttendanceEvent> PendingDue(DateTimeOffset nowUtc, int max);

    void MarkResult(string eventId, EventState state, string? result, string? action, string? status, string? message, DateTimeOffset atUtc);

    void MarkRetry(string eventId, string error, DateTimeOffset nextAttemptUtc);

    AttendanceEvent? GetEvent(string eventId);

    AttendanceEvent? LastEventFor(string kind, int personId);

    IReadOnlyList<AttendanceEvent> Events(EventQuery query);

    EventCounts Counts(DateTimeOffset dayStartUtc, DateTimeOffset dayEndUtc);

    /// <summary>
    /// This computer now belongs to another school: scans of any other school that were
    /// not sent are set aside (kept, shown in the history, never sent to the new school,
    /// where the same numbers are other people). Returns how many.
    /// </summary>
    int SetAsideOtherSchools(int schoolId, string message, DateTimeOffset atUtc);

    /// <summary>Delete scans IlmForge has (synced or rejected) from before a date. Pending scans are never deleted.</summary>
    int PurgeFinished(DateTimeOffset olderThanUtc);

    // Fingerprints and people
    IReadOnlyCollection<int> TemplateIds(string format);

    IReadOnlyList<(LocalTemplate Template, LocalPerson Person)> TemplatesWithPeople(string format);

    /// <summary>In one transaction: forget templates not in <paramref name="keepIds"/>, write the changed ones, replace the people.</summary>
    void ApplyTemplates(string format, IEnumerable<LocalTemplate> upserts, IReadOnlyCollection<int> keepIds, IEnumerable<LocalPerson> people);

    void UpsertTemplate(LocalTemplate template, LocalPerson person);

    /// <summary>Forget a person's templates (all, or one finger); returns the ids forgotten.</summary>
    IReadOnlyList<int> RemoveTemplatesFor(string kind, int personId, int? finger);

    LocalPerson? PersonForTemplate(int templateId);

    int TemplateCount(string format);

    int PeopleWithTemplates(string format);

    // Sync history
    void AddSyncLog(SyncLogEntry entry);

    IReadOnlyList<SyncLogEntry> RecentSyncLog(int count);

    // Maintenance
    void Backup(string destinationFile);
}

/// <summary>Encrypts small secrets for this Windows account (DPAPI on Windows).</summary>
public interface ISecretProtector
{
    byte[] Protect(byte[] plain);

    byte[] Unprotect(byte[] cipher);
}
