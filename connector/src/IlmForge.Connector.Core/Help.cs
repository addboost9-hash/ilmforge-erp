namespace IlmForge.Connector.Core;

/// <summary>
/// Where school staff get help, in one place, so every screen and message
/// points to the same guide and names the website's pages the same way.
/// </summary>
public static class Help
{
    /// <summary>The setup guide (PDF): ZKTeco's driver, plugging the reader in, the set-up, daily use.</summary>
    public const string GuideUrl = "https://ilmforge-erp.vercel.app/guides/IlmForge-Biometric-Connector-Guide.pdf";

    /// <summary>IlmForge support on WhatsApp.</summary>
    public const string SupportWhatsApp = "0346-5146609";

    /// <summary>The website's list of connectors and machines (a tab of the Fingerprint Machines page).</summary>
    public const string MachinesPath = "Attendance Tracker → Fingerprint Machines → Machines";

    /// <summary>The website's list of connectors and machines, for messages.</summary>
    public const string MachinesPage = "Daffodils ERP website: " + MachinesPath;

    /// <summary>The website's attendance rules for fingerprint scans, for messages.</summary>
    public const string RulesPage = "Daffodils ERP website: Attendance Tracker → Fingerprint Machines → Rules";

    /// <summary>Added to a message about the reader's driver: where the button is.</summary>
    public const string GuidePointer = "Help: Fingerprint reader → Open the setup guide.";

    /// <summary>How to set this computer's clock right.</summary>
    public const string ClockFix = "Windows Settings → Time & language → Date & time → Set time automatically";
}
