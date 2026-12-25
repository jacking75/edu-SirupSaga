namespace Mmo.Data;

/// <summary>어느 DB 를 쓸 것인가. 교체는 설정 한 줄이다(§2.4).</summary>
public enum DbProviderKind
{
    Sqlite = 0,
    MySql,
}

/// <summary>
/// <c>appsettings.json</c> 의 <c>Database</c> 절.
///
/// <b>왜 <c>Server</c> 절 안이 아닌가</b>: 이건 게임 설정이 아니라 인프라 설정이다.
/// 존 크기나 공격 쿨다운과 같은 파일에 있어도 되지만, 같은 <b>절</b>에 있으면 배포 환경마다
/// 갈리는 값(연결 문자열)과 게임마다 갈리는 값(밸런스)이 한 덩어리가 된다.
/// </summary>
public sealed class DbOptions
{
    public const string SectionName = "Database";

    public DbProviderKind Provider { get; set; } = DbProviderKind.Sqlite;

    /// <summary>
    /// ADO.NET 연결 문자열. MySQL 은 <c>UseAffectedRows=false</c> 가 <b>반드시</b> 필요하다 —
    /// 기본값(true)이면 "값이 안 바뀐 UPDATE"가 0행을 돌려주고, 우리 코드가 그것을
    /// "대상이 없다"로 오해한다(§2.4).
    /// </summary>
    public string ConnectionString { get; set; } = "Data Source=mmo.db";

    public int CommandTimeoutSec { get; set; } = 15;

    /// <summary>
    /// MySQL 배포 migration 단일 실행권을 기다리는 최대 시간. 일반 query timeout과 별도다.
    /// 큰 표의 DDL/backfill은 일반 요청보다 오래 걸릴 수 있으므로 더 긴 예산을 둔다.
    /// </summary>
    public int MigrationLockTimeoutSec { get; set; } = 120;

    /// <summary>기동 시 마이그레이션을 자동 적용한다. 개발 true / 운영 false(배포 파이프라인이 먼저 돌린다).</summary>
    public bool AutoMigrate { get; set; } = true;

    /// <summary>일시적 오류(잠금 경합 등)에 대한 재시도 횟수. 0이면 재시도하지 않는다.</summary>
    public int MaxRetries { get; set; } = 3;

    /// <summary>재시도 사이 대기(ms). 시도마다 2배로 늘린다.</summary>
    public int RetryDelayMs { get; set; } = 200;

    /// <summary>
    /// 기동 시 검증. <c>ServerOptions</c> 와 같은 규약이다 —
    /// <b>돌기는 도는데 조용히 틀린</b> 것만 던지고, 나머지는 경고로 돌려준다(§20.1).
    /// </summary>
    /// <returns>경고 목록. 비어 있으면 문제 없음.</returns>
    public IReadOnlyList<string> Validate()
    {
        var warnings = new List<string>();

        if (string.IsNullOrWhiteSpace(ConnectionString))
            throw new InvalidOperationException("Database:ConnectionString 이 비어 있다.");

        if (CommandTimeoutSec <= 0)
            throw new ArgumentOutOfRangeException(nameof(CommandTimeoutSec), CommandTimeoutSec, "1 이상이어야 한다.");

        if (MigrationLockTimeoutSec <= 0)
            throw new ArgumentOutOfRangeException(nameof(MigrationLockTimeoutSec), MigrationLockTimeoutSec,
                                                  "1 이상이어야 한다.");

        if (MaxRetries < 0)
            throw new ArgumentOutOfRangeException(nameof(MaxRetries), MaxRetries, "음수는 안 된다.");

        if (RetryDelayMs < 0)
            throw new ArgumentOutOfRangeException(nameof(RetryDelayMs), RetryDelayMs, "음수는 안 된다.");

        if (Provider == DbProviderKind.MySql &&
            !ConnectionString.Contains("UseAffectedRows=false", StringComparison.OrdinalIgnoreCase))
        {
            warnings.Add("MySQL 연결 문자열에 UseAffectedRows=false 가 없다. " +
                         "값이 그대로인 UPDATE 가 0행을 돌려줘서 '대상이 없다'로 오인된다(§2.4).");
        }

        if (Provider == DbProviderKind.Sqlite &&
            ConnectionString.Contains(":memory:", StringComparison.OrdinalIgnoreCase))
        {
            warnings.Add("SQLite 인메모리 DB 는 연결마다 내용이 다르다. " +
                         "이 서버는 작업마다 연결을 새로 여므로(§2.5) 저장한 것이 보이지 않는다.");
        }

        return warnings;
    }
}
