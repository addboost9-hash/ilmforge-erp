using IlmForge.Connector.Core.Config;

namespace IlmForge.Connector.Core.Erp;

/// <summary>
/// The school administrator signed in on the connector, for setting it up,
/// enrolling and removing fingerprints. The tokens live in memory only:
/// closing the program, signing out or 15 minutes without use ends the
/// session. Attendance never needs it (the connector's own key is used).
/// </summary>
public sealed class AdminSession
{
    // As IlmForge allows its fingerprint pages (/api/v1/biometric): not the principal.
    public static readonly string[] AdminRoles = { "super_admin", "admin" };

    private readonly IErpClient _erp;
    private readonly SettingsProvider _settings;
    private readonly TimeProvider _clock;
    private readonly SemaphoreSlim _refresh = new(1, 1);
    private string? _access;
    private string? _refreshToken;
    private DateTimeOffset _issuedAt;
    private DateTimeOffset _lastUse;

    public AdminSession(IErpClient erp, SettingsProvider settings, TimeProvider? clock = null)
    {
        _erp = erp;
        _settings = settings;
        _clock = clock ?? TimeProvider.System;
    }

    public event EventHandler? Changed;

    /// <summary>No use for this long ends the session.</summary>
    public TimeSpan IdleTimeout { get; set; } = TimeSpan.FromMinutes(15);

    /// <summary>The access token is renewed after this long (IlmForge's last 15 minutes).</summary>
    public TimeSpan RenewAfter { get; set; } = TimeSpan.FromMinutes(12);

    public AdminUser? User { get; private set; }
    public SchoolRef? School { get; private set; }

    public bool IsSignedIn
    {
        get
        {
            if (_access is null) return false;
            if (_clock.GetUtcNow() - _lastUse > IdleTimeout)
            {
                SignOut();
                return false;
            }
            return true;
        }
    }

    /// <summary>
    /// Other schools the same email and password administer (IlmForge names them), so
    /// the screen can say how to choose one (the school code). Empty for most people.
    /// </summary>
    public IReadOnlyList<SchoolRef> AlsoIn { get; private set; } = Array.Empty<SchoolRef>();

    /// <param name="allowOtherSchool">
    /// The set-up only: a computer set up for one school may be moved to another (it
    /// asks first). Everywhere else an account of another school is refused.
    /// </param>
    public async Task SignInAsync(string identifier, string password, string? schoolCode, bool allowOtherSchool = false, CancellationToken ct = default)
    {
        var id = SignInText.Identifier(identifier);
        if (id.Length == 0 || string.IsNullOrEmpty(password))
            throw new ErpException(ErpErrorKind.Validation, "Enter your Daffodils ERP email (or mobile number) and password: the same ones you use on the Daffodils ERP website.");
        _erp.BaseUri = ErpClient.NormalizeBaseUrl(_settings.Current.ErpUrl);
        LoginResult r;
        try { r = await _erp.LoginAsync(id, password, SignInText.SchoolCode(schoolCode), ct).ConfigureAwait(false); }
        catch (ErpException e) { throw SignInText.Explain(e); }
        if (r.User is null || string.IsNullOrEmpty(r.AccessToken))
            throw new ErpException(ErpErrorKind.BadResponse, "The server's answer to the sign-in could not be read.");
        if (!AdminRoles.Contains(r.User.Role))
            throw new ErpException(ErpErrorKind.Forbidden, SignInText.NotAdmin(r.User, r.School), 403, "NOT_ADMIN");
        if (r.MustChangePassword)
            throw new ErpException(ErpErrorKind.Forbidden, "Daffodils ERP asks you to change your password first. Change it on the Daffodils ERP website, then sign in here.", 403, "MUST_CHANGE_PASSWORD");
        var s = _settings.Current;
        if (!allowOtherSchool && s.IsPaired && s.SchoolId != r.User.SchoolId)
            throw new ErpException(ErpErrorKind.Forbidden, $"This computer is paired with {s.SchoolName ?? "another school"}. Sign in with an account of that school (or open Set-up to move it to {r.School?.Name ?? "your school"}).", 403, "OTHER_SCHOOL");
        _access = r.AccessToken;
        _refreshToken = r.RefreshToken;
        _issuedAt = _lastUse = _clock.GetUtcNow();
        User = r.User;
        School = r.School;
        AlsoIn = r.AlsoIn?.Where(x => !string.IsNullOrWhiteSpace(x.Name)).ToList() ?? new List<SchoolRef>();
        // Offered next time (never the password).
        if (!string.Equals(s.LastSignIn, id, StringComparison.Ordinal)) _settings.Update(x => x.LastSignIn = id);
        Changed?.Invoke(this, EventArgs.Empty);
    }

    /// <summary>A valid access token, renewed when old; signs out (and throws) if it cannot be.</summary>
    public async Task<string> GetAccessTokenAsync(CancellationToken ct = default)
    {
        if (!IsSignedIn) throw new ErpException(ErpErrorKind.Unauthorized, "Sign in as the school's administrator first.");
        var now = _clock.GetUtcNow();
        if (now - _issuedAt >= RenewAfter && _refreshToken is not null)
        {
            await _refresh.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                if (_clock.GetUtcNow() - _issuedAt >= RenewAfter && _refreshToken is not null)
                {
                    try
                    {
                        var r = await _erp.RefreshAsync(_refreshToken, ct).ConfigureAwait(false);
                        _access = r.AccessToken;
                        if (!string.IsNullOrEmpty(r.RefreshToken)) _refreshToken = r.RefreshToken;
                        _issuedAt = _clock.GetUtcNow();
                    }
                    catch (ErpException e) when (e.Kind is ErpErrorKind.Unauthorized or ErpErrorKind.Forbidden or ErpErrorKind.Validation)
                    {
                        SignOut();
                        throw new ErpException(ErpErrorKind.Unauthorized, "Your sign-in has ended: sign in again.", e.StatusCode, inner: e);
                    }
                }
            }
            finally { _refresh.Release(); }
        }
        _lastUse = _clock.GetUtcNow();
        return _access!;
    }

    /// <summary>Call after a server says the token is not valid any more.</summary>
    public void Expired() => SignOut();

    public void Touch()
    {
        if (_access is not null) _lastUse = _clock.GetUtcNow();
    }

    public void SignOut()
    {
        var was = _access is not null;
        _access = null;
        _refreshToken = null;
        User = null;
        School = null;
        AlsoIn = Array.Empty<SchoolRef>();
        if (was) Changed?.Invoke(this, EventArgs.Empty);
    }
}
