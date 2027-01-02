using System.Globalization;
using System.Text;

namespace IlmForge.Connector.Core.Erp;

/// <summary>
/// What is typed to sign in or pair, tidied, and why a sign-in was refused, in
/// words school staff can act on. People paste their phone number from
/// WhatsApp (with invisible direction marks), the school's link instead of its
/// code, a pairing code in small letters with a space: all of that is fine.
/// </summary>
public static class SignInText
{
    /// <summary>The email or phone as IlmForge matches it.</summary>
    public static string Identifier(string? text)
    {
        var s = Visible(text).Trim();
        // A phone number with spaces, dashes or brackets: only its digits (and a leading +).
        var digits = s.Count(char.IsAsciiDigit);
        if (digits >= 10 && s.All(c => char.IsAsciiDigit(c) || c is ' ' or '-' or '(' or ')' or '.' or '+'))
            return (s.StartsWith('+') ? "+" : "") + new string(s.Where(char.IsAsciiDigit).ToArray());
        return s;
    }

    /// <summary>
    /// The school code (IlmForge's slug), also when the school's link was pasted
    /// (…/s/future-foundation-school, …/login?slug=…). Null when empty.
    /// </summary>
    public static string? SchoolCode(string? text)
    {
        var s = Visible(text).Trim();
        if (s.Length == 0) return null;
        if (s.Contains('/') || s.Contains('?') || s.Contains("://", StringComparison.Ordinal))
        {
            var u = Uri.TryCreate(s.Contains("://", StringComparison.Ordinal) ? s : "https://x/" + s.TrimStart('/'), UriKind.Absolute, out var parsed) ? parsed : null;
            if (u is not null)
            {
                var query = u.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries)
                    .Select(p => p.Split('=', 2)).FirstOrDefault(p => p.Length == 2 && p[0].Equals("slug", StringComparison.OrdinalIgnoreCase));
                if (query is not null) return Slug(Uri.UnescapeDataString(query[1]));
                var parts = u.AbsolutePath.Split('/', StringSplitOptions.RemoveEmptyEntries);
                var at = Array.FindIndex(parts, p => p.Equals("s", StringComparison.OrdinalIgnoreCase));
                if (at >= 0 && at + 1 < parts.Length) return Slug(Uri.UnescapeDataString(parts[at + 1]));
                var last = parts.LastOrDefault(p => !p.Equals("login", StringComparison.OrdinalIgnoreCase));
                if (last is not null) return Slug(Uri.UnescapeDataString(last));
            }
        }
        return Slug(s);
    }

    private static string? Slug(string s)
    {
        var t = s.Trim().ToLowerInvariant();
        return t.Length == 0 ? null : t;
    }

    /// <summary>A pairing code as IlmForge makes it: 8 capitals and digits (the dash and spaces dropped).</summary>
    public static string PairCode(string? text)
        => new string(Visible(text).ToUpperInvariant().Where(c => c is >= 'A' and <= 'Z' or >= '0' and <= '9').ToArray());

    /// <summary>For the log: enough to recognise the account, not the whole address.</summary>
    public static string Mask(string? identifier)
    {
        var s = Identifier(identifier);
        if (s.Length == 0) return "(empty)";
        var at = s.IndexOf('@');
        if (at > 0) return s[..Math.Min(2, at)] + "***" + s[at..];
        return s.Length <= 4 ? "***" : s[..Math.Min(4, s.Length - 3)] + "***" + s[^3..];
    }

    // ── Why a sign-in was refused ──

    public const string WrongPassword = "The email/phone or password is not right. Type exactly the email (or mobile number) and password you use on the Daffodils ERP website, and check that Caps Lock is off. Forgot the password? On the Daffodils ERP website press \"Forgot password\".";

    public const string PhoneNotVerified = "This account's mobile number is not verified yet. Sign in once on the Daffodils ERP website (ilmforge-erp.vercel.app) and type the code sent to your phone, then sign in here.";

    public static string SchoolInactive => $"This school's Daffodils ERP account is not active (its plan expired or it was switched off), so nobody can sign in to it. Renew it on the Daffodils ERP website, or ask Daffodils ERP support (WhatsApp {Help.SupportWhatsApp}).";

    public const string Deactivated = "This account is switched off in Daffodils ERP. Ask the school's owner to switch it on again, or sign in with another administrator account.";

    public const string TooMany = "Too many wrong passwords from this computer. Wait 15 minutes, then try again.";

    /// <summary>The refusal in words to act on; anything else (no internet, a sleeping server…) is kept as it was.</summary>
    public static ErpException Explain(ErpException e)
    {
        var text = e.Code switch
        {
            "INVALID_CREDENTIALS" => WrongPassword,
            "PHONE_UNVERIFIED" => PhoneNotVerified,
            "SCHOOL_INACTIVE" => SchoolInactive,
            "ACCOUNT_DEACTIVATED" => Deactivated,
            _ => e.StatusCode switch
            {
                401 => WrongPassword,
                429 => TooMany,
                // An IlmForge from before the codes: its own words.
                403 when e.Message.Contains("School account is inactive", StringComparison.OrdinalIgnoreCase) => SchoolInactive,
                403 when e.Message.Contains("deactivated", StringComparison.OrdinalIgnoreCase) => Deactivated,
                403 when e.Message.Contains("Phone not verified", StringComparison.OrdinalIgnoreCase) => PhoneNotVerified,
                _ => null,
            },
        };
        return text is null ? e : new ErpException(e.Kind, text, e.StatusCode, e.Code, e);
    }

    public static string NotAdmin(AdminUser user, SchoolRef? school)
    {
        var who = user.Name ?? user.Email ?? user.Phone ?? "This";
        var where = string.IsNullOrWhiteSpace(school?.Name) ? "" : $" at {school!.Name}";
        return $"{who} is a {RoleName(user.Role)} account{where}. Only the school's administrator (an admin account) can set up the connector and enrol fingerprints. Sign in with the admin account: the one that registered the school, or an admin it added.";
    }

    public static string RoleName(string? role) => (role ?? "").ToLowerInvariant() switch
    {
        "super_admin" => "owner",
        "admin" => "administrator",
        "principal" => "principal",
        "teacher" => "teacher",
        "accountant" => "accountant",
        "gatekeeper" => "gatekeeper",
        "parent" => "parent",
        "student" => "student",
        "" => "user",
        var r => r.Replace('_', ' '),
    };

    /// <summary>The text without invisible characters (direction marks, zero-width and non-breaking spaces).</summary>
    private static string Visible(string? text)
    {
        if (string.IsNullOrEmpty(text)) return "";
        var b = new StringBuilder(text.Length);
        foreach (var c in text)
        {
            if (c is '\u00A0' or '\u2007' or '\u202F') { b.Append(' '); continue; }
            if (CharUnicodeInfo.GetUnicodeCategory(c) == UnicodeCategory.Format) continue;
            b.Append(c);
        }
        return b.ToString();
    }
}
