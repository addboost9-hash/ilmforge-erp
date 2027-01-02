using System.Net;
using System.Net.Http;
using System.Net.Security;
using System.Security.Authentication;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Data;
using Microsoft.Extensions.Time.Testing;

namespace IlmForge.Connector.Tests;

public class ErpClientTests
{
    private static (ErpClient Client, FakeHandler Handler) Client(Func<HttpRequestMessage, HttpResponseMessage> answer, CertificateWatch? certificates = null)
    {
        var h = new FakeHandler(answer);
        var c = new ErpClient(new HttpClient(h), certificates) { BaseUri = ErpClient.NormalizeBaseUrl("https://erp.test") };
        return (c, h);
    }

    private static HelloRequest Hello() => new("PC", "1", "Win", new ReaderReport(null, null, null, null, false, false), 0, 0, 0, null, DateTimeOffset.UtcNow);

    /// <summary>What the handler throws when the secure connection is refused.</summary>
    private static HttpResponseMessage RefusedTls(HttpRequestMessage _) => throw new HttpRequestException("The SSL connection could not be established.", new AuthenticationException("The remote certificate is invalid."));

    [Theory]
    [InlineData("ilmforge-erp.onrender.com", "https://ilmforge-erp.onrender.com/")]
    [InlineData("https://ilmforge-erp.onrender.com/api/v1/", "https://ilmforge-erp.onrender.com/")]
    [InlineData(" https://erp.school.pk/api ", "https://erp.school.pk/")]
    [InlineData("http://localhost:5000", "http://localhost:5000/")]
    [InlineData("https://host.pk/ilmforge/api/v1", "https://host.pk/ilmforge/")]
    [InlineData("http://ilmforge-erp.onrender.com", "https://ilmforge-erp.onrender.com/")]
    [InlineData("https://ilmforge-erp.onrender.com/login", "https://ilmforge-erp.onrender.com/")]
    [InlineData("https://ilmforge-erp.vercel.app/attendance", "https://ilmforge-erp.onrender.com/")]
    [InlineData("ilmforge-erp.vercel.app", "https://ilmforge-erp.onrender.com/")]
    [InlineData("https://10.0.0.5/api/v1", "https://10.0.0.5/")]
    [InlineData("http://203.0.113.9:5000/api/v1", "https://203.0.113.9:5000/")]
    public void Server_addresses_are_tidied(string typed, string expected)
        => Assert.Equal(expected, ErpClient.NormalizeBaseUrl(typed).ToString());

    [Theory]
    [InlineData("http://192.168.1.10:8090")]
    [InlineData("192.168.1.10:8090")]
    [InlineData("http://192.168.1.10")]
    [InlineData("http://10.0.0.7:5000/api/v1")]
    [InlineData("172.16.4.2")]
    [InlineData("http://169.254.10.1")]
    [InlineData("http://[fd00::5]:3000")]
    [InlineData("http://localhost:8090")]
    [InlineData("http://DESKTOP-PC:8090")]
    public void A_Desktop_address_on_the_school_network_is_explained_not_made_https(string typed)
    {
        var e = Assert.Throws<ErpException>(() => ErpClient.TidyBaseUrl(typed));
        Assert.Equal(ErpErrorKind.Validation, e.Kind);
        Assert.Equal(ErpClient.DesktopAddressMessage, e.Message);
        Assert.Contains("Daffodils ERP Desktop", e.Message);
        Assert.Contains(ConnectorSettings.DefaultErpUrl, e.Message);
    }

    [Fact]
    public void Each_change_to_a_typed_address_is_explained()
    {
        // http on the internet: made https, and said so.
        var http = ErpClient.TidyBaseUrl("http://ilmforge-erp.onrender.com");
        Assert.Contains("https://", http.Note);
        // The website's address: the server's instead, and said so.
        var site = ErpClient.TidyBaseUrl("https://ilmforge-erp.vercel.app/dashboard");
        Assert.Equal("https://ilmforge-erp.onrender.com/", site.Address.ToString());
        Assert.Contains("website", site.Note);
        // A page of the site pasted by mistake: left out, and said so.
        var page = ErpClient.TidyBaseUrl("https://erp.school.pk/students/list");
        Assert.Equal("https://erp.school.pk/", page.Address.ToString());
        Assert.Contains("/students/list", page.Note);
        // Nothing to say when it was right already, or only /api was added to it.
        Assert.Null(ErpClient.TidyBaseUrl("https://ilmforge-erp.onrender.com").Note);
        Assert.Null(ErpClient.TidyBaseUrl("https://ilmforge-erp.onrender.com/api/v1/").Note);
        // This computer's own test server stays on http.
        Assert.Null(ErpClient.TidyBaseUrl("http://localhost:5000").Note);
    }

