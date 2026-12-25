using System.Data.Common;
using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static string WorldNpcHash(WorldNpcCommand command)=>CombatHash(new{command.OperationId,
        command.Actor.Owner.CharacterId,command.Actor.Location,command.NpcId,command.Action});
    private static async Task<WorldNpcReceipt?> ReadWorldNpcReceipt(DbSession session,DbTransaction tx,Guid operation,
        string character,string? hash,CancellationToken ct)
    {
        var rows=await ReadAsync(session,"SELECT * FROM WorldNpcOperations WHERE OperationId=@id",new{id=operation.ToString("N")},tx,ct);
        if(rows.Count==0)return null;
        Require(rows[0].Text("CharacterId")==character && (hash is null || rows[0].Text("RequestHash")==hash),"world_npc_payload_conflict");
        return JsonSerializer.Deserialize<WorldNpcReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("world_npc_receipt_invalid");
    }
    public Task<WorldNpcExecution?> QueryWorldNpcAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);Require(operation!=Guid.Empty,"world_npc_invalid");
        return TransactionAsync<WorldNpcExecution?>(async(session,tx,now,token)=>
        {
            await LockSocialWorld(session,tx,location.WorldId,token);await LockCombatOwner(session,tx,now,owner,location,token);
            var receipt=await ReadWorldNpcReceipt(session,tx,operation,owner.CharacterId,null,token);
            if(receipt is null)return null;
            Require(receipt.Source.WorldId==location.WorldId && receipt.Source.ChannelId==location.ChannelId,"world_npc_query_channel");
            var character=await ReadNpcCharacter(session,tx,owner.CharacterId,token);
            await ValidateCombatOwner(session,tx,await NowAsync(session,tx,token),owner,location,token);
            return new(receipt,character,true);
        },ct);
    }
    public Task<WorldNpcExecution> ExecuteWorldNpcAsync(WorldNpcCommand command,CombatRules combat,AbilityRules abilities,CancellationToken ct=default)
    {
        command=command with{Actor=command.Actor with{Owner=Normalize(command.Actor.Owner)}};
        Require(command.OperationId!=Guid.Empty && command.Actor.Location==command.MapOwner.Location &&
            command.Actor.Location.InstanceId==Guid.Empty && command.Actor.Owner.NodeId==command.MapOwner.Owner.OwnerId && Enum.IsDefined(command.Action),"world_npc_invalid");
        string hash=WorldNpcHash(command);
        return TransactionAsync(async(session,tx,now,token)=>
        {
            await LockSocialWorld(session,tx,command.Actor.Location.WorldId,token);
            await LockCombatOwner(session,tx,now,command.Actor.Owner,command.Actor.Location,token);
            now=await NowAsync(session,tx,token);await ValidateMapLease(session,tx,now,command.MapOwner,true,token);
            var receipt=await ReadWorldNpcReceipt(session,tx,command.OperationId,command.Actor.Owner.CharacterId,hash,token);
            if(receipt is not null)
            {
                var replay=await ReadNpcCharacter(session,tx,command.Actor.Owner.CharacterId,token);
                long finish=await NowAsync(session,tx,token);
                await ValidateMapLease(session,tx,finish,command.MapOwner,true,token);
                await ValidateCombatOwner(session,tx,finish,command.Actor.Owner,command.Actor.Location,token);
                return new WorldNpcExecution(receipt,replay,true);
            }
            var asset=await LoadAssets(session,tx,command.Actor.Owner.CharacterId,false,token);
            Require(asset.BaseState.StatsRevision==command.Actor.ExpectedStatsRevision && asset.Inventory.Revision==command.Actor.ExpectedInventoryRevision,"world_npc_asset_revision_changed");
            (asset,var vitals)=await ExpireAssets(session,tx,command.Actor.Owner.CharacterId,asset,command.Actor.CurrentVitals,now,token);
            var before=await ReadNpcCharacter(session,tx,command.Actor.Owner.CharacterId,token);
            var captured=NpcState(before,vitals);var random=new StableInventoryRandom(command.OperationId,"world-npc");
            WorldNpcPlan plan;
            try{plan=command.Action==WorldNpcAction.LudiPrize
                ?await PlanLudiPrize(session,tx,command,captured,random,now,token)
                :WorldNpcRules.Apply(command.NpcId,command.Actor.Location.MapId,command.Action,captured,Items,combat,abilities,now,random.NewId,random.Next);}
            catch(NpcException error){throw new PersistenceException(error.Code);}
            await WriteNpcCharacter(session,tx,command.Actor.Owner.CharacterId,before,NpcState(before),plan.Character,plan.Warp,token);
            receipt=new(command.OperationId,command.Actor.Owner.CharacterId,command.Actor.Location,command.NpcId,command.Action,plan.Code,plan.Warp);
            await ExecuteAsync(session,"INSERT INTO WorldNpcOperations(OperationId,CharacterId,RequestHash,ResultJson,CreatedAt) VALUES(@id,@character,@hash,@json,@now)",
                new{id=command.OperationId.ToString("N"),character=command.Actor.Owner.CharacterId,hash,json=JsonSerializer.Serialize(receipt),now},tx,token);
            now=await NowAsync(session,tx,token);await ValidateMapLease(session,tx,now,command.MapOwner,true,token);
            await ValidateCombatOwner(session,tx,now,command.Actor.Owner,command.Actor.Location,token);
            return new WorldNpcExecution(receipt,await ReadNpcCharacter(session,tx,command.Actor.Owner.CharacterId,token));
        },ct);
    }
}
