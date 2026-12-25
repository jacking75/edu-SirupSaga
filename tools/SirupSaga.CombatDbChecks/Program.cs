using System.Data;
using Mmo.Data;
using MySqlConnector;
using SirupSaga.Content;
using SirupSaga.Persistence;

var options = new DbOptions(); MySqlConnection? admin = null; string owned = "";
try
{
    if (args.FirstOrDefault() == "mysql")
    {
        string? connection = Environment.GetEnvironmentVariable("Database__ConnectionString") ?? Environment.GetEnvironmentVariable("ConnectionStrings__GameDatabase");
        if (string.IsNullOrWhiteSpace(connection)) throw new PersistenceException("connection_environment_missing");
        var builder = new MySqlConnectionStringBuilder(connection) { Database = "", UseAffectedRows = false };
        admin = new MySqlConnection(builder.ConnectionString); await admin.OpenAsync();
        owned = "sirupsaga_combat_verify_" + Guid.NewGuid().ToString("N")[..16];
        await using var create = admin.CreateCommand(); create.CommandText = $"CREATE DATABASE `{owned}` CHARACTER SET utf8mb4 COLLATE utf8mb4_bin"; await create.ExecuteNonQueryAsync();
        builder.Database = owned; options.Provider = DbProviderKind.MySql; options.ConnectionString = builder.ConnectionString;
    }
    else
    {
        Directory.CreateDirectory("artifacts/combat-db-checks");
        options.ConnectionString = "Data Source=" + Path.GetFullPath("artifacts/combat-db-checks/" + Guid.NewGuid().ToString("N") + ".sqlite");
    }
    var sessions = PersistenceSetup.Create(options); var itemRules=ItemRules.Load("content/rules/items.json");var abilities=AbilityRules.Load("content/rules/abilities.json",itemRules);var repository = new GameRepository(sessions,itemRules,abilities);
    await repository.MigrateAsync();
    await Checks.RunAsync(repository, sessions, CombatRules.Load("content/rules/combat.json"));
    Console.WriteLine($"Combat DB {sessions.Provider.Name} PASS: 동시 처치/획득·보상 rollback·owner 기한·runtime vitals CAS·사망 경험치 차감·부활·구 snapshot 최종 저장 보호·재입장 복구·same-ID commit 조회" +
        (sessions.Provider.Name == "mysql" ? "·rowlock 대기 뒤 만료 lease 보상/저장 거절" : ""));
    return 0;
}
catch (Exception error)
{
    Console.Error.WriteLine("Combat DB FAIL: " + error.GetType().Name + (error is PersistenceException domain ? " (" + domain.Code + ")" : ""));
    Console.Error.WriteLine(error.StackTrace); return 1;
}
finally
{
    if (admin is not null)
    {
        if (owned.StartsWith("sirupsaga_combat_verify_", StringComparison.Ordinal) && owned.Length == "sirupsaga_combat_verify_".Length + 16 && admin.State == ConnectionState.Open)
        { await using var drop = admin.CreateCommand(); drop.CommandText = $"DROP DATABASE IF EXISTS `{owned}`"; await drop.ExecuteNonQueryAsync(); }
        await admin.DisposeAsync();
    }
}

