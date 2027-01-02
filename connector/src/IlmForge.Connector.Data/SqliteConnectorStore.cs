using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using IlmForge.Connector.Core;
using IlmForge.Connector.Core.Config;
using IlmForge.Connector.Core.Storage;
using Microsoft.Data.Sqlite;

namespace IlmForge.Connector.Data;

/// <summary>
/// The connector's offline storage, in one SQLite file in the user's
/// application data. Written with WAL and full sync, so a scan the screen
/// called "recorded" survives a power cut; checked when opened, so a damaged
/// file is noticed (and recovered from a backup) instead of failing later.
/// Fingerprints are encrypted (AES-256-GCM, key protected by DPAPI), and so
/// are secrets (DPAPI): a copy of the file is useless on another account or
/// computer.
/// </summary>
public sealed class SqliteConnectorStore : IConnectorStore
{
    public const int SchemaVersion = 1;

    private readonly string _cs;
    private readonly ISecretProtector _protector;
    private readonly object _write = new();
    private TemplateCipher? _cipher;

    public SqliteConnectorStore(string databasePath, ISecretProtector protector)
    {
        DatabasePath = Path.GetFullPath(databasePath);
        Directory.CreateDirectory(Path.GetDirectoryName(DatabasePath)!);
        _protector = protector;
        _cs = new SqliteConnectionStringBuilder { DataSource = DatabasePath, Mode = SqliteOpenMode.ReadWriteCreate, Cache = SqliteCacheMode.Private, Pooling = true }.ToString();
        Open();
        CheckTemplateKey();
    }

    public string DatabasePath { get; }

    /// <summary>
    /// The fingerprint key of this database could not be unlocked (it was made by
    /// another Windows user or computer, for example a backup restored on a new
    /// computer): the fingerprints kept here were cleared, and every fingerprint is
    /// downloaded from IlmForge again at the next sync. Scans are not affected.
    /// </summary>
    public bool TemplatesWereReset { get; private set; }

    private void CheckTemplateKey()
    {
        var stored = GetMeta("templateKey");
        if (stored is null) return;
        try
        {
            _protector.Unprotect(Convert.FromBase64String(stored));
            return;
        }
        catch (Exception e) when (e is CryptographicException or FormatException) { }

        lock (_write)
        {
            using var c = Connect();
            using var tx = c.BeginTransaction();
            Exec(c, tx, "DELETE FROM templates");
            Exec(c, tx, "DELETE FROM meta WHERE key = 'templateKey'");
            tx.Commit();
        }
        // Forget what was downloaded, so the next sync downloads everything again.
        var s = LoadSettings();
        s.TemplatesSignature = null;
        s.TemplatesSinceUtc = null;
        SaveSettings(s);
        TemplatesWereReset = true;
    }

    /// <summary>The default place: %LocalAppData%\IlmForge\BiometricConnector\connector.db.</summary>
    public static string DefaultPath => Path.Combine(AppFolder, "connector.db");

