using System.Collections.ObjectModel;
using CommunityToolkit.Mvvm.ComponentModel;
using CommunityToolkit.Mvvm.Input;
using IlmForge.Connector.App.Services;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Enrollment;
using IlmForge.Connector.Core.Erp;
using Microsoft.Extensions.Logging;

namespace IlmForge.Connector.App.ViewModels;

public sealed partial class FingerOption : ObservableObject
{
    public FingerOption(int index) => Index = index;

    public int Index { get; }

    public string Name => Fingers.Name(Index);

    public string Short => Index < 5 ? $"L{5 - Index}" : $"R{Index - 4}";

    [ObservableProperty] private bool _enrolled;
    [ObservableProperty] private bool _selected;
}

public sealed record HistoryRow(string When, string What, string? By);

/// <summary>
/// Enrolling fingerprints (administrator only): find the student or staff
/// member by ID, roll number or name, record the agreement (a parent or
/// guardian for a student), choose the finger, press it three times. Also
/// re-enrol, remove one finger or all of them (withdrawing the agreement), and
/// the person's enrolment history.
/// </summary>
public sealed partial class EnrollmentViewModel : PageViewModel
{
    private readonly EnrollmentService _enrollment;
    private readonly IErpClient _erp;
    private readonly AdminSession _session;
    private readonly AdminGate _gate;
    private readonly DeviceManager _devices;
    private readonly SettingsProvider _settings;
    private CancellationTokenSource? _run;
    private CancellationTokenSource? _load;

    public EnrollmentViewModel(EnrollmentService enrollment, IErpClient erp, AdminSession session, AdminGate gate, DeviceManager devices, SettingsProvider settings, ILogger<EnrollmentViewModel> log)
        : base(log)
    {
        _enrollment = enrollment;
        _erp = erp;
        _session = session;
        _gate = gate;
        _devices = devices;
        _settings = settings;
        for (var i = 0; i < 10; i++) FingerOptions.Add(new FingerOption(i));
        FingerOptions[6].Selected = true;
        session.Changed += (_, _) => Ui.Post(() => SignedIn = _session.IsSignedIn);
        devices.StatusChanged += (_, _) => Ui.Post(() => ReaderReady = _devices.Status.IsConnected);
    }

    public override string Title => "Enrol fingerprints";

    public string[] Relations { get; } = { "father", "mother", "guardian" };

    public ObservableCollection<ErpPerson> Results { get; } = new();
    public ObservableCollection<FingerOption> FingerOptions { get; } = new();
    public ObservableCollection<HistoryRow> History { get; } = new();

    [ObservableProperty] private bool _signedIn;
    [ObservableProperty] private bool _readerReady;
    [ObservableProperty] private string _searchKind = "student";
    [ObservableProperty] private string _searchText = "";
    [ObservableProperty] private ErpPerson? _selectedPerson;
    [ObservableProperty] private EnrolmentInfo? _info;
    [ObservableProperty] private string _consentBy = "";
    [ObservableProperty] private string _consentRelation = "father";
    [ObservableProperty] private bool _consentConfirmed;
    [ObservableProperty] private string? _consentOnFile;
    [ObservableProperty] private bool _running;
    [ObservableProperty] private string _stepText = "";
    [ObservableProperty] private string _stepLevel = "info";
    [ObservableProperty] private int _done;
    [ObservableProperty] private int _of = 3;
    [ObservableProperty] private string? _enrolledText;

    /// <summary>"Enrolling needs the internet" while the connector has no way to Daffodils ERP, else null.</summary>
    [ObservableProperty] private string? _offlineText;

    public bool IsStudent => SelectedPerson?.Kind != "staff";

    public override void OnShown()
    {
        SignedIn = _session.IsSignedIn;
        ReaderReady = _devices.Status.IsConnected;
        // Said when the page opens, before anyone presses a finger three times for nothing.
        if (!Running) OfflineText = _enrollment.OfflineNow;
    }

    [RelayCommand]
    private void SignIn() => SignedIn = _gate.EnsureSignedIn();

    [RelayCommand]
    private Task SearchAsync() => RunAsync(async () =>
    {
        if (!_gate.EnsureSignedIn()) return;
        SignedIn = true;
        _erp.BaseUri = ErpClient.NormalizeBaseUrl(_settings.Current.ErpUrl);
        var token = await _session.GetAccessTokenAsync();
        var list = await _erp.SearchPeopleAsync(token, SearchKind == "staff" ? "staff" : "students", SearchText);
        var kind = SearchKind == "staff" ? "staff" : "student";
        var fresh = list.Take(200).ToList();
        foreach (var p in fresh) p.Kind = kind;
        ShowResults(fresh);
        if (Results.Count == 0) Notice = "Nobody found. Search by ID, roll number or name.";
    }, "Search");

