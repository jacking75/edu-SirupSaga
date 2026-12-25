using System.Data.Common;
using SqlKata.Compilers;
using SqlKata.Execution;

namespace Mmo.Data;

/// <summary>
/// 작업 하나가 쓰는 DB 연결 + <see cref="QueryFactory"/>. <b><c>await using</c> 으로 감싸 쓰고 버린다.</b>
///
/// ADO.NET 연결 풀이 실제 소켓을 재사용하므로 "매번 새로 연다"의 비용은 사실상 없다.
/// 반대로 연결을 오래 붙들면 두 가지가 깨진다: 스레드 안전(§2.4)과 트랜잭션 경계.
/// </summary>
public sealed class DbSession : IAsyncDisposable
{
    private bool _disposed;

    internal DbSession(DbConnection connection, Compiler compiler, int timeoutSec)
    {
        Connection = connection;
        Db = new QueryFactory(connection, compiler, timeoutSec);
    }

    /// <summary>SqlKata 진입점. <c>Db.Query("table")...</c></summary>
    public QueryFactory Db { get; }

    /// <summary>열린 연결. 트랜잭션이 필요할 때만 직접 쓴다.</summary>
    public DbConnection Connection { get; }

    public async ValueTask DisposeAsync()
    {
        if (_disposed) return;
        _disposed = true;

        // QueryFactory 는 연결을 소유하지 않는다고 보고, 연결만 정리한다.
        await Connection.DisposeAsync().ConfigureAwait(false);
    }
}

/// <summary>세션 하나를 꺼내는 곳. DI 싱글턴이다 — 상태가 없다.</summary>
public interface IDbSessionFactory
{
    /// <summary>연결을 열고 프로바이더별 초기 설정을 건 세션을 돌려준다.</summary>
    Task<DbSession> OpenAsync(CancellationToken ct);

    /// <summary>지금 쓰는 프로바이더. 재시도/유니크 판정에 필요해 밖으로 낸다.</summary>
    IDbProvider Provider { get; }

    /// <summary>재시도 정책 등 설정.</summary>
    DbOptions Options { get; }
}

public sealed class DbSessionFactory : IDbSessionFactory
{
    private readonly Compiler _compiler;

    public DbSessionFactory(IDbProvider provider, DbOptions options)
    {
        ArgumentNullException.ThrowIfNull(provider);
        ArgumentNullException.ThrowIfNull(options);

        Provider = provider;
        Options = options;

        // 컴파일러는 상태가 없어 재사용해도 된다. 세션마다 새로 만들면 그만큼 낭비다.
        _compiler = provider.CreateCompiler();
    }

    public IDbProvider Provider { get; }
    public DbOptions Options { get; }

    public async Task<DbSession> OpenAsync(CancellationToken ct)
    {
        var conn = Provider.CreateConnection();
        try
        {
            await conn.OpenAsync(ct).ConfigureAwait(false);
            await Provider.PrepareConnectionAsync(conn, ct).ConfigureAwait(false);
        }
        catch
        {
            // 여는 데 실패했으면 연결을 흘리지 않는다. 이걸 빠뜨리면 실패가 반복될수록
            // 풀이 마르고, 최종 증상은 "DB 가 느리다"로 나타나 원인을 못 찾는다.
            await conn.DisposeAsync().ConfigureAwait(false);
            throw;
        }

        return new DbSession(conn, _compiler, Options.CommandTimeoutSec);
    }
}
