using System.Data.Common;
using System.Globalization;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using SqlKata.Execution;

namespace Mmo.Data;

/// <summary>
/// 기동 시 스키마를 최신으로 올린다(§2.7). 도구 체인 없이 SQL 파일과 버전 숫자 하나로 끝낸다.
///
/// <b>파일 이름 규약</b>: <c>NNN_이름.{provider}.sql</c> (예: <c>002_items.sqlite.sql</c>).
/// 임베디드 리소스라 배포에서 파일이 빠질 수 없다 — 스키마가 반만 올라간 상태는 이 계층에서
/// 가장 늦게 발견되는 사고다.
///
/// <b>SQLite 와 MySQL 의 차이</b>: SQLite 는 DDL 도 트랜잭션 안에서 되므로 파일 하나를 통째로
/// 롤백할 수 있다. MySQL 은 DDL 이 암묵적 커밋이라 그게 안 된다. 그래서 트랜잭션 사용 여부를
/// 프로바이더 이름으로 가른다.
/// </summary>
public sealed class SchemaMigrator
{
    private readonly IDbSessionFactory _sessions;

    public SchemaMigrator(IDbSessionFactory sessions)
    {
        ArgumentNullException.ThrowIfNull(sessions);
        _sessions = sessions;
    }

    /// <summary>적용된 마이그레이션 이름(진단/테스트용). 최근 실행 결과다.</summary>
    public IReadOnlyList<string> LastApplied { get; private set; } = [];

    /// <summary>
    /// 아직 적용되지 않은 마이그레이션을 번호 순으로 적용한다.
    /// 두 번 불러도 두 번째는 아무것도 하지 않는다(멱등).
    /// </summary>
    /// <returns>이번에 적용한 개수.</returns>
    public async Task<int> MigrateAsync(CancellationToken ct)
    {
        var scripts = LoadScripts(_sessions.Provider.Name);

        await using var session = await _sessions.OpenAsync(ct).ConfigureAwait(false);

        bool ownsLock = false;
        if (_sessions.Provider.Name == "mysql")
        {
            await using var acquire = session.Connection.CreateCommand();
            // 일반 query timeout(기본 15초)보다 DB advisory wait가 길면 client가 먼저
            // 연결을 Broken으로 만들 수 있다. migration은 배포 단일 실행 경로이므로 lock 대기는
            // 명시적으로 더 긴 command budget을 사용한다.
            int lockTimeout = Math.Max(1, _sessions.Options.MigrationLockTimeoutSec);
            acquire.CommandTimeout = Math.Max(_sessions.Options.CommandTimeoutSec,
                                              checked(lockTimeout + 5));
            // MySQL named lock은 database가 아니라 server 전체 범위다. 상수 이름을 쓰면 같은
            // 인스턴스의 서로 다른 격리 DB/CI 실행도 직렬화돼, 관련 없는 긴 migration 때문에
            // timeout 날 수 있다. DB 이름의 고정 길이 hash를 포함해 같은 DB만 직렬화한다.
            string lockName = CreateMySqlLockName(session.Connection.Database);
            acquire.CommandText = "SELECT GET_LOCK(@lockName, @lockTimeout)";
            AddParameter(acquire, "@lockName", lockName);
            AddParameter(acquire, "@lockTimeout", lockTimeout);
            object? acquired = await acquire.ExecuteScalarAsync(ct).ConfigureAwait(false);
            if (Convert.ToInt32(acquired, CultureInfo.InvariantCulture) != 1)
                throw new TimeoutException("MySQL schema migration advisory lock을 얻지 못했다.");
            ownsLock = true;
        }

        Exception? migrationFailure = null;
        try
        {
            await ExecuteAsync(session.Connection, _sessions.Provider.SchemaVersionDdl, tx: null, ct)
                .ConfigureAwait(false);

            var applied = await session.Db.Query("schema_version").Select("version")
                                       .GetAsync<int>(cancellationToken: ct).ConfigureAwait(false);
            var have = new HashSet<int>(applied);
            var recorded = await session.Db.Query("schema_migration_checksums")
                .GetAsync<MigrationChecksumRow>(cancellationToken: ct).ConfigureAwait(false);
            var checksumByVersion = recorded.ToDictionary(x => x.Version);

            // 기존 DB는 checksum 표가 없었으므로 처음 한 번 현재 embedded script를 baseline으로 쓴다.
            // 이후 같은 version의 리소스가 바뀌면 서버 기동 전에 즉시 실패한다.
            foreach (var script in scripts)
            {
                if (!have.Contains(script.Version)) continue;
                if (checksumByVersion.TryGetValue(script.Version, out var row))
                {
                    if (!string.Equals(row.Name, script.Name, StringComparison.Ordinal)
                        || !string.Equals(row.Checksum, script.Checksum, StringComparison.Ordinal))
                        throw new InvalidOperationException(
                            $"적용된 migration이 변경됐다: {script.Version:D3}_{script.Name}");
                    continue;
                }

                await session.Db.Query("schema_migration_checksums").InsertAsync(new
                {
                    version = script.Version,
                    name = script.Name,
                    checksum = script.Checksum,
                }, cancellationToken: ct).ConfigureAwait(false);
            }

            var done = new List<string>();

            foreach (var script in scripts)
            {
                if (have.Contains(script.Version)) continue;

                await ApplyAsync(session, script, ct).ConfigureAwait(false);
                done.Add($"{script.Version:D3}_{script.Name}");
            }

            LastApplied = done;
            return done.Count;
        }
        catch (Exception ex)
        {
            migrationFailure = ex;
            throw;
        }
        finally
        {
            if (ownsLock)
            {
                try
                {
                    // Broken/closed connection은 서버가 lock을 이미 해제한다. 열린 연결에서만
                    // 명시적으로 반환한다.
                    if (session.Connection.State == System.Data.ConnectionState.Open)
                    {
                        await using var release = session.Connection.CreateCommand();
                        release.CommandText = "SELECT RELEASE_LOCK(@lockName)";
                        AddParameter(release, "@lockName", CreateMySqlLockName(session.Connection.Database));
                        await release.ExecuteScalarAsync(CancellationToken.None).ConfigureAwait(false);
                    }
                }
                catch when (migrationFailure is not null)
                {
                    // cleanup 실패로 원래 migration 예외와 stack을 덮지 않는다. 연결 dispose가
                    // named lock을 반환하며, 호출자는 원인을 그대로 받아 실패 처리한다.
                }
            }
        }
    }