    /// <summary>
    /// The new results, keeping the person chosen when they are still among them: the
    /// same entry stays in the list, so the choice (and what was typed for them) is kept.
    /// </summary>
    internal void ShowResults(IReadOnlyList<ErpPerson> fresh)
    {
        var chosen = SelectedPerson;
        var kept = chosen is null ? null : fresh.FirstOrDefault(x => x.Kind == chosen.Kind && x.Id == chosen.Id);
        var items = fresh.Select(x => ReferenceEquals(x, kept) ? chosen! : x).ToList();
        var stay = kept is null ? null : chosen;
        for (var i = Results.Count - 1; i >= 0; i--)
            if (!ReferenceEquals(Results[i], stay)) Results.RemoveAt(i);
        var at = 0;
        foreach (var x in items)
        {
            if (ReferenceEquals(x, stay)) { at = Results.IndexOf(x) + 1; continue; }
            Results.Insert(at++, x);
        }
    }

    partial void OnSelectedPersonChanged(ErpPerson? value)
    {
        OnPropertyChanged(nameof(IsStudent));
        Info = null;
        History.Clear();
        ConsentConfirmed = false;
        ConsentBy = value?.Kind == "student" ? value.FatherName ?? "" : "";
        ConsentRelation = "father";
        ConsentOnFile = null;
        StepText = "";
        Error = null;
        // Nothing of the person chosen before may show for this one while theirs loads.
        foreach (var f in FingerOptions) f.Enrolled = false;
        EnrolledText = value is null ? null : "Loading…";
        _load?.Cancel();
        _load = null;
        if (value is not null) _ = LoadSelectedAsync(value);
    }

    /// <summary>
    /// Loads the person just chosen. It does not wait for other work on the page (a search,
    /// a removal): choosing someone else always shows their fingers, and a slower answer
    /// for the person chosen before is dropped.
    /// </summary>
    private async Task LoadSelectedAsync(ErpPerson p)
    {
        var cts = new CancellationTokenSource();
        _load = cts;
        try
        {
            await LoadCoreAsync(p, cts.Token);
        }
        catch (OperationCanceledException)
        {
        }
        catch (ErpException e)
        {
            Log.LogInformation("Loading the enrolment not done: {Kind} {Status} {Message}", e.Kind, e.StatusCode, e.Message);
            if (ReferenceEquals(p, SelectedPerson)) { Error = e.Message; EnrolledText = null; }
        }
        catch (Exception e)
        {
            Log.LogError(e, "Loading the enrolment failed");
            if (ReferenceEquals(p, SelectedPerson)) { Error = "Something went wrong. The details are in Logs."; EnrolledText = null; }
        }
        finally
        {
            if (ReferenceEquals(_load, cts)) _load = null;
            cts.Dispose();
        }
    }

    /// <summary>The person's fingers, agreement and history, shown only if they are still the one chosen.</summary>
    private async Task LoadCoreAsync(ErpPerson p, CancellationToken ct)
    {
        var token = await _session.GetAccessTokenAsync();
        var info = await _erp.GetEnrolmentAsync(token, p.Kind, p.Id, ct);
        ct.ThrowIfCancellationRequested();
        if (!ReferenceEquals(p, SelectedPerson)) return;
        Info = info;
        var enrolled = info.Fingers.Select(f => f.Finger).ToHashSet();
        foreach (var f in FingerOptions) f.Enrolled = enrolled.Contains(f.Index);
        EnrolledText = info.Fingers.Count == 0 ? "No fingers enrolled yet." : $"Enrolled: {string.Join(", ", info.Fingers.Select(f => Fingers.Name(f.Finger)))} (user number {info.Pin}).";
        if (info.Consent?.By is { Length: > 0 } by)
        {
            ConsentOnFile = $"Agreement on file: {by}{(info.Consent.Relation is { Length: > 0 } r && r != "self" ? $" ({r})" : "")}, {Times.DateTime(info.Consent.At, _settings.Current.SchoolOffset)}.";
            if (p.Kind == "student") { ConsentBy = by; ConsentRelation = Relations.Contains(info.Consent.Relation) ? info.Consent.Relation! : "guardian"; }
        }
        History.Clear();
        foreach (var h in info.History)
            History.Add(new HistoryRow(Times.DateTime(h.At, _settings.Current.SchoolOffset), Describe(h), h.By));
    }

    private static string Describe(EnrolmentHistoryItem h) => h.Action switch
    {
        "BIOMETRIC_ENROLLED" => $"Enrolled {h.FingerName ?? Fingers.Name(h.Finger ?? 0)}",
        "BIOMETRIC_REENROLLED" => $"Re-enrolled {h.FingerName ?? Fingers.Name(h.Finger ?? 0)}",
        "BIOMETRIC_DELETED" => h.Finger is int f ? $"Removed {Fingers.Name(f)}" : $"Removed all fingers ({h.Removed ?? 0})",
        "BIOMETRIC_CONSENT_WITHDRAWN" => "Agreement withdrawn, fingerprints removed",
        "BIOMETRIC_PURGED_LEFT" => "Removed after leaving the school",
        _ => h.Action,
    };

