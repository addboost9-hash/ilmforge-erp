using System.Collections.Concurrent;
using System.Net;
using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Devices.Simulated;

namespace IlmForge.Connector.Tests;

/// <summary>A USB list chosen by the test (what Windows would show).</summary>
public sealed class FakeUsb : IUsbScanner
{
    public List<UsbDevice> Devices { get; } = new();
    public bool Throw { get; set; }

    public IReadOnlyList<UsbDevice> Scan()
    {
        if (Throw) throw new InvalidOperationException("WMI is not available");
        lock (Devices) return Devices.ToList();
    }

    public static UsbDevice Device(string vid, string pid = "0120", int code = 0, string name = "USB device")
        => new(vid, pid, name, null, code, $@"USB\VID_{vid}&PID_{pid}\1");
}

/// <summary>
/// A fake IlmForge server: the parts of the connector API the connector
/// uses, with the same answers as backend/src/services/biometricConnector.service.js
/// (marked / duplicate by eventId / refused), and switches for going offline
/// or revoking the key.
/// </summary>
public sealed class FakeErp : IErpClient
{
    private int _nextTemplate = 100;

    public Uri? BaseUri { get; set; }

    // Switches
    public ErpErrorKind? FailWith { get; set; }
    public ErpErrorKind? FailEventsWith { get; set; }
    public bool LoseEventsAnswer { get; set; }
    public Func<EventDto, EventResult?>? EventRule { get; set; }
    public string LoginRole { get; set; } = "admin";
    public bool MustChangePassword { get; set; }
    public int LoginSchool { get; set; } = 7;
    public ErpException? EnrolError { get; set; }

    /// <summary>The clock offset the check-in answers with (the server's time minus the connector's, in seconds).</summary>
    public int? HelloClockOffset { get; set; }
    public ErpException? RefreshError { get; set; }

    /// <summary>The sign-in is refused with this (as IlmForge would: its code and words).</summary>
    public ErpException? LoginError { get; set; }
    public List<SchoolRef> LoginAlsoIn { get; } = new();

    // What the sign-in was sent
    public string? LastLoginIdentifier;
    public string? LastLoginSchoolCode;

    // Pairing codes: the one code the website made, for school CodeSchool
    public string PairCodeValue { get; set; } = "K7M4QX9P";
    public int CodeSchool { get; set; } = 7;
    public bool CodeUsed;
    public List<PairRequest> CodePairs { get; } = new();

    // What the server holds
    public Dictionary<string, RemotePerson> People { get; } = new();
    public Dictionary<int, RemoteTemplate> Templates { get; } = new();

    /// <summary>Fingerprints the server cannot read itself (its fingerprint key changed): listed without data.</summary>
    public HashSet<int> Unreadable { get; } = new();
    public ConcurrentDictionary<string, EventDto> Received { get; } = new();
    public List<EnrolRequest> Enrolled { get; } = new();
    public List<(string Kind, int Id, int? Finger, bool Withdraw)> Removed { get; } = new();

    // What was asked
    public int HelloCalls;
    public int EventCalls;
    public int RefreshCalls;
    public List<DateTimeOffset?> TemplateSince { get; } = new();
    public List<Uri> HealthChecked { get; } = new();
    public string? LastAccessToken;

    /// <summary>Runs before a person's enrolment is answered (a test can hold the answer back).</summary>
    public Func<string, int, Task>? BeforeEnrolment { get; set; }

    private void Fail()
    {
        if (FailWith is ErpErrorKind k) throw new ErpException(k, $"fake {k}");
    }

    public string Signature => string.Join(",", Templates.Values.OrderBy(t => t.Id).Select(t => $"{t.Id}:{t.UpdatedAt.UtcTicks}"));

    public RemotePerson AddPerson(string kind, int id, string name, string? cls = "Class 5", string? section = "A")
    {
        var pin = (kind == "staff" ? "2" : "1") + id;
        var p = new RemotePerson { Pin = pin, Kind = kind, Id = id, Name = name, Code = kind == "staff" ? $"T-{id}" : $"R-{id}", ClassName = kind == "staff" ? null : cls, SectionName = kind == "staff" ? null : section };
        People[pin] = p;
        return p;
    }