    /// <summary>현재 스키마 버전(가장 큰 적용 번호). 하나도 없으면 0.</summary>
    public async Task<int> GetVersionAsync(CancellationToken ct)
    {
        await using var session = await _sessions.OpenAsync(ct).ConfigureAwait(false);

        await ExecuteAsync(session.Connection, _sessions.Provider.SchemaVersionDdl, tx: null, ct)
            .ConfigureAwait(false);

        var versions = await session.Db.Query("schema_version").Select("version")
                                   .GetAsync<int>(cancellationToken: ct).ConfigureAwait(false);

        int max = 0;
        foreach (int v in versions)
            if (v > max) max = v;
        return max;
    }

    // ── 적용 ──

    private async Task ApplyAsync(DbSession session, MigrationScript script, CancellationToken ct)
    {
        // MySQL 은 DDL 이 암묵적 커밋이라 트랜잭션이 의미가 없다. 감싸면 "롤백된 줄 알았는데
        // 안 된" 상태가 되어 더 나쁘다 — 아예 쓰지 않고 파일 머리 주석으로 알린다.
        bool useTransaction = _sessions.Provider.Name == "sqlite";

        DbTransaction? tx = null;
        if (useTransaction)
            tx = await session.Connection.BeginTransactionAsync(ct).ConfigureAwait(false);

        try
        {
            await ExecuteAsync(session.Connection, script.Sql, tx, ct).ConfigureAwait(false);

            await session.Db.Query("schema_version").InsertAsync(new
            {
                version = script.Version,
                name = script.Name,
                applied_at = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            }, tx, cancellationToken: ct).ConfigureAwait(false);
            await session.Db.Query("schema_migration_checksums").InsertAsync(new
            {
                version = script.Version,
                name = script.Name,
                checksum = script.Checksum,
            }, tx, cancellationToken: ct).ConfigureAwait(false);

            if (tx is not null) await tx.CommitAsync(ct).ConfigureAwait(false);
        }
        catch
        {
            if (tx is not null) await tx.RollbackAsync(ct).ConfigureAwait(false);
            throw;
        }
        finally
        {
            if (tx is not null) await tx.DisposeAsync().ConfigureAwait(false);
        }
    }

