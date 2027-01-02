using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Net.Sockets;
using System.Text.Json;

namespace IlmForge.Connector.Core.Erp;

/// <summary>
/// IlmForge's API over HTTPS. Tokens and keys go in the Authorization header,
/// never in an address. Every failure becomes an <see cref="ErpException"/>
/// whose message school staff can act on; the technical cause stays in
/// <see cref="Exception.InnerException"/> for the log.
/// </summary>
public sealed class ErpClient : IErpClient
{
    private readonly HttpClient _http;
    private readonly CertificateWatch? _certificates;
    private Uri? _base;

    /// <param name="http">The connection to the server.</param>
    /// <param name="certificates">Set as its handler's certificate check: a refused secure
    /// connection is then blamed on the clock only when the clock is the cause.</param>
    public ErpClient(HttpClient http, CertificateWatch? certificates = null)
    {
        _http = http;
        _certificates = certificates;
        _http.Timeout = Timeout.InfiniteTimeSpan; // each call sets its own
    }

    /// <summary>A secure connection refused, and not for the clock (a network in the way). The sync adds what happens to scans.</summary>
    public const string BlockedMessage = "Something on this network is blocking the secure connection (a Wi-Fi sign-in page, a finished internet package, or a firewall).";

    /// <summary>A secure connection refused because this computer's time is outside the server certificate's dates.</summary>
    public const string ClockMessage = $"The connection to Daffodils ERP could not be trusted: this computer's date or time is wrong. Fix it: {Help.ClockFix}.";

    /// <summary>A Daffodils ERP Desktop address (the school network, http, port 8090) typed into the connector.</summary>
    public const string DesktopAddressMessage = "This looks like a Daffodils ERP Desktop address on the school network. The connector works with Daffodils ERP online ("
        + Config.ConnectorSettings.DefaultErpUrl + "). With Desktop, plug the reader into the Desktop computer; it reads it by itself.";

    /// <summary>The port Daffodils ERP Desktop serves the school network on (backend/src/desktop-server.js).</summary>
    public const int DesktopPort = 8090;

    public Uri? BaseUri
    {
        get => _base;
        set => _base = value;
    }

    /// <summary>IlmForge's website (the pages people open in a browser): not the server the connector talks to.</summary>
    public const string WebsiteHost = "ilmforge-erp.vercel.app";

    /// <summary>
    /// The server address as typed ("ilmforge-erp.onrender.com", ".../api/v1/")
    /// made into https://host[:port]. HTTPS is required, except for this
    /// computer itself (testing).
    /// </summary>
    public static Uri NormalizeBaseUrl(string? text) => TidyBaseUrl(text).Address;

    /// <summary>
    /// The server address as typed, tidied, with what was changed in words
    /// (null when nothing worth saying). Staff paste all sorts of addresses: the
    /// website's, a page of it, http:// … The connector needs only the server's
    /// own address, so the rest is left out and the screen says why.
    /// </summary>
    public static TidiedAddress TidyBaseUrl(string? text)
    {
        var s = (text ?? "").Trim();
        if (s.Length == 0) throw new ErpException(ErpErrorKind.Validation, "Enter the Daffodils ERP server address, for example https://ilmforge-erp.onrender.com.");
        var typedScheme = s.Contains("://", StringComparison.Ordinal);
        if (!typedScheme) s = "https://" + s;
        if (!Uri.TryCreate(s, UriKind.Absolute, out var u) || (u.Scheme != Uri.UriSchemeHttps && u.Scheme != Uri.UriSchemeHttp) || string.IsNullOrEmpty(u.Host))
            throw new ErpException(ErpErrorKind.Validation, "That is not a web address. Enter the Daffodils ERP server address, for example https://ilmforge-erp.onrender.com.");

        // Daffodils ERP Desktop serves the school network over plain http (port 8090). Made
        // https it only failed later, with a misleading message. An address on the school
        // network typed with https:// on purpose is left alone (a server of the school's own).
        if (u.Port == DesktopPort || (IsSchoolNetwork(u) && !(typedScheme && u.Scheme == Uri.UriSchemeHttps)))
            throw new ErpException(ErpErrorKind.Validation, DesktopAddressMessage);

        // The website's address does not answer the connector: the server is elsewhere.
        if (string.Equals(u.Host, WebsiteHost, StringComparison.OrdinalIgnoreCase) || string.Equals(u.Host, "www." + WebsiteHost, StringComparison.OrdinalIgnoreCase))
            return new TidiedAddress(new Uri(Config.ConnectorSettings.DefaultErpUrl + "/"), $"That is the website's address; the server is {Config.ConnectorSettings.DefaultErpUrl}.");

        var notes = new List<string>();
        var scheme = u.Scheme;
        if (scheme == Uri.UriSchemeHttp && !u.IsLoopback)
        {
            // Passwords, keys and fingerprints never travel unencrypted.
            scheme = Uri.UriSchemeHttps;
            notes.Add("The address now starts with https:// so that passwords and fingerprints travel encrypted.");
        }
        // "/api" and "/api/v1" are IlmForge's own and are added by the connector: what is
        // before them is kept (a server set up under a folder, https://host.pk/ilmforge/api/v1).
        // Any other path is a page of the site pasted by mistake: only the server is needed.
        var pasted = u.AbsolutePath.TrimEnd('/');
        var path = "";
        var api = new[] { "/api/v1", "/api" }.FirstOrDefault(t => pasted.EndsWith(t, StringComparison.OrdinalIgnoreCase));
        if (api is not null) path = pasted[..^api.Length];
        else if (pasted.Length > 0) notes.Add($"Only the server's address is needed, so \"{pasted}\" was left out.");
        var b = new UriBuilder(scheme, u.Host, u.IsDefaultPort || (scheme != u.Scheme && u.Port == 80) ? -1 : u.Port, path + "/");
        return new TidiedAddress(b.Uri, notes.Count == 0 ? null : string.Join(" ", notes));
    }

