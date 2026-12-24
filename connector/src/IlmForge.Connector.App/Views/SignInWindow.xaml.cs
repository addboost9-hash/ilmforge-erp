using System.Windows;
using IlmForge.Connector.App.ViewModels;

namespace IlmForge.Connector.App.Views;

public partial class SignInWindow : Window
{
    private readonly SignInViewModel _vm;

    public SignInWindow(SignInViewModel vm)
    {
        InitializeComponent();
        _vm = vm;
        DataContext = vm;
        vm.Done += ok =>
        {
            Pw.Clear();
            DialogResult = ok;
        };
        Loaded += (_, _) => IdBox.Focus();
    }

    private void OnPassword(object sender, RoutedEventArgs e) => _vm.Password = Pw.Password;
}