    [Fact]
    public async Task Testing_another_address_does_not_change_where_scans_are_sent()
    {
        var (c, h) = Client(_ => FakeHandler.Json(HttpStatusCode.OK, "{\"status\":\"ok\"}"));
        var r = await c.CheckHealthAsync(ErpClient.NormalizeBaseUrl("https://other.school.pk"));
        Assert.True(r.Ok);
        Assert.Equal("https://other.school.pk/health", h.Requests[0].RequestUri!.ToString());
        Assert.Equal("https://erp.test/", c.BaseUri!.ToString());
    }

    [Theory]
    [InlineData("")]
    [InlineData("ftp://host")]
    public void Unsafe_or_wrong_addresses_are_refused(string typed)
    {
        var e = Assert.Throws<ErpException>(() => ErpClient.NormalizeBaseUrl(typed));
        Assert.Equal(ErpErrorKind.Validation, e.Kind);
    }

    [Fact]
    public async Task The_website_address_instead_of_the_server_is_explained()
    {
        var (c, _) = Client(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<!doctype html><html></html>") });
        var e = await Assert.ThrowsAsync<ErpException>(() => c.CheckHealthAsync());
        Assert.Equal(ErpErrorKind.BadResponse, e.Kind);
        Assert.Contains("website", e.Message);
    }

    [Fact]
    public async Task A_healthy_server_is_recognised()
    {
        var (c, h) = Client(_ => FakeHandler.Json(HttpStatusCode.OK, "{\"status\":\"ok\",\"version\":\"3.8.0\"}"));
        var r = await c.CheckHealthAsync();
        Assert.True(r.Ok);
        Assert.Equal("3.8.0", r.Version);
        Assert.Equal("https://erp.test/health", h.Requests[0].RequestUri!.ToString());
    }

    [Fact]
    public async Task The_key_goes_in_the_header_never_in_the_address()
    {
        var (c, h) = Client(_ => FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"results\":[{\"eventId\":\"e1-aaaaaaaa\",\"result\":\"marked\"}]}}"));
        var r = await c.SendEventsAsync("ifc_secret", new[] { new EventDto("e1-aaaaaaaa", "142", DateTimeOffset.UtcNow, null) });
        Assert.Equal("marked", r.Single().Result);
        var req = h.Requests.Single();
        Assert.Equal("Bearer", req.Headers.Authorization!.Scheme);
        Assert.Equal("ifc_secret", req.Headers.Authorization.Parameter);
        Assert.DoesNotContain("ifc_", req.RequestUri!.ToString());
        Assert.Equal("https://erp.test/machine/connector/v1/events", req.RequestUri.ToString());
        Assert.Contains("\"eventId\":\"e1-aaaaaaaa\"", h.Bodies.Single());
    }

