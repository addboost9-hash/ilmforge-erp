using System.Windows;
using System.Windows.Controls;
using System.Windows.Input;

namespace IlmForge.Connector.App.Views;

/// <summary>
/// The password, never bound: <see cref="Changed"/> hands it to the page, which
/// uses it once and empties it (<see cref="Clear"/>). "Show password" swaps the
/// dots for the text and back; Caps Lock on while typing is pointed out.
/// </summary>
public partial class PasswordField : UserControl
{
    public static readonly DependencyProperty EnterCommandProperty =
        DependencyProperty.Register(nameof(EnterCommand), typeof(ICommand), typeof(PasswordField));

    /// <summary>Run by Enter (none: Enter is left to the window, e.g. its default button).</summary>
    public ICommand? EnterCommand
    {
        get => (ICommand?)GetValue(EnterCommandProperty);
        set => SetValue(EnterCommandProperty, value);
    }

    /// <summary>The password as typed, each time it changes.</summary>
    public event Action<string>? Changed;

    private bool _swapping;

    public PasswordField()
    {
        InitializeComponent();
        PreviewKeyDown += OnKey;
        PreviewKeyUp += (_, _) => CheckCaps();
        IsKeyboardFocusWithinChanged += (_, _) => CheckCaps();
    }

    private void OnKey(object sender, KeyEventArgs e)
    {
        CheckCaps();
        if (e.Key != Key.Enter || EnterCommand is not { } cmd || !cmd.CanExecute(null)) return;
        cmd.Execute(null);
        e.Handled = true;
    }

    private void CheckCaps()
        => Caps.Visibility = IsKeyboardFocusWithin && Keyboard.IsKeyToggled(Key.CapsLock) ? Visibility.Visible : Visibility.Collapsed;

    private void OnHidden(object sender, RoutedEventArgs e)
    {
        if (!_swapping) Changed?.Invoke(Hidden.Password);
    }

    private void OnShown(object sender, TextChangedEventArgs e)
    {
        if (!_swapping) Changed?.Invoke(Shown.Text);
    }

    private void OnShow(object sender, RoutedEventArgs e)
    {
        _swapping = true;
        try
        {
            if (Show.IsChecked == true)
            {
                Shown.Text = Hidden.Password;
                Hidden.Clear();
                Hidden.Visibility = Visibility.Collapsed;
                Shown.Visibility = Visibility.Visible;
                Shown.Focus();
                Shown.CaretIndex = Shown.Text.Length;
            }
            else
            {
                Hidden.Password = Shown.Text;
                Shown.Clear();
                Shown.Visibility = Visibility.Collapsed;
                Hidden.Visibility = Visibility.Visible;
                Hidden.Focus();
            }
        }
        finally { _swapping = false; }
    }

    /// <summary>Empty both boxes (the password was used, or refused).</summary>
    public void Clear()
    {
        _swapping = true;
        try
        {
            Hidden.Clear();
            Shown.Clear();
        }
        finally { _swapping = false; }
    }

    /// <summary>Put the cursor in the box showing.</summary>
    public void FocusBox()
    {
        if (Show.IsChecked == true) Shown.Focus();
        else Hidden.Focus();
    }
}
