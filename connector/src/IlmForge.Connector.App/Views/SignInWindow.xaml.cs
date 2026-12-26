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
        // Refused: the password was used up, so the box is emptied and ready for it again.
        vm.Failed += () =>
        {
            Pw.Clear();
            Pw.Focus();
        };
        Loaded += (_, _) => IdBox.Focus();
    }

    private void OnPassword(object sender, RoutedEventArgs e) => _vm.Password = Pw.Password;
}