    [Fact]
    public async Task Visitor_Desk_work_is_waited_for_and_answered_as_the_server_expects()
    {
        var (c, h) = Client(r => r.Method == HttpMethod.Get
            ? FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"job\":{\"id\":\"tok_1234567890\",\"kind\":\"visitor-finger\",\"of\":3}}}")
            : FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"status\":\"done\",\"message\":\"Came before: Bilal.\"}}"));

        var job = await c.NextJobAsync("ifc_secret", TimeSpan.FromSeconds(25));
        var ack = await c.UpdateJobAsync("ifc_secret", job!.Id, new JobUpdate("found", VisitorId: 9));

        Assert.Equal("tok_1234567890", job.Id);
        Assert.Equal(3, job.Of);
        Assert.Equal("done", ack.Status);
        Assert.Equal("https://erp.test/machine/connector/v1/jobs?wait=25", h.Requests[0].RequestUri!.ToString());
        Assert.Equal("https://erp.test/machine/connector/v1/jobs/tok_1234567890", h.Requests[1].RequestUri!.ToString());
        Assert.Equal("{\"state\":\"found\",\"visitorId\":9}", h.Bodies[1]);
        Assert.All(h.Requests, r => Assert.DoesNotContain("ifc_", r.RequestUri!.ToString()));
    }

    [Fact]
    public async Task No_work_is_null_and_the_fingerprint_list_asks_for_visitors_too()
    {
        var (c, h) = Client(r => r.RequestUri!.AbsolutePath.EndsWith("/jobs", StringComparison.Ordinal)
            ? FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"job\":null}}")
            : FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"serverTime\":\"2026-12-26T10:00:00Z\",\"people\":[],\"templates\":[]}}"));

        Assert.Null(await c.NextJobAsync("ifc_secret", TimeSpan.FromSeconds(99)));
        await c.GetTemplatesAsync("ifc_secret", "reader", null);

        Assert.EndsWith("jobs?wait=30", h.Requests[0].RequestUri!.ToString()); // never longer than the server holds
        Assert.Contains("visitors=1", h.Requests[1].RequestUri!.Query);
    }

    [Fact]
    public async Task A_removed_connector_and_an_ended_sign_in_are_told_apart()
    {
        var (c, _) = Client(_ => FakeHandler.Json(HttpStatusCode.Unauthorized, "{\"success\":false,\"message\":\"This connector was removed.\",\"code\":\"revoked\"}"));
        var device = await Assert.ThrowsAsync<ErpException>(() => c.GetTemplatesAsync("ifc_x", "reader", null));
        Assert.Equal(ErpErrorKind.Revoked, device.Kind);
        Assert.Equal("revoked", device.Code);
        var admin = await Assert.ThrowsAsync<ErpException>(() => c.GetSetupAsync("jwt"));
        Assert.Equal(ErpErrorKind.Unauthorized, admin.Kind);
    }

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError, ErpErrorKind.Server, true)]
    [InlineData(HttpStatusCode.BadGateway, ErpErrorKind.Server, true)]
    [InlineData((HttpStatusCode)429, ErpErrorKind.Server, true)]
    [InlineData(HttpStatusCode.Forbidden, ErpErrorKind.Forbidden, false)]
    [InlineData(HttpStatusCode.NotFound, ErpErrorKind.NotFound, false)]
    [InlineData(HttpStatusCode.Conflict, ErpErrorKind.Validation, false)]
    public async Task Server_answers_become_clear_errors(HttpStatusCode code, ErpErrorKind kind, bool transient)
    {
        var (c, _) = Client(_ => FakeHandler.Json(code, "{\"success\":false,\"message\":\"x\"}"));
        var e = await Assert.ThrowsAsync<ErpException>(() => c.HelloAsync("ifc_x", new HelloRequest("PC", "1", "Win", new ReaderReport(null, null, null, null, false, false), 0, 0, 0, null, DateTimeOffset.UtcNow)));
        Assert.Equal(kind, e.Kind);
        Assert.Equal(transient, e.IsTransient);
    }

    [Fact]
    public async Task Already_enrolled_keeps_the_servers_code()
    {
        var (c, h) = Client(_ => FakeHandler.Json(HttpStatusCode.Conflict, "{\"success\":false,\"message\":\"This finger is already enrolled.\",\"code\":\"enrolled\"}"));
        var e = await Assert.ThrowsAsync<ErpException>(() => c.EnrolAsync("jwt", 3, new EnrolRequest("student", 42, 6, "AAAA", "reader", new ConsentRequest("Raza", "father", true), false)));
        Assert.Equal("enrolled", e.Code);
        Assert.Equal("3", h.Requests.Single().Headers.GetValues("X-Connector-Device").Single());
    }

    [Fact]
    public async Task No_internet_is_offline_and_worth_trying_again()
    {
        var (c, _) = Client(_ => throw new HttpRequestException("No such host"));
        var e = await Assert.ThrowsAsync<ErpException>(() => c.CheckHealthAsync());
        Assert.Equal(ErpErrorKind.Offline, e.Kind);
        Assert.True(e.IsTransient);
    }

    [Fact]
    public async Task A_refused_secure_connection_is_not_blamed_on_the_clock_without_a_reason()
    {
        var (c, _) = Client(RefusedTls);
        var e = await Assert.ThrowsAsync<ErpException>(() => c.HelloAsync("ifc_x", Hello()));
        Assert.Equal(ErpErrorKind.Blocked, e.Kind);
        Assert.Contains("blocking the secure connection", e.Message);
        Assert.DoesNotContain("date or time", e.Message);
        Assert.True(e.IsTransient);
    }

    [Fact]
    public async Task The_clock_is_blamed_when_this_computers_time_is_outside_the_certificates_dates()
    {
        var now = DateTimeOffset.UtcNow;
        var watch = new CertificateWatch();
        // A computer years behind: the server's own certificate is not valid yet, nothing else wrong.
        watch.Note(new CertificateWatch.Refusal(now, now.AddDays(30), now.AddDays(120), false, "CN=erp.test (issued by CN=Trusted CA)"));
        var (c, _) = Client(RefusedTls, watch);
        var e = await Assert.ThrowsAsync<ErpException>(() => c.HelloAsync("ifc_x", Hello()));
        Assert.Equal(ErpErrorKind.Clock, e.Kind);
        Assert.Contains("date or time is wrong", e.Message);
        // What was refused is kept for the log, not shown.
        Assert.Contains("CN=erp.test", e.InnerException!.Message);
        Assert.DoesNotContain("CN=", e.Message);
        Assert.True(e.IsTransient);
    }

    [Fact]
    public async Task A_certificate_in_its_dates_or_not_trusted_is_the_network_not_the_clock()
    {
        var now = DateTimeOffset.UtcNow;
        var inDates = new CertificateWatch();
        inDates.Note(new CertificateWatch.Refusal(now, now.AddDays(-1), now.AddDays(300), true, "CN=Wi-Fi portal"));
        var (a, _) = Client(RefusedTls, inDates);
        Assert.Equal(ErpErrorKind.Blocked, (await Assert.ThrowsAsync<ErpException>(() => a.HelloAsync("ifc_x", Hello()))).Kind);

        // A firewall's own expired certificate: outside its dates, but not trusted either.
        var untrusted = new CertificateWatch();
        untrusted.Note(new CertificateWatch.Refusal(now, now.AddDays(-400), now.AddDays(-35), true, "CN=Firewall"));
        var (b, _) = Client(RefusedTls, untrusted);
        Assert.Equal(ErpErrorKind.Blocked, (await Assert.ThrowsAsync<ErpException>(() => b.HelloAsync("ifc_x", Hello()))).Kind);
    }

    [Fact]
    public void The_certificate_check_only_notes_it_accepts_exactly_what_windows_accepts()
    {
        var watch = new CertificateWatch();
        using var key = RSA.Create(2048);
        var req = new CertificateRequest("CN=Firewall block page", key, HashAlgorithmName.SHA256, RSASignaturePadding.Pkcs1);
        using var cert = req.CreateSelfSigned(DateTimeOffset.UtcNow.AddDays(-400), DateTimeOffset.UtcNow.AddDays(-35));
        using var chain = new X509Chain();
        chain.ChainPolicy.RevocationMode = X509RevocationMode.NoCheck;
        chain.ChainPolicy.DisableCertificateDownloads = true;
        chain.Build(cert);

        Assert.False(watch.Check(this, cert, chain, SslPolicyErrors.RemoteCertificateChainErrors));
        var seen = watch.Recent()!;
        Assert.True(seen.OtherProblems); // self-signed: not trusted, whatever the clock says
        Assert.False(seen.ClockLikely);
        Assert.Contains("CN=Firewall block page", seen.Details);

        // No problem found by Windows: accepted, as without the check.
        Assert.True(watch.Check(this, cert, chain, SslPolicyErrors.None));
        Assert.False(watch.Check(this, null, null, SslPolicyErrors.RemoteCertificateNotAvailable));
    }

    [Fact]
    public async Task A_web_page_instead_of_the_servers_answer_is_the_network_in_the_way()
    {
        var (c, _) = Client(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<!doctype html><html><body>Sign in to the Wi-Fi</body></html>", System.Text.Encoding.UTF8, "text/html") });
        var e = await Assert.ThrowsAsync<ErpException>(() => c.HelloAsync("ifc_x", Hello()));
        Assert.Equal(ErpErrorKind.Blocked, e.Kind);
        Assert.DoesNotContain("Is the address", e.Message);
        Assert.True(e.IsTransient);

        var (portal, _) = Client(_ => new HttpResponseMessage((HttpStatusCode)511) { Content = new StringContent("<html>Log in</html>") });
        Assert.Equal(ErpErrorKind.Blocked, (await Assert.ThrowsAsync<ErpException>(() => portal.HelloAsync("ifc_x", Hello()))).Kind);

        // A web page from Daffodils ERP online's own server address: never the website, so the network.
        var (online, _) = Client(_ => new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent("<html>Package finished</html>") });
        var h = await Assert.ThrowsAsync<ErpException>(() => online.CheckHealthAsync(ErpClient.NormalizeBaseUrl(ConnectorSettings.DefaultErpUrl)));
        Assert.Equal(ErpErrorKind.Blocked, h.Kind);
    }

    [Fact]
    public async Task A_slow_server_is_a_timeout()
    {
        var (c, _) = Client(_ => throw new TaskCanceledException("timed out"));
        var e = await Assert.ThrowsAsync<ErpException>(() => c.HelloAsync("ifc_x", new HelloRequest("PC", "1", "Win", new ReaderReport(null, null, null, null, false, false), 0, 0, 0, null, DateTimeOffset.UtcNow)));
        Assert.Equal(ErpErrorKind.Timeout, e.Kind);
    }

    [Theory]
    [InlineData("head@school.pk", "\"email\":\"head@school.pk\"")]
    [InlineData("03001234567", "\"phone\":\"03001234567\"")]
    public async Task Sign_in_by_email_or_phone(string id, string expected)
    {
        var (c, h) = Client(_ => FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"accessToken\":\"a\",\"refreshToken\":\"r\",\"user\":{\"id\":1,\"role\":\"admin\",\"schoolId\":7},\"school\":{\"id\":7,\"name\":\"S\"}}}"));
        var r = await c.LoginAsync(id, "pw", "my-school");
        Assert.Equal("a", r.AccessToken);
        Assert.Contains(expected, h.Bodies.Single());
        Assert.Contains("\"schoolSlug\":\"my-school\"", h.Bodies.Single());
    }
}

