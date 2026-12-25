using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed record LocalPortalWork(RuntimeSession Session,LocalPortalCommand Command);
    private readonly Dictionary<Guid,LocalPortalWork> _localPortalWorks=[];
    private void AcceptLocalPortal(RuntimeSession session,PortalUse request)
    {
        var fighter=session.Fighter!;
        if(request.IntentId==Guid.Empty||request.PortalId.Length is <1 or >64)
        {LocalPortalReply(session,request.IntentId,false,"InvalidPortal");return;}
        if(_assetOperations.TryGetValue(request.IntentId,out var pending))
        {
            bool same=_localPortalWorks.TryGetValue(request.IntentId,out var queued)&&queued.Session==session&&
                queued.Command.PortalId==request.PortalId&&queued.Command.OriginalMapId==request.MapId;
            if(!same)LocalPortalReply(session,request.IntentId,false,"PortalIntentConflict");return;
        }
        if(_localPortalWorks.Values.Any(work=>work.Session==session))
        {LocalPortalReply(session,request.IntentId,false,"PortalBusy");return;}
        if(session.AssetOperation is not null||fighter.DeathId is not null||fighter.AbilityContact is not null||fighter.AbilityHitRecovery is not null||
            fighter.AbilityComboHit is not null||fighter.AbilityDropHit is not null||HasUnresolvedKill(fighter)||HasNpcClose(session)||NpcTransitionPending(session)||HasSocialPending(session)||HasRoomPending(session)||HasCommunityPending(session))
        {LocalPortalReply(session,request.IntentId,false,"AssetBusy");return;}
        var source=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==request.MapId);
        var portal=source?.Portals.SingleOrDefault(p=>p.Id==request.PortalId);
        bool scripted=portal?.Kind=="script",baselineMatches=request.BaselineId==session.WorldBaseline;
        var command=new LocalPortalCommand(request.IntentId,Owner(session),Location(fighter.MapKey),request.PortalId,request.MapId,
            session.Character!,fighter.Inventory!.Revision,portal?.TargetMapId??fighter.MapKey.MapId,portal?.X??0,portal?.Y??0,scripted?new(portal!.Id,portal.X,portal.Y):null);
        _localPortalWorks.Add(request.IntentId,new(session,command));
        async Task<object> Execute()
        {
            var known=await _repository.QueryLocalPortalAsync(command);
            if(known is not null)return known;
            if(!baselineMatches)throw new PersistenceException("WrongBaseline");
            if(portal is null)throw new PersistenceException("UnknownPortal");
            if(portal.Kind=="event-box")throw new PersistenceException("event_box_action_required");
            if(command.Source.MapId!=request.MapId||command.Checkpoint.Hp<=0)throw new PersistenceException("portal_wrong_map");
            int x=command.Checkpoint.X,y=command.Checkpoint.Y;
            if(Math.Abs((long)x-portal.X)>(scripted?100:48)||Math.Abs((long)y-portal.Y)>(scripted?100:72))throw new PersistenceException("PortalTooFar");
            ScriptPortalDestination? rule=scripted?await _repository.ResolveScriptPortalAsync(command.Owner,command.Source,command.Script!,x,y):null;
            int mapId=rule?.MapId??portal.TargetMapId;string targetId=rule?.PortalId??portal.TargetPortal;
            var target=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==mapId);
            var landing=target?.Portals.SingleOrDefault(p=>p.Id==targetId);
            if(landing is null)throw new PersistenceException("target_portal_missing");
            return await _repository.ExecuteLocalPortalAsync(command with{TargetMapId=mapId,TargetX=landing.X,TargetY=landing.Y});
        }
        Reserve(new(request.IntentId,"local-portal",[Participant(session)],Execute,
            async()=>await _repository.QueryLocalPortalAsync(command)){Map=fighter.MapKey});
    }
    private void LocalPortalReply(RuntimeSession session,Guid operation,bool accepted,string code)
    {
        if(session.PortalRejections.Count<4)
            session.PortalRejections.Add(new(operation,accepted,code,session.Movement!.MapId,session.Movement.State));
    }
    private void RejectLocalPortal(AssetOperation operation,string code)
    {
        if(_localPortalWorks.Remove(operation.Id,out var work)&&Matching(operation.Participants[0],operation.Id))
            LocalPortalReply(work.Session,operation.Id,false,code);
    }
    private bool ApplyLocalPortal(AssetOperation operation,object value)
    {
        if(operation.Kind!="local-portal")return false;
        if(!_localPortalWorks.Remove(operation.Id,out var work)||!Matching(operation.Participants[0],operation.Id))return true;
        if(value is not LocalPortalExecution receipt)return true;
        var session=work.Session;ApplyAssetCharacter(session,receipt.Character,operation.Id,"portal");session.InventoryNeedsFull=true;
        if(!receipt.Receipt.Replayed)
        {
            int map=receipt.Receipt.TargetMapId,x=receipt.Receipt.TargetX,y=receipt.Receipt.TargetY;
            session.Movement!.ResetForTransition(map,x,y);var physical=session.Movement.State;var projection=session.Projection!;
            session.Character=session.Character! with{MapId=map,X=physical.X/256,Y=physical.Y/256,FixedX=physical.X,FixedY=physical.Y};
            _world.Relocate(projection,map,session.Character.X,session.Character.Y);projection.NeedsBaseline=true;
            session.Fighter!.ResetMap(projection.Handle,session.Character.X,session.Character.Y);session.Fighter.MapKey=projection.Key;
            SynchronizeTopology();SetSection(session,_world.Section(projection));
        }
        LocalPortalReply(session,operation.Id,true,receipt.Receipt.Replayed?"Replay":"Accepted");
        return true;
    }
}
