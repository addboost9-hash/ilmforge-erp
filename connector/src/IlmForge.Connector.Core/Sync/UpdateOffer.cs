using IlmForge.Connector.Core.Erp;

namespace IlmForge.Connector.Core.Sync;

/// <summary>
/// A new version offered by the school's IlmForge server: whether it is newer
/// than this one, and whether its download link may be opened. The link comes
/// from a server answer, so only https links to places IlmForge publishes from
/// are opened: the paired server itself, IlmForge's website, and IlmForge's
/// releases on GitHub (and GitHub's download host they redirect to).
/// </summary>
public static class UpdateOffer
{
    /// <summary>IlmForge's account on GitHub: only its releases are trusted there.</summary>
    public const string GitHubOwner = "addboost9-hash";

    private static readonly string[] AnyPath = { ErpClient.WebsiteHost, "objects.githubusercontent.com" };

    /// <summary>The offered version is newer than this one ("v1.3.0" and "1.3.0" both read).</summary>
    public static bool IsNewer(string? offered, string current)
        => offered is not null
           && Version.TryParse(offered.Trim().TrimStart('v', 'V'), out var a)
           && Version.TryParse(current.Trim().TrimStart('v', 'V'), out var b)
           && a > b;

    /// <summary>The link, if it may be opened; null when it is not https or goes elsewhere.</summary>
    public static Uri? SafeDownload(string? url, string? serverUrl)
    {
        if (!Uri.TryCreate(url, UriKind.Absolute, out var u) || u.Scheme != Uri.UriSchemeHttps || u.UserInfo.Length > 0) return null;
        var host = u.Host;
        if (AnyPath.Any(h => string.Equals(h, host, StringComparison.OrdinalIgnoreCase))) return u;
        if (string.Equals(host, "github.com", StringComparison.OrdinalIgnoreCase)
            && u.AbsolutePath.StartsWith($"/{GitHubOwner}/", StringComparison.OrdinalIgnoreCase)) return u;
        try
        {
            if (serverUrl is not null && string.Equals(ErpClient.NormalizeBaseUrl(serverUrl).Host, host, StringComparison.OrdinalIgnoreCase)) return u;
        }
        catch (ErpException) { }
        return null;
    }
}
