using System.Net;
using System.Net.Http;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Erp;
using IlmForge.Connector.Data;
using Microsoft.Extensions.Time.Testing;

namespace IlmForge.Connector.Tests;

/// <summary>
/// Signing in and pairing as school staff actually type it (a phone number
/// pasted from WhatsApp, the school's link for its code, a code in small
/// letters), and every refusal in words that say what to do.
/// </summary>
public class SignInTests
{
    // ── What is typed ──

    [Theory]
    [InlineData("\u202A+92 300 1234567\u202C", "+923001234567")] // copied from WhatsApp
    [InlineData(" 0300-1234567 ", "03001234567")]
    [InlineData("(0300) 123 4567", "03001234567")]
    [InlineData("0300\u00A01234567", "03001234567")]
    [InlineData(" Office@School.pk ", "Office@School.pk")]
    [InlineData("NURA-26-016", "NURA-26-016")]
    public void The_email_or_phone_is_tidied(string typed, string sent) => Assert.Equal(sent, SignInText.Identifier(typed));

    [Theory]
    [InlineData("https://ilmforge-erp.vercel.app/s/future-foundation-school-mrkfvovn-7c6c58", "future-foundation-school-mrkfvovn-7c6c58")]
    [InlineData("ilmforge-erp.vercel.app/s/FFS/apply", "ffs")]
    [InlineData("https://ilmforge-erp.vercel.app/login?slug=City-Grammar", "city-grammar")]
    [InlineData("/future-foundation-school", "future-foundation-school")]
    [InlineData(" Future-Foundation ", "future-foundation")]
    [InlineData("   ", null)]
    [InlineData(null, null)]
    public void The_school_code_is_found_also_in_a_pasted_link(string? typed, string? code) => Assert.Equal(code, SignInText.SchoolCode(typed));

    [Theory]
    [InlineData("k7m4-qx9p", "K7M4QX9P")]
    [InlineData(" K7M4 QX9P ", "K7M4QX9P")]
    [InlineData("\u200BK7M4\u2013QX9P", "K7M4QX9P")]
    public void A_pairing_code_is_read_however_it_was_typed(string typed, string code) => Assert.Equal(code, SignInText.PairCode(typed));

    [Fact]
    public void The_log_never_gets_the_whole_email_or_phone()
    {
        Assert.Equal("of***@school.pk", SignInText.Mask("office@school.pk"));
        Assert.Equal("0300***567", SignInText.Mask("0300-1234567"));
        Assert.DoesNotContain("1234", SignInText.Mask("0300-1234567"));
    }

    // ── Refusals, in words ──

    private static (AdminSession Session, FakeErp Erp, SettingsProvider Settings, TempDir Dir) Make()
    {
        var dir = new TempDir();
        var store = new SqliteConnectorStore(dir.File("c.db"), new DpapiProtector());
        var settings = new SettingsProvider(store);
        var erp = new FakeErp();
        return (new AdminSession(erp, settings, new FakeTimeProvider(DateTimeOffset.UtcNow)), erp, settings, dir);
    }