internal static class Checks
{
    private static void Ensure(bool value, string code) { if (!value) throw new PersistenceException("check_" + code); }
    private static async Task Reject(Func<Task> work, string code)
    { try { await work(); } catch (PersistenceException error) when (error.Code == code) { return; } throw new PersistenceException("expected_" + code); }
    public static async Task RunAsync(GameRepository repository, IDbSessionFactory sessions, CombatRules rules)
    {
        async Task<(CharacterView Character, CombatOwner Owner)> Player(string prefix)
        {
            string suffix = Guid.NewGuid().ToString("N")[..12], password = Guid.NewGuid().ToString("N");
            var account = await repository.RegisterAsync(prefix + suffix, password, true); _ = await repository.LoginAsync(account.Username, password);
            var character = await repository.CreateCharacterAsync(account.AccountId, prefix + suffix, 1, new Appearance());
            var ticket = await repository.IssueTicketAsync(account.AccountId, 1, character.CharacterId, 1); var consumed = await repository.ConsumeTicketAsync(ticket.Ticket, 1);
            var lease = await repository.ActivateAdmissionAsync(consumed.AdmissionId, "combat-check");
            return (character, new(character.CharacterId, consumed.AdmissionId, lease.OwnerNodeId, lease.OwnerEpoch));
        }
        var first = await Player("ca"); var second = await Player("cb"); var location = new CombatLocation(1, 1, 100000000, Guid.Empty);
        var moneyId = Guid.NewGuid(); var itemId = Guid.NewGuid(); var otherMoneyId = Guid.NewGuid(); var expiryId = Guid.NewGuid(); var publicId = Guid.NewGuid();
        var kill = new KillRewardCommand(Guid.NewGuid(), Guid.NewGuid(), location, 100100,
            [new(first.Owner, rules.ExpToNext(1) + 3, 10, 20, 0), new(second.Owner, 3, 42, 31, 0)],
            [new(moneyId, first.Character.CharacterId, 0, true, 40, 0, 300), new(itemId, first.Character.CharacterId, 2000000, false, 2, 0, 300),
             new(otherMoneyId, second.Character.CharacterId, 0, true, 20, 0, 300), new(expiryId, first.Character.CharacterId, 0, true, 1, 0, 300),
             new(publicId, first.Character.CharacterId, 0, true, 7, 0, 300)]);
        var concurrent = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.CommitKillRewardAsync(kill, rules)));
        Ensure(concurrent.All(r => r.KillRewardId == kill.KillRewardId && r.Characters.Length == 2 && r.Drops.Length == 5 && r.Drops.All(d => d.OwnerUntil < d.ExpiresAt)), "kill_receipts");
        var grown = await repository.LoadCombatCharacterAsync(first.Character.CharacterId);
        Ensure(grown.Stats.Level == 2 && grown.Stats.Exp == 3 && grown.Stats.Ap == 5 && grown.Stats.Sp == 1 && grown.StatsRevision == 1 && grown.State.Mesos == 0, "growth_once");
        var unchanged = await repository.LoadCombatCharacterAsync(second.Character.CharacterId);
        Ensure(unchanged.Stats.Level == 1 && unchanged.Stats.Exp == 3 && unchanged.StatsRevision == 1 && unchanged.Stats.Hp == 42 && unchanged.Stats.Mp == 31, "second_participant_once_preserves_runtime_vitals");
        await Reject(() => repository.CommitKillRewardAsync(kill with { Participants = [new(first.Owner, 100, 10, 20, 0), new(second.Owner, 3, 42, 31, 0)] }, rules), "combat_payload_conflict");
        await Reject(() => repository.CommitKillRewardAsync(kill with { KillRewardId = Guid.NewGuid(), Drops = [] }, rules), "attack_reward_conflict");
        var stale = kill with { KillRewardId = Guid.NewGuid(), AttackId = Guid.NewGuid(), Drops = [], Participants = [new(first.Owner, 20, 10, 20, 0), new(second.Owner with { OwnerEpoch = second.Owner.OwnerEpoch + 1 }, 20, 42, 31, 0)] };
        await Reject(() => repository.CommitKillRewardAsync(stale, rules), "lease_lost");
        // Drop-ID collision happens after participant updates. The failed
        // transaction must roll all growth back, not leave a partial reward.
        await Reject(() => repository.CommitKillRewardAsync(kill with { KillRewardId = Guid.NewGuid(), AttackId = Guid.NewGuid(),
            Participants = [new(first.Owner, 20, grown.Stats.Hp, grown.Stats.Mp, 1), new(second.Owner, 3, 42, 31, 1)] }, rules), "attack_reward_conflict");
        await Reject(() => repository.CommitKillRewardAsync(kill with { KillRewardId = Guid.NewGuid(), AttackId = Guid.NewGuid(), Drops = [] }, rules), "stats_revision_conflict");
        Ensure((await repository.LoadCombatCharacterAsync(first.Character.CharacterId)).StatsRevision == 1 && (await repository.LoadCombatCharacterAsync(second.Character.CharacterId)).StatsRevision == 1, "failed_kill_rollback");
        var pickup = new DropPickupCommand(Guid.NewGuid(), moneyId, first.Owner, location, 0, 300, 35, 28, 1);
        await Reject(() => repository.PickupCombatDropAsync(pickup with { X = 100 }), "drop_too_far");
        await Reject(() => repository.PickupCombatDropAsync(pickup with { Owner = second.Owner }), "drop_owner_or_map");
        var pickups = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.PickupCombatDropAsync(pickup)));
        Ensure(pickups.All(r => r.Character.State.Mesos == 40 && r.Character.StatsRevision == 2 && r.Character.Stats.Hp == 35 && r.Character.Stats.Mp == 28), "pickup_once_preserves_runtime_vitals");
        await Reject(() => repository.PickupCombatDropAsync(pickup with { OperationId = Guid.NewGuid() }), "drop_unavailable");
        await Reject(() => repository.PickupCombatDropAsync(pickup with { X = 1 }), "combat_payload_conflict");
        await Reject(() => repository.PickupCombatDropAsync(pickup with { OperationId = Guid.NewGuid(), DropId = itemId }), "stats_revision_conflict");
        var item = await repository.PickupCombatDropAsync(pickup with { OperationId = Guid.NewGuid(), DropId = itemId, CurrentHp = 34, CurrentMp = 27, ExpectedStatsRevision = 2 });
        Ensure(item.ItemBalance == 2 && item.Character.StatsRevision == 3 && item.Character.State.Mesos == 40 && item.Character.Stats.Hp == 34 && item.Character.Stats.Mp == 27, "item_credit_preserves_runtime_vitals");
        _ = await repository.PickupCombatDropAsync(new(Guid.NewGuid(), otherMoneyId, second.Owner, location, 0, 300, 42, 31, 1));
        var publicPickup = new DropPickupCommand(Guid.NewGuid(), publicId, second.Owner, location, 0, 300, 39, 30, 2);
        await Reject(() => repository.PickupCombatDropAsync(publicPickup), "drop_owner_or_map");
        await using (var session = await sessions.OpenAsync(CancellationToken.None))
        {
            // Move the persisted owner deadline into the past, preserving the
            // overall expiry. This exercises the real database policy without
            // waiting 30 seconds or replacing the repository clock.
            await using var open = session.Connection.CreateCommand(); open.CommandText = "UPDATE CombatDrops SET OwnerUntil=0 WHERE DropId=@drop";
            var parameter = open.CreateParameter(); parameter.ParameterName = "@drop"; parameter.Value = publicId.ToString("N"); open.Parameters.Add(parameter); await open.ExecuteNonQueryAsync();
        }
        await Reject(() => repository.PickupCombatDropAsync(publicPickup with { Location = location with { MapId = 100000001 } }), "drop_owner_or_map");
        var publicPickups = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.PickupCombatDropAsync(publicPickup)));
        Ensure(publicPickups.All(r => r.Character.CharacterId == second.Character.CharacterId && r.Character.State.Mesos == 27 && r.Character.StatsRevision == 3), "non_owner_after_deadline_once");
        await Reject(() => repository.PickupCombatDropAsync(publicPickup with { OperationId = Guid.NewGuid(), Owner = first.Owner }), "drop_unavailable");
        await using (var session = await sessions.OpenAsync(CancellationToken.None))
        {
            await using var expire = session.Connection.CreateCommand(); expire.CommandText = "UPDATE CombatDrops SET ExpiresAt=0 WHERE DropId=@drop";
            var parameter = expire.CreateParameter(); parameter.ParameterName = "@drop"; parameter.Value = expiryId.ToString("N"); expire.Parameters.Add(parameter); await expire.ExecuteNonQueryAsync();
        }
        await Reject(() => repository.PickupCombatDropAsync(pickup with { OperationId = Guid.NewGuid(), DropId = expiryId }), "drop_unavailable");
        Ensure((await repository.LoadCombatDropsAsync(location)).Length == 0, "drop_reload_filter");
        var restartItems=ItemRules.Load("content/rules/items.json");var restarted = new GameRepository(sessions,restartItems,AbilityRules.Load("content/rules/abilities.json",restartItems)); var reloaded = await restarted.LoadCombatCharacterAsync(first.Character.CharacterId);
        Ensure(reloaded.State.Mesos == 40 && reloaded.Stats.Level == 2 && reloaded.Stats.Exp == 3 && reloaded.StatsRevision == 3, "reward_restart");
        {
            await repository.SaveCheckpointAsync(first.Character.CharacterId, first.Owner.OwnerEpoch, first.Character.State with { X = -200, FixedX = -51200, FixedY = 76800 }, Guid.NewGuid().ToString("D"));
            var afterSave = await restarted.LoadCombatCharacterAsync(first.Character.CharacterId);
            Ensure(afterSave.State.X == -200 && afterSave.Stats.Level == 2 && afterSave.Stats.Exp == 3 && afterSave.State.Mesos == 40 && afterSave.Stats.Ap == 5 && afterSave.StatsRevision == 3 &&
                afterSave.State.Ap == afterSave.Stats.Ap && afterSave.State.Sp == afterSave.Stats.Sp && afterSave.State.Strength == afterSave.Stats.Strength &&
                afterSave.State.Dexterity == afterSave.Stats.Dexterity && afterSave.State.Intelligence == afterSave.Stats.Intelligence && afterSave.State.Luck == afterSave.Stats.Luck && afterSave.State.StatsRevision == afterSave.StatsRevision &&
                afterSave.State.Hp == 34 && afterSave.State.Mp == 27, "stale_save_preserves_growth_assets");
            await Reject(() => repository.SaveCheckpointAsync(first.Character.CharacterId, first.Owner.OwnerEpoch, afterSave.State with { StatsRevision = 4 }, Guid.NewGuid().ToString("D")), "stats_revision_conflict");
        }
        var dead = await Player("cr");
        var revive = new ReviveCombatCommand(Guid.NewGuid(), dead.Owner, location, 0, 0, 17, 100000000, 0, 300);
        var revives = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.ReviveCombatAsync(revive)));
        Ensure(revives.All(r => r.Character.Stats.Hp == 50 && r.Character.Stats.Mp == 17 && r.Character.StatsRevision == 1 &&
            r.Character.State.MapId == 100000000 && r.Character.State.X == 0 && r.Character.State.Y == 300 && r.Character.State.FixedY == 76800), "revive_once_return_spawn");
        await Reject(() => repository.ReviveCombatAsync(revive with { X = 1 }), "combat_payload_conflict");
        await Reject(() => repository.ReviveCombatAsync(revive with { IntentId = Guid.NewGuid(), CurrentHp = 1 }), "character_alive");
        await Reject(() => repository.ReviveCombatAsync(revive with { IntentId = Guid.NewGuid() }), "stats_revision_conflict");
        await using (var session = await sessions.OpenAsync(CancellationToken.None))
        {
            await using var cap = session.Connection.CreateCommand(); cap.CommandText = "UPDATE Characters SET Hp=0,MaxHp=20,StatsRevision=StatsRevision+1 WHERE CharacterId=@id";
            var parameter = cap.CreateParameter(); parameter.ParameterName = "@id"; parameter.Value = Guid.Parse(dead.Character.CharacterId).ToString("N"); cap.Parameters.Add(parameter); await cap.ExecuteNonQueryAsync();
        }
        var capped = await repository.ReviveCombatAsync(revive with { IntentId = Guid.NewGuid(), ExpectedStatsRevision = 2, CurrentMp = 15 });
        Ensure(capped.Character.Stats.Hp == 20 && capped.Character.StatsRevision == 3 && (await repository.FindReviveCombatAsync(capped.IntentId))?.Character.Stats.Hp == 20, "revive_maxhp_cap_and_receipt");
        // Two distinct operations/characters can race on a publicly lootable
        // drop. Owner-row serialization alone cannot prevent double credit.
        var racerA = await Player("cx"); var racerB = await Player("cy"); var contestedDrop = Guid.NewGuid();
        _ = await repository.CommitKillRewardAsync(new(Guid.NewGuid(), Guid.NewGuid(), location, 100100,
            [new(racerA.Owner, 0, 40, 20, 0), new(racerB.Owner, 0, 40, 20, 0)],
            [new(contestedDrop, racerA.Character.CharacterId, 0, true, 11, 0, 300, OwnerLifetimeMs: 0)]), rules);
        async Task<DropPickupReceipt?> Compete(CombatOwner owner)
        {
            try { return await repository.PickupCombatDropAsync(new(Guid.NewGuid(), contestedDrop, owner, location, 0, 300, 37, 18, 1)); }
            catch (PersistenceException error) when (error.Code == "drop_unavailable") { return null; }
        }
        var race = await Task.WhenAll(Compete(racerA.Owner), Compete(racerB.Owner));
        var racerStates = await Task.WhenAll(repository.LoadCombatCharacterAsync(racerA.Character.CharacterId), repository.LoadCombatCharacterAsync(racerB.Character.CharacterId));
        Ensure(race.Count(r => r is not null) == 1 && racerStates.Sum(r => r.State.Mesos) == 11 && racerStates.Sum(r => r.StatsRevision) == 3 &&
            racerStates.Count(r => r.Stats.Hp == 37 && r.Stats.Mp == 18) == 1 && racerStates.Count(r => r.Stats.Hp == 40 && r.Stats.Mp == 20) == 1,
            "distinct_public_pickups_credit_one_owner_and_rollback_loser");
        var raceWinner = race.Single(r => r is not null)!;
        var winningPlayer = raceWinner.Character.CharacterId == racerA.Character.CharacterId ? racerA : racerB;
        await repository.SaveCheckpointAsync(winningPlayer.Character.CharacterId, winningPlayer.Owner.OwnerEpoch,
            raceWinner.Character.State with { Hp = 33, Mp = 16 }, Guid.NewGuid().ToString("D"));
        await repository.SaveAndReleaseAsync(winningPlayer.Character.CharacterId, winningPlayer.Owner.OwnerEpoch,
            winningPlayer.Character.State with { X = 13, FixedX = 3328, FixedY = 76800 }, Guid.NewGuid().ToString("D"));
        var logoutState = await restarted.LoadCombatCharacterAsync(winningPlayer.Character.CharacterId);
        Ensure(logoutState.State is { X: 13, FixedX: 3328, Mesos: 11, Hp: 33, Mp: 16, StatsRevision: 2 },
            "matching_vitals_checkpoint_and_stale_final_save_preserve_assets");
        var newTicket = await restarted.IssueTicketAsync(winningPlayer.Character.AccountId, 1, winningPlayer.Character.CharacterId, 2);
        var newAdmission = await restarted.ConsumeTicketAsync(newTicket.Ticket, 2);
        var newOwner = await restarted.ActivateAndLoadAsync(newAdmission.AdmissionId, "combat-check-restart");
        Ensure(newOwner.Character.State == logoutState.State && newOwner.Lease.OwnerEpoch == winningPlayer.Owner.OwnerEpoch + 1 &&
            newOwner.Character.State.Strength == 12 && newOwner.Character.State.Dexterity == 5,
            "activation_recovers_committed_vitals_assets_growth_and_position");
        var deaths = new List<DeathCombatCommand>();
        foreach (var sample in new (int Level, int Luck, long Exp, long Remaining)[] { (9, 4, 200L, 200L), (10, 1, 200L, 180L),
            (10, 80, 200L, 190L), (10, 4, 1L, 0L), (10, 4, 199L, 189L) })
        {
            var dying = await Player("cd");
            await using (var setup = await sessions.OpenAsync(CancellationToken.None))
            {
                await using var seed = setup.Connection.CreateCommand();
                seed.CommandText = "UPDATE Characters SET Level=@level,Luck=@luck,Exp=@exp WHERE CharacterId=@id";
                foreach (var pair in new (string, object)[] { ("@level", sample.Level), ("@luck", sample.Luck), ("@exp", sample.Exp), ("@id", Guid.Parse(dying.Character.CharacterId).ToString("N")) })
                { var p = seed.CreateParameter(); p.ParameterName = pair.Item1; p.Value = pair.Item2; seed.Parameters.Add(p); }
                await seed.ExecuteNonQueryAsync();
            }
            var death = new DeathCombatCommand(Guid.NewGuid(), dying.Owner, location, 0, 17, 0); deaths.Add(death);
            var receipts = await Task.WhenAll(Enumerable.Range(0, 4).Select(_ => repository.DeathCombatAsync(death, rules)));
            Ensure(receipts.All(r => r.DeathId == death.DeathId && r.Character.Stats.Exp == sample.Remaining && r.LostExperience == sample.Exp - sample.Remaining &&
                r.Character.State.Hp == 0 && r.Character.State.Mp == 17 && r.Character.State.StatsRevision == 1 && r.Character.StatsRevision == 1), "death_penalty_once_and_intdivision");
            await Reject(() => repository.DeathCombatAsync(death with { CurrentMp = 16 }, rules), "combat_payload_conflict");
            await Reject(() => repository.DeathCombatAsync(death with { DeathId = Guid.NewGuid(), CurrentHp = 1 }, rules), "character_alive");
            await Reject(() => repository.DeathCombatAsync(death with { DeathId = Guid.NewGuid() }, rules), "stats_revision_conflict");
            Ensure((await restarted.FindDeathCombatAsync(death.DeathId))?.Character.Stats.Exp == sample.Remaining, "death_durable_receipt_reload");
        }
        if (sessions.Provider.Name == "mysql")
        {
            var expiringPlayer = await Player("ce"); var expiringDrop = Guid.NewGuid();
            _ = await repository.CommitKillRewardAsync(new(Guid.NewGuid(), Guid.NewGuid(), location, 100100,
                [new(expiringPlayer.Owner, 0, 40, 20, 0)], [new(expiringDrop, expiringPlayer.Character.CharacterId, 0, true, 9, 0, 300)]), rules);
            await using (var dropLock = await sessions.OpenAsync(CancellationToken.None))
            {
                await using var dropTransaction = await dropLock.Connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
                await using var expireDrop = dropLock.Connection.CreateCommand(); expireDrop.Transaction = dropTransaction;
                expireDrop.CommandText = "UPDATE CombatDrops SET ExpiresAt=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE DropId=@id";
                var dropParameter = expireDrop.CreateParameter(); dropParameter.ParameterName = "@id"; dropParameter.Value = expiringDrop.ToString("N"); expireDrop.Parameters.Add(dropParameter);
                await expireDrop.ExecuteNonQueryAsync();
                var delayedPickup = repository.PickupCombatDropAsync(new(Guid.NewGuid(), expiringDrop, expiringPlayer.Owner, location, 0, 300, 37, 18, 1));
                await Task.Delay(800); await dropTransaction.CommitAsync();
                await Reject(() => delayedPickup, "drop_unavailable");
                var untouched = await repository.LoadCombatCharacterAsync(expiringPlayer.Character.CharacterId);
                Ensure(untouched.State.Mesos == 0 && untouched.StatsRevision == 1 && untouched.Stats.Hp == 40 && untouched.Stats.Mp == 20,
                    "drop_lock_wait_checks_fresh_expiry_and_rolls_back_credit");
            }
            var leaseDrop = Guid.NewGuid();
            _ = await repository.CommitKillRewardAsync(new(Guid.NewGuid(), Guid.NewGuid(), location, 100100,
                [new(expiringPlayer.Owner, 0, 40, 20, 1)], [new(leaseDrop, expiringPlayer.Character.CharacterId, 0, true, 9, 0, 300)]), rules);
            await using (var dropLock = await sessions.OpenAsync(CancellationToken.None))
            {
                await using var dropTransaction = await dropLock.Connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
                await using var lockDrop = dropLock.Connection.CreateCommand(); lockDrop.Transaction = dropTransaction;
                lockDrop.CommandText = "UPDATE CombatDrops SET Quantity=Quantity WHERE DropId=@id";
                var dropParameter = lockDrop.CreateParameter(); dropParameter.ParameterName = "@id"; dropParameter.Value = leaseDrop.ToString("N"); lockDrop.Parameters.Add(dropParameter);
                await lockDrop.ExecuteNonQueryAsync();
                await using (var leaseSession = await sessions.OpenAsync(CancellationToken.None))
                {
                    await using var expireOwner = leaseSession.Connection.CreateCommand();
                    expireOwner.CommandText = "UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE CharacterId=@id";
                    var ownerParameter = expireOwner.CreateParameter(); ownerParameter.ParameterName = "@id"; ownerParameter.Value = Guid.Parse(expiringPlayer.Character.CharacterId).ToString("N"); expireOwner.Parameters.Add(ownerParameter);
                    await expireOwner.ExecuteNonQueryAsync();
                }
                var expiredOwnerPickup = repository.PickupCombatDropAsync(new(Guid.NewGuid(), leaseDrop, expiringPlayer.Owner, location, 0, 300, 37, 18, 2));
                await Task.Delay(800); await dropTransaction.CommitAsync();
                await Reject(() => expiredOwnerPickup, "lease_lost");
                Ensure((await repository.LoadCombatCharacterAsync(expiringPlayer.Character.CharacterId)).State.Mesos == 0,
                    "drop_lock_wait_cannot_credit_expired_owner");
            }
            await using var ownerLock = await sessions.OpenAsync(CancellationToken.None);
            await using var transaction = await ownerLock.Connection.BeginTransactionAsync(IsolationLevel.ReadCommitted);
            await using var lockCommand = ownerLock.Connection.CreateCommand(); lockCommand.Transaction = transaction;
            lockCommand.CommandText = "UPDATE Characters SET Revision=Revision WHERE CharacterId=@id";
            var id = lockCommand.CreateParameter(); id.ParameterName = "@id"; id.Value = Guid.Parse(first.Character.CharacterId).ToString("N"); lockCommand.Parameters.Add(id); await lockCommand.ExecuteNonQueryAsync();
            await using (var leaseSession = await sessions.OpenAsync(CancellationToken.None))
            {
                await using var lease = leaseSession.Connection.CreateCommand(); lease.CommandText = "UPDATE CharacterLeases SET LeaseUntil=CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)+250 WHERE CharacterId=@id";
                var leaseId = lease.CreateParameter(); leaseId.ParameterName = "@id"; leaseId.Value = id.Value; lease.Parameters.Add(leaseId); await lease.ExecuteNonQueryAsync();
            }
            var waited = repository.CommitKillRewardAsync(kill with { KillRewardId = Guid.NewGuid(), AttackId = Guid.NewGuid(), Drops = [],
                Participants = [new(first.Owner, 3, reloaded.Stats.Hp, reloaded.Stats.Mp, 3)] }, rules);
            var savedState = (await repository.LoadCombatCharacterAsync(first.Character.CharacterId)).State;
            var expiredSave = repository.SaveCheckpointAsync(first.Character.CharacterId, first.Owner.OwnerEpoch,
                savedState with { X = -123, FixedX = -123 * 256 }, Guid.NewGuid().ToString("D"));
            await Task.Delay(800);
            await transaction.CommitAsync();
            await Reject(() => waited, "lease_lost");
            await Reject(() => expiredSave, "lease_lost");
            var expiredResult = await repository.LoadCombatCharacterAsync(first.Character.CharacterId);
            Ensure(expiredResult.StatsRevision == 3 && expiredResult.State.X == -200 && expiredResult.State.FixedX == -51200,
                "lock_wait_cannot_revive_expired_owner_or_save_position");
        }
        await using (var session = await sessions.OpenAsync(CancellationToken.None))
        {
            await using var expire = session.Connection.CreateCommand(); expire.CommandText = "UPDATE CharacterLeases SET LeaseUntil=0"; await expire.ExecuteNonQueryAsync();
        }
        await Reject(() => repository.CommitKillRewardAsync(kill with { KillRewardId = Guid.NewGuid(), AttackId = Guid.NewGuid(), Drops = [] }, rules), "lease_lost");
        Ensure((await restarted.CommitKillRewardAsync(kill, rules)).KillRewardId == kill.KillRewardId && (await restarted.PickupCombatDropAsync(pickup)).Character.State.Mesos == 40, "same_id_commit_recovery_after_lease");
        Ensure((await restarted.DeathCombatAsync(deaths[1], rules)).LostExperience == 20, "death_commit_recovery_after_lease");
        Ensure((await restarted.FindKillRewardAsync(kill.KillRewardId))?.AttackId == kill.AttackId &&
            (await restarted.FindDropPickupAsync(pickup.OperationId))?.Quantity == 40 && await restarted.FindKillRewardAsync(Guid.NewGuid()) is null, "unknown_commit_id_lookup");
    }
}
