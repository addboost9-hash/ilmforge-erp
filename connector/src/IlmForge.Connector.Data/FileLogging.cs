using System.Collections.Concurrent;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.Data;

/// <summary>
/// Takes out of a log line anything secret that could have slipped into it:
/// the connector's key, sign-in tokens, and long base64 (a fingerprint).
/// Nothing is logged with these on purpose; this is the safety net.
/// </summary>
public static partial class Redactor
{
    [GeneratedRegex(@"ifc_[A-Za-z0-9_\-]{8,}")]
    private static partial Regex DeviceKey();

    [GeneratedRegex(@"eyJ[A-Za-z0-9_\-]{5,}\.[A-Za-z0-9_\-]{5,}\.[A-Za-z0-9_\-]{5,}")]
    private static partial Regex Jwt();

    [GeneratedRegex(@"(?i)(bearer\s+|""?(?:password|refreshToken|accessToken|template|key)""?\s*[:=]\s*""?)[^\s,;""}]+")]
    private static partial Regex Named();

    [GeneratedRegex(@"[A-Za-z0-9+/]{120,}={0,2}")]
    private static partial Regex LongBase64();

    public static string Scrub(string? text)
    {
        if (string.IsNullOrEmpty(text)) return text ?? "";
        var s = DeviceKey().Replace(text, "ifc_[hidden]");
        s = Jwt().Replace(s, "[token hidden]");
        s = Named().Replace(s, m => m.Groups[1].Value + "[hidden]");
        s = LongBase64().Replace(s, "[data hidden]");
        return s;
    }
}

/// <summary>One line of the diagnostic log.</summary>
public sealed record LogEntry(DateTimeOffset At, string Level, string Category, string Message, string? Error);

/// <summary>
/// The diagnostic log: JSON lines in %LocalAppData%\IlmForge\BiometricConnector\logs,
/// one file a day, the last 14 days kept. Every line goes through
/// <see cref="Redactor"/>. Technical details (exceptions) are kept here for
/// support; the screens show plain messages.
/// </summary>
public sealed class FileLoggerProvider : ILoggerProvider
{
    private readonly string _folder;
    private readonly LogLevel _min;
    private readonly BlockingCollection<string> _lines = new(10000);
    private readonly Thread _writer;
    private readonly ConcurrentDictionary<string, FileLogger> _loggers = new();

    public FileLoggerProvider(string folder, LogLevel min = LogLevel.Information)
    {
        _folder = folder;
        _min = min;
        Directory.CreateDirectory(folder);
        Cleanup();
        _writer = new Thread(Write) { IsBackground = true, Name = "Log writer" };
        _writer.Start();
    }

    public string Folder => _folder;

    public ILogger CreateLogger(string categoryName) => _loggers.GetOrAdd(categoryName, n => new FileLogger(this, n));

    internal void Add(LogLevel level, string category, string message, Exception? error)
    {
        if (level < _min) return;
        var line = JsonSerializer.Serialize(new
        {
            at = DateTimeOffset.Now.ToString("O", CultureInfo.InvariantCulture),
            level = level.ToString(),
            category = Short(category),
            message = Redactor.Scrub(message),
            error = error is null ? null : Redactor.Scrub(error.ToString()),
        });
        try { _lines.TryAdd(line); }
        catch (InvalidOperationException) { } // closing: the line is dropped
    }

    private static string Short(string category)
    {
        var i = category.LastIndexOf('.');
        return i >= 0 ? category[(i + 1)..] : category;
    }

    private void Write()
    {
        foreach (var line in _lines.GetConsumingEnumerable())
        {
            try
            {
                var file = Path.Combine(_folder, $"connector-{DateTime.Now:yyyyMMdd}.log");
                File.AppendAllText(file, line + Environment.NewLine);
            }
            catch (IOException)
            {
                // A full disk or a locked file must not stop the program.
            }
            catch (UnauthorizedAccessException)
            {
            }
        }
    }

    private void Cleanup()
    {
        try
        {
            foreach (var f in new DirectoryInfo(_folder).GetFiles("connector-*.log").Where(f => f.LastWriteTimeUtc < DateTime.UtcNow.AddDays(-14)))
                f.Delete();
        }
        catch (IOException) { }
    }

    /// <summary>The newest entries, newest first, for the Logs page.</summary>
    public static IReadOnlyList<LogEntry> ReadRecent(string folder, int max, LogLevel min = LogLevel.Information)
    {
        var list = new List<LogEntry>();
        if (!Directory.Exists(folder)) return list;
        foreach (var file in new DirectoryInfo(folder).GetFiles("connector-*.log").OrderByDescending(f => f.Name, StringComparer.Ordinal).Take(3))
        {
            string[] lines;
            try
            {
                using var fs = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
                using var sr = new StreamReader(fs);
                lines = sr.ReadToEnd().Split('\n', StringSplitOptions.RemoveEmptyEntries);
            }
            catch (IOException) { continue; }
            for (var i = lines.Length - 1; i >= 0 && list.Count < max; i--)
            {
                try
                {
                    using var doc = JsonDocument.Parse(lines[i]);
                    var r = doc.RootElement;
                    var level = r.GetProperty("level").GetString() ?? "Information";
                    if (Enum.TryParse<LogLevel>(level, out var lv) && lv < min) continue;
                    list.Add(new LogEntry(
                        DateTimeOffset.Parse(r.GetProperty("at").GetString()!, CultureInfo.InvariantCulture),
                        level,
                        r.GetProperty("category").GetString() ?? "",
                        r.GetProperty("message").GetString() ?? "",
                        r.TryGetProperty("error", out var e) && e.ValueKind == JsonValueKind.String ? e.GetString() : null));
                }
                catch (Exception ex) when (ex is JsonException or KeyNotFoundException or FormatException or InvalidOperationException)
                {
                }
            }
            if (list.Count >= max) break;
        }
        return list;
    }

    private int _disposed;

    public void Dispose()
    {
        // Called by the logging host and again at exit: once is enough.
        if (Interlocked.Exchange(ref _disposed, 1) == 1) return;
        _lines.CompleteAdding();
        _writer.Join(TimeSpan.FromSeconds(2));
    }

    private sealed class FileLogger : ILogger
    {
        private readonly FileLoggerProvider _p;
        private readonly string _category;

        public FileLogger(FileLoggerProvider p, string category)
        {
            _p = p;
            _category = category;
        }

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel >= _p._min && logLevel != LogLevel.None;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            _p.Add(logLevel, _category, formatter(state, exception), exception);
        }
    }
}
