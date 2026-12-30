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
            Pw.FocusBox();
        };
        Pw.Changed += p => _vm.Password = p;
        // The email or phone used last time is filled in: the password is what is typed.
        Loaded += (_, _) =>
        {
            if (string.IsNullOrWhiteSpace(vm.Identifier)) IdBox.Focus();
            else Pw.FocusBox();
        };
    }
}