    /// <summary>A visitor whose fingerprint the Visitor Desk kept (as the server lists them: pin V&lt;id&gt;, template 1,000,000,000 + id).</summary>
    public RemotePerson AddVisitor(int id, string name, string simulatedFinger)
    {
        var p = new RemotePerson { Pin = $"V{id}", Kind = "visitor", Id = id, Name = name, Code = "" };
        People[p.Pin] = p;
        var t = new RemoteTemplate { Id = 1_000_000_000 + id, Pin = p.Pin, Finger = 6, UpdatedAt = DateTimeOffset.UtcNow, Data = Convert.ToBase64String(SimulatedDevice.Make(simulatedFinger, "enrolled")) };
        Templates[t.Id] = t;
        return p;
    }

    // Visitor Desk work (GET/POST /machine/connector/v1/jobs)
    public ConcurrentQueue<JobDto> Jobs { get; } = new();
    public ConcurrentQueue<(string Id, JobUpdate Update)> JobUpdates { get; } = new();
    public ErpErrorKind? FailJobsWith { get; set; }
    public int JobPolls;

    /// <summary>The status the server answers an update with (default: progress → taken, found/new → done, failed → failed).</summary>
    public Func<JobUpdate, string>? JobStatus { get; set; }

    public Task<JobDto?> NextJobAsync(string deviceKey, TimeSpan wait, CancellationToken ct = default)
    {
        Interlocked.Increment(ref JobPolls);
        Fail();
        if (FailJobsWith is ErpErrorKind k) throw new ErpException(k, $"fake {k}");
        return Task.FromResult(Jobs.TryDequeue(out var job) ? job : null);
    }

    public Task<JobAck> UpdateJobAsync(string deviceKey, string jobId, JobUpdate update, CancellationToken ct = default)
    {
        Fail();
        JobUpdates.Enqueue((jobId, update));
        var status = JobStatus?.Invoke(update) ?? update.State switch { "progress" => "taken", "failed" => "failed", _ => "done" };
        return Task.FromResult(new JobAck { Status = status, Message = update.Message });
    }

    public RemoteTemplate AddTemplate(string pin, int finger, string simulatedFinger)
    {
        var t = new RemoteTemplate { Id = ++_nextTemplate, Pin = pin, Finger = finger, UpdatedAt = DateTimeOffset.UtcNow, Data = Convert.ToBase64String(SimulatedDevice.Make(simulatedFinger, "enrolled")) };
        Templates[t.Id] = t;
        return t;
    }

    public Task<HealthResult> CheckHealthAsync(CancellationToken ct = default)
    {
        Fail();
        return Task.FromResult(new HealthResult(true, "Connected to the Daffodils ERP server.", "test"));
    }

    public Task<HealthResult> CheckHealthAsync(Uri address, CancellationToken ct = default)
    {
        Fail();
        HealthChecked.Add(address);
        return Task.FromResult(new HealthResult(true, "Connected to the Daffodils ERP server.", "test"));
    }

    public Task<LoginResult> LoginAsync(string identifier, string password, string? schoolCode, CancellationToken ct = default)
    {
        Fail();
        LastLoginIdentifier = identifier;
        LastLoginSchoolCode = schoolCode;
        if (LoginError is not null) throw LoginError;
        if (password != "right") throw new ErpException(ErpErrorKind.Unauthorized, "Invalid credentials.", 401, "INVALID_CREDENTIALS");
        return Task.FromResult(new LoginResult
        {
            AccessToken = "access-1",
            RefreshToken = "refresh-1",
            User = new AdminUser { Id = 1, Name = "Head", Role = LoginRole, SchoolId = LoginSchool },
            School = new SchoolRef { Id = LoginSchool, Name = "Test School", Slug = "test" },
            MustChangePassword = MustChangePassword,
            AlsoIn = LoginAlsoIn.ToList(),
        });
    }

    private static ErpException BadCode() => new(ErpErrorKind.NotFound, "That pairing code is not right, or it has expired.", 404, "bad_code");

    public Task<SetupInfo> CheckPairCodeAsync(string code, CancellationToken ct = default)
    {
        Fail();
        if (code != PairCodeValue || CodeUsed) throw BadCode();
        return Task.FromResult(new SetupInfo
        {
            School = new SchoolRef { Id = CodeSchool, Name = CodeSchool == LoginSchool ? "Test School" : "Code School", Slug = "code-school" },
            Campuses = new() { new CampusRef { Id = 4, Name = "Main", IsMain = true }, new CampusRef { Id = 5, Name = "Girls branch" } },
            Formats = new() { "reader" },
            Rules = new RulesInfo { LateAfter = "08:15", TimeZone = "+05:00" },
        });
    }

