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

    public bool IsStudent => SelectedPerson?.Kind != "staff";

    public override void OnShown()
    {
        SignedIn = _session.IsSignedIn;
        ReaderReady = _devices.Status.IsConnected;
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
        Results.Clear();
        foreach (var p in list.Take(200))
        {
            p.Kind = SearchKind == "staff" ? "staff" : "student";
            Results.Add(p);
        }
        if (Results.Count == 0) Notice = "Nobody found. Search by ID, roll number or name.";
    }, "Search");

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
        if (value is not null) _ = LoadAsync(value);
    }

    private Task LoadAsync(ErpPerson p) => RunAsync(async () =>
    {
        var token = await _session.GetAccessTokenAsync();
        var info = await _erp.GetEnrolmentAsync(token, p.Kind, p.Id);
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
    }, "Loading the enrolment");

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
            if (r.Result == EnrollmentResult.Saved)
            {
                StepLevel = "ok";
                StepText = r.Message;
                Log.LogInformation("Enrolled {Kind} {Id} finger {Finger} (replace={Replace})", p.Kind, p.Id, finger, replace);
                await LoadAsync(p);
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
        if (!AdminGate.Confirm($"Remove {what}? They are deleted from IlmForge and from every reader.")) return;
        var r = await _enrollment.RemoveAsync(p.Kind, p.Id, finger, withdraw, CancellationToken.None);
        Log.LogInformation("Removed {Count} fingerprint(s) of {Kind} {Id} (withdraw={Withdraw})", r.Removed, p.Kind, p.Id, withdraw);
        await LoadAsync(p);
        Notice = r.Removed == 0 ? "There was nothing to remove." : $"Removed {r.Removed} fingerprint(s).";
    }, "Removing fingerprints");
}
