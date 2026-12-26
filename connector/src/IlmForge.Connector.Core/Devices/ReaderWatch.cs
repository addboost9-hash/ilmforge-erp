namespace IlmForge.Connector.Core.Devices;

/// <summary>
/// Ends a wait for a press at once when the reader is unplugged or stops
/// answering, instead of after the press timeout (enrolment, the capture test,
/// a visitor's fingerprint for the Visitor Desk).
/// </summary>
internal sealed class ReaderWatch : IDisposable
{
    public const string LostMessage = "The fingerprint reader was unplugged or stopped answering. Plug it in, wait until it shows Connected, and start again. Nothing was saved.";
    private readonly DeviceManager _devices;
    private readonly CancellationTokenSource _lost = new();

    public ReaderWatch(DeviceManager devices)
    {
        _devices = devices;
        _devices.StatusChanged += OnStatus;
        if (!_devices.Status.IsConnected) Cancel();
    }

    public CancellationToken Lost => _lost.Token;

    public bool IsLost => _lost.IsCancellationRequested;

    private void OnStatus(object? sender, DeviceStatus status)
    {
        if (!status.IsConnected) Cancel();
    }

    private void Cancel()
    {
        try { _lost.Cancel(); }
        catch (ObjectDisposedException) { }
    }

    public void Dispose()
    {
        _devices.StatusChanged -= OnStatus;
        _lost.Dispose();
    }
}
