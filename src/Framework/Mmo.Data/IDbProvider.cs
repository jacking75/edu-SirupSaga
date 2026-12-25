using System.Data.Common;
using SqlKata.Compilers;

namespace Mmo.Data;

/// <summary>
/// DB 종류를 여기 하나로 가둔다. SQLite → MySQL 교체는 이 구현체를 바꾸는 것이 전부다(§2.4).
///
/// <b>왜 <c>QueryFactory</c> 를 직접 DI 하지 않는가</b>: <c>QueryFactory</c> 는 <c>IDbConnection</c> 을
/// 하나 붙들고 있고, ADO.NET 연결은 스레드 안전하지 않다. 싱글턴으로 돌리면 동시 쿼리가 같은
/// 연결을 밟는다. 그래서 "연결을 만드는 방법"만 싱글턴으로 두고, 연결 자체는 작업마다 꺼내 쓴다(§2.5).
///
/// <b>이 인터페이스에 있는 것의 기준</b>: SQL 방언 차이가 나서 <b>애플리케이션이 알아야 하는</b> 것만
/// 올린다. SELECT/INSERT/UPDATE 문법 차이는 SqlKata 의 컴파일러가 흡수하므로 여기 없다.
/// </summary>
public interface IDbProvider
{
    /// <summary>프로바이더 이름. 마이그레이션 파일 접미사와 로그에 쓴다("sqlite" / "mysql").</summary>
    string Name { get; }

    /// <summary>새 연결. 아직 열려 있지 않다. 호출자가 Dispose 한다.</summary>
    DbConnection CreateConnection();

    /// <summary>이 DB 용 SQL 컴파일러. 상태가 없어 재사용해도 된다.</summary>
    Compiler CreateCompiler();

    /// <summary>
    /// 마이그레이션 버전 표를 만드는 DDL. 이 표는 <b>마이그레이션을 읽기 전에</b> 있어야 하므로
    /// 마이그레이션 파일로 만들 수 없다 — 닭과 달걀이라 여기에 둔다.
    /// </summary>
    string SchemaVersionDdl { get; }

    /// <summary>
    /// 갓 연 연결에 세션 단위 설정을 건다. SQLite 의 PRAGMA 가 여기 들어간다 —
    /// <c>busy_timeout</c> / <c>foreign_keys</c> 는 <b>연결마다</b> 걸어야 해서, 한 번만 하면 안 된다.
    /// </summary>
    Task PrepareConnectionAsync(DbConnection connection, CancellationToken ct);

    /// <summary>
    /// 유니크 제약 위반인가. "없으면 만든다"를 SELECT → INSERT 로 구현할 때, 두 로그인이 동시에
    /// 같은 계정을 만들려 하면 하나가 여기로 떨어진다. 그때는 실패가 아니라 <b>다시 읽으면 되는</b>
    /// 상황이라 구분이 필요하다.
    /// </summary>
    bool IsUniqueViolation(Exception ex);

    /// <summary>
    /// 다시 시도하면 될 오류인가(잠금 경합, 교착, 일시적 타임아웃).
    /// 여기서 true 를 너무 넓게 잡으면 진짜 버그를 재시도로 덮는다 — 오류 코드로만 판단한다.
    /// </summary>
    bool IsTransient(Exception ex);
}
