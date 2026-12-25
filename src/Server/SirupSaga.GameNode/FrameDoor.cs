using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using System.Collections.Concurrent;
using SirupSaga.Physics;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class DoorPoll{public long RetryAt;public Guid? Token;public MysticDoorPair[] Doors=[];}
    private sealed record DoorQuery(MysticDoorUseReceipt? Receipt);
    private readonly Dictionary<MapInstanceKey,DoorPoll> _doorMaps=[];
    private readonly ConcurrentDictionary<RuntimeSession,string> _doorFullKeys=new();
    private readonly Dictionary<Guid,(RuntimeSession Session,MysticDoorUseCommand Command,bool Query)> _doorRequests=[];
    private readonly Dictionary<Guid,RuntimeSession> _doorApplied=[];
    private void ForgetDoors(RuntimeSession session)
    {
        _doorFullKeys.TryRemove(session,out _);
        foreach(var id in _doorApplied.Where(pair=>ReferenceEquals(pair.Value,session)).Select(pair=>pair.Key).ToArray())_doorApplied.Remove(id);
    }
    private void InstallMysticDoor(MysticDoorPair door)
    {
        foreach(int map in new[]{door.SourceMapId,door.TownMapId})
        {
            var key=new MapInstanceKey(door.WorldId,door.ChannelId,map,Guid.Empty);
            if(!_doorMaps.TryGetValue(key,out var poll))_doorMaps.Add(key,poll=new());
            poll.Token=null;poll.RetryAt=0;poll.Doors=[..poll.Doors.Where(old=>old.OwnerCharacterId!=door.OwnerCharacterId),door];
        }
    }
    private MysticDoorPlacement DoorPlacement(CombatFighter fighter)
    {
        if(!_content.Abilities.Definition(2311002).Executable)throw new AbilityException("ability_data_missing");
        var source=_content.Preview().Maps.Single(m=>m.MapId==fighter.MapKey.MapId);
        int target=source.Rules?.ReturnMapId??100000000;
        var town=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==target);
        var portal=town?.Portals.FirstOrDefault(p=>p.Kind=="town"||p.Id=="sp")??town?.Portals.FirstOrDefault();
        if(fighter.MapKey.InstanceId!=Guid.Empty||target==source.MapId||portal is null||town is null||!DoorLandingValid(town,portal.X,portal.Y)||!DoorLandingValid(source,fighter.X,fighter.Y))
            throw new AbilityException("ability_door_destination_invalid");
        return new(fighter.X,fighter.Y,target,portal.X,portal.Y);
    }
    private static bool DoorLandingValid(MapContent map,int x,int y)
    {
        try
        {
            var world=PhysicsWorld.FromMap(map);
            if(x<map.Bounds.X+world.HalfWidth||x>map.Bounds.X+map.Bounds.Width-world.HalfWidth||y<map.Bounds.Y+world.Height||y>map.Bounds.Y+map.Bounds.Height)return false;
            var state=PhysicsEngine.CreateState(world,x,y);return state.FootholdId>0&&state.X==(long)x*256&&state.Y==(long)y*256;
        }
        catch(PhysicsException){return false;}
    }
    private void AcceptDoor(RuntimeSession session,DoorUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch)||session.TransferFrozen)return;
        var fighter=session.Fighter!;
        if(request.Action==2){_doorFullKeys.TryRemove(session,out _);return;}
        if(request.OperationId==Guid.Empty||request.DoorInstanceId==Guid.Empty){DoorReply(session,request.OperationId,request.DoorInstanceId,false,"door_invalid","Rejected");return;}
        if(_doorRequests.TryGetValue(request.OperationId,out var previous))
        {bool same=ReferenceEquals(previous.Session,session)&&previous.Command.DoorInstanceId==request.DoorInstanceId;DoorReply(session,request.OperationId,request.DoorInstanceId,false,same?"Pending":"door_payload_conflict",same?"Pending":"Rejected");return;}
        if(session.AssetOperation is not null||request.Action==0&&fighter.Dead||fighter.DeathId is not null||fighter.AbilityContact is not null||fighter.AbilityHitRecovery is not null||fighter.AbilityComboHit is not null||fighter.AbilityDropHit is not null||NpcTransitionPending(session))
        {DoorReply(session,request.OperationId,request.DoorInstanceId,false,"AssetBusy","Rejected");return;}
        var command=new MysticDoorUseCommand(request.OperationId,request.DoorInstanceId,Owner(session),Location(fighter.MapKey),fighter.X,fighter.Y,
            new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,fighter.Inventory!.Revision,fighter.Abilities.SkillRevision,fighter.Abilities.EffectRevision);
        bool query=request.Action==1;
        _doorRequests.Add(request.OperationId,(session,command,query));
        Reserve(new(request.OperationId,"door",[Participant(session)],async()=>query?new DoorQuery(await _repository.FindMysticDoorUseAsync(command)):(object)await _repository.UseMysticDoorAsync(command),
            async()=>query?new DoorQuery(await _repository.FindMysticDoorUseAsync(command)):(object?)await _repository.FindMysticDoorUseAsync(command)){Map=fighter.MapKey});
    }
    private void DoorReply(RuntimeSession session,Guid id,Guid door,bool accepted,string code,string status)
    {
        session.Results.Add((PacketId.DoorResult,0,new DoorResult{OperationId=id,DoorInstanceId=door,Accepted=accepted,Code=code,Status=status,
            MapId=session.Fighter!.MapKey.MapId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease!.OwnerEpoch,ServerTick=_tick}));
        _doorFullKeys.TryRemove(session,out _);
    }
    private void RejectDoorOperation(AssetOperation operation,string code)
    {
        if(_doorRequests.Remove(operation.Id,out var request)&&Matching(operation.Participants[0],operation.Id))
        {
            DoorReply(request.Session,operation.Id,request.Command.DoorInstanceId,false,code,"Rejected");
            if(code=="lease_lost"){request.Session.LeaseFailed=true;request.Session.Closing=true;CloseSocketSession(request.Session);}
        }
    }
    private bool TryApplyDoorOperation(AssetOperation operation,object receipt)
    {
        if(operation.Kind!="door")return false;
        if(!_doorRequests.Remove(operation.Id,out var request))return true;
        var session=request.Session;var participant=operation.Participants[0];
        if(!Matching(participant,operation.Id))return true;
        if(receipt is DoorQuery{Receipt:null}){DoorReply(session,operation.Id,request.Command.DoorInstanceId,false,"NotFound","NotFound");return true;}
        var result=receipt is DoorQuery query?query.Receipt!:receipt as MysticDoorUseReceipt;
        if(result is null)return true;
        ApplyAssetCharacter(session,result.Character,operation.Id,"door");
        if(!request.Query&&_doorApplied.TryAdd(operation.Id,session)&&session.Fighter!.MapKey.MapId==result.SourceMapId&&result.Character.BaseState.MapId==result.MapId)
        {
            QueueNpcClose(session);
            if(!BeginAssetTransfer(session,operation.Id,result.MapId,result.X,result.Y))
            {
                session.Movement!.ResetForTransition(result.MapId,result.X,result.Y);var physical=session.Movement.State;
                session.Character=session.Character! with{MapId=result.MapId,X=physical.X/256,Y=physical.Y/256,FixedX=physical.X,FixedY=physical.Y};
                var projection=session.Projection!;_world.Relocate(projection,result.MapId,session.Character.X,session.Character.Y);projection.NeedsBaseline=true;
                participant.Fighter.ResetMap(projection.Handle,session.Character.X,session.Character.Y);participant.Fighter.MapKey=projection.Key;
                SynchronizeTopology();SetSection(session,_world.Section(projection));
            }
        }
        DoorReply(session,operation.Id,result.DoorInstanceId,true,request.Query||result.Replayed?"Replay":"Accepted","Committed");
        return true;
    }
    private void AdminDoors()
    {
        foreach(var key in _sessions.Values.Where(s=>!s.Closing&&s.Lease is not null&&s.Fighter is not null).Select(s=>s.Fighter!.MapKey).Distinct())
        {
            if(!_doorMaps.TryGetValue(key,out var poll))_doorMaps.Add(key,poll=new());
            if(poll.Token is not null||Environment.TickCount64<poll.RetryAt)continue;
            poll.RetryAt=Environment.TickCount64+500;var context=new IoContext(Guid.Empty,1,0,Guid.NewGuid());poll.Token=context.RequestToken;
            if(!_io.Begin(context,()=>_repository.LoadMysticDoorsAsync(Location(key)),completion=>
            {if(poll.Token!=completion.Context.RequestToken)return;poll.Token=null;if(completion.Result is MysticDoorPair[] doors)poll.Doors=doors;}))poll.Token=null;
        }
    }
    private void CollectDoorOutputs(RuntimeSession session)
    {
        // 공개 생성물 전환 전에는 기존 PacketBody의 등록 범위를 넘는 출력을 만들지 않는다.
        if(session.Lease is null||session.Fighter is not{} fighter||session.Projection?.NeedsBaseline!=false)return;
        long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var members=_social.TryGetValue(session,out var social)?social.Projection?.PartyMembers.Select(m=>m.CharacterId).ToHashSet():null;
        var views=(_doorMaps.GetValueOrDefault(fighter.MapKey)?.Doors??[]).Where(door=>door.ExpiresAt>now)
            .OrderBy(door=>Math.Abs((long)(door.SourceMapId==fighter.MapKey.MapId?door.SourceX:door.TownX)-fighter.X)).ThenBy(door=>door.InstanceId).Take(128)
            .Select(door=>new DoorView{InstanceId=door.InstanceId,OwnerCharacterId=Guid.Parse(door.OwnerCharacterId),MapId=fighter.MapKey.MapId,
                CanUse=Guid.Parse(door.OwnerCharacterId)==session.Binding.CharacterId||members?.Contains(Guid.Parse(door.OwnerCharacterId))==true,
                X=door.SourceMapId==fighter.MapKey.MapId?door.SourceX:door.TownX,Y=door.SourceMapId==fighter.MapKey.MapId?door.SourceY:door.TownY,
                TargetMapId=door.SourceMapId==fighter.MapKey.MapId?door.TownMapId:door.SourceMapId,ExpiresAt=door.ExpiresAt}).ToArray();
        string key=session.WorldBaseline+":"+string.Join(';',views.Select(v=>v.InstanceId+":"+v.ExpiresAt+":"+v.CanUse));
        if(_doorFullKeys.GetValueOrDefault(session)==key)return;_doorFullKeys[session]=key;
        session.Results.Add((PacketId.DoorFull,0,new DoorFull{Doors=views,WorldId=fighter.MapKey.WorldId,ChannelId=fighter.MapKey.ChannelId,MapId=fighter.MapKey.MapId,
            InstanceId=fighter.MapKey.InstanceId,BaselineId=session.WorldBaseline,SessionGeneration=session.Binding.SessionGeneration,OwnerEpoch=session.Lease.OwnerEpoch,ServerTick=_tick}));
    }
}