    /// <summary>
    /// 파일 내용을 그대로 한 번에 보낸다. Microsoft.Data.Sqlite 와 MySqlConnector 둘 다
    /// 세미콜론으로 이어진 여러 문장을 처리한다 — 우리가 SQL 을 파싱해 쪼갤 이유가 없다
    /// (문자열 리터럴 안의 세미콜론에서 반드시 틀린다).
    /// </summary>
    private static async Task ExecuteAsync(DbConnection connection, string sql, DbTransaction? tx,
                                           CancellationToken ct)
    {
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = sql;
        cmd.Transaction = tx;
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    private static string CreateMySqlLockName(string database)
    {
        byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes(database));
        return $"mmo-taskgraph-schema-{Convert.ToHexString(hash.AsSpan(0, 16))}";
    }

    private static void AddParameter(DbCommand command, string name, object value)
    {
        var parameter = command.CreateParameter();
        parameter.ParameterName = name;
        parameter.Value = value;
        command.Parameters.Add(parameter);
    }

    // ── 리소스 로딩 ──

    private readonly record struct MigrationScript(int Version, string Name, string Sql, string Checksum);

    private sealed class MigrationChecksumRow
    {
        public int Version { get; init; }
        public string Name { get; init; } = string.Empty;
        public string Checksum { get; init; } = string.Empty;
    }

    private static List<MigrationScript> LoadScripts(string providerName)
    {
        var asm = typeof(SchemaMigrator).Assembly;
        string prefix = typeof(SchemaMigrator).Namespace + ".Migrations.";
        string suffix = "." + providerName + ".sql";

        var list = new List<MigrationScript>();

        foreach (string resource in asm.GetManifestResourceNames())
        {
            if (!resource.StartsWith(prefix, StringComparison.Ordinal)) continue;
            if (!resource.EndsWith(suffix, StringComparison.Ordinal)) continue;

            // "001_initial" 부분만 남긴다.
            string stem = resource[prefix.Length..^suffix.Length];

            int underscore = stem.IndexOf('_', StringComparison.Ordinal);
            if (underscore <= 0 ||
                !int.TryParse(stem[..underscore], NumberStyles.Integer, CultureInfo.InvariantCulture, out int version))
            {
                throw new InvalidOperationException(
                    $"마이그레이션 리소스 이름이 규약(NNN_이름.provider.sql)에 안 맞는다: {resource}");
            }

            using var stream = asm.GetManifestResourceStream(resource)
                ?? throw new InvalidOperationException($"마이그레이션 리소스를 열 수 없다: {resource}");
            using var reader = new StreamReader(stream);

            string sql = reader.ReadToEnd();
            string checksum = Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(sql)));
            list.Add(new MigrationScript(version, stem[(underscore + 1)..], sql, checksum));
        }

        list.Sort(static (a, b) => a.Version.CompareTo(b.Version));

        // 번호 중복은 "둘 중 하나만 적용되고 나머지는 영원히 건너뛰는" 상태를 만든다. 즉시 막는다.
        for (int i = 1; i < list.Count; i++)
        {
            if (list[i].Version == list[i - 1].Version)
                throw new InvalidOperationException($"마이그레이션 번호가 중복됐다: {list[i].Version:D3}");
        }

        return list;
    }
}
