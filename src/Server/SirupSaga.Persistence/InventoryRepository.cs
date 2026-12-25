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
    private ItemRules Items => itemRules ?? throw new PersistenceException("item_rules_required");
    private static CharacterBaseStats BaseStats(CharacterState s) => new(s.Level,s.Job,s.Exp,s.MaxHp,s.MaxMp,s.Ap,s.Sp,s.Strength,s.Dexterity,s.Intelligence,s.Luck);
    private static CharacterVitals Vitals(CharacterState s) => new(s.Hp,s.Mp);
    private static CombatCharacter CombatCharacterOf(string characterId, AssetCharacterSnapshot asset) => new(PublicId(characterId),asset.BaseState,asset.EffectiveStats,asset.BaseState.StatsRevision,asset.Inventory,asset.Abilities);

    public async Task<AssetCharacterSnapshot> LoadAssetCharacterAsync(string characterId,CancellationToken ct=default)
    {
        characterId=Id(characterId);
        // A read-only repeatable snapshot does not wait for a transaction that
        // owns the character write lock. Diagnostic reads must remain possible.
        await using(var s=await sessions.OpenAsync(ct))
        {
            await using var tx=await s.Connection.BeginTransactionAsync(sessions.Provider.Name=="mysql"?System.Data.IsolationLevel.RepeatableRead:System.Data.IsolationLevel.Serializable,ct);
            var states=await SelectAsync(s,new Query("InventoryState").Where("CharacterId",characterId),tx,ct);
            if(states.Count==1 && states[0].Int("Imported")==1 && (await StaleEffects(s,tx,characterId,ct)).Count==0)
            {
                var row=states[0];
                var character=(await SelectAsync(s,new Query("Characters").Where("CharacterId",characterId),tx,ct)).SingleOrDefault();
                Require(character is not null,"character_not_found");
                var inventoryRows=await SelectAsync(s,new Query("InventoryItems").Where("CharacterId",characterId).OrderBy("Category").OrderBy("Slot"),tx,ct);
                var snapshot=new InventorySnapshot(row.Long("Revision"),new(row.Int("Equipment"),row.Int("UseCapacity"),row.Int("Setup"),row.Int("Etc"),row.Int("Cash")),inventoryRows.Select(Item).ToArray());
                var result=Asset(Character(character!).State,snapshot,await ReadAbilityState(s,tx,characterId,ct)); await tx.CommitAsync(ct); return result;
            }
        }
        return await TransactionAsync(async (s,tx,_,token)=>
        {
            Require(await ExecuteAsync(s,"UPDATE Characters SET Revision=Revision WHERE CharacterId=@characterId",new{characterId},tx,token)==1,"character_not_found");
            return await LoadAssets(s,tx,characterId,false,token);
        },ct);
    }

    // The caller owns the character row before entering. Import, expiry and the
    // resulting effective stats are one coherent SQL snapshot, never silent filters.
    private async Task<AssetCharacterSnapshot> LoadAssets(DbSession s,DbTransaction tx,string characterId,bool expire,CancellationToken ct)
    {
        var states=await SelectAsync(s,new Query("InventoryState").Where("CharacterId",characterId),tx,ct);
        if(states.Count==0)
        {
            await ExecuteAsync(s,"INSERT INTO InventoryState(CharacterId) VALUES(@characterId)",new{characterId},tx,ct);
            states=await SelectAsync(s,new Query("InventoryState").Where("CharacterId",characterId),tx,ct);
        }
        await ExecuteAsync(s,"UPDATE InventoryState SET Revision=Revision WHERE CharacterId=@characterId",new{characterId},tx,ct);
        var row=states.Single();
        var capacity=new InventoryCapacity(row.Int("Equipment"),row.Int("UseCapacity"),row.Int("Setup"),row.Int("Etc"),row.Int("Cash"));
        var items=await SelectAsync(s,new Query("InventoryItems").Where("CharacterId",characterId).OrderBy("Category").OrderBy("Slot"),tx,ct);
        var snapshot=new InventorySnapshot(row.Long("Revision"),capacity,items.Select(Item).ToArray());
        Items.Validate(snapshot);
        long now=await NowAsync(s,tx,ct);
        if(row.Int("Imported")==0)
        {
            var legacy=await SelectAsync(s,new Query("CombatItemBalances").Where("CharacterId",characterId),tx,ct);
            if(legacy.Count>0)
            {
                var random=new StableInventoryRandom(Guid.Parse(characterId),"import:"+Items.Version);
                snapshot=Items.PlanImport(snapshot,legacy.ToDictionary(v=>v.Int("ItemId"),v=>v.Long("Quantity")),random.NewId,random.Next,now).Snapshot;
                await WriteInventory(s,tx,characterId,snapshot,ct);
                Require(await ExecuteAsync(s,"UPDATE Characters SET StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId AND StatsRevision<@maximum",new{characterId,maximum=long.MaxValue},tx,ct)==1,"stats_revision_overflow");
                await ExecuteAsync(s,"DELETE FROM CombatItemBalances WHERE CharacterId=@characterId",new{characterId},tx,ct);
            }
            await ExecuteAsync(s,"UPDATE InventoryState SET Imported=1 WHERE CharacterId=@characterId",new{characterId},tx,ct);
        }
        await RetireStaleEffects(s,tx,characterId,snapshot,ct);
        var state=Character((await SelectAsync(s,new Query("Characters").Where("CharacterId",characterId),tx,ct)).Single()).State;
        var asset=Asset(state,snapshot,await ReadAbilityState(s,tx,characterId,ct));
        return expire ? (await ExpireAssets(s,tx,characterId,asset,Vitals(state),await NowAsync(s,tx,ct),ct)).Asset : asset;
    }

    private static InventoryItem Item(Row row) => new(Guid.Parse(row.Text("InstanceId")),row.Int("ItemId"),row.Int("Category"),row.Int("Slot"),row.Int("Quantity"),
        row.Int("Flags"),row.Long("ExpiresAt"),row.Int("UpgradeSlots"),row.Int("ScrollLevel"),JsonSerializer.Deserialize<ItemStats>(row.Text("StatsJson"))??throw new PersistenceException("item_stats_invalid"));
    private async Task WriteInventory(DbSession s,DbTransaction tx,string characterId,InventorySnapshot snapshot,CancellationToken ct)
    {
        Items.Validate(snapshot);
        // Delete/reinsert the placement set permits a two-slot swap on both
        // providers without transient UNIQUE violations or sentinel slots.
        await ExecuteAsync(s,"DELETE FROM InventoryItems WHERE CharacterId=@characterId",new{characterId},tx,ct);
        foreach(var i in snapshot.Items)
            await ExecuteAsync(s,"INSERT INTO InventoryItems(InstanceId,CharacterId,ItemId,Category,Slot,Quantity,Flags,ExpiresAt,UpgradeSlots,ScrollLevel,StatsJson) VALUES(@instance,@characterId,@itemId,@category,@slot,@quantity,@flags,@expiresAt,@upgradeSlots,@scrollLevel,@stats)",
                new{instance=i.InstanceId.ToString("N"),characterId,itemId=i.ItemId,category=i.Category,slot=i.Slot,quantity=i.Quantity,flags=i.Flags,expiresAt=i.ExpiresAt,upgradeSlots=i.UpgradeSlots,scrollLevel=i.ScrollLevel,stats=JsonSerializer.Serialize(i.Stats)},tx,ct);
        await ExecuteAsync(s,"UPDATE InventoryState SET Revision=@revision WHERE CharacterId=@characterId",new{characterId,revision=snapshot.Revision},tx,ct);
    }
    private static async Task WriteVitals(DbSession s,DbTransaction tx,string characterId,CharacterVitals vitals,CancellationToken ct)
        => Require(await ExecuteAsync(s,"UPDATE Characters SET Hp=@hp,Mp=@mp,StatsRevision=StatsRevision+1,Revision=Revision+1 WHERE CharacterId=@characterId AND StatsRevision<@maximum",new{characterId,hp=vitals.Hp,mp=vitals.Mp,maximum=long.MaxValue},tx,ct)==1,"stats_revision_overflow");

    private async Task CreateStarterInventory(DbSession s,DbTransaction tx,string characterId,CancellationToken ct)
    {
        var random=new StableInventoryRandom(Guid.Parse(characterId),"starter:"+Items.Version);
        var starter=new[]{(1040002,-5),(1060002,-6),(1072001,-7),(1302000,-11)}.Select(v=>Items.CreateItem(v.Item1,1,random.NewId(),random.Next) with{Slot=v.Item2}).ToArray();
        await ExecuteAsync(s,"INSERT INTO InventoryState(CharacterId,Imported) VALUES(@characterId,1)",new{characterId},tx,ct);
        await ExecuteAsync(s,"INSERT INTO CharacterAbilities(CharacterId) VALUES(@characterId)",new{characterId},tx,ct);
        await WriteInventory(s,tx,characterId,new(0,new(),starter),ct);
    }

    public Task<AssetCharacterSnapshot> ExpireInventoryAsync(InventoryExpireCommand command,CancellationToken ct=default)
    {
        var owner=Normalize(command.Owner); ValidateLocation(command.Location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,command.Location,token);
            var before=await LoadAssets(s,tx,owner.CharacterId,false,token);
            now=await NowAsync(s,tx,token); await ValidateCombatOwner(s,tx,now,owner,command.Location,token);
            var vitals=command.ExpectedStatsRevision==before.BaseState.StatsRevision?command.CurrentVitals:Vitals(before.BaseState);
            var (after,_)=await ExpireAssets(s,tx,owner.CharacterId,before,vitals,now,token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,command.Location,token);
            return after;
        },ct);
    }

    // Keep expiry inside the asset operation that captured this revision. A
    // separate expiry commit would strand retries on the original command hash.
    private async Task<(AssetCharacterSnapshot Asset,CharacterVitals Vitals)> PrepareCombatAssets(
        DbSession s,DbTransaction tx,string characterId,long expectedRevision,CharacterVitals captured,CancellationToken ct)
    {
        var before=await LoadAssets(s,tx,characterId,false,ct);
        Require(before.BaseState.StatsRevision==expectedRevision,"stats_revision_conflict");
        (before,captured)=await ExpireAssets(s,tx,characterId,before,captured,await NowAsync(s,tx,ct),ct);
        Require(before.BaseState.StatsRevision<long.MaxValue,"stats_revision_overflow");
        return(before,captured);
    }

    private static string InventoryRequestHash(string characterId,InventorySemantic intent)=>CombatHash(new{characterId,intent});
    private static void CheckIntent(InventorySemantic intent)
    {
        Require(intent.OperationId!=Guid.Empty && intent.ExpectedRevision>=0,"invalid_inventory_operation");
        ItemRules.ValidateIntent(intent.Action,intent.InstanceId,intent.TargetSlot,intent.Quantity,intent.TargetInstanceId,intent.MesosAmount);
    }
    private static async Task<InventoryOperationReceipt?> InventoryReceipt(DbSession s,DbTransaction? tx,string operationId,string characterId,string hash,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT CharacterId,RequestHash,ResultJson FROM InventoryOperations WHERE OperationId=@operationId",new{operationId},tx,ct);
        if(rows.Count==0) return null;
        Require(rows[0].Text("CharacterId")==characterId && rows[0].Text("RequestHash")==hash,"inventory_payload_conflict");
        return JsonSerializer.Deserialize<InventoryOperationReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("inventory_receipt_invalid");
    }
    // 의도 하나를 계획하고 쓴다. 호출자의 트랜잭션 안에서만 부른다.
    // 규칙 거절(InventoryException, mesos 부족, 범위 초과)은 예외를 밖으로 내지 않고 code로 돌려준다.
    // 거절하는 검사는 모두 쓰기보다 앞에 둔다. 예외를 여기서 삼키므로, 쓰기 뒤에 거절하면 앞의 쓰기가 거절 영수증과 함께 확정된다.
    // WriteInventory의 snapshot 검증은 계획 결과를 다시 확인하는 것이라 정상 경로에서는 던지지 않는다.
    private async Task<(bool Accepted,string Code,CombatDrop? Drop,SackSpawnReceipt? Sack)> ApplyInventoryIntentAsync(DbSession s,DbTransaction tx,InventoryOperationCommand command,
        AssetCharacterSnapshot before,CharacterVitals captured,long now,bool sackIntent,string hash,ContentCatalog? sackContent,CancellationToken token)
    {
        string characterId=command.Owner.CharacterId;
        bool accepted=false; string code; CombatDrop? drop=null; SackSpawnReceipt? sack=null;
        if(command.Intent.ExpectedRevision!=before.Inventory.Revision || command.ExpectedStatsRevision!=before.BaseState.StatsRevision) code="inventory_revision_conflict";
        else
        {
            try
            {
                var intent=command.Intent; var basis=BaseStats(before.BaseState);
                var random=new StableInventoryRandom(command.RandomSeed,hash+":"+Items.Version);
                bool actualSack=intent.Action==InventoryAction.Use && before.Inventory.Items.Any(item=>item.InstanceId==intent.InstanceId && Items.Definition(item.ItemId).SpawnMobs is{Length:>0});
                Require(!actualSack||sackIntent,"sack_definition_changed");
                if(actualSack)await ValidateSackFence(s,tx,await NowAsync(s,tx,token),command,token);
                SackPlan? sackPlan=null;
                var plan=intent.Action switch
                {
                    InventoryAction.Move=>Items.PlanMove(before.Inventory,intent.InstanceId,intent.TargetSlot,intent.Quantity,random.NewId,now),
                    InventoryAction.Equip=>Items.PlanEquip(before.Inventory,intent.InstanceId,intent.TargetSlot,basis,now),
                    InventoryAction.Unequip=>Items.PlanUnequip(before.Inventory,intent.InstanceId,intent.TargetSlot,now),
                    InventoryAction.Use when actualSack=>(sackPlan=PrepareSackPlan(command,before,captured,now,random,sackContent)).Inventory,
                    InventoryAction.Use=>Items.PlanUse(before.Inventory,intent.InstanceId,basis,captured,now,Effective(AbilityState(before,captured)),abilityRules?.PotionRecoveryPercent(AbilityState(before,captured))??100),
                    InventoryAction.Scroll=>Items.PlanScroll(before.Inventory,intent.InstanceId,intent.TargetInstanceId,basis,captured,random.Next,now,
                        Effective(AbilityState(before,captured)),(placement,current)=>ClampAbilityVitals(AbilityState(before,current) with{Inventory=placement})),
                    InventoryAction.DropItem=>Items.PlanDrop(before.Inventory,intent.InstanceId,intent.Quantity,random.NewId,now),
                    InventoryAction.DropMesos=>new InventoryPlan(before.Inventory with{Revision=checked(before.Inventory.Revision+1)},Outcome:"Dropped"),
                    _=>throw new InventoryException("invalid_inventory_intent")
                };
                if(sackPlan is not null)
                {
                    long live=await ScalarAsync(s,"SELECT COUNT(*) FROM SackMobSeeds WHERE "+MapWhere+" AND Status='Alive'",MapArgs(command.Location),tx,token);
                    live+=await ScalarAsync(s,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE "+MapWhere+" AND Status='Alive'",MapArgs(command.Location),tx,token);
                    if(Math.Max(live,command.SackLiveMobCount)+sackPlan.MobIds.Length>256)throw new InventoryException("sack_map_full");
                    sack=SackReceipt(command,before.Inventory.Items.Single(item=>item.InstanceId==intent.InstanceId).ItemId,sackPlan);
                }
                if(intent.Action==InventoryAction.DropMesos)
                    Require(before.BaseState.Mesos>=intent.MesosAmount,"mesos_insufficient");
                var vitals=plan.Vitals??ClampAbilityVitals(AbilityState(before,captured) with{Inventory=plan.Snapshot});
                _=Effective(AbilityState(before,vitals) with{Inventory=plan.Snapshot});
                if(plan.DroppedItem is not null || intent.Action==InventoryAction.DropMesos)
                    drop=await CreateInventoryDrop(s,tx,command,plan.DroppedItem,now,token);
                await WriteInventory(s,tx,characterId,plan.Snapshot,token);
                await WriteVitals(s,tx,characterId,vitals,token);
                if(intent.Action==InventoryAction.DropMesos)
                    await ExecuteAsync(s,"UPDATE Characters SET Mesos=Mesos-@amount WHERE CharacterId=@characterId",new{characterId,amount=intent.MesosAmount},tx,token);
                accepted=true; code=plan.Outcome;
            }
            catch(InventoryException e){code=e.Code;}
            catch(PersistenceException e) when(e.Code=="mesos_insufficient"){code=e.Code;}
            catch(OverflowException){code="inventory_overflow";}
        }
        return (accepted,code,drop,sack);
    }

    // 인벤토리 변경 하나. 호출자가 구분해야 하는 결과는 네 가지다.
    //  - 영수증 Accepted=true: 반영했다. Replayed=true면 이전에 같은 요청을 이미 처리한 것이고 다시 반영하지 않았다.
    //  - 영수증 Accepted=false: 규칙이 거절했다. 거절도 영수증으로 남아 같은 OperationId는 같은 답을 받는다.
    //  - PersistenceException: 요청을 받아들일 수 없다(payload 충돌, lease 상실 등). 영수증이 남지 않는다.
    //  - 그 밖의 예외: 확정 여부를 모른다. QueryInventoryAsync로 확인한다.
    // 트랜잭션 안의 순서: 영수증 확인 → 잠금과 소유권 → 영수증 재확인 → 만료 → 계획·쓰기 → 영수증 → 소유권 재확인.
    public async Task<InventoryOperationReceipt> ExecuteInventoryAsync(InventoryOperationCommand command,CancellationToken ct=default,ContentCatalog? sackContent=null)
    {
        CheckIntent(command.Intent); ValidateLocation(command.Location);
        Require(command.RandomSeed!=Guid.Empty && command.ExpectedStatsRevision>=0 && command.X is >=-32768 and <=32768 && command.Y is >=-32768 and <=32768 && command.SackLiveMobCount is >=0 and <=256,"invalid_inventory_work");
        command=command with{Owner=Normalize(command.Owner)};
        string characterId=command.Owner.CharacterId,id=command.Intent.OperationId.ToString("N"),hash=InventoryRequestHash(characterId,command.Intent);
        try
        {
            return await TransactionAsync(async(s,tx,now,token)=>
            {
                var receipt=await InventoryReceipt(s,tx,id,characterId,hash,token); if(receipt is not null) return receipt with{Replayed=true};
                bool sackIntent=await IsSackIntent(s,tx,command,token);
                if(sackIntent)await LockSocialWorld(s,tx,command.Location.WorldId,token);
                await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
                receipt=await InventoryReceipt(s,tx,id,characterId,hash,token); if(receipt is not null) return receipt with{Replayed=true};
                var before=await LoadAssets(s,tx,characterId,false,token);
                now=await NowAsync(s,tx,token); await ValidateCombatOwner(s,tx,now,command.Owner,command.Location,token);
                var captured=command.ExpectedStatsRevision==before.BaseState.StatsRevision?command.CurrentVitals:Vitals(before.BaseState);
                (before,captured)=await ExpireAssets(s,tx,characterId,before,captured,now,token);
                var (accepted,code,drop,sack)=await ApplyInventoryIntentAsync(s,tx,command,before,captured,now,sackIntent,hash,sackContent,token);
                if(!accepted)sack=null;
                var result=new InventoryOperationReceipt(command.Intent.OperationId,command.Intent.Action,accepted,code,hash,await LoadAssets(s,tx,characterId,false,token),drop,sack);
                await ExecuteAsync(s,"INSERT INTO InventoryOperations(OperationId,CharacterId,RequestHash,WorkHash,Accepted,ResultJson,CreatedAt) VALUES(@id,@characterId,@hash,@workHash,@accepted,@result,@now)",
                    new{id,characterId,hash,workHash=CombatHash(new{command,version=Items.Version}),accepted=accepted?1:0,result=JsonSerializer.Serialize(result),now},tx,token);
                if(sack is not null)await WriteSackSeeds(s,tx,await NowAsync(s,tx,token),sack,characterId,token);
                var completedAt=await NowAsync(s,tx,token);
                if(accepted)
                    foreach(var affected in before.Inventory.Items.Where(i=>i.InstanceId==command.Intent.InstanceId || i.InstanceId==command.Intent.TargetInstanceId))
                        Require(affected.ExpiresAt==0 || affected.ExpiresAt>completedAt,"item_expired");
                await ValidateCombatOwner(s,tx,completedAt,command.Owner,command.Location,token);
                if(sack is not null)await ValidateSackFence(s,tx,await NowAsync(s,tx,token),command,token);
                return result;
            },ct);
        }
        catch(Exception error) when(sessions.Provider.IsUniqueViolation(error))
        {
            await using var s=await sessions.OpenAsync(ct);
            return (await InventoryReceipt(s,null,id,characterId,hash,ct)??throw new PersistenceException("inventory_operation_conflict")) with{Replayed=true};
        }
    }

    public Task<InventoryQueryResult> QueryInventoryAsync(InventoryOperationQuery query,CancellationToken ct=default)
    {
        CheckIntent(query.Intent); var owner=Normalize(query.Owner); ValidateLocation(query.Location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,query.Location,token);
            // Runtime vitals can be newer than SQL at the same StatsRevision.
            // Query never expires/heals them; the owner issues ExpireInventoryAsync.
            var current=await LoadAssets(s,tx,owner.CharacterId,false,token);
            now=await NowAsync(s,tx,token); await ValidateCombatOwner(s,tx,now,owner,query.Location,token);
            var receipt=await InventoryReceipt(s,tx,query.Intent.OperationId.ToString("N"),owner.CharacterId,InventoryRequestHash(owner.CharacterId,query.Intent),token);
            return new InventoryQueryResult(receipt is null?"NotFound":receipt.Accepted?"Committed":"Rejected",receipt,current);
        },ct);
    }

    public Task<PickupQueryResult> QueryPickupAsync(PickupOperationQuery query,CancellationToken ct=default)
    {
        Require(query.OperationId!=Guid.Empty && query.DropId!=Guid.Empty,"invalid_pickup_query");
        var owner=Normalize(query.Owner); ValidateLocation(query.Location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockCombatOwner(s,tx,now,owner,query.Location,token);
            var current=await LoadAssets(s,tx,owner.CharacterId,false,token);
            now=await NowAsync(s,tx,token); await ValidateCombatOwner(s,tx,now,owner,query.Location,token);
            var rows=await ReadAsync(s,"SELECT Kind,ResultJson FROM CombatOperations WHERE OperationId=@id",new{id=query.OperationId.ToString("N")},tx,token);
            DropPickupReceipt? receipt=null;
            if(rows.Count>0)
            {
                Require(rows[0].Text("Kind")=="pickup","combat_operation_kind");
                receipt=JsonSerializer.Deserialize<DropPickupReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("combat_receipt_invalid");
                Require(Id(receipt.Character.CharacterId)==owner.CharacterId && receipt.DropId==query.DropId,"pickup_query_conflict");
            }
            return new PickupQueryResult(receipt is null?"NotFound":"Committed",receipt,current);
        },ct);
    }

    private static async Task<CombatDrop> CreateInventoryDrop(DbSession s,DbTransaction tx,InventoryOperationCommand work,InventoryItem? item,long now,CancellationToken ct)
    {
        Guid dropId=work.Intent.OperationId; bool mesos=item is null; long quantity=mesos?work.Intent.MesosAmount:item!.Quantity;
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CombatDrops WHERE DropId=@id",new{id=dropId.ToString("N")},tx,ct)==0,"drop_identity_conflict");
        foreach(var table in new[]{"AbilityWorldDrops","ReactorWorldDrops","AdminWorldDrops"})
            Require(await ScalarAsync(s,$"SELECT COUNT(*) FROM {table} WHERE DropId=@id",new{id=dropId.ToString("N")},tx,ct)==0,"drop_identity_conflict");
        long expires=item is{ExpiresAt:>0}?Math.Min(now+120_000,item.ExpiresAt):now+120_000;
        long ownerUntil=Math.Min(now+30_000,expires);
        await ExecuteAsync(s,"INSERT INTO InventoryWorldDrops(DropId,OperationId,OwnerCharacterId,WorldId,ChannelId,MapId,InstanceId,ItemId,IsMesos,Quantity,X,Y,OwnerUntil,ExpiresAt,ItemJson) VALUES(@id,@id,@owner,@world,@channel,@map,@instance,@itemId,@mesos,@quantity,@x,@y,@ownerUntil,@expires,@item)",
            new{id=dropId.ToString("N"),owner=work.Owner.CharacterId,world=work.Location.WorldId,channel=work.Location.ChannelId,map=work.Location.MapId,instance=work.Location.InstanceId.ToString("N"),itemId=item?.ItemId??0,mesos=mesos?1:0,quantity,x=work.X,y=work.Y,ownerUntil,expires,item=item is null?null:JsonSerializer.Serialize(item)},tx,ct);
        return new(dropId,Guid.Empty,PublicId(work.Owner.CharacterId),work.Location,item?.ItemId??0,mesos,quantity,work.X,work.Y,ownerUntil,expires,null,item);
    }

    // A work seed is captured once by the owner and retained across retries.
    // Counter-derived IDs and RNG make rolled stats and partial-stack identity stable.
    private sealed class StableInventoryRandom(Guid seed,string purpose)
    {
        private int counter;
        private byte[] Bytes()=>SHA256.HashData(Encoding.UTF8.GetBytes(seed.ToString("N")+":"+purpose+":"+counter++));
        public Guid NewId()=>new(Bytes().AsSpan(0,16));
        public int Next(int bound)=>bound>0?(int)(System.Buffers.Binary.BinaryPrimitives.ReadUInt32LittleEndian(Bytes())%(uint)bound):throw new InventoryException("invalid_random_bound");
    }
}
