namespace IlmForge.Connector.Core.Erp;

public enum ErpErrorKind
{
    /// <summary>No internet, or the server cannot be reached.</summary>
    Offline,

    /// <summary>The server took too long (or was waking up).</summary>
    Timeout,

    /// <summary>The administrator's sign-in ended (JWT expired or refused).</summary>
    Unauthorized,

    /// <summary>The connector's key is not valid any more (removed in IlmForge, or never paired).</summary>
    Revoked,

    /// <summary>Not allowed (not an administrator, the connector switched off).</summary>
    Forbidden,

    NotFound,

    /// <summary>The server refused what was sent (400 / 409 / 413).</summary>
    Validation,

    /// <summary>The server failed (5xx) or asked to slow down (429).</summary>
    Server,

    /// <summary>The address answered, but not as an IlmForge server.</summary>
    BadResponse,

    /// <summary>
    /// The server's certificate could not be checked because this computer's date
    /// or time is outside the certificate's dates (a certificate is valid between two dates).
    /// </summary>
    Clock,

    /// <summary>
    /// Something on this network is in the way of the secure connection: a Wi-Fi
    /// sign-in page, a finished internet package, or a firewall (its own page or
    /// certificate instead of the server's). The clock is not the problem.
    /// </summary>
    Blocked,
}

/// <summary>An API problem with a message school staff can act on.</summary>
public sealed class ErpException : Exception
{
    public ErpException(ErpErrorKind kind, string message, int? statusCode = null, string? code = null, Exception? inner = null)
        : base(message, inner)
    {
        Kind = kind;
        StatusCode = statusCode;
        Code = code;
    }

    public ErpErrorKind Kind { get; }
    public int? StatusCode { get; }

    /// <summary>The server's own code: consent, enrolled, revoked, unpaired, off…</summary>
    public string? Code { get; }

    /// <summary>
    /// Worth trying again later without changing anything here (a wrong clock too: it works
    /// again once the clock is set right; and a network in the way, once it lets it through).
    /// </summary>
    public bool IsTransient => Kind is ErpErrorKind.Offline or ErpErrorKind.Timeout or ErpErrorKind.Server or ErpErrorKind.Clock or ErpErrorKind.Blocked;
}

/// <summary>IlmForge's API, as the connector uses it.</summary>
public interface IErpClient
{
    /// <summary>The server's address (https://…), without /api/v1.</summary>
    Uri? BaseUri { get; set; }

    Task<HealthResult> CheckHealthAsync(CancellationToken ct = default);

    /// <summary>
    /// The same check for an address typed on a screen, before it is saved. The
    /// address the connector works with (<see cref="BaseUri"/>) is not changed, so
    /// a test never sends the connector's key or a sign-in anywhere else.
    /// </summary>
    Task<HealthResult> CheckHealthAsync(Uri address, CancellationToken ct = default);

    Task<LoginResult> LoginAsync(string identifier, string password, string? schoolCode, CancellationToken ct = default);

    Task<LoginResult> RefreshAsync(string refreshToken, CancellationToken ct = default);

    // The administrator, signed in
    Task<SetupInfo> GetSetupAsync(string accessToken, CancellationToken ct = default);

    Task<PairResult> PairAsync(string accessToken, PairRequest request, CancellationToken ct = default);

    // Pairing with a code made on the IlmForge website: no sign-in on this computer
    /// <summary>The school a pairing code belongs to, its branches and rules. The code stays usable.</summary>
    Task<SetupInfo> CheckPairCodeAsync(string code, CancellationToken ct = default);

    /// <summary>Pair with the code (used up): the key, shown once, and the school's set-up.</summary>
    Task<PairResult> ClaimPairCodeAsync(string code, PairRequest request, CancellationToken ct = default);

    Task<IReadOnlyList<ErpPerson>> SearchPeopleAsync(string accessToken, string type, string search, CancellationToken ct = default);

    Task<EnrolmentInfo> GetEnrolmentAsync(string accessToken, string kind, int personId, CancellationToken ct = default);

    Task<EnrolResult> EnrolAsync(string accessToken, int? deviceId, EnrolRequest request, CancellationToken ct = default);

    Task<RemoveResult> RemoveFingersAsync(string accessToken, string kind, int personId, int? finger, bool withdraw, CancellationToken ct = default);

    // The connector, with its key
    Task<HelloResult> HelloAsync(string deviceKey, HelloRequest request, CancellationToken ct = default);

    /// <summary>The school's fingerprints for this computer, visitors' (Visitor Desk) included.</summary>
    Task<TemplatesResult> GetTemplatesAsync(string deviceKey, string format, DateTimeOffset? since, CancellationToken ct = default);

    Task<IReadOnlyList<EventResult>> SendEventsAsync(string deviceKey, IReadOnlyList<EventDto> events, CancellationToken ct = default);

    /// <summary>Work from the Visitor Desk, waited for up to <paramref name="wait"/> (null: none).</summary>
    Task<JobDto?> NextJobAsync(string deviceKey, TimeSpan wait, CancellationToken ct = default);

    /// <summary>How far a job got, or how it ended; answered with its status (anything but "taken": stop).</summary>
    Task<JobAck> UpdateJobAsync(string deviceKey, string jobId, JobUpdate update, CancellationToken ct = default);
}
