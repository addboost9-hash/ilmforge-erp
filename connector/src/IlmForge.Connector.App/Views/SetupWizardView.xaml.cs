using System.Windows;
using System.Windows.Controls;
using IlmForge.Connector.App.ViewModels;

namespace IlmForge.Connector.App.Views;

public partial class SetupWizardView : UserControl
{
    public SetupWizardView()
    {
        InitializeComponent();
        // The password never goes through a binding; a successful or failed
        // sign-in clears it in the view model, and the box is cleared too.
        DataContextChanged += (_, _) =>
        {
            if (DataContext is SetupWizardViewModel vm)
                vm.PropertyChanged += (_, e) =>
                {
                    if (e.PropertyName == nameof(SetupWizardViewModel.SignedInText) && vm.Password.Length == 0) Pw.Clear();
                };
        };
    }

    private void OnPassword(object sender, RoutedEventArgs e)
    {
        if (DataContext is SetupWizardViewModel vm) vm.Password = Pw.Password;
    }
}