    [Fact]
    public async Task A_wrong_password_says_what_to_check()
    {
        var (s, _, _, dir) = Make();
        using var _d = dir;
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("office@school.pk", "wrong", null));
        Assert.Equal(SignInText.WrongPassword, e.Message);
        Assert.Equal(401, e.StatusCode);
        Assert.Contains("Caps Lock", e.Message);
    }

    [Theory]
    [InlineData(403, "PHONE_UNVERIFIED", "Phone not verified. Please verify your phone number.", "mobile number is not verified")]
    [InlineData(403, "SCHOOL_INACTIVE", "School account is inactive.", "not active")]
    [InlineData(403, "ACCOUNT_DEACTIVATED", "Account is deactivated. Contact your admin.", "switched off")]
    [InlineData(429, null, "Too many failed sign-in attempts. Please try again in 15 minutes.", "Wait 15 minutes")]
    [InlineData(403, null, "School account is inactive.", "not active")] // an IlmForge from before the codes
    [InlineData(403, null, "Phone not verified. Please verify your phone number.", "mobile number is not verified")]
    public async Task Each_refusal_says_what_to_do(int status, string? code, string serverSays, string shown)
    {
        var (s, erp, _, dir) = Make();
        using var _d = dir;
        erp.LoginError = new ErpException(ErpErrorKind.Forbidden, serverSays, status, code);
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("office@school.pk", "right", null));
        Assert.Contains(shown, e.Message);
        Assert.False(s.IsSignedIn);
    }

    [Fact]
    public async Task No_internet_is_left_as_it_is()
    {
        var (s, erp, _, dir) = Make();
        using var _d = dir;
        erp.FailWith = ErpErrorKind.Offline;
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("office@school.pk", "right", null));
        Assert.Equal(ErpErrorKind.Offline, e.Kind);
        Assert.Equal("fake Offline", e.Message);
    }

    [Fact]
    public async Task A_teacher_is_told_whose_account_it_is_and_which_one_to_use()
    {
        var (s, erp, _, dir) = Make();
        using var _d = dir;
        erp.LoginRole = "teacher";
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("office@school.pk", "right", null));
        Assert.Equal("NOT_ADMIN", e.Code);
        Assert.Contains("Head is a teacher account at Test School", e.Message);
        Assert.Contains("admin account", e.Message);
    }

    [Fact]
    public async Task What_is_typed_is_tidied_before_it_is_sent_and_the_email_is_offered_next_time()
    {
        var (s, erp, settings, dir) = Make();
        using var _d = dir;
        erp.LoginAlsoIn.Add(new SchoolRef { Id = 8, Name = "City Grammar", Slug = "city-grammar" });
        await s.SignInAsync("\u202A0300 1234567\u202C", "right", "https://ilmforge-erp.vercel.app/s/Test");
        Assert.Equal("03001234567", erp.LastLoginIdentifier);
        Assert.Equal("test", erp.LastLoginSchoolCode);
        Assert.Equal("03001234567", settings.Current.LastSignIn);
        Assert.Equal("City Grammar", Assert.Single(s.AlsoIn).Name);
        s.SignOut();
        Assert.Empty(s.AlsoIn);
    }

    [Fact]
    public async Task The_set_up_may_move_a_computer_to_another_school_nothing_else_may()
    {
        var (s, erp, settings, dir) = Make();
        using var _d = dir;
        settings.Update(x => { x.SchoolId = 3; x.DeviceId = 1; x.SchoolName = "Old School"; });
        var e = await Assert.ThrowsAsync<ErpException>(() => s.SignInAsync("office@school.pk", "right", null));
        Assert.Equal("OTHER_SCHOOL", e.Code);
        Assert.Contains("Old School", e.Message);
        await s.SignInAsync("office@school.pk", "right", null, allowOtherSchool: true);
        Assert.True(s.IsSignedIn);
        Assert.Equal(7, s.User!.SchoolId);
    }

    // ── What goes over the wire ──

    private static (ErpClient Client, FakeHandler Handler) Client(Func<HttpRequestMessage, HttpResponseMessage> answer)
    {
        var h = new FakeHandler(answer);
        return (new ErpClient(new HttpClient(h)) { BaseUri = ErpClient.NormalizeBaseUrl("https://erp.test") }, h);
    }

    [Fact]
    public async Task The_sign_in_says_it_is_the_connector_asking()
    {
        var (c, h) = Client(_ => FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"accessToken\":\"a\",\"user\":{\"id\":1,\"role\":\"admin\",\"schoolId\":7},\"alsoIn\":[{\"name\":\"City Grammar\",\"slug\":\"city-grammar\"}]}}"));
        var r = await c.LoginAsync("0300", "pw", "ffs");
        Assert.Contains("\"purpose\":\"connector\"", h.Bodies[0]);
        Assert.Contains("\"schoolSlug\":\"ffs\"", h.Bodies[0]);
        Assert.Equal("city-grammar", Assert.Single(r.AlsoIn).Slug);
    }

    [Fact]
    public async Task Too_many_tries_is_not_tried_again_by_itself()
    {
        var (c, _) = Client(_ => FakeHandler.Json((HttpStatusCode)429, "{\"success\":false,\"message\":\"Too many failed sign-in attempts. Please try again in 15 minutes.\"}"));
        var e = await Assert.ThrowsAsync<ErpException>(() => c.LoginAsync("office@school.pk", "pw", null));
        Assert.False(e.IsTransient);
        Assert.Contains("15 minutes", e.Message);
    }

    [Fact]
    public async Task A_pairing_code_is_checked_and_claimed_without_a_sign_in()
    {
        var (c, h) = Client(req => req.RequestUri!.AbsolutePath.EndsWith("/check", StringComparison.Ordinal)
            ? FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"school\":{\"id\":7,\"name\":\"Future Foundation School\",\"slug\":\"ffs\"},\"campuses\":[{\"id\":4,\"name\":\"Main\",\"isMain\":true}],\"formats\":[\"reader\"]}}")
            : FakeHandler.Json(HttpStatusCode.OK, "{\"success\":true,\"data\":{\"key\":\"ifc_k\",\"device\":{\"id\":9,\"name\":\"Gate\"},\"school\":{\"id\":7,\"name\":\"Future Foundation School\"},\"setup\":{\"rules\":{\"lateAfter\":\"08:15\"}}}}"));
        var info = await c.CheckPairCodeAsync("K7M4QX9P");
        Assert.Equal("Future Foundation School", info.School!.Name);
        var r = await c.ClaimPairCodeAsync("K7M4QX9P", new PairRequest("Gate", "PC-1", "1.3.0", 4, null));
        Assert.Equal(("ifc_k", 9, "08:15"), (r.Key, r.Device.Id, r.Setup!.Rules!.LateAfter));
        Assert.Equal("https://erp.test/machine/connector/pair/check", h.Requests[0].RequestUri!.ToString());
        Assert.Null(h.Requests[0].Headers.Authorization);
        Assert.Contains("\"campusId\":4", h.Bodies[1]);
        Assert.Contains("\"code\":\"K7M4QX9P\"", h.Bodies[1]);
    }

    [Fact]
    public async Task A_wrong_code_and_an_older_server_are_told_apart()
    {
        var (c, _) = Client(_ => FakeHandler.Json(HttpStatusCode.NotFound, "{\"success\":false,\"message\":\"That pairing code is not right, or it has expired.\",\"code\":\"bad_code\"}"));
        var bad = await Assert.ThrowsAsync<ErpException>(() => c.CheckPairCodeAsync("AAAABBBB"));
        Assert.Equal("bad_code", bad.Code);
        Assert.Contains("expired", bad.Message);

        var (old, _) = Client(_ => FakeHandler.Json(HttpStatusCode.NotFound, "{\"success\":false,\"message\":\"Not a connector address.\"}"));
        var e = await Assert.ThrowsAsync<ErpException>(() => old.CheckPairCodeAsync("AAAABBBB"));
        Assert.Equal("no_codes", e.Code);
        Assert.Contains("Admin email and password", e.Message);
    }
}
