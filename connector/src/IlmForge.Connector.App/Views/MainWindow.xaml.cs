using System.ComponentModel;
using System.Windows;
using System.Windows.Threading;
using IlmForge.Connector.App.ViewModels;
using IlmForge.Connector.Core.Storage;

namespace IlmForge.Connector.App.Views;

public partial class MainWindow : Window
{
    private readonly DispatcherTimer _tick = new() { Interval = TimeSpan.FromSeconds(30) };
    private readonly IConnectorStore _store;

    public MainWindow(MainViewModel vm, IConnectorStore store)
    {
        InitializeComponent();
        DataContext = vm;
        _store = store;
        _tick.Tick += (_, _) => vm.Tick();
        _tick.Start();
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        // A restart, an upgrade or Windows signing out closes it on purpose: no question.
        if (App.ClosingOnPurpose)
        {
            base.OnClosing(e);
            return;
        }
        int pending;
        try { pending = _store.Counts(DateTimeOffset.UtcNow, DateTimeOffset.UtcNow).Pending; }
        catch (Exception) { pending = 0; }
        var text = "Close the Daffodils Biometric Connector? Fingerprint attendance stops on this computer until it is opened again."
            + (pending > 0 ? $"\n\n{pending} scan(s) not yet sent to Daffodils ERP are kept safely and sent the next time it runs." : "");
        if (MessageBox.Show(this, text, "Close the connector", MessageBoxButton.YesNo, MessageBoxImage.Question, MessageBoxResult.No) != MessageBoxResult.Yes)
            e.Cancel = true;
        base.OnClosing(e);
    }

    /// <summary>Brought to the front when the program is started a second time.</summary>
    public void BringToFront()
    {
        if (WindowState == WindowState.Minimized) WindowState = WindowState.Normal;
        Show();
        Activate();
        Topmost = true;
        Topmost = false;
        Focus();
    }
}