    /// <summary>
    /// The connector's folder: %LocalAppData%\IlmForge\BiometricConnector, or the
    /// folder in <see cref="HomeVariable"/> when it is set (support and test runs
    /// that must not touch a school's real data).
    /// </summary>
    public static string AppFolder => Environment.GetEnvironmentVariable(HomeVariable) is { Length: > 0 } home
        ? Path.GetFullPath(home)
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "IlmForge", "BiometricConnector");

    public const string HomeVariable = "ILMFORGE_CONNECTOR_HOME";

    private SqliteConnection Connect()
    {
        var c = new SqliteConnection(_cs);
        try
        {
            c.Open();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "PRAGMA foreign_keys = ON; PRAGMA synchronous = FULL; PRAGMA busy_timeout = 5000;";
            cmd.ExecuteNonQuery();
            return c;
        }
        catch
        {
            // A damaged file must not stay open: recovery moves it aside.
            c.Dispose();
            throw;
        }
    }

    private void Open()
    {
        try
        {
            using var c = Connect();
            using (var cmd = c.CreateCommand())
            {
                cmd.CommandText = "PRAGMA journal_mode = WAL;";
                cmd.ExecuteNonQuery();
            }
            using (var cmd = c.CreateCommand())
            {
                cmd.CommandText = "PRAGMA quick_check;";
                var r = Convert.ToString(cmd.ExecuteScalar(), CultureInfo.InvariantCulture);
                if (!string.Equals(r, "ok", StringComparison.OrdinalIgnoreCase))
                    throw new StoreCorruptException($"The connector's database is damaged ({r}).");
            }
            Migrate(c);
        }
        catch (SqliteException e) when (e.SqliteErrorCode is 11 or 26) // SQLITE_CORRUPT, SQLITE_NOTADB
        {
            throw new StoreCorruptException("The connector's database is damaged or is not a database.", e);
        }
    }

    private static void Migrate(SqliteConnection c)
    {
        using var tx = c.BeginTransaction();
        Exec(c, tx, "CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
        var version = 0;
        using (var cmd = c.CreateCommand())
        {
            cmd.Transaction = tx;
            cmd.CommandText = "SELECT value FROM meta WHERE key = 'schemaVersion'";
            var v = cmd.ExecuteScalar();
            if (v is string s) version = int.Parse(s, CultureInfo.InvariantCulture);
        }
        // Not damage: the newer version reads it. Stopped before anything is written
        // (the transaction is not committed), and never "recovered".
        if (version > SchemaVersion)
            throw new StoreTooNewException(version);
        if (version < 1)
        {
            Exec(c, tx, """
                CREATE TABLE events (
                  event_id TEXT PRIMARY KEY,
                  school_id INTEGER NOT NULL,
                  device_id INTEGER NOT NULL,
                  person_kind TEXT NOT NULL,
                  person_id INTEGER NOT NULL,
                  pin TEXT NOT NULL,
                  person_name TEXT NOT NULL,
                  person_code TEXT,
                  class_name TEXT,
                  section_name TEXT,
                  occurred_at TEXT NOT NULL,
                  direction TEXT,
                  type TEXT NOT NULL DEFAULT 'fingerprint',
                  score INTEGER NOT NULL DEFAULT 0,
                  state TEXT NOT NULL DEFAULT 'pending',
                  attempts INTEGER NOT NULL DEFAULT 0,
                  next_attempt_at TEXT,
                  last_error TEXT,
                  result TEXT,
                  action TEXT,
                  status TEXT,
                  message TEXT,
                  created_at TEXT NOT NULL,
                  synced_at TEXT
                );
                CREATE INDEX ix_events_state ON events(state, next_attempt_at);
                CREATE INDEX ix_events_person ON events(person_kind, person_id, occurred_at);
                CREATE INDEX ix_events_time ON events(occurred_at);
                CREATE TABLE people (
                  pin TEXT PRIMARY KEY,
                  kind TEXT NOT NULL,
                  person_id INTEGER NOT NULL,
                  name TEXT NOT NULL,
                  code TEXT NOT NULL DEFAULT '',
                  class_name TEXT NOT NULL DEFAULT '',
                  section_name TEXT NOT NULL DEFAULT ''
                );
                CREATE INDEX ix_people_person ON people(kind, person_id);
                CREATE TABLE templates (
                  id INTEGER PRIMARY KEY,
                  pin TEXT NOT NULL,
                  finger INTEGER NOT NULL,
                  format TEXT NOT NULL,
                  data BLOB NOT NULL,
                  updated_at TEXT NOT NULL
                );
                CREATE INDEX ix_templates_pin ON templates(pin);
                CREATE TABLE sync_log (
                  id INTEGER PRIMARY KEY AUTOINCREMENT,
                  at TEXT NOT NULL,
                  kind TEXT NOT NULL,
                  ok INTEGER NOT NULL,
                  sent INTEGER NOT NULL,
                  accepted INTEGER NOT NULL,
                  rejected INTEGER NOT NULL,
                  message TEXT NOT NULL
                );
                """);
        }
        // 1.4.0: each scan keeps the clock offset known when it was taken. Added in place to a
        // file made before. The schema version stays 1 on purpose: a connector before 1.4.0
        // (installed again, or given a backup made by this one) still opens the file, because
        // it names the columns it reads and writes, and never touches this one.
        if (!HasColumn(c, tx, "events", "clock_offset_sec"))
            Exec(c, tx, "ALTER TABLE events ADD COLUMN clock_offset_sec INTEGER");
        Exec(c, tx, $"INSERT INTO meta(key, value) VALUES('schemaVersion', '{SchemaVersion}') ON CONFLICT(key) DO UPDATE SET value = excluded.value");
        tx.Commit();
    }

    private static bool HasColumn(SqliteConnection c, SqliteTransaction tx, string table, string column)
    {
        using var cmd = c.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = "SELECT COUNT(*) FROM pragma_table_info($t) WHERE name = $c";
        cmd.Parameters.AddWithValue("$t", table);
        cmd.Parameters.AddWithValue("$c", column);
        return Convert.ToInt64(cmd.ExecuteScalar(), CultureInfo.InvariantCulture) > 0;
    }

    private static void Exec(SqliteConnection c, SqliteTransaction? tx, string sql)
    {
        using var cmd = c.CreateCommand();
        cmd.Transaction = tx;
        cmd.CommandText = sql;
        cmd.ExecuteNonQuery();
    }

    private static string Iso(DateTimeOffset d) => d.UtcDateTime.ToString("yyyy-MM-ddTHH:mm:ss.fffZ", CultureInfo.InvariantCulture);

    private static DateTimeOffset ParseIso(string s) => DateTimeOffset.Parse(s, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal | DateTimeStyles.AdjustToUniversal);

    private static object Db(object? v) => v ?? DBNull.Value;

    // ── Settings and secrets ─────────────────────────────────────────────

    private string? GetMeta(string key)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT value FROM meta WHERE key = $k";
        cmd.Parameters.AddWithValue("$k", key);
        return cmd.ExecuteScalar() as string;
    }

    private void SetMeta(string key, string? value)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            if (value is null)
            {
                cmd.CommandText = "DELETE FROM meta WHERE key = $k";
                cmd.Parameters.AddWithValue("$k", key);
            }
            else
            {
                cmd.CommandText = "INSERT INTO meta(key, value) VALUES($k, $v) ON CONFLICT(key) DO UPDATE SET value = excluded.value";
                cmd.Parameters.AddWithValue("$k", key);
                cmd.Parameters.AddWithValue("$v", value);
            }
            cmd.ExecuteNonQuery();
        }
    }

    public ConnectorSettings LoadSettings()
    {
        var j = GetMeta("settings");
        if (j is null) return new ConnectorSettings();
        try { return JsonSerializer.Deserialize<ConnectorSettings>(j, Json.Options) ?? new ConnectorSettings(); }
        catch (JsonException) { return new ConnectorSettings(); }
    }

    public void SaveSettings(ConnectorSettings settings) => SetMeta("settings", JsonSerializer.Serialize(settings, Json.Options));

    public string? GetSecret(string name)
    {
        var v = GetMeta("secret:" + name);
        if (v is null) return null;
        try { return System.Text.Encoding.UTF8.GetString(_protector.Unprotect(Convert.FromBase64String(v))); }
        catch (Exception e) when (e is CryptographicException or FormatException) { return null; }
    }

    public bool SecretUnreadable(string name) => GetMeta("secret:" + name) is not null && GetSecret(name) is null;

    public void SetSecret(string name, string? value)
        => SetMeta("secret:" + name, value is null ? null : Convert.ToBase64String(_protector.Protect(System.Text.Encoding.UTF8.GetBytes(value))));

    /// <summary>The fingerprint key: made once, kept protected by DPAPI.</summary>
    private TemplateCipher Cipher()
    {
        if (_cipher is not null) return _cipher;
        lock (_write)
        {
            if (_cipher is not null) return _cipher;
            var stored = GetMeta("templateKey");
            byte[] key;
            if (stored is null)
            {
                key = RandomNumberGenerator.GetBytes(32);
                using var c = Connect();
                using var cmd = c.CreateCommand();
                cmd.CommandText = "INSERT INTO meta(key, value) VALUES('templateKey', $v)";
                cmd.Parameters.AddWithValue("$v", Convert.ToBase64String(_protector.Protect(key)));
                cmd.ExecuteNonQuery();
            }
            else
            {
                key = _protector.Unprotect(Convert.FromBase64String(stored));
            }
            _cipher = new TemplateCipher(key);
            return _cipher;
        }
    }

    // ── Scans ────────────────────────────────────────────────────────────

    private const string EventColumns = "event_id, school_id, device_id, person_kind, person_id, pin, person_name, person_code, class_name, section_name, occurred_at, direction, type, score, state, attempts, next_attempt_at, last_error, result, action, status, message, created_at, synced_at, clock_offset_sec";

    public void AddEvent(AttendanceEvent e)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            cmd.CommandText = $"INSERT INTO events ({EventColumns}) VALUES ($id, $school, $device, $kind, $person, $pin, $name, $code, $class, $section, $at, $dir, $type, $score, $state, 0, NULL, NULL, NULL, NULL, NULL, NULL, $created, NULL, $offset)";
            cmd.Parameters.AddWithValue("$id", e.EventId);
            cmd.Parameters.AddWithValue("$school", e.SchoolId);
            cmd.Parameters.AddWithValue("$device", e.DeviceId);
            cmd.Parameters.AddWithValue("$kind", e.PersonKind);
            cmd.Parameters.AddWithValue("$person", e.PersonId);
            cmd.Parameters.AddWithValue("$pin", e.Pin);
            cmd.Parameters.AddWithValue("$name", e.PersonName);
            cmd.Parameters.AddWithValue("$code", Db(e.PersonCode));
            cmd.Parameters.AddWithValue("$class", Db(e.ClassName));
            cmd.Parameters.AddWithValue("$section", Db(e.SectionName));
            cmd.Parameters.AddWithValue("$at", Iso(e.OccurredAtUtc));
            cmd.Parameters.AddWithValue("$dir", Db(e.Direction));
            cmd.Parameters.AddWithValue("$type", e.Type);
            cmd.Parameters.AddWithValue("$score", e.Score);
            cmd.Parameters.AddWithValue("$state", StateText(e.State));
            cmd.Parameters.AddWithValue("$created", Iso(e.CreatedAtUtc == default ? DateTimeOffset.UtcNow : e.CreatedAtUtc));
            cmd.Parameters.AddWithValue("$offset", Db(e.ClockOffsetSec));
            cmd.ExecuteNonQuery();
        }
    }

    private static string StateText(EventState s) => s switch { EventState.Synced => "synced", EventState.Rejected => "rejected", _ => "pending" };

    private static EventState ParseState(string s) => s switch { "synced" => EventState.Synced, "rejected" => EventState.Rejected, _ => EventState.Pending };

    private static AttendanceEvent ReadEvent(SqliteDataReader r) => new()
    {
        EventId = r.GetString(0),
        SchoolId = r.GetInt32(1),
        DeviceId = r.GetInt32(2),
        PersonKind = r.GetString(3),
        PersonId = r.GetInt32(4),
        Pin = r.GetString(5),
        PersonName = r.GetString(6),
        PersonCode = r.IsDBNull(7) ? null : r.GetString(7),
        ClassName = r.IsDBNull(8) ? null : r.GetString(8),
        SectionName = r.IsDBNull(9) ? null : r.GetString(9),
        OccurredAtUtc = ParseIso(r.GetString(10)),
        Direction = r.IsDBNull(11) ? null : r.GetString(11),
        Type = r.GetString(12),
        Score = r.GetInt32(13),
        State = ParseState(r.GetString(14)),
        Attempts = r.GetInt32(15),
        NextAttemptUtc = r.IsDBNull(16) ? null : ParseIso(r.GetString(16)),
        LastError = r.IsDBNull(17) ? null : r.GetString(17),
        Result = r.IsDBNull(18) ? null : r.GetString(18),
        Action = r.IsDBNull(19) ? null : r.GetString(19),
        Status = r.IsDBNull(20) ? null : r.GetString(20),
        Message = r.IsDBNull(21) ? null : r.GetString(21),
        CreatedAtUtc = ParseIso(r.GetString(22)),
        SyncedAtUtc = r.IsDBNull(23) ? null : ParseIso(r.GetString(23)),
        ClockOffsetSec = r.IsDBNull(24) ? null : r.GetInt32(24),
    };

    private List<AttendanceEvent> QueryEvents(string where, Action<SqliteCommand>? bind, string order = "occurred_at ASC", int limit = 1000)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = $"SELECT {EventColumns} FROM events {where} ORDER BY {order} LIMIT {Math.Clamp(limit, 1, 100000)}";
        bind?.Invoke(cmd);
        using var r = cmd.ExecuteReader();
        var list = new List<AttendanceEvent>();
        while (r.Read()) list.Add(ReadEvent(r));
        return list;
    }

    public int SetAsideOtherSchools(int schoolId, string message, DateTimeOffset atUtc)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE events SET state = 'rejected', result = 'other_school', message = $message, synced_at = $at, next_attempt_at = NULL WHERE state = 'pending' AND school_id <> $school";
            cmd.Parameters.AddWithValue("$message", message);
            cmd.Parameters.AddWithValue("$at", Iso(atUtc));
            cmd.Parameters.AddWithValue("$school", schoolId);
            return cmd.ExecuteNonQuery();
        }
    }

    public IReadOnlyList<AttendanceEvent> PendingDue(DateTimeOffset nowUtc, int max)
        => QueryEvents("WHERE state = 'pending' AND (next_attempt_at IS NULL OR next_attempt_at <= $now)", cmd => cmd.Parameters.AddWithValue("$now", Iso(nowUtc)), "occurred_at ASC", max);

    public void MarkResult(string eventId, EventState state, string? result, string? action, string? status, string? message, DateTimeOffset atUtc)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE events SET state = $state, result = $result, action = $action, status = $status, message = $message, synced_at = $at, attempts = attempts + 1, next_attempt_at = NULL, last_error = NULL WHERE event_id = $id";
            cmd.Parameters.AddWithValue("$state", StateText(state));
            cmd.Parameters.AddWithValue("$result", Db(result));
            cmd.Parameters.AddWithValue("$action", Db(action));
            cmd.Parameters.AddWithValue("$status", Db(status));
            cmd.Parameters.AddWithValue("$message", Db(message));
            cmd.Parameters.AddWithValue("$at", Iso(atUtc));
            cmd.Parameters.AddWithValue("$id", eventId);
            cmd.ExecuteNonQuery();
        }
    }

    public void MarkRetry(string eventId, string error, DateTimeOffset nextAttemptUtc)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "UPDATE events SET attempts = attempts + 1, next_attempt_at = $next, last_error = $err WHERE event_id = $id AND state = 'pending'";
            cmd.Parameters.AddWithValue("$next", Iso(nextAttemptUtc));
            cmd.Parameters.AddWithValue("$err", error.Length > 300 ? error[..300] : error);
            cmd.Parameters.AddWithValue("$id", eventId);
            cmd.ExecuteNonQuery();
        }
    }

    public AttendanceEvent? GetEvent(string eventId)
        => QueryEvents("WHERE event_id = $id", cmd => cmd.Parameters.AddWithValue("$id", eventId), limit: 1).FirstOrDefault();

    public AttendanceEvent? LastEventFor(string kind, int personId)
        => QueryEvents("WHERE person_kind = $k AND person_id = $p", cmd => { cmd.Parameters.AddWithValue("$k", kind); cmd.Parameters.AddWithValue("$p", personId); }, "occurred_at DESC", 1).FirstOrDefault();

    public IReadOnlyList<AttendanceEvent> Events(EventQuery q)
    {
        var where = new List<string>();
        var binds = new List<(string, object)>();
        if (q.FromUtc is DateTimeOffset f) { where.Add("occurred_at >= $from"); binds.Add(("$from", Iso(f))); }
        if (q.ToUtc is DateTimeOffset t) { where.Add("occurred_at < $to"); binds.Add(("$to", Iso(t))); }
        if (q.State is EventState s) { where.Add("state = $state"); binds.Add(("$state", StateText(s))); }
        if (!string.IsNullOrWhiteSpace(q.Kind)) { where.Add("person_kind = $kind"); binds.Add(("$kind", q.Kind)); }
        if (!string.IsNullOrWhiteSpace(q.Search))
        {
            where.Add("(person_name LIKE $q ESCAPE '\\' OR person_code LIKE $q ESCAPE '\\' OR pin LIKE $q ESCAPE '\\' OR class_name LIKE $q ESCAPE '\\')");
            var esc = q.Search.Trim().Replace("\\", "\\\\", StringComparison.Ordinal).Replace("%", "\\%", StringComparison.Ordinal).Replace("_", "\\_", StringComparison.Ordinal);
            binds.Add(("$q", $"%{esc}%"));
        }
        var sql = where.Count > 0 ? "WHERE " + string.Join(" AND ", where) : "";
        return QueryEvents(sql, cmd => { foreach (var (n, v) in binds) cmd.Parameters.AddWithValue(n, v); }, "occurred_at DESC", q.Limit);
    }

    public EventCounts Counts(DateTimeOffset dayStartUtc, DateTimeOffset dayEndUtc)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = """
            SELECT
              (SELECT COUNT(*) FROM events WHERE state = 'pending'),
              (SELECT COUNT(*) FROM events WHERE state = 'rejected'),
              (SELECT COUNT(DISTINCT person_id) FROM events WHERE person_kind = 'student' AND state <> 'rejected' AND occurred_at >= $a AND occurred_at < $b),
              (SELECT COUNT(DISTINCT person_id) FROM events WHERE person_kind = 'staff' AND state <> 'rejected' AND occurred_at >= $a AND occurred_at < $b),
              (SELECT COUNT(*) FROM events WHERE occurred_at >= $a AND occurred_at < $b)
            """;
        cmd.Parameters.AddWithValue("$a", Iso(dayStartUtc));
        cmd.Parameters.AddWithValue("$b", Iso(dayEndUtc));
        using var r = cmd.ExecuteReader();
        r.Read();
        return new EventCounts(r.GetInt32(0), r.GetInt32(1), r.GetInt32(2), r.GetInt32(3), r.GetInt32(4));
    }

    public int PurgeFinished(DateTimeOffset olderThanUtc)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "DELETE FROM events WHERE state IN ('synced', 'rejected') AND occurred_at < $t";
            cmd.Parameters.AddWithValue("$t", Iso(olderThanUtc));
            return cmd.ExecuteNonQuery();
        }
    }

    // ── Fingerprints and people ──────────────────────────────────────────

    public IReadOnlyCollection<int> TemplateIds(string format)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT id FROM templates WHERE format = $f";
        cmd.Parameters.AddWithValue("$f", format);
        using var r = cmd.ExecuteReader();
        var set = new HashSet<int>();
        while (r.Read()) set.Add(r.GetInt32(0));
        return set;
    }

    public IReadOnlyList<(LocalTemplate Template, LocalPerson Person)> TemplatesWithPeople(string format)
    {
        var cipher = Cipher();
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = """
            SELECT t.id, t.pin, t.finger, t.data, t.updated_at, t.format, p.kind, p.person_id, p.name, p.code, p.class_name, p.section_name
            FROM templates t JOIN people p ON p.pin = t.pin WHERE t.format = $f ORDER BY t.id
            """;
        cmd.Parameters.AddWithValue("$f", format);
        using var r = cmd.ExecuteReader();
        var list = new List<(LocalTemplate, LocalPerson)>();
        while (r.Read())
        {
            var id = r.GetInt32(0);
            byte[] data;
            try { data = cipher.Decrypt((byte[])r["data"], id); }
            catch (CryptographicException) { continue; }
            var pin = r.GetString(1);
            list.Add((new LocalTemplate(id, pin, r.GetInt32(2), data, ParseIso(r.GetString(4)), r.GetString(5)),
                new LocalPerson(pin, r.GetString(6), r.GetInt32(7), r.GetString(8), r.GetString(9), r.GetString(10), r.GetString(11))));
        }
        return list;
    }

    public void ApplyTemplates(string format, IEnumerable<LocalTemplate> upserts, IReadOnlyCollection<int> keepIds, IEnumerable<LocalPerson> people)
    {
        var cipher = Cipher();
        lock (_write)
        {
            using var c = Connect();
            using var tx = c.BeginTransaction();
            // Forget what the server no longer lists.
            var existing = new List<int>();
            using (var cmd = c.CreateCommand())
            {
                cmd.Transaction = tx;
                cmd.CommandText = "SELECT id FROM templates WHERE format = $f";
                cmd.Parameters.AddWithValue("$f", format);
                using var r = cmd.ExecuteReader();
                while (r.Read()) existing.Add(r.GetInt32(0));
            }
            var keep = keepIds as ISet<int> ?? keepIds.ToHashSet();
            using (var del = c.CreateCommand())
            {
                del.Transaction = tx;
                del.CommandText = "DELETE FROM templates WHERE id = $id";
                var p = del.Parameters.Add("$id", SqliteType.Integer);
                foreach (var id in existing.Where(id => !keep.Contains(id))) { p.Value = id; del.ExecuteNonQuery(); }
            }
            using (var ins = c.CreateCommand())
            {
                ins.Transaction = tx;
                ins.CommandText = "INSERT INTO templates(id, pin, finger, format, data, updated_at) VALUES($id, $pin, $finger, $fmt, $data, $at) ON CONFLICT(id) DO UPDATE SET pin = excluded.pin, finger = excluded.finger, format = excluded.format, data = excluded.data, updated_at = excluded.updated_at";
                foreach (var t in upserts)
                {
                    ins.Parameters.Clear();
                    ins.Parameters.AddWithValue("$id", t.Id);
                    ins.Parameters.AddWithValue("$pin", t.Pin);
                    ins.Parameters.AddWithValue("$finger", t.Finger);
                    ins.Parameters.AddWithValue("$fmt", t.Format);
                    ins.Parameters.AddWithValue("$data", cipher.Encrypt(t.Data, t.Id));
                    ins.Parameters.AddWithValue("$at", Iso(t.UpdatedAt));
                    ins.ExecuteNonQuery();
                }
            }
            Exec(c, tx, "DELETE FROM people");
            using (var pp = c.CreateCommand())
            {
                pp.Transaction = tx;
                pp.CommandText = "INSERT INTO people(pin, kind, person_id, name, code, class_name, section_name) VALUES($pin, $kind, $id, $name, $code, $class, $section) ON CONFLICT(pin) DO UPDATE SET kind = excluded.kind, person_id = excluded.person_id, name = excluded.name, code = excluded.code, class_name = excluded.class_name, section_name = excluded.section_name";
                foreach (var p in people) BindPerson(pp, p).ExecuteNonQuery();
            }
            tx.Commit();
        }
    }

    private static SqliteCommand BindPerson(SqliteCommand cmd, LocalPerson p)
    {
        cmd.Parameters.Clear();
        cmd.Parameters.AddWithValue("$pin", p.Pin);
        cmd.Parameters.AddWithValue("$kind", p.Kind);
        cmd.Parameters.AddWithValue("$id", p.PersonId);
        cmd.Parameters.AddWithValue("$name", p.Name);
        cmd.Parameters.AddWithValue("$code", p.Code);
        cmd.Parameters.AddWithValue("$class", p.ClassName);
        cmd.Parameters.AddWithValue("$section", p.SectionName);
        return cmd;
    }

    public void UpsertTemplate(LocalTemplate template, LocalPerson person)
    {
        var cipher = Cipher();
        lock (_write)
        {
            using var c = Connect();
            using var tx = c.BeginTransaction();
            using (var pp = c.CreateCommand())
            {
                pp.Transaction = tx;
                pp.CommandText = "INSERT INTO people(pin, kind, person_id, name, code, class_name, section_name) VALUES($pin, $kind, $id, $name, $code, $class, $section) ON CONFLICT(pin) DO UPDATE SET kind = excluded.kind, person_id = excluded.person_id, name = excluded.name, code = excluded.code, class_name = excluded.class_name, section_name = excluded.section_name";
                BindPerson(pp, person).ExecuteNonQuery();
            }
            using (var ins = c.CreateCommand())
            {
                ins.Transaction = tx;
                ins.CommandText = "INSERT INTO templates(id, pin, finger, format, data, updated_at) VALUES($id, $pin, $finger, $fmt, $data, $at) ON CONFLICT(id) DO UPDATE SET pin = excluded.pin, finger = excluded.finger, format = excluded.format, data = excluded.data, updated_at = excluded.updated_at";
                ins.Parameters.AddWithValue("$id", template.Id);
                ins.Parameters.AddWithValue("$pin", template.Pin);
                ins.Parameters.AddWithValue("$finger", template.Finger);
                ins.Parameters.AddWithValue("$fmt", template.Format);
                ins.Parameters.AddWithValue("$data", cipher.Encrypt(template.Data, template.Id));
                ins.Parameters.AddWithValue("$at", Iso(template.UpdatedAt));
                ins.ExecuteNonQuery();
            }
            tx.Commit();
        }
    }

    public IReadOnlyList<int> RemoveTemplatesFor(string kind, int personId, int? finger)
    {
        lock (_write)
        {
            using var c = Connect();
            using var tx = c.BeginTransaction();
            var ids = new List<int>();
            using (var cmd = c.CreateCommand())
            {
                cmd.Transaction = tx;
                cmd.CommandText = "SELECT t.id FROM templates t JOIN people p ON p.pin = t.pin WHERE p.kind = $k AND p.person_id = $p" + (finger is null ? "" : " AND t.finger = $f");
                cmd.Parameters.AddWithValue("$k", kind);
                cmd.Parameters.AddWithValue("$p", personId);
                if (finger is int f) cmd.Parameters.AddWithValue("$f", f);
                using var r = cmd.ExecuteReader();
                while (r.Read()) ids.Add(r.GetInt32(0));
            }
            using (var del = c.CreateCommand())
            {
                del.Transaction = tx;
                del.CommandText = "DELETE FROM templates WHERE id = $id";
                var p = del.Parameters.Add("$id", SqliteType.Integer);
                foreach (var id in ids) { p.Value = id; del.ExecuteNonQuery(); }
            }
            tx.Commit();
            return ids;
        }
    }

    public LocalPerson? PersonForTemplate(int templateId)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT p.pin, p.kind, p.person_id, p.name, p.code, p.class_name, p.section_name FROM templates t JOIN people p ON p.pin = t.pin WHERE t.id = $id";
        cmd.Parameters.AddWithValue("$id", templateId);
        using var r = cmd.ExecuteReader();
        return r.Read() ? new LocalPerson(r.GetString(0), r.GetString(1), r.GetInt32(2), r.GetString(3), r.GetString(4), r.GetString(5), r.GetString(6)) : null;
    }

    public int TemplateCount(string format)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT COUNT(*) FROM templates WHERE format = $f";
        cmd.Parameters.AddWithValue("$f", format);
        return Convert.ToInt32(cmd.ExecuteScalar(), CultureInfo.InvariantCulture);
    }

    public int PeopleWithTemplates(string format)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = "SELECT COUNT(DISTINCT pin) FROM templates WHERE format = $f";
        cmd.Parameters.AddWithValue("$f", format);
        return Convert.ToInt32(cmd.ExecuteScalar(), CultureInfo.InvariantCulture);
    }

    // ── Sync history ─────────────────────────────────────────────────────

    public void AddSyncLog(SyncLogEntry entry)
    {
        lock (_write)
        {
            using var c = Connect();
            using var cmd = c.CreateCommand();
            cmd.CommandText = "INSERT INTO sync_log(at, kind, ok, sent, accepted, rejected, message) VALUES($at, $kind, $ok, $sent, $acc, $rej, $msg); DELETE FROM sync_log WHERE id <= (SELECT MAX(id) - 1000 FROM sync_log);";
            cmd.Parameters.AddWithValue("$at", Iso(entry.At));
            cmd.Parameters.AddWithValue("$kind", entry.Kind);
            cmd.Parameters.AddWithValue("$ok", entry.Ok ? 1 : 0);
            cmd.Parameters.AddWithValue("$sent", entry.Sent);
            cmd.Parameters.AddWithValue("$acc", entry.Accepted);
            cmd.Parameters.AddWithValue("$rej", entry.Rejected);
            cmd.Parameters.AddWithValue("$msg", entry.Message);
            cmd.ExecuteNonQuery();
        }
    }

    public IReadOnlyList<SyncLogEntry> RecentSyncLog(int count)
    {
        using var c = Connect();
        using var cmd = c.CreateCommand();
        cmd.CommandText = $"SELECT at, kind, ok, sent, accepted, rejected, message FROM sync_log ORDER BY id DESC LIMIT {Math.Clamp(count, 1, 1000)}";
        using var r = cmd.ExecuteReader();
        var list = new List<SyncLogEntry>();
        while (r.Read()) list.Add(new SyncLogEntry(ParseIso(r.GetString(0)), r.GetString(1), r.GetInt32(2) == 1, r.GetInt32(3), r.GetInt32(4), r.GetInt32(5), r.GetString(6)));
        return list;
    }

    // ── Maintenance ──────────────────────────────────────────────────────

    /// <summary>A consistent copy of the database while it is in use (SQLite's online backup).</summary>
    public void Backup(string destinationFile)
    {
        Directory.CreateDirectory(Path.GetDirectoryName(Path.GetFullPath(destinationFile))!);
        var tmp = destinationFile + ".part";
        if (File.Exists(tmp)) File.Delete(tmp);
        using (var src = Connect())
        using (var dst = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = tmp, Pooling = false }.ToString()))
        {
            dst.Open();
            src.BackupDatabase(dst);
        }
        File.Move(tmp, destinationFile, overwrite: true);
    }

    /// <summary>Whether a file is a connector database this version can use (for restoring).</summary>
    public static (bool Ok, string Message) CheckBackup(string file)
    {
        try
        {
            using var c = new SqliteConnection(new SqliteConnectionStringBuilder { DataSource = file, Mode = SqliteOpenMode.ReadOnly, Pooling = false }.ToString());
            c.Open();
            using (var cmd = c.CreateCommand())
            {
                cmd.CommandText = "PRAGMA quick_check;";
                if (!string.Equals(Convert.ToString(cmd.ExecuteScalar(), CultureInfo.InvariantCulture), "ok", StringComparison.OrdinalIgnoreCase))
                    return (false, "The backup file is damaged.");
            }
            using (var cmd = c.CreateCommand())
            {
                cmd.CommandText = "SELECT value FROM meta WHERE key = 'schemaVersion'";
                if (cmd.ExecuteScalar() is not string v || !int.TryParse(v, out var n)) return (false, "This is not a connector backup.");
                if (n > SchemaVersion) return (false, "The backup was made by a newer version of the connector.");
            }
            return (true, "The backup is readable.");
        }
        catch (SqliteException)
        {
            return (false, "This is not a connector backup, or it is damaged.");
        }
    }
}
