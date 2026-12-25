using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;
using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private const string ReactorWhere=MapWhere+" AND SeedId=@seed";
    private static object ReactorArgs(CombatLocation l,string seed)=>new{world=l.WorldId,channel=l.ChannelId,map=l.MapId,instance=l.InstanceId.ToString("N"),seed};
    private static ReactorState ReactorStateOf(Row r)=>JsonSerializer.Deserialize<ReactorState>(r.Text("StateJson"))??throw new PersistenceException("reactor_state_invalid");
    private static void ReactorSeed(string seed)=>Require(seed.Length is>0 and<=120&&!seed.Any(char.IsControl),"reactor_seed_invalid");
    private static string ReactorHash(WorldReactorCommand c)=>CombatHash(new{c.OperationId,character=c.Actor.Owner.CharacterId,c.Actor.Location,c.SeedId,c.Input.Fence,c.Input.DropId,c.Input.ItemId,c.Input.Quantity});
    private static async Task ReactorGeneration(DbSession s,DbTransaction tx,CombatLocation l,long generation,CancellationToken ct)
    {
        Require(generation>0&&(l.InstanceId!=Guid.Empty||generation==1),"reactor_instance_changed");
        if(l.InstanceId==Guid.Empty)return;
        var rows=await ReadAsync(s,"SELECT e.Generation,e.Status FROM PartyEvents e JOIN PartyEventSlots slot ON slot.EventId=e.EventId AND slot.LatestGeneration=e.Generation WHERE e.EventId=@id",new{id=l.InstanceId.ToString("N")},tx,ct);
        Require(rows.Count==0?generation==1:rows.Count==1&&rows[0].Long("Generation")==generation&&rows[0].Text("Status")=="Active","reactor_instance_changed");
    }
    private static async Task WriteReactor(DbSession s,DbTransaction tx,CombatLocation l,string seed,ReactorState previous,ReactorState next,long now,CancellationToken ct)
        =>Require(await ExecuteAsync(s,"UPDATE WorldReactors SET InstanceGeneration=@generation,Revision=@revision,StateJson=@json,UpdatedAt=@now WHERE "+ReactorWhere+" AND Revision=@previous AND InstanceGeneration=@oldGeneration",
            new{world=l.WorldId,channel=l.ChannelId,map=l.MapId,instance=l.InstanceId.ToString("N"),seed,generation=next.InstanceGeneration,revision=next.Revision,json=JsonSerializer.Serialize(next),now,previous=previous.Revision,oldGeneration=previous.InstanceGeneration},tx,ct)==1,"reactor_revision_changed");
    public Task<WorldReactorSnapshot[]> LoadWorldReactorsAsync(MapLeaseFence owner,long instanceGeneration=1,CancellationToken ct=default)=>TransactionAsync(async(s,tx,now,token)=>
    {
        await LockSocialWorld(s,tx,owner.Location.WorldId,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,owner,true,token);await ReactorGeneration(s,tx,owner.Location,instanceGeneration,token);
        var rows=await ReadAsync(s,"SELECT * FROM WorldReactors WHERE "+MapWhere,MapArgs(owner.Location),tx,token);
        foreach(var row in rows.Where(r=>r.Long("InstanceGeneration")!=instanceGeneration))
        {
            Require(row.Long("InstanceGeneration")<instanceGeneration,"reactor_instance_changed");
            await ExecuteAsync(s,"DELETE FROM WorldReactors WHERE "+ReactorWhere,ReactorArgs(owner.Location,row.Text("SeedId")),tx,token);
        }
        await ValidateMapLease(s,tx,await NowAsync(s,tx,token),owner,true,token);
        return rows.Where(r=>r.Long("InstanceGeneration")==instanceGeneration).Select(r=>new WorldReactorSnapshot(r.Text("SeedId"),ReactorStateOf(r))).ToArray();
    },ct);
    private static async Task<WorldReactorReceipt?> ReactorReceipt(DbSession s,DbTransaction tx,Guid op,string character,string? hash,CombatLocation location,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM ReactorOperations WHERE OperationId=@id",new{id=op.ToString("N")},tx,ct);if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==character&&(hash is null||rows[0].Text("RequestHash")==hash),"reactor_payload_conflict");
        var result=JsonSerializer.Deserialize<WorldReactorReceipt>(rows[0].Text("ResultJson"))!;Require(result.Location==location,"reactor_query_location");return result;
    }
    private async Task<WorldReactorExecution> ReactorResult(DbSession s,DbTransaction tx,WorldReactorReceipt receipt,long now,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM ReactorWorldDrops WHERE SourceOperationId=@id AND PickedBy IS NULL AND ExpiresAt>@now",new{id=receipt.OperationId.ToString("N"),now},tx,ct);
        var states=await ReadAsync(s,"SELECT * FROM WorldReactors WHERE "+ReactorWhere,ReactorArgs(receipt.Location,receipt.SeedId),tx,ct);
        return new(receipt,await LoadAssets(s,tx,receipt.CharacterId,false,ct),rows.Select(r=>ReactorDrop(r,receipt.Location)).ToArray(),states.Count==1?new(receipt.SeedId,ReactorStateOf(states[0])):null);
    }
    private static CombatDrop ReactorDrop(Row r,CombatLocation l)=>new(Guid.Parse(r.Text("DropId")),Guid.Empty,PublicId(r.Text("OwnerCharacterId")),l,r.Int("ItemId"),r.Int("IsMesos")!=0,r.Long("Quantity"),r.Int("X"),r.Int("Y"),r.Long("OwnerUntil"),r.Long("ExpiresAt"),null);
    public Task<WorldReactorExecution?> QueryWorldReactorAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"reactor_input_invalid");
        return TransactionAsync<WorldReactorExecution?>(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var receipt=await ReactorReceipt(s,tx,operation,owner.CharacterId,null,location,token);
            var result=receipt is null?null:await ReactorResult(s,tx,receipt,await NowAsync(s,tx,token),token);
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return result;
        },ct);
    }
    public Task<WorldReactorExecution> CommitWorldReactorAsync(WorldReactorCommand c,ReactorRules rules,CancellationToken ct=default)
    {
        c=c with{Actor=c.Actor with{Owner=Normalize(c.Actor.Owner)}};ReactorSeed(c.SeedId);ValidateLocation(c.Actor.Location);
        Require(c.OperationId!=Guid.Empty&&c.OperationId==c.Input.OperationId&&c.Actor.Location==c.MapOwner.Location&&c.Actor.Owner.NodeId==c.MapOwner.Owner.OwnerId,"reactor_input_invalid");
        var initial=c.Initial;Require(initial.InstanceId==c.Actor.Location.InstanceId&&initial.InstanceGeneration>0&&initial.TemplateId>0&&initial.Slot>0&&initial.ActorGeneration==1&&initial.State==0&&initial.Revision==1&&!initial.Retired&&initial.RespawnAt==0,"reactor_initial_invalid");
        string hash=ReactorHash(c);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,c.Actor.Location.WorldId,token);await LockCombatOwner(s,tx,now,c.Actor.Owner,c.Actor.Location,token);now=await NowAsync(s,tx,token);
            await ValidateMapLease(s,tx,now,c.MapOwner,true,token);
            var known=await ReactorReceipt(s,tx,c.OperationId,c.Actor.Owner.CharacterId,hash,c.Actor.Location,token);
            if(known is not null)
            {
                var replay=await ReactorResult(s,tx,known,now,token);now=await NowAsync(s,tx,token);
                await ValidateMapLease(s,tx,now,c.MapOwner,true,token);await ValidateCombatOwner(s,tx,now,c.Actor.Owner,c.Actor.Location,token);return replay;
            }
            await ReactorGeneration(s,tx,c.Actor.Location,initial.InstanceGeneration,token);
            var asset=await LoadAssets(s,tx,c.Actor.Owner.CharacterId,false,token);
            Require(asset.BaseState.StatsRevision==c.Actor.ExpectedStatsRevision&&asset.Inventory.Revision==c.Actor.ExpectedInventoryRevision,"reactor_asset_revision_changed");
            (asset,var vitals)=await ExpireAssets(s,tx,c.Actor.Owner.CharacterId,asset,c.Actor.CurrentVitals,now,token);_=Effective(AbilityState(asset,vitals));
            var rows=await ReadAsync(s,"SELECT * FROM WorldReactors WHERE "+ReactorWhere,ReactorArgs(c.Actor.Location,c.SeedId),tx,token);ReactorState state=initial;
            if(rows.Count==1)
            {
                state=ReactorStateOf(rows[0]);Require(state.InstanceGeneration<=initial.InstanceGeneration,"reactor_instance_changed");
                if(state.InstanceGeneration<initial.InstanceGeneration){await WriteReactor(s,tx,c.Actor.Location,c.SeedId,state,initial,now,token);state=initial;}
                Require(state.TemplateId==initial.TemplateId&&state.Slot==initial.Slot&&state.X==initial.X&&state.Y==initial.Y,"reactor_placement_changed");
            }
            else await ExecuteAsync(s,"INSERT INTO WorldReactors(WorldId,ChannelId,MapId,InstanceId,SeedId,InstanceGeneration,Revision,StateJson,UpdatedAt) VALUES(@world,@channel,@map,@instance,@seed,@generation,1,@json,@now)",new{world=c.Actor.Location.WorldId,channel=c.Actor.Location.ChannelId,map=c.Actor.Location.MapId,instance=c.Actor.Location.InstanceId.ToString("N"),seed=c.SeedId,generation=initial.InstanceGeneration,json=JsonSerializer.Serialize(initial),now},tx,token);
            var plan=EventRulesOf(()=>rules.Interact(state,c.Input with{Hp=vitals.Hp},now));long consumedExpires=long.MaxValue;
            if(plan.ConsumeDropId!=Guid.Empty)consumedExpires=await ConsumeReactorDrop(s,tx,c,state,rules.InteractionRange(state.TemplateId),now,token);
            await WriteReactor(s,tx,c.Actor.Location,c.SeedId,state,plan.Next,now,token);
            if(vitals!=Vitals(asset.BaseState))await WriteVitals(s,tx,c.Actor.Owner.CharacterId,vitals,token);
            var dropEffects=plan.Effects.Select((effect,index)=>(effect,index)).Where(p=>p.effect.Kind is ReactorEffectKind.Drop or ReactorEffectKind.Mesos).ToArray();
            var dropIds=dropEffects.Select(p=>new Guid(SHA256.HashData(Encoding.UTF8.GetBytes(c.OperationId.ToString("N")+":reactor:"+p.index))[..16])).ToArray();
            var receipt=new WorldReactorReceipt(c.OperationId,c.Actor.Owner.CharacterId,c.Actor.Location,c.SeedId,plan.Next,"ReactorCommitted",plan.Effects,dropIds);
            await ExecuteAsync(s,"INSERT INTO ReactorOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@id,@character,@hash,@json,@now)",new{id=c.OperationId.ToString("N"),character=c.Actor.Owner.CharacterId,hash,json=JsonSerializer.Serialize(receipt),now},tx,token);
            for(int i=0;i<dropEffects.Length;i++)
            {
                var e=dropEffects[i].effect;bool mesos=e.Kind==ReactorEffectKind.Mesos;if(!mesos)_=Items.Definition(e.ContentId);
                string id=dropIds[i].ToString("N");foreach(var table in WorldDropTables)Require(await ScalarAsync(s,$"SELECT COUNT(*) FROM {table} WHERE DropId=@id",new{id},tx,token)==0,"drop_identity_conflict");
                await ExecuteAsync(s,"INSERT INTO ReactorWorldDrops(DropId,SourceOperationId,OwnerCharacterId,WorldId,ChannelId,MapId,InstanceId,ItemId,IsMesos,Quantity,X,Y,OwnerUntil,ExpiresAt) VALUES(@id,@operation,@character,@world,@channel,@map,@instance,@item,@mesos,@quantity,@x,@y,@now,@expires)",new{id,operation=c.OperationId.ToString("N"),character=c.Actor.Owner.CharacterId,world=c.Actor.Location.WorldId,channel=c.Actor.Location.ChannelId,map=c.Actor.Location.MapId,instance=c.Actor.Location.InstanceId.ToString("N"),item=mesos?0:e.ContentId,mesos=mesos?1:0,quantity=e.Quantity,x=e.X==0&&e.Y==0?state.X:e.X,y=e.X==0&&e.Y==0?state.Y:e.Y,now,expires=now+120000},tx,token);
            }
            now=await NowAsync(s,tx,token);Require(consumedExpires>now,"reactor_drop_unavailable");await ValidateMapLease(s,tx,now,c.MapOwner,true,token);await ValidateCombatOwner(s,tx,now,c.Actor.Owner,c.Actor.Location,token);
            return await ReactorResult(s,tx,receipt,now,token);
        },ct);
    }
    private async Task<long> ConsumeReactorDrop(DbSession s,DbTransaction tx,WorldReactorCommand c,ReactorState state,int range,long now,CancellationToken ct)
    {
        string id=c.Input.DropId.ToString("N");string? table=null;
        foreach(var name in WorldDropTables)if(await ExecuteAsync(s,$"UPDATE {name} SET Quantity=Quantity WHERE DropId=@id",new{id},tx,ct)==1){table=name;break;}
        Require(table is not null,"reactor_drop_missing");var row=(await ReadAsync(s,$"SELECT * FROM {table} WHERE DropId=@id",new{id},tx,ct)).Single();now=await NowAsync(s,tx,ct);
        Require(row.Int("IsMesos")==0&&row.Int("ItemId")==c.Input.ItemId&&row.Long("Quantity")==c.Input.Quantity&&row.Null("PickedBy")&&row.Long("ExpiresAt")>now&&(row.Text("OwnerCharacterId")==c.Actor.Owner.CharacterId||row.Long("OwnerUntil")<=now)&&row.Int("WorldId")==c.Actor.Location.WorldId&&row.Int("ChannelId")==c.Actor.Location.ChannelId&&row.Int("MapId")==c.Actor.Location.MapId&&row.Text("InstanceId")==c.Actor.Location.InstanceId.ToString("N")&&Math.Abs((long)row.Int("X")-state.X)<=range&&Math.Abs((long)row.Int("Y")-state.Y)<=range,"reactor_drop_unavailable");
        Require(await ExecuteAsync(s,$"UPDATE {table} SET PickedBy=@character,ConsumedBy=@operation WHERE DropId=@id AND PickedBy IS NULL AND ExpiresAt>@now",new{id,character=c.Actor.Owner.CharacterId,operation=c.OperationId.ToString("N"),now},tx,ct)==1,"reactor_drop_unavailable");return row.Long("ExpiresAt");
    }
    public Task<WorldReactorSnapshot?> RespawnWorldReactorAsync(WorldReactorRespawnCommand c,ReactorRules rules,CancellationToken ct=default)
    {
        ReactorSeed(c.SeedId);return TransactionAsync<WorldReactorSnapshot?>(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,c.MapOwner.Location.WorldId,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,c.MapOwner,true,token);await ReactorGeneration(s,tx,c.MapOwner.Location,c.Token.InstanceGeneration,token);
            var rows=await ReadAsync(s,"SELECT * FROM WorldReactors WHERE "+ReactorWhere,ReactorArgs(c.MapOwner.Location,c.SeedId),tx,token);if(rows.Count==0)return null;
            var state=ReactorStateOf(rows[0]);var next=EventRulesOf(()=>rules.Respawn(state,c.Token,now));if(next!=state)await WriteReactor(s,tx,c.MapOwner.Location,c.SeedId,state,next,now,token);
            await ValidateMapLease(s,tx,await NowAsync(s,tx,token),c.MapOwner,true,token);return new(c.SeedId,next);
        },ct);
    }
    public async Task<WorldReactorSnapshot[]?> ResetEmptyWorldReactorsAsync(MapLeaseFence owner,CancellationToken ct=default)
    {
        if(owner.Location.InstanceId!=Guid.Empty)return null;
        try
        {
            return await TransactionAsync<WorldReactorSnapshot[]?>(async(s,tx,now,token)=>
            {
                await LockSocialWorld(s,tx,owner.Location.WorldId,token);now=await NowAsync(s,tx,token);await ValidateMapLease(s,tx,now,owner,true,token);
                var l=owner.Location;
                if(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterRoutes r JOIN CharacterLeases lease ON lease.CharacterId=r.CharacterId WHERE r.WorldId=@world AND r.ChannelId=@channel AND r.MapId=@map AND r.InstanceId=@instance AND lease.LeaseUntil>@now",new{world=l.WorldId,channel=l.ChannelId,map=l.MapId,instance=l.InstanceId.ToString("N"),now},tx,token)>0)return null;
                if(await ScalarAsync(s,"SELECT COUNT(*) FROM WorldAdminPlacements WHERE "+MapWhere+" AND CompletedAt IS NULL",MapArgs(l),tx,token)>0)return null;
                var transfers=await ReadAsync(s,"SELECT * FROM CharacterTransfers WHERE WorldId=@world AND State IN('Prepared','TargetReady','OwnerTransferred') AND "+UnsupersededTransfer,new{world=l.WorldId},tx,token);
                if(transfers.Select(Transfer).Any(t=>t.TargetMap.Location==l||t.State is "Prepared" or "TargetReady"&&t.SourceMap.Location==l))return null;
                var rows=await ReadAsync(s,"SELECT * FROM WorldReactors WHERE "+MapWhere,MapArgs(l),tx,token);var result=new List<WorldReactorSnapshot>();
                foreach(var row in rows)
                {
                    var previous=ReactorStateOf(row);var next=previous.Retired?previous with{State=0,ActorGeneration=checked(previous.ActorGeneration+1),Revision=checked(previous.Revision+1),Retired=false,RespawnAt=0}:previous;
                    if(next!=previous)await WriteReactor(s,tx,l,row.Text("SeedId"),previous,next,now,token);result.Add(new(row.Text("SeedId"),next));
                }
                foreach(var table in WorldDropTables)
                    await ExecuteAsync(s,$"UPDATE {table} SET ExpiresAt=@now WHERE "+MapWhere+" AND PickedBy IS NULL AND ExpiresAt>@now",new{world=l.WorldId,channel=l.ChannelId,map=l.MapId,instance=l.InstanceId.ToString("N"),now},tx,token);
                await ExecuteAsync(s,"UPDATE WorldAdminMobSeeds SET Status='Expired',Revision=Revision+1 WHERE "+MapWhere+" AND Status='Alive'",MapArgs(l),tx,token);
                await ExecuteAsync(s,"UPDATE SackMobSeeds SET Status='Expired',Revision=Revision+1 WHERE "+MapWhere+" AND Status='Alive'",MapArgs(l),tx,token);
                await ValidateMapLease(s,tx,await NowAsync(s,tx,token),owner,true,token);return result.ToArray();
            },ct);
        }
        catch(PersistenceException e)when(e.Code is "node_lease_lost" or "map_lease_lost"){return null;}
    }
}