public class AdminSessionTests
{
    private static (AdminSession Session, FakeErp Erp, FakeTimeProvider Clock, SettingsProvider Settings, TempDir Dir) Make()
    {
        var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var settings = new SettingsProvider(store);
        var erp = new FakeErp();
        var clock = new FakeTimeProvider(DateTimeOffset.UtcNow);
        return (new AdminSession(erp, settings, clock), erp, clock, settings, dir);
    }

    [Theory]
    [InlineData("teacher")]
    [InlineData("accountant")]
    [InlineData("parent")]
    [InlineData("principal")] // IlmForge's fingerprint pages do not allow the principal
    public async Task Only_an_administrator_can_sign_in(string role)
    {
        var (s, erp, _, _, dir) = Make();
        using var _d = dir;
        erp.LoginRole = role;
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("head@school.pk", "right", null));
        Assert.Equal(ErpErrorKind.Forbidden, e.Kind);
        Assert.False(s.IsSignedIn);
    }

    [Theory]
    [InlineData("admin")]
    [InlineData("super_admin")]
    public async Task Administrators_can_sign_in(string role)
    {
        var (s, erp, _, _, dir) = Make();
        using var _d = dir;
        erp.LoginRole = role;
        await s.SignInAsync("head@school.pk", "right", null);
        Assert.True(s.IsSignedIn);
    }

    [Fact]
    public async Task A_wrong_password_is_refused()
    {
        var (s, _, _, _, dir) = Make();
        using var _d = dir;
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("head@school.pk", "wrong", null));
        Assert.Equal(ErpErrorKind.Unauthorized, e.Kind);
    }

    [Fact]
    public async Task A_password_that_must_be_changed_is_refused()
    {
        var (s, erp, _, _, dir) = Make();
        using var _d = dir;
        erp.MustChangePassword = true;
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("head@school.pk", "right", null));
        Assert.Contains("change your password", e.Message);
    }

    [Fact]
    public async Task An_account_of_another_school_is_refused_once_paired()
    {
        var (s, erp, _, settings, dir) = Make();
        using var _d = dir;
        settings.Update(x => { x.SchoolId = 7; x.DeviceId = 3; x.SchoolName = "Test School"; });
        erp.LoginSchool = 99;
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("head@other.pk", "right", null));
        Assert.Contains("Test School", e.Message);
    }

    [Fact]
    public async Task The_token_is_renewed_and_idle_sessions_end()
    {
        var (s, erp, clock, _, dir) = Make();
        using var _d = dir;
        await s.SignInAsync("head@school.pk", "right", null);
        Assert.Equal("access-1", await s.GetAccessTokenAsync());

        clock.Advance(TimeSpan.FromMinutes(13));
        Assert.Equal("access-2", await s.GetAccessTokenAsync());
        Assert.Equal(1, erp.RefreshCalls);

        clock.Advance(TimeSpan.FromMinutes(16));
        Assert.False(s.IsSignedIn);
        await Assert.ThrowsAsync<ErpException>(() => s.GetAccessTokenAsync());
    }

    [Fact]
    public async Task A_refused_renewal_signs_out()
    {
        var (s, erp, clock, _, dir) = Make();
        using var _d = dir;
        await s.SignInAsync("head@school.pk", "right", null);
        erp.RefreshError = new ErpException(ErpErrorKind.Unauthorized, "expired", 401);
        clock.Advance(TimeSpan.FromMinutes(13));
        var e = await Assert.ThrowsAsync<ErpException>(() => s.GetAccessTokenAsync());
        Assert.Equal(ErpErrorKind.Unauthorized, e.Kind);
        Assert.False(s.IsSignedIn);
    }
}
