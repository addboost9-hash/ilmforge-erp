using System.Threading.Channels;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Logging.Abstractions;

namespace IlmForge.Connector.Core.Devices;

/// <summary>
/// Sends each press to whoever is using the reader: the attendance screen
/// (the normal case, whatever page is open), or, while one runs, an
/// enrolment or a capture test, which then has the reader to itself so that a
/// finger pressed for enrolment is never marked as attendance.
/// Presses are handled one at a time, in order, off the reader thread.
/// </summary>
public sealed class PressRouter : IDisposable
{
    private readonly Channel<FingerPress> _queue = Channel.CreateUnbounded<FingerPress>(new UnboundedChannelOptions { SingleReader = true });
    private readonly object _gate = new();
    private readonly ILogger _log;
    private readonly Task _pump;
    private ChannelWriter<FingerPress>? _exclusive;
    private string? _exclusiveFor;

    public PressRouter(DeviceManager devices, ILogger<PressRouter>? log = null)
    {
        _log = (ILogger?)log ?? NullLogger.Instance;
        devices.FingerPressed += (_, p) => Route(p);
        _pump = Task.Run(PumpAsync);
    }

    /// <summary>Handles presses when nobody has the reader to themselves.</summary>
    public Func<FingerPress, Task>? AttendanceHandler { get; set; }

    /// <summary>Attendance can be paused (the setup wizard, before pairing).</summary>
    public bool AttendanceEnabled { get; set; } = true;

    /// <summary>
    /// A press arrived while attendance is paused (set-up in progress): it is not
    /// attendance, but the person pressing must be told so instead of seeing nothing.
    /// Raised off the reader thread.
    /// </summary>
    public event EventHandler<FingerPress>? PressedWhilePaused;

    public bool IsExclusive
    {
        get { lock (_gate) return _exclusive is not null; }
    }

    public string? ExclusiveFor
    {
        get { lock (_gate) return _exclusiveFor; }
    }

    /// <summary>Take the reader for an enrolment or a test until the result is disposed.</summary>
    public IDisposable BeginExclusive(ChannelWriter<FingerPress> sink, string purpose)
    {
        lock (_gate)
        {
            if (_exclusive is not null)
                throw new InvalidOperationException($"The reader is busy with {_exclusiveFor}: finish or cancel it first.");
            _exclusive = sink;
            _exclusiveFor = purpose;
        }
        return new Release(() =>
        {
            lock (_gate)
            {
                if (!ReferenceEquals(_exclusive, sink)) return;
                _exclusive = null;
                _exclusiveFor = null;
            }
        });
    }

    internal void Route(FingerPress press)
    {
        ChannelWriter<FingerPress>? sink;
        lock (_gate) sink = _exclusive;
        if (sink is not null)
        {
            sink.TryWrite(press);
            return;
        }
        _queue.Writer.TryWrite(press);
    }

    private async Task PumpAsync()
    {
        await foreach (var press in _queue.Reader.ReadAllAsync().ConfigureAwait(false))
        {
            var handler = AttendanceHandler;
            if (handler is null) continue;
            if (!AttendanceEnabled)
            {
                try { PressedWhilePaused?.Invoke(this, press); }
                catch (Exception e) { _log.LogError(e, "Telling a press while paused failed"); }
                continue;
            }
            try { await handler(press).ConfigureAwait(false); }
            catch (Exception e) { _log.LogError(e, "Handling a scan failed"); }
        }
    }

    public void Dispose()
    {
        _queue.Writer.TryComplete();
        try { _pump.Wait(TimeSpan.FromSeconds(2)); }
        catch (AggregateException) { }
    }

    private sealed class Release : IDisposable
    {
        private Action? _action;
        public Release(Action action) => _action = action;
        public void Dispose() => Interlocked.Exchange(ref _action, null)?.Invoke();
    }
}
