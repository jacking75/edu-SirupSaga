using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Runtime.CompilerServices;
using Mmo.Data;
using SqlKata;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository(IDbSessionFactory sessions, ItemRules? itemRules = null, AbilityRules? abilityRules = null)
{
    public static AppearanceOptionSet AppearanceOptions { get; } = new([0, 1, 2, 3], [20000, 20001, 20002, 21000, 21001, 21002, 20100, 20401, 20402, 21700, 21201],
        (from hair in new[] { 30000, 30020, 30030, 31000, 31040, 31050 } from color in new[] { 0, 7, 3, 2 } select hair + color).ToArray(), [0, 1]);

    public Task<int> MigrateAsync(CancellationToken ct = default) => new GameSchemaMigrator(sessions).MigrateAsync(ct);
    private static readonly ConditionalWeakTable<IDbSessionFactory,SemaphoreSlim> SqliteWriters=new();
    // 저장 작업 하나의 트랜잭션 경계. work 안의 읽기·쓰기는 모두 함께 확정되거나 함께 버려진다.
    // 일시적 DB 오류(잠금 경합 등)면 DbRetry가 work 전체를 새 연결에서 다시 실행하므로 work는 DB 밖의 상태를 바꾸지 않는다.
    // CommitAsync의 응답을 잃으면 호출자는 확정 여부를 알 수 없다. 그때는 같은 operation ID의 영수증을 조회한다.
    // now는 DB 시각이다. 만료를 다시 따질 때는 work 안에서 NowAsync를 새로 읽는다.
    private async Task<T> TransactionAsync<T>(Func<DbSession, DbTransaction, long, CancellationToken, Task<T>> work, CancellationToken ct)
    {
        // Microsoft.Data.Sqlite의 busy 대기는 동기식이다. 같은 factory의 writer들은
        // SQL 잠금을 기다리며 ThreadPool을 점유하지 않고 비동기 입장 대기를 한다.
        var writer=sessions.Provider.Name=="sqlite"?SqliteWriters.GetValue(sessions,_=>new(1,1)):null;
        if(writer is not null)await writer.WaitAsync(ct);
        try{return await DbRetry.RunAsync(sessions, async (session, token) =>
        {
            var isolation = sessions.Provider.Name == "mysql" ? System.Data.IsolationLevel.ReadCommitted : System.Data.IsolationLevel.Serializable;
            await using var transaction = await session.Connection.BeginTransactionAsync(isolation, token);
            var now = await NowAsync(session, transaction, token);
            var result = await work(session, transaction, now, token);
            await transaction.CommitAsync(token);
            return result;
        }, ct);}
        finally{writer?.Release();}
    }

    private Task<long> NowAsync(DbSession session, DbTransaction? transaction, CancellationToken ct)
        => ScalarAsync(session, sessions.Provider.Name == "mysql"
            ? "SELECT CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)"
            : "SELECT CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)", null, transaction, ct);

    private Task<List<Row>> SelectAsync(DbSession session, Query query, DbTransaction? transaction, CancellationToken ct)
        => QueryAsync(session, sessions.Provider, query, transaction, ct);
    private static string NewId() => Guid.NewGuid().ToString("N");
    private static string Id(string value) => Guid.TryParse(value, out var id) ? id.ToString("N") : throw new PersistenceException("invalid_id");
    private static string PublicId(string value) => Guid.Parse(value).ToString("D");
    private static string Secret() => Convert.ToHexStringLower(RandomNumberGenerator.GetBytes(32));
    private static string SecretHash(string value)
    {
        if (value.Length != 64 || value.Any(character => !char.IsAsciiHexDigit(character))) throw new PersistenceException("invalid_token");
        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(value)));
    }
    private static string NameKey(string value)
    {
        var normalized = value.Trim().Normalize(NormalizationForm.FormKC);
        if (normalized.Length is < 3 or > 24 || normalized.Any(character => !char.IsLetterOrDigit(character) && character != '_'))
            throw new PersistenceException("invalid_name");
        return normalized.ToUpperInvariant();
    }
    private static void Require(bool condition, string code)
    {
        if (!condition) throw new PersistenceException(code);
    }
    private static AccountView Account(Row row) => new(PublicId(row.Text("AccountId")), row.Text("Username"), row.Int("EulaAccepted") != 0, !row.Null("PinHash"));
    private static CharacterView Character(Row row) => new(PublicId(row.Text("CharacterId")), PublicId(row.Text("AccountId")), row.Int("WorldId"), row.Text("Name"),
        new Appearance(row.Int("Skin"), row.Int("Face"), row.Int("Hair"), row.Int("Gender")),
        new CharacterState(row.Int("MapId"), row.Int("X"), row.Int("Y"), row.Int("Hp"), row.Int("Mp"), row.Int("MaxHp"), row.Int("MaxMp"), row.Int("Level"), row.Int("Job"), row.Long("Exp"), row.Long("Mesos"), row.Null("FixedX") ? null : row.Int("FixedX"), row.Null("FixedY") ? null : row.Int("FixedY"),
            row.Int("Ap"), row.Int("Sp"), row.Int("Strength"), row.Int("Dexterity"), row.Int("Intelligence"), row.Int("Luck"), row.Long("StatsRevision")), row.Long("Revision"), !row.Null("AdmissionId"));
}
