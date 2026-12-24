using System.Windows;
using System.Windows.Input;

namespace IlmForge.Connector.App.Views;

/// <summary>The attendance screen on its own, full screen (Esc closes it).</summary>
public partial class KioskWindow : Window
{
    public KioskWindow() => InitializeComponent();

    protected override void OnKeyDown(KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            Close();
            e.Handled = true;
        }
        base.OnKeyDown(e);
    }
}
