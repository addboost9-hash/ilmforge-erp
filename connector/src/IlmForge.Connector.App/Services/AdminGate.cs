using System.Windows;
using IlmForge.Connector.App.ViewModels;
using IlmForge.Connector.App.Views;
using IlmForge.Connector.Core.Erp;
using Microsoft.Extensions.DependencyInjection;

namespace IlmForge.Connector.App.Services;

/// <summary>
/// Work that needs the school's administrator (enrolling, removing
/// fingerprints, changing settings, restoring a backup) asks for a sign-in
/// first, unless one is still active.
/// </summary>
public sealed class AdminGate
{
    private readonly AdminSession _session;
    private readonly IServiceProvider _services;

    public AdminGate(AdminSession session, IServiceProvider services)
    {
        _session = session;
        _services = services;
    }

    public bool EnsureSignedIn()
    {
        if (_session.IsSignedIn)
        {
            _session.Touch();
            return true;
        }
        var w = new SignInWindow(_services.GetRequiredService<SignInViewModel>());
        if (Application.Current?.MainWindow is { IsLoaded: true } owner && owner != w) w.Owner = owner;
        return w.ShowDialog() == true;
    }

    /// <summary>Ask a yes/no question before something that cannot be undone.</summary>
    public static bool Confirm(string question, string title = "Please confirm")
        => Answer?.Invoke(question, title)
           ?? MessageBox.Show(Application.Current?.MainWindow!, question, title, MessageBoxButton.YesNo, MessageBoxImage.Warning, MessageBoxResult.No) == MessageBoxResult.Yes;

    /// <summary>Tests answer the question themselves (no window can be shown there).</summary>
    internal static Func<string, string, bool>? Answer { get; set; }
}
