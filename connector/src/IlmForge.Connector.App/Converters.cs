using System.Globalization;
using System.Windows;
using System.Windows.Data;
using System.Windows.Media;

namespace IlmForge.Connector.App;

/// <summary>
/// Visible when the value is true / not empty / not zero. ConverterParameter
/// "not" turns it around.
/// </summary>
public sealed class VisibleIf : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
    {
        var on = value switch
        {
            null => false,
            bool b => b,
            string s => s.Length > 0,
            int i => i != 0,
            System.Collections.ICollection c => c.Count > 0,
            _ => true,
        };
        if (parameter is string p && p == "not") on = !on;
        return on ? Visibility.Visible : Visibility.Collapsed;
    }

    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => Binding.DoNothing;
}

/// <summary>true ↔ false, for IsEnabled.</summary>
public sealed class Not : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture) => value is bool b ? !b : value is null;

    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => value is bool b ? !b : Binding.DoNothing;
}

/// <summary>
/// "ok" / "warn" / "bad" / "info" / "off" to a colour. ConverterParameter
/// "light" gives the pale background, "dark" the text colour on it.
/// </summary>
public sealed class LevelBrush : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
    {
        var level = value as string ?? "off";
        var shade = parameter as string ?? "";
        var key = (level, shade) switch
        {
            ("ok", "light") => "OkLightBrush",
            ("ok", "dark") => "OkDarkBrush",
            ("ok", _) => "OkBrush",
            ("warn", "light") => "WarnLightBrush",
            ("warn", "dark") => "WarnDarkBrush",
            ("warn", _) => "WarnBrush",
            ("bad", "light") => "BadLightBrush",
            ("bad", "dark") => "BadDarkBrush",
            ("bad", _) => "BadBrush",
            ("info", "light") => "InfoLightBrush",
            ("info", "dark") => "InfoDarkBrush",
            ("info", _) => "PrimaryBrush",
            (_, "light") => "PageBrush",
            (_, "dark") => "MutedBrush",
            _ => "FaintBrush",
        };
        return Application.Current.TryFindResource(key) as Brush ?? Brushes.Gray;
    }

    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => Binding.DoNothing;
}

/// <summary>Visible when the value equals the parameter (the panel of the set-up step shown).</summary>
public sealed class VisibleWhen : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        => string.Equals(value?.ToString(), parameter?.ToString(), StringComparison.Ordinal) ? Visibility.Visible : Visibility.Collapsed;

    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture) => Binding.DoNothing;
}

/// <summary>True when all the values are equal (the menu item of the page shown).</summary>
public sealed class AllEqual : IMultiValueConverter
{
    public object Convert(object?[] values, Type targetType, object? parameter, CultureInfo culture)
        => values.Length > 1 && values.All(v => Equals(v?.ToString(), values[0]?.ToString()));

    public object[] ConvertBack(object? value, Type[] targetTypes, object? parameter, CultureInfo culture) => Array.Empty<object>();
}

/// <summary>Checked when the value equals the parameter (radio buttons bound to one string).</summary>
public sealed class Is : IValueConverter
{
    public object Convert(object? value, Type targetType, object? parameter, CultureInfo culture)
        => string.Equals(value?.ToString(), parameter?.ToString(), StringComparison.Ordinal);

    public object ConvertBack(object? value, Type targetType, object? parameter, CultureInfo culture)
        => value is true ? parameter?.ToString() ?? Binding.DoNothing : Binding.DoNothing;
}
