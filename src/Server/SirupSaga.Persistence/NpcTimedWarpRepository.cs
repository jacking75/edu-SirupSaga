using System.Data.Common;
using System.Security.Cryptography;
using System.Text;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private static Guid NpcTimedTransferId(Guid entry)=>new(SHA256.HashData(Encoding.UTF8.GetBytes($"npc-timed:{entry:N}:arrival"))[..16]);
    private static Task<List<Row>> NpcTimedRows(DbSession s,DbTransaction tx,string cid,CancellationToken ct)=>
        ReadAsync(s,"SELECT * FROM NpcTimedWarps WHERE CharacterId=@cid",new{cid},tx,ct);
    private static NpcTimedWarp NpcTimedOf(Row row)=>new(Guid.Parse(row.Text("EntryOperationId")),Guid.Parse(row.Text("TransferId")),row.Text("CharacterId"),
        row.Int("WorldId"),row.Int("ChannelId"),row.Int("TransitMapId"),row.Long("CreatedAt"),row.Long("Deadline"),
        new(row.Int("DestinationMapId"),row.Int("DestinationX"),row.Int("DestinationY")),row.Text("Status"),row.Long("OwnerEpoch"));
    private static async Task StoreNpcTimedWarp(DbSession s,DbTransaction tx,string characterId,Guid entryOperationId,
        NpcTimedWarpPlan plan,CombatOwner owner,CombatLocation location,long now,CancellationToken ct)
    {
        Require(entryOperationId!=Guid.Empty&&plan.RouteId=="alley-square"&&plan.TransitMapId==103020010&&
            plan.DurationMilliseconds==10000&&plan.Destination.MapId==103020020&&location.InstanceId==Guid.Empty,"npc_timed_plan_invalid");
        var previous=(await NpcTimedRows(s,tx,characterId,ct)).SingleOrDefault();
        Require(previous is null||previous.Text("Status") is "Arrived" or "Cancelled"||
            previous.Text("Status")=="Ready"&&location.MapId!=previous.Int("TransitMapId"),"npc_timed_active");
        await ExecuteAsync(s,"DELETE FROM NpcTimedWarps WHERE CharacterId=@characterId",new{characterId},tx,ct);
        await ExecuteAsync(s,"INSERT INTO NpcTimedWarps(CharacterId,EntryOperationId,TransferId,RouteId,WorldId,ChannelId,TransitMapId,DestinationMapId,DestinationX,DestinationY,CreatedAt,Deadline,Status,OwnerNodeId,OwnerEpoch) VALUES(@characterId,@entry,@transfer,@route,@world,@channel,@transit,@destination,@x,@y,@now,@deadline,'Pending',@node,@epoch)",
            new{characterId,entry=entryOperationId.ToString("N"),transfer=NpcTimedTransferId(entryOperationId).ToString("N"),route=plan.RouteId,
                world=location.WorldId,channel=location.ChannelId,transit=plan.TransitMapId,destination=plan.Destination.MapId,x=plan.Destination.X,y=plan.Destination.Y,
                now,deadline=checked(now+plan.DurationMilliseconds),node=owner.NodeId,epoch=owner.OwnerEpoch},tx,ct);
    }
    // 현재 owner의 도착/명시적 이탈 checkpoint만 정리한다. 과거 원래 ID Query는 이 함수를 호출하지 않는다.
    public Task<NpcTimedWarpSnapshot> LoadNpcTimedWarpAsync(CombatOwner owner,CombatLocation location,CancellationToken ct=default)
    {
        owner=Normalize(owner);ValidateLocation(location);
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,owner,location,token);
            var row=(await NpcTimedRows(s,tx,owner.CharacterId,token)).SingleOrDefault();
            if(row is null)return new NpcTimedWarpSnapshot(null,now);
            var value=NpcTimedOf(row);
            var character=(await ReadAsync(s,"SELECT MapId FROM Characters WHERE CharacterId=@cid",new{cid=owner.CharacterId},tx,token)).Single();
            if(value.Status is "Pending" or "Ready"&&value.WorldId==location.WorldId&&value.ChannelId==location.ChannelId&&
                location.InstanceId==Guid.Empty&&location.MapId!=value.TransitMapId&&character.Int("MapId")==location.MapId)
            {
                string status=value.Status=="Ready"&&location.MapId==value.Destination.MapId?"Arrived":"Cancelled";
                await ExecuteAsync(s,"UPDATE NpcTimedWarps SET Status=@status,OwnerNodeId=@node,OwnerEpoch=@epoch WHERE CharacterId=@cid AND EntryOperationId=@entry AND Status=@previous",
                    new{cid=owner.CharacterId,entry=value.EntryOperationId.ToString("N"),status,previous=value.Status,node=owner.NodeId,epoch=owner.OwnerEpoch},tx,token);
                value=value with{Status=status,OwnerEpoch=owner.OwnerEpoch};
            }
            now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,owner,location,token);
            return new NpcTimedWarpSnapshot(value,now);
        },ct);
    }
    public Task<NpcTimedWarpExecution> CompleteNpcTimedWarpAsync(NpcTimedWarpCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};ValidateLocation(command.Location);
        Require(command.EntryOperationId!=Guid.Empty&&command.Location.InstanceId==Guid.Empty&&
            (command.MapOwner is null||command.MapOwner.Location==command.Location),"npc_timed_command_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            var owner=command.Owner;var location=command.Location;
            await LockSocialWorld(s,tx,location.WorldId,token);await LockCombatOwner(s,tx,now,owner,location,token);
            now=await NowAsync(s,tx,token);
            if(command.MapOwner is not null)await ValidateMapLease(s,tx,now,command.MapOwner,true,token);
            var row=(await NpcTimedRows(s,tx,owner.CharacterId,token)).SingleOrDefault();Require(row is not null,"npc_timed_missing");
            var value=NpcTimedOf(row!);
            Require(value.EntryOperationId==command.EntryOperationId&&value.WorldId==location.WorldId&&value.ChannelId==location.ChannelId&&
                value.TransitMapId==location.MapId&&value.Status is "Pending" or "Ready","npc_timed_changed");
            Require(now>=value.Deadline,"npc_timed_not_due");
            if(value.Status=="Pending")
            {
                var prepared=await PrepareCombatAssets(s,tx,owner.CharacterId,command.ExpectedStatsRevision,command.Vitals,token);
                await WriteVitals(s,tx,owner.CharacterId,prepared.Vitals,token);
                await RememberMapChange(s,tx,owner.CharacterId,value.Destination.MapId,token);
                await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@cid",
                    new{cid=owner.CharacterId,map=value.Destination.MapId,x=value.Destination.X,y=value.Destination.Y},tx,token);
                await ExecuteAsync(s,"UPDATE NpcTimedWarps SET Status='Ready',OwnerNodeId=@node,OwnerEpoch=@epoch WHERE CharacterId=@cid AND EntryOperationId=@entry AND Status='Pending'",
                    new{cid=owner.CharacterId,entry=value.EntryOperationId.ToString("N"),node=owner.NodeId,epoch=owner.OwnerEpoch},tx,token);
                value=value with{Status="Ready",OwnerEpoch=owner.OwnerEpoch};
            }
            var assets=await LoadAssets(s,tx,owner.CharacterId,false,token);
            var completed=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,completed,owner,location,token);
            if(command.MapOwner is not null)await ValidateMapLease(s,tx,completed,command.MapOwner,true,token);
            return new NpcTimedWarpExecution(value,assets);
        },ct);
    }
    // 미확정 IO의 같은 작업만 현재 영수증을 찾는다. 공개 NPC Query는 이 함수를 호출하지 않는다.
    public Task<NpcTimedWarpExecution?> QueryNpcTimedWarpAsync(NpcTimedWarpCommand command,CancellationToken ct=default)
    {
        command=command with{Owner=Normalize(command.Owner)};
        ValidateLocation(command.Location);
        Require(command.EntryOperationId!=Guid.Empty&&command.Location.InstanceId==Guid.Empty&&
            (command.MapOwner is null||command.MapOwner.Location==command.Location),"npc_timed_command_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockSocialWorld(s,tx,command.Location.WorldId,token);await LockCombatOwner(s,tx,now,command.Owner,command.Location,token);
            now=await NowAsync(s,tx,token);
            if(command.MapOwner is not null)await ValidateMapLease(s,tx,now,command.MapOwner,true,token);
            var row=(await NpcTimedRows(s,tx,command.Owner.CharacterId,token)).SingleOrDefault();
            if(row is null||row.Text("Status")!="Ready"||row.Text("EntryOperationId")!=command.EntryOperationId.ToString("N"))return null;
            var value=NpcTimedOf(row);
            Require(value.WorldId==command.Location.WorldId&&value.ChannelId==command.Location.ChannelId,"npc_timed_changed");
            var assets=await LoadAssets(s,tx,command.Owner.CharacterId,false,token);
            now=await NowAsync(s,tx,token);await ValidateCombatOwner(s,tx,now,command.Owner,command.Location,token);
            if(command.MapOwner is not null)await ValidateMapLease(s,tx,now,command.MapOwner,true,token);
            return new NpcTimedWarpExecution(value,assets);
        },ct);
    }
    private static async Task PrepareNormalNpcTimedAdmission(DbSession s,DbTransaction tx,long now,string cid,int world,int channel,CancellationToken ct)
    {
        var row=(await NpcTimedRows(s,tx,cid,ct)).SingleOrDefault();if(row is null||row.Text("Status") is "Arrived" or "Cancelled")return;
        var value=NpcTimedOf(row);Require(value.WorldId==world&&value.ChannelId==channel,"npc_timed_channel_mismatch");
        var character=(await ReadAsync(s,"SELECT MapId FROM Characters WHERE CharacterId=@cid",new{cid},tx,ct)).Single();
        if(character.Int("MapId")!=value.TransitMapId&&character.Int("MapId")!=value.Destination.MapId)
        {
            await ExecuteAsync(s,"UPDATE NpcTimedWarps SET Status='Cancelled' WHERE CharacterId=@cid AND EntryOperationId=@entry",new{cid,entry=value.EntryOperationId.ToString("N")},tx,ct);
            return;
        }
        // 새 owner는 SQL 기한과 현재 durable 목적지를 다시 읽는다. 오프라인 시간을 새10초로 초기화하지 않는다.
        bool arrival=value.Status=="Ready"||now>=value.Deadline;
        var target=arrival?value.Destination:new NpcWarp(value.TransitMapId,0,300);
        await RememberMapChange(s,tx,cid,target.MapId,ct);
        await ExecuteAsync(s,"UPDATE Characters SET MapId=@map,X=@x,Y=@y,FixedX=NULL,FixedY=NULL,Revision=Revision+1 WHERE CharacterId=@cid",
            new{cid,map=target.MapId,x=target.X,y=target.Y},tx,ct);
        if(arrival)await ExecuteAsync(s,"UPDATE NpcTimedWarps SET Status='Arrived' WHERE CharacterId=@cid AND EntryOperationId=@entry",
            new{cid,entry=value.EntryOperationId.ToString("N")},tx,ct);
    }
}
