using System.Data.Common;
using System.Security.Cryptography;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Persistence;
using SirupSaga.Content;

if (args.Length > 0 && args[0] is "list-verification-dbs" or "drop-verification-db")
    return await OwnedDatabaseCleanup.RunAsync(args);

if (args.Length == 0 || args[0] is not ("migrate" or "verify-sqlite" or "verify-mysql" or "verify-mysql-runtime" or "verify-sqlite-runtime" or "verify-sqlite-combat-runtime" or "verify-mysql-combat-runtime" or "verify-sqlite-inventory-runtime" or "verify-mysql-inventory-runtime" or "verify-sqlite-npc-runtime" or "verify-mysql-npc-runtime" or "verify-sqlite-ability-runtime" or "verify-mysql-ability-runtime" or "verify-sqlite-social-runtime" or "verify-mysql-social-runtime" or "verify-sqlite-economy-runtime" or "verify-mysql-economy-runtime" or "verify-sqlite-transfer-runtime" or "verify-mysql-transfer-runtime" or "verify-sqlite-transfer-map-runtime" or "verify-mysql-transfer-map-runtime" or "verify-sqlite-transfer-recovery-runtime" or "verify-mysql-transfer-recovery-runtime" or "verify-sqlite-transfer-instance-runtime" or "verify-mysql-transfer-instance-runtime" or "verify-mysql-transfer-outage-runtime" or "verify-sqlite-event-runtime" or "verify-mysql-event-runtime" or "verify-sqlite-event-timeout-runtime" or "verify-mysql-event-timeout-runtime" or "verify-sqlite-event-crash-runtime" or "verify-mysql-event-crash-runtime" or "verify-sqlite-event-reactor-runtime" or "verify-mysql-event-reactor-runtime" or "verify-sqlite-ability-extended-runtime" or "verify-mysql-ability-extended-runtime" or "verify-sqlite-cashpet-runtime" or "verify-mysql-cashpet-runtime" or "verify-sqlite-event-full-runtime" or "verify-mysql-event-full-runtime" or "verify-sqlite-community-runtime" or "verify-mysql-community-runtime" or "verify-sqlite-sack-runtime" or "verify-mysql-sack-runtime" or "verify-sqlite-game-runtime" or "verify-mysql-game-runtime"))
{
    Console.WriteLine("사용법: dotnet run --project tools/SirupSaga.DbTool -- migrate|verify-sqlite|verify-mysql|verify-sqlite-runtime|verify-mysql-runtime [--connection-env 환경변수이름]");
    return 2;
}
var action = args[0];
var options = new DbOptions { AutoMigrate = false };
var isolatedDatabase = "";
var ownedSqliteFile = "";
MySqlConnection? admin = null;
try
{
    if (action.StartsWith("verify-sqlite", StringComparison.Ordinal))
    {
        var folder = Path.Combine(Path.GetTempPath(), "SirupSagaVerification");
        Directory.CreateDirectory(folder);
        ownedSqliteFile = Path.GetFullPath(Path.Combine(folder, Guid.NewGuid().ToString("N") + ".sqlite"));
        options.ConnectionString = "Data Source=" + ownedSqliteFile;
    }
    else
    {
        var argument = Array.IndexOf(args, "--connection-env");
        var variable = argument >= 0 && argument + 1 < args.Length ? args[argument + 1] : "Database__ConnectionString";
        var connectionString = Environment.GetEnvironmentVariable(variable);
        if (action.StartsWith("verify-mysql", StringComparison.Ordinal) && string.IsNullOrWhiteSpace(connectionString) && argument < 0)
            connectionString = Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if (string.IsNullOrWhiteSpace(connectionString)) throw new PersistenceException("connection_environment_missing");
        options.Provider = action.StartsWith("verify-mysql", StringComparison.Ordinal) || string.Equals(Environment.GetEnvironmentVariable("Database__Provider"), "MySql", StringComparison.OrdinalIgnoreCase) ? DbProviderKind.MySql : DbProviderKind.Sqlite;
        options.ConnectionString = connectionString;
        if (action.StartsWith("verify-mysql", StringComparison.Ordinal))
        {
            var builder = new MySqlConnectionStringBuilder(connectionString) { Database = "", UseAffectedRows = false };
            admin = new MySqlConnection(builder.ConnectionString);
            await admin.OpenAsync();
            isolatedDatabase = "sirupsaga_verify_" + Guid.NewGuid().ToString("N")[..16];
            await using var create = admin.CreateCommand();
            create.CommandText = $"CREATE DATABASE `{isolatedDatabase}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin";
            await create.ExecuteNonQueryAsync();
            builder.Database = isolatedDatabase;
            options.ConnectionString = builder.ConnectionString;
        }
    }
    var sessions = PersistenceSetup.Create(options);
    var content = ContentCatalog.Load(Path.GetFullPath(Environment.GetEnvironmentVariable("SIRUP_VERIFICATION_CONTENT_ROOT") ?? "content"));
    var repository = new GameRepository(sessions, content.Items, content.Abilities);
    if (action == "migrate")
    {
        var applied = await repository.MigrateAsync();
        Console.WriteLine($"명시적 migration PASS, 신규 적용 {applied}개다.");
    }
    else if (action.EndsWith("-runtime", StringComparison.Ordinal))
    {
        await repository.MigrateAsync();
        if(action.Contains("-sack-",StringComparison.Ordinal))Environment.SetEnvironmentVariable("SIRUP_VERIFICATION_INVENTORY_PHASE","sacks");
        if(action.Contains("-game-",StringComparison.Ordinal))Environment.SetEnvironmentVariable("SIRUP_VERIFICATION_GAME","journey"); // CL28 정식 클라이언트 여정
        await RuntimeVerification.RunAsync(options, repository, action.Contains("-combat-", StringComparison.Ordinal), action.Contains("-inventory-", StringComparison.Ordinal)||action.Contains("-sack-", StringComparison.Ordinal), action.Contains("-npc-",StringComparison.Ordinal), action.Contains("-ability-",StringComparison.Ordinal), action.Contains("-social-",StringComparison.Ordinal), action.Contains("-economy-",StringComparison.Ordinal), action.Contains("-transfer-",StringComparison.Ordinal), action.Contains("-transfer-outage-",StringComparison.Ordinal) ? RuntimeVerification.TransferBrowserMode.DatabaseOutage : action.Contains("-transfer-instance-",StringComparison.Ordinal) ? RuntimeVerification.TransferBrowserMode.Instances : action.Contains("-transfer-recovery-",StringComparison.Ordinal) ? RuntimeVerification.TransferBrowserMode.Recovery : action.Contains("-transfer-map-",StringComparison.Ordinal) ? RuntimeVerification.TransferBrowserMode.Maps : RuntimeVerification.TransferBrowserMode.Channels, action.Contains("-event-",StringComparison.Ordinal), action.Contains("-event-full-",StringComparison.Ordinal) ? RuntimeVerification.EventBrowserMode.KerningFull : action.Contains("-event-reactor-",StringComparison.Ordinal) ? RuntimeVerification.EventBrowserMode.Reactor : action.Contains("-event-crash-",StringComparison.Ordinal) ? RuntimeVerification.EventBrowserMode.Crash : action.Contains("-event-timeout-",StringComparison.Ordinal) ? RuntimeVerification.EventBrowserMode.Timeout : RuntimeVerification.EventBrowserMode.Standard, action.Contains("-cashpet-",StringComparison.Ordinal), action.Contains("-ability-extended-",StringComparison.Ordinal),action.Contains("-community-",StringComparison.Ordinal));
    }
    else await Verification.RunAsync(repository, sessions);
    return 0;
}
catch (Exception error)
{
    // DB 예외의 Message/ConnectionString은 비밀값을 포함할 수 있어 출력하지 않는다.
    Console.Error.WriteLine($"DB 작업 FAIL: {error.GetType().Name}" + (error is PersistenceException domain ? $" ({domain.Code})" : ""));
    if (args.Contains("--trace")) Console.Error.WriteLine(error.StackTrace);
    return 1;
}
finally
{
    if (ownedSqliteFile.Length > 0)
    {
        var intended = Path.GetFullPath(Path.Combine(Path.GetTempPath(), "SirupSagaVerification"));
        if (!string.Equals(Path.GetDirectoryName(ownedSqliteFile), intended, StringComparison.OrdinalIgnoreCase) ||
            !Guid.TryParseExact(Path.GetFileNameWithoutExtension(ownedSqliteFile), "N", out _))
            throw new PersistenceException("verification_cleanup_path_mismatch");
        using var poolKey = new Microsoft.Data.Sqlite.SqliteConnection(options.ConnectionString);
        Microsoft.Data.Sqlite.SqliteConnection.ClearPool(poolKey);
        foreach (var suffix in new[] { "", "-wal", "-shm" }) File.Delete(ownedSqliteFile + suffix);
    }
    if (admin is not null)
    {
        if (isolatedDatabase.StartsWith("sirupsaga_verify_", StringComparison.Ordinal) && isolatedDatabase.Length == 33 && admin.State == System.Data.ConnectionState.Open)
        {
            await using var drop = admin.CreateCommand();
            drop.CommandText = $"DROP DATABASE IF EXISTS `{isolatedDatabase}`";
            await drop.ExecuteNonQueryAsync();
        }
        await admin.DisposeAsync();
    }
}