    [RelayCommand]
    private void PickFinger(FingerOption f)
    {
        foreach (var x in FingerOptions) x.Selected = ReferenceEquals(x, f);
    }

    private int Finger => FingerOptions.FirstOrDefault(f => f.Selected)?.Index ?? 6;

    [RelayCommand]
    private Task EnrolAsync() => EnrolCoreAsync(replace: false);

    [RelayCommand]
    private Task ReEnrolAsync() => EnrolCoreAsync(replace: true);

    private async Task EnrolCoreAsync(bool replace)
    {
        var p = SelectedPerson;
        if (p is null) { Error = "Choose the student or staff member first."; return; }
        if (!_gate.EnsureSignedIn()) return;
        var finger = Finger;
        if (!replace && FingerOptions[finger].Enrolled)
        {
            Error = $"The {Fingers.Name(finger).ToLowerInvariant()} is already enrolled. Choose Re-enrol to replace it, or another finger.";
            return;
        }
        Error = null;
        Notice = null;
        Running = true;
        Done = 0;
        StepLevel = "info";
        _run = new CancellationTokenSource();
        var progress = new Progress<EnrollmentProgress>(pr =>
        {
            StepText = pr.Message;
            Done = pr.Done;
            Of = pr.Of;
            StepLevel = pr.Step switch
            {
                EnrollmentStep.DifferentFinger or EnrollmentStep.PoorQuality => "warn",
                EnrollmentStep.Done => "ok",
                EnrollmentStep.Failed => "bad",
                _ => "info",
            };
        });
        try
        {
            var r = await _enrollment.EnrollAsync(new EnrollmentRequest(p.Kind, p.Id, p.Name, finger, replace,
                p.Kind == "student" ? ConsentBy : null, p.Kind == "student" ? ConsentRelation : null, ConsentConfirmed), progress, _run.Token);
            // The enrolment asked the server itself: the note at the top follows what it found.
            OfflineText = r.Result == EnrollmentResult.Saved ? null : r.Result == EnrollmentResult.Offline ? EnrollmentService.NeedsInternetMessage : _enrollment.OfflineNow;
            if (r.Result == EnrollmentResult.Saved)
            {
                StepLevel = "ok";
                StepText = r.Message;
                Log.LogInformation("Enrolled {Kind} {Id} finger {Finger} (replace={Replace})", p.Kind, p.Id, finger, replace);
                // Saved: a failure to show the new list must not read as "nothing was saved".
                try { await LoadCoreAsync(p, CancellationToken.None); }
                catch (Exception e) when (e is ErpException or OperationCanceledException)
                {
                    Log.LogInformation("Enrolment saved; the finger list was not refreshed: {Message}", e.Message);
                }
                StepText = r.Message;
                StepLevel = "ok";
            }
            else
            {
                StepLevel = r.Result is EnrollmentResult.Cancelled ? "warn" : "bad";
                StepText = r.Message;
                Log.LogInformation("Enrolment not done: {Result}", r.Result);
            }
        }
        catch (Exception e)
        {
            Log.LogError(e, "Enrolment failed");
            StepLevel = "bad";
            StepText = "The enrolment failed. Nothing was saved. The details are in Logs.";
        }
        finally
        {
            Running = false;
            _run.Dispose();
            _run = null;
        }
    }

    [RelayCommand]
    private void Cancel() => _run?.Cancel();

    [RelayCommand]
    private Task RemoveFingerAsync() => RemoveCoreAsync(Finger, withdraw: false);

    [RelayCommand]
    private Task RemoveAllAsync() => RemoveCoreAsync(null, withdraw: true);

    private Task RemoveCoreAsync(int? finger, bool withdraw) => RunAsync(async () =>
    {
        var p = SelectedPerson;
        if (p is null) return;
        if (!_gate.EnsureSignedIn()) return;
        var what = finger is int f ? $"the {Fingers.Name(f).ToLowerInvariant()} of {p.Name}" : $"ALL fingerprints of {p.Name} and record that the agreement was withdrawn";
        if (!AdminGate.Confirm($"Remove {what}? They are deleted from Daffodils ERP and from every reader.")) return;
        var r = await _enrollment.RemoveAsync(p.Kind, p.Id, finger, withdraw, CancellationToken.None);
        Log.LogInformation("Removed {Count} fingerprint(s) of {Kind} {Id} (withdraw={Withdraw})", r.Removed, p.Kind, p.Id, withdraw);
        // Inside this work, not after it: the page is busy until the list shows what is left.
        await LoadCoreAsync(p, CancellationToken.None);
        Notice = r.Removed == 0 ? "There was nothing to remove." : $"Removed {r.Removed} fingerprint(s).";
    }, "Removing fingerprints");
}
