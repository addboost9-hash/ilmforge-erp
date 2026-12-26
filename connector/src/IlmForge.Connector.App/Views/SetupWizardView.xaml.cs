using System.Windows;
using System.Windows.Controls;
using IlmForge.Connector.App.ViewModels;

namespace IlmForge.Connector.App.Views;

public partial class SetupWizardView : UserControl
{
    public SetupWizardView()
    {
        InitializeComponent();
        // The password never goes through a binding. Every sign-in attempt empties it
        // in the view model, and the box is emptied too; after a refusal the box is
        // focused so the password can be typed again straight away.
        DataContextChanged += (_, e) =>
        {
            if (e.OldValue is SetupWizardViewModel old) old.PasswordReset -= OnPasswordReset;
            if (e.NewValue is SetupWizardViewModel vm) vm.PasswordReset += OnPasswordReset;
        };
    }

    private void OnPasswordReset(bool refused)
    {
        Pw.Clear();
        if (refused) Pw.Focus();
    }

    private void OnPassword(object sender, RoutedEventArgs e)
    {
        if (DataContext is SetupWizardViewModel vm) vm.Password = Pw.Password;
    }
}
