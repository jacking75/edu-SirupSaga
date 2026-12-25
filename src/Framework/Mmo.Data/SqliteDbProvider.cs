using System.Data.Common;
using Microsoft.Data.Sqlite;
using SqlKata.Compilers;

namespace Mmo.Data;

/// <summary>
/// SQLite. 개발과 단일 프로세스 운영의 기본값이다.
///
/// <b>PRAGMA 네 개가 없으면 이 서버에서는 못 쓴다</b>(§2.4). 기본값 그대로 두면
/// 저장 한 건이 로그인 전부를 세우거나(WAL 없음), 동시 쓰기에서 예외가 튀거나(busy_timeout 없음),
/// 외래 키가 장식이 된다(SQLite 는 foreign_keys 가 기본 꺼짐).
/// </summary>
public sealed class SqliteDbProvider : IDbProvider
{
    // SQLite 결과 코드. Microsoft.Data.Sqlite 는 이것을 SqliteException.SqliteErrorCode 로 준다.
    private const int SqliteBusy = 5;
    private const int SqliteLocked = 6;
    private const int SqliteConstraint = 19;

    // 확장 결과 코드(SqliteExtendedErrorCode). 유니크 위반만 골라내려면 이쪽을 봐야 한다.
    private const int SqliteConstraintUnique = 2067;
    private const int SqliteConstraintPrimaryKey = 1555;

    private readonly DbOptions _options;

    public SqliteDbProvider(DbOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        _options = options;
    }

    public string Name => "sqlite";

    public DbConnection CreateConnection() => new SqliteConnection(ResolveConnectionString());

    /// <summary>
    /// 상대 경로 DB 파일을 <b>실행 파일 위치</b> 기준으로 바꾼다.
    ///
    /// SQLite 는 상대 경로를 <b>프로세스 작업 디렉터리</b> 기준으로 푼다. 그래서 저장소 루트에서
    /// <c>dotnet run --project ...</c> 로 띄우면 DB 가 저장소 루트에 생기고, 출력 폴더에서 직접
    /// 실행하면 거기 생긴다 — 같은 서버가 실행 방법에 따라 <b>다른 DB</b> 를 본다.
    /// <c>Program.cs</c> 가 <c>ContentRootPath</c> 를 실행 파일 위치로 고정한 것과 같은 이유다.
    /// </summary>
    internal string ResolveConnectionString()
    {
        var builder = new SqliteConnectionStringBuilder(_options.ConnectionString);
        string source = builder.DataSource;

        if (string.IsNullOrEmpty(source)) return _options.ConnectionString;

        // 특수 이름(:memory:)과 이미 절대 경로인 것은 그대로 둔다.
        if (source.StartsWith(':') || Path.IsPathRooted(source)) return _options.ConnectionString;

        builder.DataSource = Path.Combine(AppContext.BaseDirectory, source);
        return builder.ToString();
    }

    public Compiler CreateCompiler() => new SqliteCompiler();

    public string SchemaVersionDdl => """
        CREATE TABLE IF NOT EXISTS schema_version (
            version    INTEGER NOT NULL PRIMARY KEY,
            name       TEXT    NOT NULL,
            applied_at INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS schema_migration_checksums (
            version  INTEGER NOT NULL PRIMARY KEY,
            name     TEXT    NOT NULL,
            checksum TEXT    NOT NULL
        );
        """;

    public async Task PrepareConnectionAsync(DbConnection connection, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(connection);

        // journal_mode 는 DB 파일의 성질이라 한 번만 기록되면 되지만, 나머지 셋은 연결마다다.
        // 넷을 한 번에 보내는 편이 왕복을 아끼고, 반복 설정은 무해하다.
        await using var cmd = connection.CreateCommand();
        cmd.CommandText = """
            PRAGMA journal_mode=WAL;
            PRAGMA synchronous=NORMAL;
            PRAGMA busy_timeout=5000;
            PRAGMA foreign_keys=ON;
            """;
        await cmd.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    public bool IsUniqueViolation(Exception ex)
        => ex is SqliteException s
           && s.SqliteErrorCode == SqliteConstraint
           && s.SqliteExtendedErrorCode is SqliteConstraintUnique or SqliteConstraintPrimaryKey;

    public bool IsTransient(Exception ex)
        => ex is SqliteException s && s.SqliteErrorCode is SqliteBusy or SqliteLocked;
}
