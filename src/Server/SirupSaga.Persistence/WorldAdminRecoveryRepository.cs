using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed record WorldAdminMobSeed(Guid SpawnId,Guid OperationId,CombatLocation Location,int TemplateId,int X,int Y,int Ordinal=0);
public sealed record WorldAdminPlacement(Guid OperationId,Guid CharacterId,CombatLocation Location,int X,int Y,long SourceOwnerEpoch);

public sealed partial class GameRepository
{
    public static Guid WorldAdminSpawnId(Guid operation,int template,int index)=>new(SHA256.HashData(Encoding.UTF8.GetBytes($"admin-spawn:{operation:N}:{template}:{index}"))[..16]);
    private static WorldAdminPlacement AdminPlacementOf(Row row)=>new(Guid.Parse(row.Text("OperationId")),Guid.Parse(row.Text("TargetCharacterId")),new(row.Int("WorldId"),row.Int("ChannelId"),row.Int("MapId"),Guid.Parse(row.Text("InstanceId"))),row.Int("X"),row.Int("Y"),row.Long("SourceOwnerEpoch"));
    private static async Task<WorldAdminPlacement?> ReadAdminPlacement(DbSession s,DbTransaction? tx,string character,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT * FROM WorldAdminPlacements WHERE TargetCharacterId=@character AND CompletedAt IS NULL",new{character},tx,ct);
        Require(rows.Count<=1,"admin_placement_conflict");return rows.Count==0?null:AdminPlacementOf(rows[0]);
    }
    private static async Task WriteAdminDurableEffects(DbSession s,DbTransaction tx,long now,CombatOwner source,CombatLocation location,WorldAdminReceipt receipt,AdminActor[] actors,CancellationToken ct)
    {
        foreach(var effect in receipt.Effects)
        {
            if(effect.Kind=="spawnMob")
            {
                for(int index=0;index<effect.Quantity;index++)await ExecuteAsync(s,"INSERT INTO WorldAdminMobSeeds(SpawnId,OperationId,WorldId,ChannelId,MapId,InstanceId,TemplateId,Ordinal,X,Y,Status,Revision,CreatedAt) VALUES(@spawn,@operation,@world,@channel,@map,@instance,@template,@ordinal,@x,@y,'Alive',1,@now)",new{spawn=WorldAdminSpawnId(receipt.OperationId,effect.TemplateId,index).ToString("N"),operation=receipt.OperationId.ToString("N"),world=location.WorldId,channel=location.ChannelId,map=effect.MapId,instance=effect.InstanceId.ToString("N"),template=effect.TemplateId,ordinal=index,x=effect.X,y=effect.Y,now},tx,ct);
            }
            if(effect.Kind=="warp")
            {
                string id=effect.TargetId.ToString("N");var target=actors.SingleOrDefault(a=>a.Owner.CharacterId==id);
                long epoch=target?.Owner.OwnerEpoch??(source.CharacterId==id?source.OwnerEpoch:throw new PersistenceException("admin_target_owner_required"));
                Require(await ReadAdminPlacement(s,tx,id,ct) is null,"admin_placement_pending");
                await ExecuteAsync(s,"INSERT INTO WorldAdminPlacements(OperationId,TargetCharacterId,WorldId,ChannelId,MapId,InstanceId,X,Y,SourceOwnerEpoch,CreatedAt) VALUES(@operation,@character,@world,@channel,@map,@instance,@x,@y,@epoch,@now)",new{operation=receipt.OperationId.ToString("N"),character=id,world=location.WorldId,channel=location.ChannelId,map=effect.MapId,instance=effect.InstanceId.ToString("N"),x=effect.X,y=effect.Y,epoch,now},tx,ct);
            }
        }
    }
    public async Task<WorldAdminMobSeed[]> LoadWorldAdminMobSeedsAsync(MapLeaseFence fence,CancellationToken ct=default)
    {
        return await TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14ProjectionWorld(s,tx,fence.Location.WorldId,token);await ValidateMapLease(s,tx,now,fence,true,token);
            var rows=await ReadAsync(s,"SELECT * FROM WorldAdminMobSeeds WHERE "+P14MapWhere+" AND Status='Alive' ORDER BY SpawnId",P14MapArgs(fence.Location),tx,token);
            await ValidateMapLease(s,tx,await NowAsync(s,tx,token),fence,true,token);
            return rows.Select(r=>new WorldAdminMobSeed(Guid.Parse(r.Text("SpawnId")),Guid.Parse(r.Text("OperationId")),fence.Location,r.Int("TemplateId"),r.Int("X"),r.Int("Y"),r.Int("Ordinal"))).ToArray();
        },ct);
    }
    private async Task CommitAdminSpawnKill(DbSession s,DbTransaction tx,KillRewardCommand command,CancellationToken ct)
    {
        if(command.AdminSpawnId==Guid.Empty)return;
        Require(await ExecuteAsync(s,"UPDATE WorldAdminMobSeeds SET Status='Killed',Revision=Revision+1,KillRewardId=@reward WHERE SpawnId=@spawn AND Status='Alive' AND "+P14MapWhere+" AND TemplateId=@template",new{spawn=command.AdminSpawnId.ToString("N"),reward=command.KillRewardId.ToString("N"),world=command.Location.WorldId,channel=command.Location.ChannelId,map=command.Location.MapId,instance=command.Location.InstanceId.ToString("N"),template=command.MobId},tx,ct)==1,"admin_spawn_already_killed");
        int next=BossPhaseRules.Next(command.MobId);
        if(next!=0)
        {
            var seed=(await ReadAsync(s,"SELECT * FROM WorldAdminMobSeeds WHERE SpawnId=@id",new{id=command.AdminSpawnId.ToString("N")},tx,ct)).Single();
            int ordinal=seed.Int("Ordinal");
            await ExecuteAsync(s,"INSERT INTO WorldAdminMobSeeds(SpawnId,OperationId,WorldId,ChannelId,MapId,InstanceId,TemplateId,Ordinal,X,Y,Status,Revision,CreatedAt) VALUES(@spawn,@operation,@world,@channel,@map,@instance,@template,@ordinal,@x,@y,'Alive',1,@now)",new{spawn=WorldAdminSpawnId(Guid.Parse(seed.Text("OperationId")),next,ordinal).ToString("N"),operation=seed.Text("OperationId"),world=command.Location.WorldId,channel=command.Location.ChannelId,map=command.Location.MapId,instance=command.Location.InstanceId.ToString("N"),template=next,ordinal,x=seed.Int("X"),y=seed.Int("Y"),now=await NowAsync(s,tx,ct)},tx,ct);
        }
    }
    public Task<WorldAdminPlacement?> LoadWorldAdminPlacementAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14ProjectionWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var pending=await ReadAdminPlacement(s,tx,owner.CharacterId,token);
            if(pending is not null)Require(pending.Location.WorldId==location.WorldId&&pending.Location.ChannelId==location.ChannelId&&owner.OwnerEpoch>=pending.SourceOwnerEpoch,"admin_placement_owner_conflict");
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return pending;
        },ct);
    }
    public Task CompleteWorldAdminPlacementAsync(Guid operation,CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockP14World(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            var pending=await ReadAdminPlacement(s,tx,owner.CharacterId,token);
            if(pending is not null){Require(pending.OperationId==operation&&pending.Location==location,"admin_placement_destination_mismatch");await ExecuteAsync(s,"UPDATE WorldAdminPlacements SET CompletedAt=@now WHERE OperationId=@operation AND TargetCharacterId=@character AND CompletedAt IS NULL",new{now,operation=operation.ToString("N"),character=owner.CharacterId},tx,token);}
            await ValidateCombatOwner(s,tx,await NowAsync(s,tx,token),owner,location,token);return true;
        },ct);
    }
    private static async Task PrepareNormalAdminAdmission(DbSession s,DbTransaction tx,long now,string character,int world,int channel,CancellationToken ct)
    {
        var eventStart=await ReadAdminEventStart(s,tx,character,ct);
        if(eventStart is{Status:"Pending"})Require(eventStart.WorldId==world&&eventStart.ChannelId==channel,"admin_event_channel_mismatch");
        var pending=await ReadAdminPlacement(s,tx,character,ct);
        if(pending is null){await NormalAdminInstance(s,tx,character,world,channel,ct);return;}
        Require(pending.Location.WorldId==world&&pending.Location.ChannelId==channel,"admin_placement_channel_mismatch");
        Require(await ScalarAsync(s,"SELECT COUNT(*) FROM CharacterLeases WHERE CharacterId=@character AND LeaseUntil>@now",new{character,now},tx,ct)==0,"character_active");
        if(pending.Location.InstanceId!=Guid.Empty)Require(await ScalarAsync(s,"SELECT COUNT(*) FROM P14MapInstances WHERE InstanceId=@instance AND WorldId=@world AND ChannelId=@channel AND MapId=@map AND Active=1",new{instance=pending.Location.InstanceId.ToString("N"),world,channel,map=pending.Location.MapId},tx,ct)==1,"admin_instance_missing");
        await RememberMapChange(s,tx,character,pending.Location.MapId,ct);
        await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@character",new{character,map=pending.Location.MapId,x=pending.X,y=pending.Y},tx,ct);
    }
    private static async Task<Guid> NormalAdminInstance(DbSession s,DbTransaction tx,string character,int world,int channel,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT r.WorldId,r.ChannelId,r.MapId,r.InstanceId FROM CharacterRoutes r JOIN P14MapInstances i ON i.InstanceId=r.InstanceId AND i.Active=1 AND i.WorldId=r.WorldId AND i.ChannelId=r.ChannelId AND i.MapId=r.MapId JOIN Characters c ON c.CharacterId=r.CharacterId AND c.MapId=r.MapId WHERE r.CharacterId=@character",new{character},tx,ct);
        if(rows.Count==0)return Guid.Empty;
        Require(rows.Count==1&&rows[0].Int("WorldId")==world&&rows[0].Int("ChannelId")==channel,"admin_instance_channel_mismatch");return Guid.Parse(rows[0].Text("InstanceId"));
    }
    private static async Task ValidateNormalAdminAdmission(DbSession s,DbTransaction tx,string character,int world,int channel,MapLeaseFence? map,CancellationToken ct)
    {
        var pending=await ReadAdminPlacement(s,tx,character,ct);
        if(pending is not null){Require(map is not null&&pending.Location==map.Location,"admin_placement_destination_mismatch");return;}
        var instance=await NormalAdminInstance(s,tx,character,world,channel,ct);
        Require(instance==Guid.Empty||(map is not null&&map.Location.InstanceId==instance),"admin_instance_route_mismatch");
    }
}
