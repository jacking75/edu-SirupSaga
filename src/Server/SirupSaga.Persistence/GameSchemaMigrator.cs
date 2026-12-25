using System.Data.Common;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

/// <summary>명시적인 migrate 명령만 호출한다. 서비스 기동은 DDL을 실행하지 않는다.</summary>
public sealed class GameSchemaMigrator(IDbSessionFactory sessions)
{
    public async Task<int> MigrateAsync(CancellationToken ct = default)
    {
        await using var session = await sessions.OpenAsync(ct).ConfigureAwait(false);
        var mysql = sessions.Provider.Name == "mysql";
        var lockName = "sirupsaga-schema-" + Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(session.Connection.Database)))[..24];
        if (mysql && await ScalarAsync(session, "SELECT GET_LOCK(@name,30)", new { name = lockName }, null, ct) != 1)
            throw new PersistenceException("migration_busy");
        try
        {
            await ExecuteAsync(session, mysql
                ? "CREATE TABLE IF NOT EXISTS SirupSchemaVersions (Version INT PRIMARY KEY, Checksum CHAR(64) NOT NULL, AppliedAt BIGINT NOT NULL) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4"
                : "CREATE TABLE IF NOT EXISTS SirupSchemaVersions (Version INTEGER PRIMARY KEY, Checksum TEXT NOT NULL, AppliedAt INTEGER NOT NULL)", null, null, ct);
            var assembly = typeof(GameSchemaMigrator).Assembly;
            var scripts = assembly.GetManifestResourceNames().Where(name => name.EndsWith($".{sessions.Provider.Name}.sql", StringComparison.Ordinal)).Order().ToArray();
            var applied = 0;
            foreach (var name in scripts)
            {
                var stem = name[(name.IndexOf(".Migrations.", StringComparison.Ordinal) + 12)..];
                var version = int.Parse(stem[..stem.IndexOf('_')], System.Globalization.CultureInfo.InvariantCulture);
                await using var stream = assembly.GetManifestResourceStream(name)!;
                using var reader = new StreamReader(stream);
                var sql = await reader.ReadToEndAsync(ct);
                var checksum = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(sql)));
                DbTransaction? transaction = mysql ? null : await session.Connection.BeginTransactionAsync(ct);
                try
                {
                    var existing = await ReadAsync(session, "SELECT Checksum FROM SirupSchemaVersions WHERE Version=@version", new { version }, transaction, ct);
                    if (existing.Count > 0)
                    {
                        if (existing[0].Text("Checksum") != checksum) throw new PersistenceException("migration_checksum_mismatch");
                    }
                    else
                    {
                        await ExecuteAsync(session, sql, null, transaction, ct);
                        await ExecuteAsync(session, "INSERT INTO SirupSchemaVersions(Version,Checksum,AppliedAt) VALUES(@version,@checksum,@now)", new { version, checksum, now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() }, transaction, ct);
                        applied++;
                    }
                    if (transaction is not null) await transaction.CommitAsync(ct);
                }
                finally { if (transaction is not null) await transaction.DisposeAsync(); }
            }
            return applied;
        }
        finally
        {
            if (mysql && session.Connection.State == System.Data.ConnectionState.Open)
                await ScalarAsync(session, "SELECT RELEASE_LOCK(@name)", new { name = lockName }, null, CancellationToken.None);
        }
    }
}