    /// <summary>An address of a school's own network: 10.x, 172.16-31.x, 192.168.x, 169.254.x (and their IPv6 kinds).</summary>
    private static bool IsSchoolNetwork(Uri u)
    {
        if (u.HostNameType is not (UriHostNameType.IPv4 or UriHostNameType.IPv6) || !IPAddress.TryParse(u.DnsSafeHost, out var ip)) return false;
        if (ip.IsIPv4MappedToIPv6) ip = ip.MapToIPv4();
        if (ip.AddressFamily == AddressFamily.InterNetworkV6) return ip.IsIPv6LinkLocal || ip.IsIPv6SiteLocal || ip.IsIPv6UniqueLocal;
        var b = ip.GetAddressBytes();
        return b[0] == 10 || (b[0] == 172 && b[1] >= 16 && b[1] <= 31) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254);
    }

    private Uri Url(string relative)
    {
        if (_base is null) throw new ErpException(ErpErrorKind.Validation, "The Daffodils ERP server address is not set.");
        return new Uri(_base, relative);
    }

    public Task<HealthResult> CheckHealthAsync(CancellationToken ct = default) => HealthAsync(Url("health"), ct);

    public Task<HealthResult> CheckHealthAsync(Uri address, CancellationToken ct = default) => HealthAsync(new Uri(address, "health"), ct);

    private async Task<HealthResult> HealthAsync(Uri url, CancellationToken ct)
    {
        using var req = new HttpRequestMessage(HttpMethod.Get, url);
        // A free server asleep takes up to a minute to wake.
        using var res = await SendAsync(req, TimeSpan.FromSeconds(75), ct).ConfigureAwait(false);
        var body = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
        JsonElement j;
        try { j = JsonDocument.Parse(body).RootElement; }
        catch (JsonException)
        {
            var html = body.TrimStart().StartsWith('<');
            // A web page from Daffodils ERP online's own server address is the network's (a
            // Wi-Fi sign-in page, a firewall's page): that address is never the website.
            if (html && string.Equals(url.Host, new Uri(Config.ConnectorSettings.DefaultErpUrl).Host, StringComparison.OrdinalIgnoreCase))
                throw new ErpException(ErpErrorKind.Blocked, BlockedMessage, (int)res.StatusCode);
            throw new ErpException(ErpErrorKind.BadResponse, html
                ? $"This address is Daffodils ERP's website, not its server. Enter the server address (for example {Config.ConnectorSettings.DefaultErpUrl})."
                : "This address is not a Daffodils ERP server.");
        }
        var status = j.TryGetProperty("status", out var st) ? st.GetString() : null;
        var version = j.TryGetProperty("version", out var v) ? v.GetString() : null;
        if (res.StatusCode == HttpStatusCode.ServiceUnavailable || status == "error")
            return new HealthResult(false, "The Daffodils ERP server is running but cannot reach its database right now. Try again in a few minutes.", version);
        if (!res.IsSuccessStatusCode || status != "ok")
            throw new ErpException(ErpErrorKind.BadResponse, "This address is not a Daffodils ERP server.", (int)res.StatusCode);
        return new HealthResult(true, "Connected to the Daffodils ERP server.", version);
    }

    public Task<LoginResult> LoginAsync(string identifier, string password, string? schoolCode, CancellationToken ct = default)
    {
        var id = (identifier ?? "").Trim();
        var slug = string.IsNullOrWhiteSpace(schoolCode) ? null : schoolCode.Trim();
        // purpose: IlmForge then prefers the person's administrator account and names
        // the other schools they administer (an email or phone can be in several schools).
        object body = id.Contains('@', StringComparison.Ordinal)
            ? new { email = id, password, schoolSlug = slug, purpose = "connector" }
            : new { phone = id, password, schoolSlug = slug, purpose = "connector" };
        return CallAsync<LoginResult>(HttpMethod.Post, "api/v1/auth/login", body, null, Who.User, TimeSpan.FromSeconds(75), ct);
    }

    public Task<LoginResult> RefreshAsync(string refreshToken, CancellationToken ct = default)
        => CallAsync<LoginResult>(HttpMethod.Post, "api/v1/auth/refresh", new { refreshToken }, null, Who.User, TimeSpan.FromSeconds(30), ct);

    public Task<SetupInfo> GetSetupAsync(string accessToken, CancellationToken ct = default)
        => CallAsync<SetupInfo>(HttpMethod.Get, "api/v1/biometric/connector/setup", null, accessToken, Who.User, TimeSpan.FromSeconds(30), ct);

    public Task<PairResult> PairAsync(string accessToken, PairRequest request, CancellationToken ct = default)
        => CallAsync<PairResult>(HttpMethod.Post, "api/v1/biometric/connector/pair", request, accessToken, Who.User, TimeSpan.FromSeconds(30), ct);

    // A sleeping server takes up to a minute to wake: the code is often the first thing sent.
    public Task<SetupInfo> CheckPairCodeAsync(string code, CancellationToken ct = default)
        => CallAsync<SetupInfo>(HttpMethod.Post, "machine/connector/pair/check", new { code }, null, Who.Pairing, TimeSpan.FromSeconds(75), ct);

    public Task<PairResult> ClaimPairCodeAsync(string code, PairRequest request, CancellationToken ct = default)
        => CallAsync<PairResult>(HttpMethod.Post, "machine/connector/pair/claim",
            new { code, name = request.Name, computer = request.Computer, appVersion = request.AppVersion, campusId = request.CampusId, replaceId = request.ReplaceId },
            null, Who.Pairing, TimeSpan.FromSeconds(75), ct);

    public async Task<IReadOnlyList<ErpPerson>> SearchPeopleAsync(string accessToken, string type, string search, CancellationToken ct = default)
    {
        var t = type == "staff" ? "staff" : "students";
        var q = $"api/v1/biometric/people?type={t}&search={Uri.EscapeDataString((search ?? "").Trim())}";
        return await CallAsync<List<ErpPerson>>(HttpMethod.Get, q, null, accessToken, Who.User, TimeSpan.FromSeconds(45), ct).ConfigureAwait(false);
    }

    public Task<EnrolmentInfo> GetEnrolmentAsync(string accessToken, string kind, int personId, CancellationToken ct = default)
        => CallAsync<EnrolmentInfo>(HttpMethod.Get, $"api/v1/biometric/connector/enrolment/{Kind(kind)}/{personId}", null, accessToken, Who.User, TimeSpan.FromSeconds(30), ct);

    public Task<EnrolResult> EnrolAsync(string accessToken, int? deviceId, EnrolRequest request, CancellationToken ct = default)
        => CallAsync<EnrolResult>(HttpMethod.Post, "api/v1/biometric/connector/enrol", request, accessToken, Who.User, TimeSpan.FromSeconds(45), ct,
            deviceId is int id ? ("X-Connector-Device", id.ToString(System.Globalization.CultureInfo.InvariantCulture)) : null);

    public Task<RemoveResult> RemoveFingersAsync(string accessToken, string kind, int personId, int? finger, bool withdraw, CancellationToken ct = default)
    {
        var q = new List<string>();
        if (finger is int f) q.Add($"finger={f}");
        if (withdraw) q.Add("withdraw=1");
        var url = $"api/v1/biometric/connector/enrol/{Kind(kind)}/{personId}" + (q.Count > 0 ? "?" + string.Join('&', q) : "");
        return CallAsync<RemoveResult>(HttpMethod.Delete, url, null, accessToken, Who.User, TimeSpan.FromSeconds(30), ct);
    }

    public Task<HelloResult> HelloAsync(string deviceKey, HelloRequest request, CancellationToken ct = default)
        => CallAsync<HelloResult>(HttpMethod.Post, "machine/connector/v1/hello", request, deviceKey, Who.Device, TimeSpan.FromSeconds(60), ct);

    public Task<TemplatesResult> GetTemplatesAsync(string deviceKey, string format, DateTimeOffset? since, CancellationToken ct = default)
    {
        // visitors=1: this connector knows visitors' fingerprints (1.1.0), so they are sent too.
        var url = $"machine/connector/v1/templates?format={Uri.EscapeDataString(format)}&visitors=1";
        if (since is DateTimeOffset s) url += "&since=" + Uri.EscapeDataString(s.UtcDateTime.ToString("O", System.Globalization.CultureInfo.InvariantCulture));
        return CallAsync<TemplatesResult>(HttpMethod.Get, url, null, deviceKey, Who.Device, TimeSpan.FromSeconds(120), ct);
    }

    public async Task<IReadOnlyList<EventResult>> SendEventsAsync(string deviceKey, IReadOnlyList<EventDto> events, CancellationToken ct = default)
    {
        var body = await CallAsync<EventsBody>(HttpMethod.Post, "machine/connector/v1/events", new { events }, deviceKey, Who.Device, TimeSpan.FromSeconds(60), ct).ConfigureAwait(false);
        return body.Results;
    }

    public async Task<JobDto?> NextJobAsync(string deviceKey, TimeSpan wait, CancellationToken ct = default)
    {
        var secs = (int)Math.Clamp(wait.TotalSeconds, 0, 30);
        // Held open by the server for up to the wait: a little longer before giving up.
        var poll = await CallAsync<JobPoll>(HttpMethod.Get, $"machine/connector/v1/jobs?wait={secs}", null, deviceKey, Who.Device, TimeSpan.FromSeconds(secs + 20), ct).ConfigureAwait(false);
        return poll.Job is { Id.Length: > 0 } job ? job : null;
    }

    public Task<JobAck> UpdateJobAsync(string deviceKey, string jobId, JobUpdate update, CancellationToken ct = default)
        => CallAsync<JobAck>(HttpMethod.Post, $"machine/connector/v1/jobs/{Uri.EscapeDataString(jobId)}", update, deviceKey, Who.Device, TimeSpan.FromSeconds(30), ct);

    private static string Kind(string kind) => kind == "staff" ? "staff" : "student";

    // User: signed in (or signing in). Device: the connector's key. Pairing: a pairing code.
    private enum Who { User, Device, Pairing }

    private async Task<T> CallAsync<T>(HttpMethod method, string relative, object? body, string? bearer, Who who, TimeSpan timeout, CancellationToken ct, (string Name, string Value)? header = null)
    {
        using var req = new HttpRequestMessage(method, Url(relative));
        if (bearer is not null) req.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        if (header is { } h) req.Headers.TryAddWithoutValidation(h.Name, h.Value);
        req.Headers.Accept.Add(new MediaTypeWithQualityHeaderValue("application/json"));
        if (body is not null) req.Content = JsonContent.Create(body, body.GetType(), options: Json.Options);
        using var res = await SendAsync(req, timeout, ct).ConfigureAwait(false);
        var text = await res.Content.ReadAsStringAsync(ct).ConfigureAwait(false);
        Envelope<T>? env = null;
        try { env = JsonSerializer.Deserialize<Envelope<T>>(text, Json.Options); }
        catch (JsonException e)
        {
            // A web page instead of the server's answer, from an address that answered before:
            // the network put its own page in the way (a Wi-Fi sign-in page, a finished package).
            if (res.IsSuccessStatusCode && text.TrimStart().StartsWith('<'))
                throw new ErpException(ErpErrorKind.Blocked, BlockedMessage, (int)res.StatusCode, inner: e);
            if (res.IsSuccessStatusCode)
                throw new ErpException(ErpErrorKind.BadResponse, "The server's answer could not be read. Is the address Daffodils ERP's server?", (int)res.StatusCode, inner: e);
        }
        if (res.IsSuccessStatusCode && env is { Success: true, Data: not null }) return env.Data;
        throw Failure(res.StatusCode, env?.Message, env?.Code, who);
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage req, TimeSpan timeout, CancellationToken ct)
    {
        using var cts = CancellationTokenSource.CreateLinkedTokenSource(ct);
        cts.CancelAfter(timeout);
        try
        {
            var res = await _http.SendAsync(req, HttpCompletionOption.ResponseContentRead, cts.Token).ConfigureAwait(false);
            return res;
        }
        catch (OperationCanceledException e) when (!ct.IsCancellationRequested)
        {
            throw new ErpException(ErpErrorKind.Timeout, "The Daffodils ERP server took too long to answer. If it was asleep it is waking up: try again in a minute.", inner: e);
        }
        catch (HttpRequestException e) when (e.InnerException is System.Security.Authentication.AuthenticationException)
        {
            throw Untrusted(e);
        }
        catch (HttpRequestException e)
        {
            var dns = e.InnerException is SocketException { SocketErrorCode: SocketError.HostNotFound };
            throw new ErpException(ErpErrorKind.Offline, dns
                ? "The Daffodils ERP server's address was not found. Check the address, and that this computer has internet."
                : "No internet connection, or the Daffodils ERP server cannot be reached.", inner: e);
        }
    }

    /// <summary>
    /// The secure connection was refused. A certificate is valid between two dates: a
    /// computer whose clock is days out (a flat CMOS battery is common) fails here before
    /// anything else. So does a network in the way (a Wi-Fi sign-in page, a finished
    /// internet package, a firewall), and telling staff to change a right clock makes it
    /// wrong. The clock is blamed only when this computer's time was outside the server
    /// certificate's dates and nothing else was wrong with it. What was refused goes to
    /// the log (the inner exception), never to the screen.
    /// </summary>
    private ErpException Untrusted(HttpRequestException e)
    {
        var seen = _certificates?.Recent();
        Exception inner = seen is null ? e : new System.Security.Authentication.AuthenticationException($"Certificate refused: {seen.Details}", e);
        return seen?.ClockLikely == true
            ? new ErpException(ErpErrorKind.Clock, ClockMessage, inner: inner)
            : new ErpException(ErpErrorKind.Blocked, BlockedMessage, inner: inner);
    }

    private static ErpException Failure(HttpStatusCode status, string? message, string? code, Who who)
    {
        var n = (int)status;
        var msg = string.IsNullOrWhiteSpace(message) ? null : message;
        // An IlmForge from before pairing codes answers its "not a connector address" instead.
        if (who == Who.Pairing && n == 404 && code is null)
            return new ErpException(ErpErrorKind.NotFound, "This Daffodils ERP server does not have pairing codes yet (it is an older version). Choose \"Admin email and password\" and sign in instead.", n, "no_codes");
        return n switch
        {
            401 when who == Who.Device => new ErpException(ErpErrorKind.Revoked, msg ?? "This connector is not paired any more: sign in to pair it again.", n, code),
            401 => new ErpException(ErpErrorKind.Unauthorized, msg ?? "Your sign-in has ended: sign in again.", n, code),
            403 => new ErpException(ErpErrorKind.Forbidden, msg ?? "Not allowed.", n, code),
            404 => new ErpException(ErpErrorKind.NotFound, msg ?? "Not found on the server. The server may be an older Daffodils ERP: update it.", n, code),
            400 or 409 or 413 or 422 => new ErpException(ErpErrorKind.Validation, msg ?? "The server refused this.", n, code),
            // A sign-in or a pairing code is never tried again by itself: the person waits.
            429 when who != Who.Device => new ErpException(ErpErrorKind.Forbidden, msg ?? "Too many tries. Wait 15 minutes, then try again.", n, code),
            429 => new ErpException(ErpErrorKind.Server, "The server asked to slow down: trying again shortly.", n, code),
            // "Network authentication required": a Wi-Fi sign-in page answered instead of the server.
            511 => new ErpException(ErpErrorKind.Blocked, BlockedMessage, n, code),
            >= 500 => new ErpException(ErpErrorKind.Server, "The Daffodils ERP server had a problem. It is tried again by itself.", n, code),
            >= 200 and < 300 => new ErpException(ErpErrorKind.BadResponse, msg ?? "The server's answer could not be read.", n, code),
            _ => new ErpException(ErpErrorKind.BadResponse, msg ?? $"The server answered {n}.", n, code),
        };
    }
}

/// <summary>A server address tidied for the connector, and what was changed, in words (or null).</summary>
public sealed record TidiedAddress(Uri Address, string? Note);
