using System.Data.Common;
using MySqlConnector;
using SqlKata.Compilers;

namespace Mmo.Data;

/// <summary>
/// MySQL. 여러 프로세스가 같은 DB 를 볼 때 쓴다.
///
/// <b>연결 문자열에 <c>UseAffectedRows=false</c> 가 반드시 있어야 한다</b>(§2.4).
/// 기본값(true)이면 "값이 그대로인 UPDATE"가 0행을 돌려주는데, 우리 저장 경로는 그 0을
/// "대상 캐릭터가 없다"로 읽는다 — 조용히 저장이 실패한 것으로 집계된다.
/// <see cref="DbOptions.Validate"/> 가 경고로 잡는다.
/// </summary>
public sealed class MySqlDbProvider : IDbProvider
{
    private readonly DbOptions _options;

    public MySqlDbProvider(DbOptions options)
    {
        ArgumentNullException.ThrowIfNull(options);
        _options = options;
    }

    public string Name => "mysql";

    public DbConnection CreateConnection() => new MySqlConnection(_options.ConnectionString);

    public Compiler CreateCompiler() => new MySqlCompiler();

    public string SchemaVersionDdl => """
        CREATE TABLE IF NOT EXISTS schema_version (
            version    INT         NOT NULL PRIMARY KEY,
            name       VARCHAR(64) NOT NULL,
            applied_at BIGINT      NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        CREATE TABLE IF NOT EXISTS schema_migration_checksums (
            version  INT         NOT NULL PRIMARY KEY,
            name     VARCHAR(64) NOT NULL,
            checksum CHAR(64)    NOT NULL
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
        """;

    /// <summary>
    /// 경제/CAS 경로는 매 statement가 직전에 확정된 operation receipt를 볼 수 있어야 한다.
    /// MySQL 기본 REPEATABLE READ snapshot을 쓰면 동시 중복 요청이 첫 SELECT의 빈 snapshot에
    /// 갇혀, 상대 transaction이 commit한 receipt 대신 revision mismatch를 반환할 수 있다.
    /// 서버 전역 설정에 기대지 않고 풀이 돌려주는 모든 연결을 READ COMMITTED로 고정한다.
    /// 문자셋과 <c>UseAffectedRows</c>는 연결 문자열에서 별도로 검증한다.
    /// </summary>
    public async Task PrepareConnectionAsync(DbConnection connection, CancellationToken ct)
    {
        ArgumentNullException.ThrowIfNull(connection);
        await using var command = connection.CreateCommand();
        command.CommandText = "SET SESSION TRANSACTION ISOLATION LEVEL READ COMMITTED";
        await command.ExecuteNonQueryAsync(ct).ConfigureAwait(false);
    }

    public bool IsUniqueViolation(Exception ex)
        => ex is MySqlException m && m.ErrorCode == MySqlErrorCode.DuplicateKeyEntry;

    public bool IsTransient(Exception ex)
        => ex is MySqlException m
           && m.ErrorCode is MySqlErrorCode.LockDeadlock
                          or MySqlErrorCode.LockWaitTimeout
                          or MySqlErrorCode.UnableToConnectToHost;
}