internal static class Verification
{
    private static void Check(bool condition, string code)
    {
        if (!condition) throw new PersistenceException("verify_" + code);
    }
    private static async Task Reject(Func<Task> action, string expected)
    {
        try { await action(); }
        catch (PersistenceException error) when (error.Code == expected) { return; }
        throw new PersistenceException("verify_expected_" + expected);
    }
    private static async Task<int> Sql(IDbSessionFactory sessions, string sql)
    {
        await using var session = await sessions.OpenAsync(CancellationToken.None);
        await using var command = session.Connection.CreateCommand();
        command.CommandText = sql;
        return await command.ExecuteNonQueryAsync();
    }

    internal static async Task RunAsync(GameRepository repository, IDbSessionFactory sessions)
    {
        int migrationCount = typeof(GameSchemaMigrator).Assembly.GetManifestResourceNames().Count(n => n.EndsWith($".{sessions.Provider.Name}.sql", StringComparison.Ordinal));
        Check(await repository.MigrateAsync() == migrationCount, "migration_first");
        Check(await repository.MigrateAsync() == 0, "migration_repeat");
        await Sql(sessions, "UPDATE Channels SET Capacity=1 WHERE ChannelId=1");
        var suffix = Guid.NewGuid().ToString("N")[..10];
        var password = Convert.ToHexString(RandomNumberGenerator.GetBytes(12));
        await Reject(() => repository.RegisterAsync("eula" + suffix, password, false), "eula_required");
        var accounts = new List<AccountView>();
        var logins = new List<LoginResult>();
        var characters = new List<CharacterView>();
        for (var index = 0; index < 3; index++)
        {
            var username = "qa" + suffix + index;
            var account = await repository.RegisterAsync(username, password, true, index == 0 ? "1234" : null);
            accounts.Add(account);
            logins.Add(await repository.LoginAsync(username, password, index == 0 ? "1234" : null));
            characters.Add(await repository.CreateCharacterAsync(account.AccountId, "char" + suffix + index, 1, new Appearance()));
        }
        // Reconstruct the unchanged v1 shape with real accounts/characters and
        // apply every later migration. Real characters catch upgrade data loss.
        await MigrationUpgradeFixture.RestoreVersionOneAsync(sessions);
        Check(await repository.MigrateAsync() == migrationCount - 1, "migration_v1_to_latest");
        Check((await repository.GetCharacterAsync(characters[0].CharacterId))!.State.FixedX is null, "migration_v1_nullable_position");
        await Reject(() => repository.RegisterAsync(accounts[0].Username.ToUpperInvariant(), password, true), "account_exists");
        await Reject(() => repository.LoginAsync(accounts[0].Username, password, "9999"), "invalid_credentials");
        Check(await repository.GetSessionAsync("") is null, "empty_session");
        Check((await repository.GetSessionAsync(logins[0].SessionToken))?.AccountId == accounts[0].AccountId, "session_lookup");
        await Reject(() => repository.CreateCharacterAsync(accounts[0].AccountId, "bad" + suffix, 1, new Appearance(Hair: 999999)), "appearance_not_allowed");
        await Reject(() => repository.CreateCharacterAsync(accounts[1].AccountId, characters[0].Name.ToUpperInvariant(), 1, new Appearance()), "character_name_exists");
        await Reject(() => repository.IssueTicketAsync(accounts[0].AccountId, 1, characters[0].CharacterId, null), "channel_required");
        await Reject(() => repository.IssueTicketAsync(accounts[0].AccountId, 1, characters[0].CharacterId, 3), "channel_closed");
        await Reject(() => repository.IssueTicketAsync(accounts[1].AccountId, 1, characters[0].CharacterId, 1), "character_not_found");
        var races = await Task.WhenAll(Enumerable.Range(0, 2).Select(async index =>
        {
            try { return (Ticket: await repository.IssueTicketAsync(accounts[index].AccountId, 1, characters[index].CharacterId, 1), Error: ""); }
            catch (PersistenceException error) { return (Ticket: (TicketResult?)null, Error: error.Code); }
        }));
        Check(races.Count(result => result.Ticket is not null) == 1 && races.Count(result => result.Error == "channel_full") == 1, "capacity_race");
        var ticket = races.Single(result => result.Ticket is not null).Ticket!;
        var winner = characters.FindIndex(character => character.CharacterId == ticket.CharacterId);
        var channels = await repository.GetChannelsAsync(1);
        Check(channels.Single(channel => channel.ChannelId == 1).Pending == 1 && channels.Single(channel => channel.ChannelId == 3).Population == 0, "reservation_counters");
        await Reject(() => repository.ConsumeTicketAsync(ticket.Ticket, 2), "ticket_invalid_or_consumed");
        var consumed = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
        Check(consumed.ChannelId == 1 && consumed.CharacterId == ticket.CharacterId, "ticket_binding");
        await Reject(() => repository.ConsumeTicketAsync(ticket.Ticket, 1), "ticket_invalid_or_consumed");
        var activation = await repository.ActivateAndLoadAsync(ticket.AdmissionId, "node-one");
        var lease = activation.Lease;
        Check(lease.OwnerEpoch == 1 && activation.Character.CharacterId == ticket.CharacterId, "atomic_activate_load");
        await Reject(() => repository.ActivateAndLoadAsync(ticket.AdmissionId, "node-two"), "character_active");
        await Reject(() => repository.DeleteCharacterAsync(accounts[winner].AccountId, ticket.CharacterId), "character_active");
        await Reject(() => repository.RenewLeaseAsync(ticket.CharacterId, "node-two", lease.OwnerEpoch), "lease_lost");
        await repository.RenewLeaseAsync(ticket.CharacterId, "node-one", lease.OwnerEpoch);
        var saved = activation.Character.State with { X = -123, Y = 110, FixedX = -123 * 256 - 127, FixedY = 110 * 256 + 33, Exp = 12, Mesos = 23 };
        var saveId = Guid.NewGuid().ToString();
        await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.SaveCheckpointAsync(ticket.CharacterId, lease.OwnerEpoch, saved, saveId)));
        var revision = (await repository.GetCharacterAsync(ticket.CharacterId))!.Revision;
        await repository.SaveCheckpointAsync(ticket.CharacterId, lease.OwnerEpoch, saved, saveId);
        Check((await repository.GetCharacterAsync(ticket.CharacterId))!.Revision == revision, "save_duplicate");
        await Reject(() => repository.SaveCheckpointAsync(ticket.CharacterId, lease.OwnerEpoch, saved with { Mesos = 24 }, saveId), "save_payload_conflict");
        await Reject(() => repository.SaveCheckpointAsync(ticket.CharacterId, lease.OwnerEpoch - 1, saved, Guid.NewGuid().ToString()), "lease_lost");
        await repository.LogoutAsync(logins[winner].SessionToken);
        Check(await repository.GetSessionAsync(logins[winner].SessionToken) is null, "logout_session");
        await Reject(() => repository.RenewLeaseAsync(ticket.CharacterId, "node-one", lease.OwnerEpoch), "lease_lost");
        var releaseId = Guid.NewGuid().ToString();
        await repository.SaveAndReleaseAsync(ticket.CharacterId, lease.OwnerEpoch, saved, releaseId);
        await repository.SaveAndReleaseAsync(ticket.CharacterId, lease.OwnerEpoch, saved, releaseId);
        Check((await repository.GetChannelsAsync(1)).Single(channel => channel.ChannelId == 1).Population == 0, "release_once");
        var restartContent = ContentCatalog.Load(Path.GetFullPath("content"));
        var restarted = new GameRepository(PersistenceSetup.Create(sessions.Options), restartContent.Items, restartContent.Abilities);
        Check((await restarted.GetCharacterAsync(ticket.CharacterId))!.State == saved, "restart_state");
        var relogin = await restarted.LoginAsync(accounts[winner].Username, password, winner == 0 ? "1234" : null);
        var second = await restarted.IssueTicketAsync(accounts[winner].AccountId, 1, ticket.CharacterId, 2);
        await restarted.ConsumeTicketAsync(second.Ticket, 2);
        var secondLease = await restarted.ActivateAdmissionAsync(second.AdmissionId, "node-two");
        Check(secondLease.OwnerEpoch == lease.OwnerEpoch + 1 && secondLease.ChannelId == 2, "epoch_and_channel_reentry");
        await Reject(() => restarted.SaveCheckpointAsync(ticket.CharacterId, lease.OwnerEpoch, saved, Guid.NewGuid().ToString()), "lease_lost");
        await restarted.SaveAndReleaseAsync(ticket.CharacterId, secondLease.OwnerEpoch, saved, Guid.NewGuid().ToString());
        var pending = await restarted.IssueTicketAsync(accounts[winner].AccountId, 1, ticket.CharacterId, 1);
        await Sql(sessions, "UPDATE ChannelAdmissions SET ExpiresAt=0 WHERE State='pending'");
        await restarted.CleanupExpiredAsync();
        await Reject(() => restarted.ConsumeTicketAsync(pending.Ticket, 1), "ticket_invalid_or_consumed");
        Check((await restarted.GetChannelsAsync(1)).All(channel => channel.Population == 0), "expired_reservation_release");
        await restarted.DeleteCharacterAsync(accounts[winner].AccountId, ticket.CharacterId);
        Check(await restarted.GetCharacterAsync(ticket.CharacterId) is null, "inactive_delete");
        var repeated = await restarted.LoginAsync(accounts[winner].Username, password, winner == 0 ? "1234" : null);
        Check(await restarted.GetSessionAsync(relogin.SessionToken) is null && await restarted.GetSessionAsync(repeated.SessionToken) is not null, "single_account_session");
        await Sql(sessions, "UPDATE SirupSchemaVersions SET Checksum='tampered' WHERE Version=1");
        await Reject(() => restarted.MigrateAsync(), "migration_checksum_mismatch");
        Console.WriteLine($"DB 검증 PASS ({sessions.Provider.Name}): migration/체크섬/EULA·PIN/인증/appearance/권한/정원경합/ticket binding·단일소비/epoch/저장receipt/로그아웃fencing/재시작/예약만료/삭제다.");
    }
}