    public Task<PairResult> ClaimPairCodeAsync(string code, PairRequest request, CancellationToken ct = default)
    {
        Fail();
        if (code != PairCodeValue || CodeUsed) throw BadCode();
        CodeUsed = true;
        CodePairs.Add(request);
        var school = new SchoolRef { Id = CodeSchool, Name = CodeSchool == LoginSchool ? "Test School" : "Code School", Slug = "code-school" };
        return Task.FromResult(new PairResult
        {
            Key = "ifc_code_key_0123456789abcdef",
            Device = new DeviceRef { Id = request.ReplaceId ?? 9, Name = request.Name, CampusId = request.CampusId },
            School = school,
            Setup = new SetupInfo { School = school, Formats = new() { "reader" }, Rules = new RulesInfo { LateAfter = "08:15", TimeZone = "+05:00" } },
        });
    }

    public Task<LoginResult> RefreshAsync(string refreshToken, CancellationToken ct = default)
    {
        RefreshCalls++;
        if (RefreshError is not null) throw RefreshError;
        return Task.FromResult(new LoginResult { AccessToken = $"access-{RefreshCalls + 1}", RefreshToken = "refresh-2" });
    }

    public Task<SetupInfo> GetSetupAsync(string accessToken, CancellationToken ct = default)
    {
        Fail();
        return Task.FromResult(new SetupInfo { School = new SchoolRef { Id = LoginSchool, Name = "Test School" }, Formats = new() { "reader" } });
    }

    public Task<PairResult> PairAsync(string accessToken, PairRequest request, CancellationToken ct = default)
    {
        Fail();
        return Task.FromResult(new PairResult { Key = "ifc_test_key_0123456789abcdef", Device = new DeviceRef { Id = 3, Name = request.Name }, School = new SchoolRef { Id = LoginSchool, Name = "Test School" } });
    }

    public Task<IReadOnlyList<ErpPerson>> SearchPeopleAsync(string accessToken, string type, string search, CancellationToken ct = default)
    {
        Fail();
        var kind = type == "staff" ? "staff" : "student";
        IReadOnlyList<ErpPerson> list = People.Values.Where(p => p.Kind == kind && p.Name.Contains(search, StringComparison.OrdinalIgnoreCase))
            .Select(p => new ErpPerson { Id = p.Id, Kind = p.Kind, Name = p.Name, RollNo = p.Code }).ToList();
        return Task.FromResult(list);
    }

    public async Task<EnrolmentInfo> GetEnrolmentAsync(string accessToken, string kind, int personId, CancellationToken ct = default)
    {
        Fail();
        if (BeforeEnrolment is { } hold) await hold(kind, personId);
        var pin = (kind == "staff" ? "2" : "1") + personId;
        var fingers = Templates.Values.Where(t => t.Pin == pin).OrderBy(t => t.Finger)
            .Select(t => new EnrolledFinger { Finger = t.Finger, EnrolledAt = t.UpdatedAt, UpdatedAt = t.UpdatedAt }).ToList();
        return new EnrolmentInfo { Person = new PersonBrief { Kind = kind, Id = personId, Name = "x" }, Pin = pin, Fingers = fingers };
    }

    public Task<EnrolResult> EnrolAsync(string accessToken, int? deviceId, EnrolRequest request, CancellationToken ct = default)
    {
        Fail();
        LastAccessToken = accessToken;
        if (EnrolError is not null) throw EnrolError;
        var pin = (request.PersonType == "staff" ? "2" : "1") + request.PersonId;
        if (!People.TryGetValue(pin, out var p)) p = AddPerson(request.PersonType, request.PersonId, $"Person {request.PersonId}");
        var existing = Templates.Values.FirstOrDefault(t => t.Pin == pin && t.Finger == request.Finger);
        if (existing is not null && !request.Replace) throw new ErpException(ErpErrorKind.Validation, "This finger is already enrolled.", 409, "enrolled");
        var id = existing?.Id ?? ++_nextTemplate;
        Templates[id] = new RemoteTemplate { Id = id, Pin = pin, Finger = request.Finger, UpdatedAt = DateTimeOffset.UtcNow, Data = request.Template };
        Enrolled.Add(request);
        return Task.FromResult(new EnrolResult
        {
            TemplateId = id,
            Pin = pin,
            Finger = request.Finger,
            Replaced = existing is not null,
            Person = new PersonBrief { Kind = p.Kind, Id = p.Id, Name = p.Name, Code = p.Code, ClassName = p.ClassName, SectionName = p.SectionName },
        });
    }

