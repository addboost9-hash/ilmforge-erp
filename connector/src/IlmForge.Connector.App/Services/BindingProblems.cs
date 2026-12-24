using System.Diagnostics;
using System.Text;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.Services;

/// <summary>
/// Sends WPF's data-binding errors (a screen field bound to something that
/// does not exist) to the diagnostic log, so a broken screen is visible in
/// Logs instead of silently showing an empty field.
/// </summary>
public static class BindingProblems
{
    public static void LogTo(ILogger log)
    {
        PresentationTraceSources.Refresh();
        PresentationTraceSources.DataBindingSource.Listeners.Add(new Listener(log));
        PresentationTraceSources.DataBindingSource.Switch.Level = SourceLevels.Error;
    }

    private sealed class Listener : TraceListener
    {
        private readonly ILogger _log;
        private readonly StringBuilder _line = new();
        private readonly HashSet<string> _seen = new(StringComparer.Ordinal);

        public Listener(ILogger log) => _log = log;

        public override void Write(string? message) => _line.Append(message);

        public override void WriteLine(string? message)
        {
            _line.Append(message);
            var text = _line.ToString();
            _line.Clear();
            // The same broken field repeats for every row: log it once.
            lock (_seen)
            {
                if (_seen.Count > 500 || !_seen.Add(text)) return;
            }
            _log.LogWarning("Screen binding problem: {Problem}", text);
        }
    }
}
