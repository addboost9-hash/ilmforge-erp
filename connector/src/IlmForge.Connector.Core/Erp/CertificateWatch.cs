using System.Globalization;
using System.Net.Security;
using System.Security.Cryptography.X509Certificates;

namespace IlmForge.Connector.Core.Erp;

/// <summary>
/// Notes what was wrong with a server certificate Windows refused, so that a refused
/// secure connection is explained rightly. A certificate is valid between two dates: on a
/// computer whose clock is days out (a flat CMOS battery is common) the server's own
/// certificate is refused. A network in the way (a Wi-Fi sign-in page, a finished internet
/// package, a firewall) shows its own certificate instead, and "your date or time is
/// wrong" would then make staff set a right clock wrong. It only looks: a certificate
/// Windows refuses stays refused.
/// </summary>
public sealed class CertificateWatch
{
    /// <summary>How long a refusal explains a failed connection (other calls run at the same time).</summary>
    private static readonly TimeSpan Fresh = TimeSpan.FromMinutes(2);

    // Only the dates fail on a computer with a wrong clock. Revocation that could not be
    // checked says nothing either way.
    private const X509ChainStatusFlags DatesOnly = X509ChainStatusFlags.NotTimeValid | X509ChainStatusFlags.NotTimeNested | X509ChainStatusFlags.CtlNotTimeValid
        | X509ChainStatusFlags.RevocationStatusUnknown | X509ChainStatusFlags.OfflineRevocation;

    private readonly TimeProvider _clock;
    private volatile Refusal? _last;

    public CertificateWatch(TimeProvider? clock = null) => _clock = clock ?? TimeProvider.System;

    /// <summary>
    /// A certificate refused: this computer's time then, the certificate's dates, whether
    /// anything but the dates was wrong (not trusted, another name, none), and the details
    /// for the log.
    /// </summary>
    public sealed record Refusal(DateTimeOffset At, DateTimeOffset NotBefore, DateTimeOffset NotAfter, bool OtherProblems, string Details)
    {
        /// <summary>This computer's time was outside the certificate's dates and nothing else was wrong: the clock.</summary>
        public bool ClockLikely => !OtherProblems && (At < NotBefore || At > NotAfter);
    }

    /// <summary>
    /// For SocketsHttpHandler.SslOptions.RemoteCertificateValidationCallback. Accepts
    /// exactly what Windows accepts (no problem found); only notes the rest.
    /// </summary>
    public bool Check(object sender, X509Certificate? certificate, X509Chain? chain, SslPolicyErrors errors)
    {
        if (errors == SslPolicyErrors.None) return true;
        try { Note(Describe(certificate, chain, errors)); }
        catch (Exception) { /* Noting must never change the answer. */ }
        return false;
    }

    /// <summary>The certificate refused a moment ago, if there was one.</summary>
    public Refusal? Recent()
    {
        var r = _last;
        return r is not null && (_clock.GetUtcNow() - r.At).Duration() < Fresh ? r : null;
    }

    internal void Note(Refusal refusal) => _last = refusal;

    private Refusal Describe(X509Certificate? certificate, X509Chain? chain, SslPolicyErrors errors)
    {
        var now = _clock.GetUtcNow();
        var flags = X509ChainStatusFlags.NoError;
        if (chain is not null)
            foreach (var s in chain.ChainStatus) flags |= s.Status;
        var other = (errors & (SslPolicyErrors.RemoteCertificateNameMismatch | SslPolicyErrors.RemoteCertificateNotAvailable)) != 0
            || (flags & ~DatesOnly) != 0;
        if (certificate is null)
            return new Refusal(now, DateTimeOffset.MinValue, DateTimeOffset.MaxValue, true, $"no certificate ({errors})");
        var c = certificate as X509Certificate2;
        var made = c is null;
        c ??= new X509Certificate2(certificate);
        try
        {
            var from = new DateTimeOffset(c.NotBefore.ToUniversalTime(), TimeSpan.Zero);
            var to = new DateTimeOffset(c.NotAfter.ToUniversalTime(), TimeSpan.Zero);
            var details = string.Create(CultureInfo.InvariantCulture,
                $"{c.Subject} (issued by {c.Issuer}), valid {from:u} to {to:u}, this computer's time {now:u}; {errors}; chain: {flags}");
            return new Refusal(now, from, to, other, details);
        }
        finally
        {
            if (made) c.Dispose();
        }
    }
}
