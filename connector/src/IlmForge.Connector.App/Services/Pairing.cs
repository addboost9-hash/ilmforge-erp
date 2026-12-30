using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Storage;

namespace IlmForge.Connector.App.Services;

/// <summary>
/// Pairing undone or done again, in one place for Settings and the set-up.
/// What the school already set up (the server, the reader and its driver, the
/// rules, storage) is kept: only the sign-in and the pairing are done again.
/// Scans waiting on this computer are never touched.
/// </summary>
public static class Pairing
{
    public const string ServerChangedReason = "The server address changed, so this computer must be paired again. Scans waiting here are kept.";

    public const string UnpairedReason = "This computer was unpaired. Connect to your school (step 3: a pairing code from the website, or the admin's sign-in) and pair it (step 4) to take attendance again; the server, reader and rules set up before are kept. Scans waiting here are kept.";

    public const string RerunReason = "Pair again or change the branch: connect to your school (step 3: a pairing code or the admin's sign-in) and pair (step 4). Attendance carries on with the current pairing until then; Cancel keeps the current set-up.";

    /// <summary>Steps that depend on the pairing: the sign-in, pairing, the sync test, saving the key, the summary.</summary>
    private static readonly string[] PairingSteps = { "3", "4", "10", "11", "12" };

    /// <summary>
    /// Forget the key: the connector stops sending and the set-up must pair it again.
    /// When the server changed, its connection test is redone too.
    /// </summary>
    public static void Forget(SettingsProvider settings, IConnectorStore store, string reason, bool serverChanged)
    {
        store.SetSecret(Secrets.DeviceKey, null);
        settings.Update(x =>
        {
            x.DeviceId = null;
            x.DeviceName = null;
            x.TemplatesSignature = null;
            x.TemplatesSinceUtc = null;
            var steps = new Dictionary<string, string>(x.Setup.Steps);
            foreach (var k in PairingSteps) steps.Remove(k);
            if (serverChanged) steps.Remove("2");
            x.Setup = new SetupProgress { Steps = steps, Reason = reason };
        });
    }

    /// <summary>
    /// "Pair again / change branch" on a set-up, paired computer: the set-up opens at
    /// the pairing, attendance carries on with the current key until a new one replaces it.
    /// </summary>
    public static void Reopen(SettingsProvider settings, bool signedIn)
    {
        settings.Update(x =>
        {
            x.Setup.Rerun = true;
            x.Setup.Reason = RerunReason;
            x.Setup.Steps.Remove("4");
            x.Setup.Steps.Remove("12");
            // The administrator has just signed in to open it: no need to do it twice.
            if (signedIn) x.Setup.Steps["3"] = "ok";
            else x.Setup.Steps.Remove("3");
        });
    }

    /// <summary>Leave a re-opened set-up, keeping the pairing as it is (new or old).</summary>
    public static void CancelRerun(SettingsProvider settings)
    {
        settings.Update(x =>
        {
            x.Setup.Rerun = false;
            x.Setup.Reason = null;
            if (x.IsPaired)
            {
                x.Setup.Steps["3"] = "ok";
                x.Setup.Steps["4"] = "ok";
                x.Setup.Steps["12"] = "ok";
            }
        });
    }
}
