using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Erp;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

/// <summary>
/// The administrator's sign-in (IlmForge email or phone and password). The
/// password is sent once over HTTPS and not kept; the session lives in memory
/// and ends after 15 minutes without use.
/// </summary>
public sealed partial class SignInViewModel : ObservableObject
{
    private readonly AdminSession _session;
    private readonly SettingsProvider _settings;
    private readonly ILogger _log;

    public SignInViewModel(AdminSession session, SettingsProvider settings, ILogger<SignInViewModel> log)
    {
        _session = session;
        _settings = settings;
        _log = log;
        _schoolCode = settings.Current.SchoolSlug ?? "";
        _identifier = settings.Current.LastSignIn ?? "";
    }

    public string Server => _settings.Current.ErpUrl;

    public string? School => _settings.Current.SchoolName;

    [ObservableProperty]
    private string _identifier = "";

    [ObservableProperty]
    private string _schoolCode;

    [ObservableProperty]
    private string? _error;

    [ObservableProperty]
    [NotifyCanExecuteChangedFor(nameof(SignInCommand))]
    private bool _busy;

    /// <summary>Set from the PasswordBox (it cannot be bound); cleared after use.</summary>
    public string Password { get; set; } = "";

    public event Action<bool>? Done;

    /// <summary>
    /// The sign-in was refused and the password used up: the box is emptied (dots left
    /// there would look like a password that is no longer kept) and focused for typing again.
    /// </summary>
    public event Action? Failed;

    private bool CanSignIn() => !Busy;

    [RelayCommand(CanExecute = nameof(CanSignIn))]
    private async Task SignInAsync()
    {
        Busy = true;
        Error = null;
        try
        {
            await _session.SignInAsync(Identifier, Password, SchoolCode);
            _log.LogInformation("Administrator signed in: user {Id} ({Role})", _session.User?.Id, _session.User?.Role);
            Done?.Invoke(true);
        }
        catch (ErpException e)
        {
            // AdminSession has put the refusal in words to act on (SignInText).
            Error = e.Message;
            _log.LogInformation("Sign-in refused for {Who}: {Kind} {Status} {Code}", SignInText.Mask(Identifier), e.Kind, e.StatusCode, e.Code);
        }
        catch (Exception e)
        {
            _log.LogError(e, "Sign-in failed");
            Error = "Sign-in failed. The details are in Logs.";
        }
        finally
        {
            Password = "";
            Busy = false;
        }
        if (Error is not null) Failed?.Invoke();
    }

    [RelayCommand]
    private void Cancel() => Done?.Invoke(false);
}