    public Task<RemoveResult> RemoveFingersAsync(string accessToken, string kind, int personId, int? finger, bool withdraw, CancellationToken ct = default)
    {
        Fail();
        Removed.Add((kind, personId, finger, withdraw));
        var pin = (kind == "staff" ? "2" : "1") + personId;
        var gone = Templates.Values.Where(t => t.Pin == pin && (finger is null || t.Finger == finger)).Select(t => t.Id).ToList();
        foreach (var id in gone) Templates.Remove(id);
        return Task.FromResult(new RemoveResult { Removed = gone.Count, Withdrawn = withdraw });
    }

    public Task<HelloResult> HelloAsync(string deviceKey, HelloRequest request, CancellationToken ct = default)
    {
        Interlocked.Increment(ref HelloCalls);
        Fail();
        return Task.FromResult(new HelloResult
        {
            ServerTime = DateTimeOffset.UtcNow,
            School = new SchoolRef { Id = 7, Name = "Test School" },
            Device = new DeviceRef { Id = 3, Name = "Front gate" },
            Rules = new RulesInfo { LateAfter = "08:00", TimeZone = "+05:00" },
            Templates = new TemplatesInfo { Signature = Signature, Formats = new() { "reader" } },
            ClockOffsetSec = HelloClockOffset,
        });
    }

    public Task<TemplatesResult> GetTemplatesAsync(string deviceKey, string format, DateTimeOffset? since, CancellationToken ct = default)
    {
        Fail();
        TemplateSince.Add(since);
        var res = new TemplatesResult { ServerTime = DateTimeOffset.UtcNow, Format = format, Signature = Signature, People = People.Values.ToList() };
        foreach (var t in Templates.Values)
        {
            // As the server does: one it cannot read is listed without data, and counted.
            var unreadable = Unreadable.Contains(t.Id);
            if (unreadable) res.Unreadable++;
            res.Templates.Add(new RemoteTemplate { Id = t.Id, Pin = t.Pin, Finger = t.Finger, UpdatedAt = t.UpdatedAt, Data = !unreadable && (since is null || t.UpdatedAt > since) ? t.Data : null });
        }
        return Task.FromResult(res);
    }

    public Task<IReadOnlyList<EventResult>> SendEventsAsync(string deviceKey, IReadOnlyList<EventDto> events, CancellationToken ct = default)
    {
        Interlocked.Increment(ref EventCalls);
        Fail();
        if (FailEventsWith is ErpErrorKind k) throw new ErpException(k, $"fake {k}");
        var list = new List<EventResult>();
        foreach (var e in events)
        {
            var rule = EventRule?.Invoke(e);
            if (rule is not null) { list.Add(rule); continue; }
            if (!Received.TryAdd(e.EventId, e)) { list.Add(new EventResult { EventId = e.EventId, Result = "duplicate", Message = "Already received." }); continue; }
            list.Add(new EventResult { EventId = e.EventId, Result = "marked", Action = "in", Status = "present", Message = "Marked present." });
        }
        if (LoseEventsAnswer)
        {
            // The server did the work but the answer never arrived.
            LoseEventsAnswer = false;
            throw new ErpException(ErpErrorKind.Timeout, "fake timeout after the server marked them");
        }
        return Task.FromResult<IReadOnlyList<EventResult>>(list);
    }
}

/// <summary>An HTTP handler that answers from a function, for ErpClient tests.</summary>
public sealed class FakeHandler : HttpMessageHandler
{
    private readonly Func<HttpRequestMessage, HttpResponseMessage> _answer;

    public FakeHandler(Func<HttpRequestMessage, HttpResponseMessage> answer) => _answer = answer;

    public List<HttpRequestMessage> Requests { get; } = new();
    public List<string?> Bodies { get; } = new();

    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        Requests.Add(request);
        Bodies.Add(request.Content is null ? null : await request.Content.ReadAsStringAsync(cancellationToken));
        return _answer(request);
    }

    public static HttpResponseMessage Json(HttpStatusCode code, string json)
        => new(code) { Content = new StringContent(json, System.Text.Encoding.UTF8, "application/json") };
}
