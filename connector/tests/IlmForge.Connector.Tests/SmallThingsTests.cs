using IlmForge.Connector.Core.Devices;
using IlmForge.Connector.Core.Storage;
using IlmForge.Connector.Data;
using IlmForge.Connector.Devices;

namespace IlmForge.Connector.Tests;

/// <summary>Small behaviours found while checking the program by hand.</summary>
public class SmallThingsTests
{
    [Fact]
    public void A_readers_name_does_not_repeat_its_make()
    {
        Assert.Equal("Simulated reader (testing only)", new DeviceInfo("Simulated", "Simulated reader (testing only)", null, null, null, null, "none", "reader", true).DisplayName);
        Assert.Equal("ZKTeco USB fingerprint reader (300×400)", new DeviceInfo("ZKTeco", "USB fingerprint reader (300×400)", "X1", 300, 400, 500, "ZKFinger", "reader", false).DisplayName);
    }

    [Fact]
    public void A_recognised_only_make_is_not_said_to_be_plugged_in()
    {
        // The reader page lists every make, plugged in or not.
        foreach (var a in new[] { DetectionOnlyAdapter.DigitalPersona(), DetectionOnlyAdapter.SecuGen() })
        {
            var check = a.CheckSdk();
            Assert.False(check.Available);
            Assert.Equal(DeviceErrorKind.Unsupported, check.Error);
            Assert.DoesNotContain("plugged in", check.Message, StringComparison.OrdinalIgnoreCase);
            Assert.Contains("recognised", check.Message, StringComparison.OrdinalIgnoreCase);
        }
    }

    /// <summary>Protects with a key of its own: another "computer" cannot read what it protected.</summary>
    private sealed class MachineProtector : ISecretProtector
    {
        private readonly byte _machine;
        public MachineProtector(byte machine) => _machine = machine;
        public byte[] Protect(byte[] plain) => new[] { _machine }.Concat(plain).ToArray();
        public byte[] Unprotect(byte[] cipher) => cipher.Length > 0 && cipher[0] == _machine
            ? cipher[1..]
            : throw new System.Security.Cryptography.CryptographicException("protected on another computer");
    }

    [Fact]
    public void A_database_from_another_computer_keeps_its_scans_and_downloads_fingerprints_again()
    {
        using var dir = new TempDir();
        var path = dir.File("c.db");
        var first = new SqliteConnectorStore(path, new MachineProtector(1));
        var ali = new LocalPerson("142", "student", 42, "Ali", "R-42", "5", "A");
        first.ApplyTemplates("reader", new[] { new LocalTemplate(1, "142", 6, new byte[] { 1, 2, 3 }, DateTimeOffset.UtcNow, "reader") }, new[] { 1 }, new[] { ali });
        first.AddEvent(new AttendanceEvent { EventId = "e-1", SchoolId = 7, DeviceId = 3, PersonId = 42, Pin = "142", PersonName = "Ali", OccurredAtUtc = DateTimeOffset.UtcNow, CreatedAtUtc = DateTimeOffset.UtcNow });
        var s = first.LoadSettings();
        s.TemplatesSignature = "sig-1";
        s.TemplatesSinceUtc = DateTimeOffset.UtcNow;
        first.SaveSettings(s);
        Assert.False(first.TemplatesWereReset);
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();

        // The same file opened by another Windows user or computer.
        var moved = new SqliteConnectorStore(path, new MachineProtector(2));

        Assert.True(moved.TemplatesWereReset);
        Assert.Equal(0, moved.TemplateCount("reader"));
        Assert.Null(moved.LoadSettings().TemplatesSignature);
        Assert.Null(moved.LoadSettings().TemplatesSinceUtc);
        Assert.Single(moved.Events(new EventQuery()), e => e.EventId == "e-1" && e.State == EventState.Pending);
        // Fingerprints downloaded again are kept with a new key and read back.
        moved.ApplyTemplates("reader", new[] { new LocalTemplate(1, "142", 6, new byte[] { 9, 9 }, DateTimeOffset.UtcNow, "reader") }, new[] { 1 }, new[] { ali });
        Assert.Equal(1, moved.TemplateCount("reader"));
        Microsoft.Data.Sqlite.SqliteConnection.ClearAllPools();
        Assert.False(new SqliteConnectorStore(path, new MachineProtector(2)).TemplatesWereReset);
    }

    [Fact]
    public void The_data_folder_can_be_moved_for_support_and_test_runs()
    {
        var before = Environment.GetEnvironmentVariable(SqliteConnectorStore.HomeVariable);
        using var dir = new TempDir();
        try
        {
            Environment.SetEnvironmentVariable(SqliteConnectorStore.HomeVariable, dir.Path);
            Assert.Equal(Path.GetFullPath(dir.Path), SqliteConnectorStore.AppFolder);
            Assert.Equal(Path.Combine(Path.GetFullPath(dir.Path), "connector.db"), SqliteConnectorStore.DefaultPath);
            Environment.SetEnvironmentVariable(SqliteConnectorStore.HomeVariable, null);
            Assert.EndsWith(Path.Combine("IlmForge", "BiometricConnector"), SqliteConnectorStore.AppFolder, StringComparison.OrdinalIgnoreCase);
        }
        finally
        {
            Environment.SetEnvironmentVariable(SqliteConnectorStore.HomeVariable, before);
        }
    }
}
