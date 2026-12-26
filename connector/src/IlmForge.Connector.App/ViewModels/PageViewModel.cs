using CommunityToolkit.Mvvm.ComponentModel;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

/// <summary>
/// A page: its title, a busy flag, and one place where problems become a
/// message for the screen. Staff see a plain message; the technical details
/// go to the log only.
/// </summary>
public abstract partial class PageViewModel : ObservableObject
{
    protected readonly ILogger Log;

    protected PageViewModel(ILogger log) => Log = log;

    public abstract string Title { get; }

    [ObservableProperty]
    private bool _busy;

    [ObservableProperty]
    private string? _error;

    [ObservableProperty]
    private string? _notice;

    /// <summary>
    /// The page is on the screen. Pages not shown do not read the database on every
    /// status change: they catch up when they are opened.
    /// </summary>
    public bool IsShown { get; private set; }

    /// <summary>Open the page (called by the window when it shows it).</summary>
    public void ShowPage()
    {
        IsShown = true;
        OnShown();
    }

    /// <summary>Leave the page (another page was opened).</summary>
    public void HidePage()
    {
        IsShown = false;
        OnHidden();
    }

    /// <summary>The page was opened.</summary>
    public virtual void OnShown() { }

    /// <summary>Another page was opened.</summary>
    public virtual void OnHidden() { }

    /// <summary>A status change for a page: run now if it is shown, else when it is opened.</summary>
    protected void WhenShown(Action refresh)
    {
        if (IsShown) refresh();
    }

    protected async Task RunAsync(Func<Task> work, string? doing = null)
    {
        if (Busy) return;
        Busy = true;
        Error = null;
        Notice = null;
        try
        {
            await work();
        }
        catch (ErpException e)
        {
            Log.LogInformation("{Doing} not done: {Kind} {Status} {Message}", doing ?? Title, e.Kind, e.StatusCode, e.Message);
            Error = e.Message;
        }
        catch (FingerprintDeviceException e)
        {
            Log.LogWarning("{Doing}: reader problem {Kind} {Code}", doing ?? Title, e.Kind, e.SdkCode);
            Error = e.Message;
        }
        catch (OperationCanceledException)
        {
        }
        catch (Exception e)
        {
            Log.LogError(e, "{Doing} failed", doing ?? Title);
            Error = "Something went wrong. The details are in Logs.";
        }
        finally
        {
            Busy = false;
        }
    }
}
