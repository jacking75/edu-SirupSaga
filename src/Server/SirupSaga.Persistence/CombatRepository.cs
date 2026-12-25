using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // A receipt is read before fencing so an ambiguous committed operation can
    // be resolved with its original ID after the owner lease has moved on.
    public async Task<KillRewardReceipt> CommitKillRewardAsync(KillRewardCommand command, CombatRules rules, CancellationToken ct = default, NpcRules? questRules = null)
    {
        Require(command.KillRewardId != Guid.Empty && command.AttackId != Guid.Empty && command.MobId > 0 &&
            command.Participants.Length is >= 1 and <= 32 && command.Drops.Length <= 128, "invalid_kill_reward");
        _ = rules.Mob(command.MobId);
        ValidateLocation(command.Location);
        var participants = command.Participants.Select(p => p with { Owner = Normalize(p.Owner) }).OrderBy(p => p.Owner.CharacterId, StringComparer.Ordinal).ToArray();
        Require(participants.Select(p => p.Owner.CharacterId).Distinct().Count() == participants.Length && participants.All(p => p.Experience is >= 0 and <= 1_000_000_000_000 &&
            p.CurrentHp is >= 0 and <= 32767 && p.CurrentMp is >= 0 and <= 32767 && p.ExpectedStatsRevision >= 0), "invalid_kill_participants");
        var drops = command.Drops.Select(d => d with { OwnerCharacterId = Id(d.OwnerCharacterId) }).OrderBy(d => d.DropId).ToArray();
        Require(drops.Select(d => d.DropId).Distinct().Count() == drops.Length && drops.All(d => d.DropId != Guid.Empty &&
            participants.Any(p => p.Owner.CharacterId == d.OwnerCharacterId) && d.Quantity is > 0 and <= 1_000_000_000 &&
            d.LifetimeMs is >= 1000 and <= 600_000 && d.OwnerLifetimeMs >= 0 && d.OwnerLifetimeMs <= d.LifetimeMs && d.X is >= -32768 and <= 32768 && d.Y is >= -32768 and <= 32768 &&
            (d.IsMesos ? d.ItemId == 0 : d.ItemId > 0)), "invalid_kill_drops");
        command = command with { Participants = participants, Drops = drops };
        string operationId = command.KillRewardId.ToString("N"), attackId = command.AttackId.ToString("N");
        Require(command.AdminSpawnId==Guid.Empty || command.SackSpawnId==Guid.Empty,"durable_spawn_kind_conflict");
        // 기존026/027 보상의 JSON hash는 optional 새 필드가 없던 순서를 유지한다.
        object semantic=command.SackSpawnId==Guid.Empty?new{command.KillRewardId,command.AttackId,command.Location,
            command.MobId,command.Participants,command.Drops,command.Party,command.Rates,command.AdminSpawnId}:command;
        string hash = CombatHash(new { command=semantic, rules.Version });
        async Task<KillRewardReceipt> ReadCommitted()
        {
            await using var session = await sessions.OpenAsync(ct);
            return await Receipt<KillRewardReceipt>(session, null, operationId, "kill", hash, ct) ?? throw new PersistenceException("attack_reward_conflict");
        }
        try
        {
            await using(var lookup=await sessions.OpenAsync(ct))
            {
                var known=await Receipt<KillRewardReceipt>(lookup,null,operationId,"kill",hash,ct);
                if(known is not null) return known;
            }
            return await TransactionAsync(async (session, tx, now, token) =>
            {
                var receipt = await Receipt<KillRewardReceipt>(session, tx, operationId, "kill", hash, token);
                if (receipt is not null) return receipt;
                await LockP14World(session,tx,command.Location.WorldId,token);
                var rewardRates=command.Rates??(await ReadWorldSettings(session,tx,command.Location.WorldId,token)).Rates;
                var rateRows=await ReadAsync(session,"SELECT ExpRate,DropRate,MesosRate FROM WorldRateVersions WHERE WorldId=@world AND Version=@version",new{world=command.Location.WorldId,version=rewardRates.Version},tx,token);
                Require(rateRows.Count==1 && rateRows[0].Int("ExpRate")==rewardRates.ExpPermille && rateRows[0].Int("DropRate")==rewardRates.DropPermille && rateRows[0].Int("MesosRate")==rewardRates.MesosPermille,"world_reward_settings_invalid");
                if (command.Party is { } partyFence)
                {
                    Require(partyFence.PartyId!=Guid.Empty && partyFence.CharacterIds.Length is >=1 and <=6 &&
                        partyFence.CharacterIds.Distinct().Count()==partyFence.CharacterIds.Length &&
                        partyFence.CharacterIds.All(id=>participants.Any(p=>Guid.Parse(p.Owner.CharacterId)==id)),"party_reward_invalid");
                    await LockSocialWorld(session,tx,command.Location.WorldId,token);
                    var social=await ReadSocialState(session,tx,command.Location.WorldId,token);
                    var party=social.Parties.SingleOrDefault(p=>p.PartyId==partyFence.PartyId);
                    Require(social.Revision==partyFence.MembershipRevision && party is not null &&
                        partyFence.CharacterIds.All(id=>party.Members.Contains(id)),"party_reward_membership_conflict");
                }
                foreach (var participant in participants) await LockCombatOwner(session, tx, now, participant.Owner, command.Location, token);
                now = await NowAsync(session, tx, token);
                foreach (var participant in participants) await ValidateCombatOwner(session, tx, now, participant.Owner, command.Location, token);
                receipt = await Receipt<KillRewardReceipt>(session, tx, operationId, "kill", hash, token);
                if (receipt is not null) return receipt;
                await CommitAdminSpawnKill(session,tx,command,token);
                await CommitSackSpawnKill(session,tx,command,token);
                await ExecuteAsync(session, "INSERT INTO CombatKills(KillRewardId,AttackId,PayloadHash,MobId,WorldId,ChannelId,MapId,InstanceId,CreatedAt) VALUES(@operationId,@attackId,@hash,@mobId,@world,@channel,@map,@instance,@now)",
                    new { operationId, attackId, hash, mobId = command.MobId, world = command.Location.WorldId, channel = command.Location.ChannelId, map = command.Location.MapId, instance = command.Location.InstanceId.ToString("N"), now }, tx, token);
                var characters = new List<CombatCharacter>();
                var questUpdates = new List<QuestRewardUpdate>();
                var dropAbilities=new Dictionary<string,AbilitySnapshot>(StringComparer.Ordinal);
                foreach (var participant in participants)
                {
                    var (asset,vitals)=await PrepareCombatAssets(session,tx,participant.Owner.CharacterId,participant.ExpectedStatsRevision,
                        new(participant.CurrentHp,participant.CurrentMp),token);
                    dropAbilities[participant.Owner.CharacterId]=asset.Abilities??AbilitySnapshot.Empty;
                    int varianceIndex = 0;
                    var growth = AddExperience(asset,vitals,rules, rewardRates.Experience(participant.Experience), () =>
                    {
                        byte[] random = SHA256.HashData(Encoding.UTF8.GetBytes(operationId + ":" + participant.Owner.CharacterId + ":" + varianceIndex++));
                        return 1 + random[0] % 3;
                    });
                    await ExecuteAsync(session, "UPDATE Characters SET Hp=@hp,Mp=@mp,MaxHp=@maxHp,MaxMp=@maxMp,Level=@level,Exp=@exp,Ap=@ap,Sp=@sp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId",
                        new { characterId = participant.Owner.CharacterId, hp = growth.Vitals.Hp, mp = growth.Vitals.Mp, maxHp = growth.BaseStats.MaxHp, maxMp = growth.BaseStats.MaxMp, level = growth.BaseStats.Level, exp = growth.BaseStats.Exp, ap = growth.BaseStats.Ap, sp = growth.BaseStats.Sp }, tx, token);
                    characters.Add(CombatCharacterOf(participant.Owner.CharacterId,await LoadAssets(session,tx,participant.Owner.CharacterId,false,token)));
                    if(questRules is not null)
                    {
                        var quests=await ApplyQuestKillCredits(session,tx,operationId,participant.Owner.CharacterId,command.MobId,questRules,token);
                        if(quests is not null)questUpdates.Add(new(PublicId(participant.Owner.CharacterId),quests));
                    }
                }
                var created = new List<CombatDrop>();
                now=await NowAsync(session,tx,token);
                foreach (var drop in drops)
                {
                    long quantity=drop.IsMesos?AbilityRules.MesosWithMesoUp(rewardRates.Mesos(drop.Quantity),dropAbilities[drop.OwnerCharacterId],now):drop.Quantity;
                    if(quantity==0)continue;
                    Require(quantity is >0 and <=1_000_000_000,"world_reward_quantity_invalid");
                    long expiresAt = now + drop.LifetimeMs, ownerUntil = now + drop.OwnerLifetimeMs;
                    await ExecuteAsync(session, "INSERT INTO CombatDrops(DropId,KillRewardId,OwnerCharacterId,WorldId,ChannelId,MapId,InstanceId,ItemId,IsMesos,Quantity,X,Y,OwnerUntil,ExpiresAt) VALUES(@dropId,@operationId,@owner,@world,@channel,@map,@instance,@item,@mesos,@quantity,@x,@y,@ownerUntil,@expiresAt)",
                        new { dropId = drop.DropId.ToString("N"), operationId, owner = drop.OwnerCharacterId, world = command.Location.WorldId, channel = command.Location.ChannelId, map = command.Location.MapId,
                            instance = command.Location.InstanceId.ToString("N"), item = drop.ItemId, mesos = drop.IsMesos ? 1 : 0, quantity, x = drop.X, y = drop.Y, ownerUntil, expiresAt }, tx, token);
                    created.Add(new(drop.DropId, command.KillRewardId, PublicId(drop.OwnerCharacterId), command.Location, drop.ItemId, drop.IsMesos, quantity, drop.X, drop.Y, ownerUntil, expiresAt, null));
                }
                var result = new KillRewardReceipt(command.KillRewardId, command.AttackId, characters.ToArray(), created.ToArray(),questUpdates.ToArray());
                await StoreReceipt(session, tx, operationId, "kill", hash, result, now, token);
                now=await NowAsync(session,tx,token);
                foreach(var participant in participants) await ValidateCombatOwner(session,tx,now,participant.Owner,command.Location,token);
                return result;
            }, ct);
        }
        catch (Exception error) when (sessions.Provider.IsUniqueViolation(error)) { return await ReadCommitted(); }
    }

    public async Task<DropPickupReceipt> PickupCombatDropAsync(DropPickupCommand command, CancellationToken ct = default)
    {
        Require(command.OperationId != Guid.Empty && command.DropId != Guid.Empty && command.X is >= -32768 and <= 32768 && command.Y is >= -32768 and <= 32768 &&
            command.CurrentHp is > 0 and <= 32767 && command.CurrentMp is >= 0 and <= 32767 && command.ExpectedStatsRevision >= 0, "invalid_drop_pickup");
        ValidateLocation(command.Location); command = command with { Owner = Normalize(command.Owner) };
        string operationId = command.OperationId.ToString("N"), dropId = command.DropId.ToString("N"), hash = CombatHash(command);
        try
        {
            await using(var lookup=await sessions.OpenAsync(ct))
            {
                var known=await Receipt<DropPickupReceipt>(lookup,null,operationId,"pickup",hash,ct);
                if(known is not null) return known;
            }
            return await TransactionAsync(async (session, tx, now, token) =>
            {
                var receipt = await Receipt<DropPickupReceipt>(session, tx, operationId, "pickup", hash, token);
                if (receipt is not null) return receipt;
                await LockCombatOwner(session, tx, now, command.Owner, command.Location, token);
                // Other characters contend on this row independently of our
                // owner locks. Its lock wait can outlive the drop or the lease.
                string? foundDropTable=null;
                foreach(string table in WorldDropTables)if(await ExecuteAsync(session,$"UPDATE {table} SET Quantity=Quantity WHERE DropId=@dropId",new{dropId},tx,token)==1){foundDropTable=table;break;}
                Require(foundDropTable is not null,"drop_missing");string dropTable=foundDropTable!;
                now = await NowAsync(session, tx, token);
                await ValidateCombatOwner(session, tx, now, command.Owner, command.Location, token);
                receipt = await Receipt<DropPickupReceipt>(session, tx, operationId, "pickup", hash, token);
                if (receipt is not null) return receipt;
                var drops = await SelectAsync(session, new Query(dropTable).Where("DropId", dropId), tx, token);
                Require(drops.Count == 1, "drop_missing"); var drop = drops[0];
                Require((drop.Text("OwnerCharacterId") == command.Owner.CharacterId || now >= drop.Long("OwnerUntil")) && drop.Int("WorldId") == command.Location.WorldId &&
                    drop.Int("ChannelId") == command.Location.ChannelId && drop.Int("MapId") == command.Location.MapId && drop.Text("InstanceId") == command.Location.InstanceId.ToString("N"), "drop_owner_or_map");
                Require(Math.Abs((long)drop.Int("X") - command.X) <= 48 && Math.Abs((long)drop.Int("Y") - command.Y) <= 72, "drop_too_far");
                Require(await ExecuteAsync(session, $"UPDATE {dropTable} SET PickedBy=@characterId,PickupOperationId=@operationId WHERE DropId=@dropId AND PickedBy IS NULL AND ExpiresAt>@now AND (OwnerCharacterId=@characterId OR OwnerUntil<=@now)",
                    new { characterId = command.Owner.CharacterId, operationId, dropId, now }, tx, token) == 1, "drop_unavailable");
                long quantity = drop.Long("Quantity"), balance = 0; int item = drop.Int("ItemId"); bool mesos = drop.Int("IsMesos") != 0;
                long petPickupExpiresAt=long.MaxValue;
                var (asset,vitals)=await PrepareCombatAssets(session,tx,command.Owner.CharacterId,command.ExpectedStatsRevision,
                    new(command.CurrentHp,command.CurrentMp),token);
                if(command.Pet is{} proof)
                {
                    var pets=await ReadAsync(session,"SELECT PetJson FROM CharacterPets WHERE CharacterId=@id",new{id=command.Owner.CharacterId},tx,token);
                    var pet=pets.Count==1&&!pets[0].Null("PetJson")?JsonSerializer.Deserialize<PetState>(pets[0].Text("PetJson")):null;
                    Require(pet is{Equipped:true,AutoPickup:true}&&pet.InstanceId==proof.InstanceId&&pet.Generation==proof.Generation&&pet.ExpiresAt>now,"pet_pickup_stale");
                    petPickupExpiresAt=pet!.ExpiresAt;
                    Require(asset.Inventory.Items.Any(i=>i.ItemId==(mesos?1812000:1812001)&&i.Slot<0&&(i.ExpiresAt==0||i.ExpiresAt>now)),"pet_pickup_equipment_required");
                }
                if (mesos)
                {
                    Require(asset.BaseState.Mesos <= long.MaxValue - quantity, "mesos_overflow");
                    Require(asset.Inventory.Revision<long.MaxValue,"inventory_revision_overflow");
                    await ExecuteAsync(session,"UPDATE InventoryState SET Revision=Revision+1 WHERE CharacterId=@characterId",new{characterId=command.Owner.CharacterId},tx,token);
                    await ExecuteAsync(session, "UPDATE Characters SET Hp=@hp,Mp=@mp,Mesos=Mesos+@quantity,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId", new { hp = vitals.Hp, mp = vitals.Mp, quantity, characterId = command.Owner.CharacterId }, tx, token);
                }
                else
                {
                    var random=new StableInventoryRandom(command.DropId,"pickup:"+Items.Version);
                    InventoryPlan grant;
                    if(dropTable is "InventoryWorldDrops" or "AdminWorldDrops")
                    {
                        var dropped=JsonSerializer.Deserialize<InventoryItem>(drop.Text("ItemJson"))??throw new PersistenceException("drop_item_invalid");
                        grant=Items.PlanGrant(asset.Inventory,dropped,random.NewId,now);
                    }
                    else grant=Items.PlanGrant(asset.Inventory,item,quantity,random.NewId,random.Next,now);
                    await WriteInventory(session,tx,command.Owner.CharacterId,grant.Snapshot,token);
                    balance=grant.Snapshot.Items.Where(i=>i.ItemId==item).Sum(i=>(long)i.Quantity);
                    await ExecuteAsync(session, "UPDATE Characters SET Hp=@hp,Mp=@mp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId", new { hp = vitals.Hp, mp = vitals.Mp, characterId = command.Owner.CharacterId }, tx, token);
                }
                var updated = CombatCharacterOf(command.Owner.CharacterId,await LoadAssets(session,tx,command.Owner.CharacterId,false,token));
                var result = new DropPickupReceipt(command.OperationId, command.DropId, updated, item, mesos, quantity, balance);
                await StoreReceipt(session, tx, operationId, "pickup", hash, result, now, token);
                var completedAt=await NowAsync(session,tx,token);
                Require(drop.Long("ExpiresAt")>completedAt,"drop_unavailable");
                Require(petPickupExpiresAt>completedAt,"pet_pickup_stale");
                await ValidateCombatOwner(session,tx,completedAt,command.Owner,command.Location,token);
                return result;
            }, ct);
        }
        catch (Exception error) when (sessions.Provider.IsUniqueViolation(error))
        {
            await using var session = await sessions.OpenAsync(ct);
            return await Receipt<DropPickupReceipt>(session, null, operationId, "pickup", hash, ct) ?? throw new PersistenceException("drop_operation_conflict");
        }
    }

    public async Task<CombatCharacter> LoadCombatCharacterAsync(string characterId, CancellationToken ct = default)
    {
        characterId=Id(characterId);
        return CombatCharacterOf(characterId,await LoadAssetCharacterAsync(characterId,ct));
    }
    public Task<KillRewardReceipt?> FindKillRewardAsync(Guid killRewardId, CancellationToken ct = default)
        => FindCombatReceipt<KillRewardReceipt>(killRewardId, "kill", ct);
    public Task<DropPickupReceipt?> FindDropPickupAsync(Guid operationId, CancellationToken ct = default)
        => FindCombatReceipt<DropPickupReceipt>(operationId, "pickup", ct);
    private async Task<T?> FindCombatReceipt<T>(Guid id, string kind, CancellationToken ct) where T : class
    {
        Require(id != Guid.Empty, "invalid_combat_operation");
        await using var session = await sessions.OpenAsync(ct);
        var rows = await ReadAsync(session, "SELECT Kind,ResultJson FROM CombatOperations WHERE OperationId=@operationId", new { operationId = id.ToString("N") }, null, ct);
        if (rows.Count == 0) return null;
        Require(rows[0].Text("Kind") == kind, "combat_operation_kind");
        return JsonSerializer.Deserialize<T>(rows[0].Text("ResultJson")) ?? throw new PersistenceException("combat_receipt_invalid");
    }
    public async Task<CombatDrop[]> LoadCombatDropsAsync(CombatLocation location, CancellationToken ct = default)
    {
        ValidateLocation(location); await using var session = await sessions.OpenAsync(ct);
        long now = await NowAsync(session, null, ct);
        var rows = await SelectAsync(session, new Query("CombatDrops").Where("WorldId", location.WorldId).Where("ChannelId", location.ChannelId)
            .Where("MapId", location.MapId).Where("InstanceId", location.InstanceId.ToString("N")).WhereNull("PickedBy").Where("ExpiresAt", ">", now), null, ct);
        var inventoryDrops=await SelectAsync(session,new Query("InventoryWorldDrops").Where("WorldId",location.WorldId).Where("ChannelId",location.ChannelId)
            .Where("MapId",location.MapId).Where("InstanceId",location.InstanceId.ToString("N")).WhereNull("PickedBy").Where("ExpiresAt",">",now),null,ct);
        var abilityDrops=await SelectAsync(session,new Query("AbilityWorldDrops").Where("WorldId",location.WorldId).Where("ChannelId",location.ChannelId)
            .Where("MapId",location.MapId).Where("InstanceId",location.InstanceId.ToString("N")).WhereNull("PickedBy").Where("ExpiresAt",">",now),null,ct);
        var reactorDrops=await SelectAsync(session,new Query("ReactorWorldDrops").Where("WorldId",location.WorldId).Where("ChannelId",location.ChannelId)
            .Where("MapId",location.MapId).Where("InstanceId",location.InstanceId.ToString("N")).WhereNull("PickedBy").Where("ExpiresAt",">",now),null,ct);
        var adminDrops=await SelectAsync(session,new Query("AdminWorldDrops").Where("WorldId",location.WorldId).Where("ChannelId",location.ChannelId)
            .Where("MapId",location.MapId).Where("InstanceId",location.InstanceId.ToString("N")).WhereNull("PickedBy").Where("ExpiresAt",">",now),null,ct);
        return rows.Select(row => new CombatDrop(Guid.Parse(row.Text("DropId")), Guid.Parse(row.Text("KillRewardId")), PublicId(row.Text("OwnerCharacterId")), location,
            row.Int("ItemId"), row.Int("IsMesos") != 0, row.Long("Quantity"), row.Int("X"), row.Int("Y"), row.Long("OwnerUntil"), row.Long("ExpiresAt"), null))
            .Concat(inventoryDrops.Select(row=>new CombatDrop(Guid.Parse(row.Text("DropId")),Guid.Empty,PublicId(row.Text("OwnerCharacterId")),location,
                row.Int("ItemId"),row.Int("IsMesos")!=0,row.Long("Quantity"),row.Int("X"),row.Int("Y"),row.Long("OwnerUntil"),row.Long("ExpiresAt"),null,
                row.Null("ItemJson")?null:JsonSerializer.Deserialize<InventoryItem>(row.Text("ItemJson")))))
            .Concat(abilityDrops.Select(row=>new CombatDrop(Guid.Parse(row.Text("DropId")),Guid.Empty,PublicId(row.Text("OwnerCharacterId")),location,
                0,true,row.Long("Quantity"),row.Int("X"),row.Int("Y"),row.Long("OwnerUntil"),row.Long("ExpiresAt"),null)))
            .Concat(reactorDrops.Select(row=>ReactorDrop(row,location)))
            .Concat(adminDrops.Select(row=>new CombatDrop(Guid.Parse(row.Text("DropId")),Guid.Empty,PublicId(row.Text("OwnerCharacterId")),location,row.Int("ItemId"),row.Int("IsMesos")!=0,row.Long("Quantity"),row.Int("X"),row.Int("Y"),row.Long("OwnerUntil"),row.Long("ExpiresAt"),null,row.Null("ItemJson")?null:JsonSerializer.Deserialize<InventoryItem>(row.Text("ItemJson"))))).ToArray();
    }
    private static CombatOwner Normalize(CombatOwner owner)
    {
        Require(owner.OwnerEpoch > 0 && owner.NodeId.Length is >= 1 and <= 80, "invalid_combat_owner");
        return owner with { CharacterId = Id(owner.CharacterId), AdmissionId = Id(owner.AdmissionId) };
    }
    private static void ValidateLocation(CombatLocation location) => Require(location.WorldId > 0 && location.ChannelId > 0 && location.MapId > 0, "invalid_combat_location");
    private static string CombatHash<T>(T payload) => Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(payload)));
    private static CombatStats CombatStatsOf(Row row) => new(row.Int("Level"), row.Int("Job"), row.Long("Exp"), row.Int("Hp"), row.Int("Mp"), row.Int("MaxHp"), row.Int("MaxMp"),
        row.Int("Ap"), row.Int("Sp"), row.Int("Strength"), row.Int("Dexterity"), row.Int("Intelligence"), row.Int("Luck"));
    private static CombatCharacter CombatCharacterOf(Row row) => new(PublicId(row.Text("CharacterId")), Character(row).State, CombatStatsOf(row), row.Long("StatsRevision"));
    private static async Task<T?> Receipt<T>(DbSession session, DbTransaction? tx, string operationId, string kind, string hash, CancellationToken ct) where T : class
    {
        var rows = await ReadAsync(session, "SELECT Kind,PayloadHash,ResultJson FROM CombatOperations WHERE OperationId=@operationId", new { operationId }, tx, ct);
        if (rows.Count == 0) return null;
        Require(rows[0].Text("Kind") == kind && rows[0].Text("PayloadHash") == hash, "combat_payload_conflict");
        return JsonSerializer.Deserialize<T>(rows[0].Text("ResultJson")) ?? throw new PersistenceException("combat_receipt_invalid");
    }
    private static Task<int> StoreReceipt<T>(DbSession session, DbTransaction tx, string operationId, string kind, string hash, T result, long now, CancellationToken ct)
        => ExecuteAsync(session, "INSERT INTO CombatOperations(OperationId,Kind,PayloadHash,ResultJson,CreatedAt) VALUES(@operationId,@kind,@hash,@result,@now)",
            new { operationId, kind, hash, result = JsonSerializer.Serialize(result), now }, tx, ct);
    private async Task LockCombatOwner(DbSession session, DbTransaction tx, long now, CombatOwner owner, CombatLocation location, CancellationToken ct)
    {
        Require(await ExecuteAsync(session, "UPDATE Characters SET Revision=Revision WHERE CharacterId=@characterId", new { characterId = owner.CharacterId }, tx, ct) == 1, "character_not_found");
        Require(await ExecuteAsync(session, "UPDATE CharacterLeases SET Revision=Revision WHERE CharacterId=@characterId", new { characterId = owner.CharacterId }, tx, ct) == 1, "lease_lost");
        // A lock wait may outlive a lease. Check database time after acquiring
        // both owner rows instead of retaining the transaction's earlier time.
        now = await NowAsync(session, tx, ct);
        await ValidateCombatOwner(session, tx, now, owner, location, ct);
    }
    private static async Task ValidateCombatOwner(DbSession session, DbTransaction tx, long now, CombatOwner owner, CombatLocation location, CancellationToken ct, bool allowTransfer = false)
    {
        await ValidateDistributedCharacter(session, tx, now, owner.CharacterId, owner.NodeId, location, ct);
        if (!allowTransfer) Require(await ScalarAsync(session, "SELECT COUNT(*) FROM CharacterTransfers WHERE CharacterId=@characterId AND State IN('Prepared','TargetReady') AND "+UnsupersededTransfer, new { characterId = owner.CharacterId }, tx, ct) == 0, "character_transferring");
        Require(await ExecuteAsync(session, "UPDATE Characters SET Revision=Revision WHERE CharacterId=@characterId AND AdmissionId=@admissionId AND EXISTS(SELECT 1 FROM CharacterLeases l WHERE l.CharacterId=@characterId AND l.OwnerNodeId=@nodeId AND l.OwnerEpoch=@epoch AND l.LeaseUntil>@now) AND EXISTS(SELECT 1 FROM ChannelAdmissions a JOIN Accounts account ON account.AccountId=a.AccountId JOIN AuthSessions auth ON auth.AccountId=a.AccountId WHERE a.AdmissionId=@admissionId AND a.CharacterId=@characterId AND a.WorldId=@world AND a.ChannelId=@channel AND a.State='active' AND a.AuthRevision=account.AuthRevision AND auth.AuthRevision=account.AuthRevision AND auth.ExpiresAt>@now)",
            new { characterId = owner.CharacterId, admissionId = owner.AdmissionId, nodeId = owner.NodeId, epoch = owner.OwnerEpoch, world = location.WorldId, channel = location.ChannelId, now }, tx, ct) == 1, "lease_lost");
    }
}
