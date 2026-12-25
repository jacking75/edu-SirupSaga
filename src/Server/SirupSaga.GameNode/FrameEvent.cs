using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class EventSession
    {
        public EventCheckpoint? Checkpoint;
        public Guid? PollToken=null;
        public long NextPoll;
        public bool NeedsFull=true;
        public Guid? DepartureOperation;
        public Guid LastOperationId;
        public Guid? CheckedBoxExit;
        public bool BoxExitResolved;
        public readonly List<EventResult> Replies=[];
    }
    private sealed record EventSemantic(Guid OperationId,int Action,int Kind,Guid EventId,long Generation,long Revision,int ActorSlot,int ActorGeneration,int Answer,string RouteId="");
    private sealed record EventWork(EventSemantic Semantic,RuntimeSession Requester,Guid EventId,bool Enter,TransferUse? Portal=null,TransferDestination? PortalDestination=null,TransferDestination? BoxDestination=null);
    private readonly Dictionary<RuntimeSession,EventSession> _eventSessions=[];
    private readonly Dictionary<Guid,EventWork> _eventWorks=[];
    private EventSession EventState(RuntimeSession session)
    {if(!_eventSessions.TryGetValue(session,out var state))_eventSessions[session]=state=new();return state;}
    private static EventActor CaptureEventActor(FrameRuntime runtime,RuntimeSession session)=>new(runtime.Owner(session),Location(session.Fighter!.MapKey),
        session.Fighter.StatsRevision,session.Fighter.Inventory!.Revision,new(session.Fighter.Stats.Hp,session.Fighter.Stats.Mp));
    private bool EventBusy(RuntimeSession session)=>session.AssetOperation is not null || session.PendingIo is not null || session.TransferFrozen ||
        session.Lease is null || session.LeaseFailed || session.Fighter is not {} fighter || fighter.AbilityContact is not null ||
        fighter.AbilityHitRecovery is not null || fighter.AbilityComboHit is not null || fighter.AbilityDropHit is not null || fighter.DeathId is not null || HasSocialPending(session) ||
        HasNpcClose(session) || NpcTransitionPending(session);
    private void EventReply(RuntimeSession session,Guid id,bool accepted,string code,EventCheckpoint? checkpoint=null)
    {
        var state=EventState(session);if(state.Replies.Count>=8)return;
        state.Replies.Add(new(){OperationId=id,Accepted=accepted,Code=code,EventId=checkpoint?.State.EventId??Guid.Empty,
            InstanceGeneration=checkpoint?.State.Generation??0,StageRevision=checkpoint?.State.Revision??0});state.NeedsFull=true;
    }
    private static int EventEntryNpc(PartyEventKind kind)=>kind switch{PartyEventKind.Alley=>9020000,PartyEventKind.ToyCastle=>2040034,PartyEventKind.AbandonedMine=>2030008,PartyEventKind.ShadowLordEasy=>BalrogEventRules.EntryNpc,_=>0};
    private static int EventEntryNpcMap(PartyEventKind kind)=>kind switch{PartyEventKind.Alley=>103000000,PartyEventKind.ToyCastle=>922010000,PartyEventKind.AbandonedMine=>211042300,PartyEventKind.ShadowLordEasy=>BalrogEventRules.EntryMap,_=>0};
    private static bool EventNpc(int npc)=>npc is 9020000 or 9020001 or 9020002 or 2030008 or 2032002 or 9103003 or BalrogEventRules.EntryNpc or >=2040034 and <=2040045;
    private static int StageNpc(PartyEventKind kind,int map)=>kind switch
    {PartyEventKind.Alley=>9020001,PartyEventKind.AbandonedMine=>2032002,PartyEventKind.ToyCastle=>2040035+(map-922010000)/100,_=>0};
    private RuntimeSession? CurrentEventCharacter(Guid id)=>_sessions.Values.Where(session=>session.Binding.CharacterId==id &&
        session.Lease is not null && !session.LeaseFailed).MaxBy(session=>session.Lease!.OwnerEpoch);
    private RuntimeSession[] EventMembers(EventCheckpoint checkpoint)=>checkpoint.State.Members.Select(CurrentEventCharacter)
        .Where(session=>session?.Fighter?.MapKey.InstanceId==checkpoint.State.EventId).Cast<RuntimeSession>().OrderBy(session=>session.Binding.CharacterId).ToArray();
    private void ReserveEvent(EventWork work,RuntimeSession[] participants,Func<Task<object>> apply,Func<Task<object?>>? find=null)
    {
        Guid requesterId=work.Requester.Binding.CharacterId;
        var requesterOwner=Owner(work.Requester);var requesterLocation=Location(work.Requester.Fighter!.MapKey);
        _eventWorks.Add(work.Semantic.OperationId,work);
        Reserve(new(work.Semantic.OperationId,"event",participants.Select(Participant).ToArray(),apply,
            find??(async()=>
            {
                if(work.Semantic.Action==10 && await _repository.QueryWorldReactorAsync(work.Semantic.OperationId,requesterOwner,requesterLocation) is {} reactor)return reactor;
                var execution=await _repository.QueryEventOperationAsync(work.Semantic.OperationId);
                if(execution is not null && !execution.Characters.Any(character=>character.CharacterId==requesterId))
                    throw new PersistenceException("event_operation_forbidden");
                return execution;
            })){Map=work.Requester.Fighter!.MapKey});
    }
    private async Task<CoordinatorFence> EventCoordinator(int world)=>await _coordinatorClient.PostAsync<CoordinatorFence>(_coordinatorBase,
        "/internal/coordinator/fence",new{worldId=world})??throw new IOException("coordinator_fence_missing");
    private void AcceptEvent(RuntimeSession session,EventUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var intent=request.Intent;var semantic=new EventSemantic(intent.OperationId,intent.Action,intent.Kind,intent.EventId,intent.InstanceGeneration,
            intent.StageRevision,intent.ActorSlot,intent.ActorGeneration,intent.Answer);
        if(_content.Events is null || _nodeMembership?.Enabled!=true){EventReply(session,intent.OperationId,false,"event_unavailable");return;}
        if(intent.Action==4){AcceptReactor(session,intent);return;}
        if(intent.Action==5){AcceptWorldNpc(session,intent);return;}
        if(intent.Action is 6 or 7){AcceptBoat(session,intent);return;}
        if(intent.Action==8){AcceptEventBox(session,intent);return;}
        if(intent.OperationId==Guid.Empty || intent.DropId!=Guid.Empty || intent.ItemId!=0 || intent.Quantity!=0 || intent.RouteId.Length!=0 || intent.Action is <0 or >3)
        {EventReply(session,intent.OperationId,false,"event_input_invalid");return;}
        if(_assetOperations.TryGetValue(intent.OperationId,out _))
        {EventReply(session,intent.OperationId,false,_eventWorks.TryGetValue(intent.OperationId,out var existing)&&existing.Semantic==semantic?"Pending":"event_payload_conflict");return;}
        if(EventBusy(session)||session.Fighter!.Dead){EventReply(session,intent.OperationId,false,"event_busy");return;}
        if(intent.Action is 0 or 1 or 2 && SocialState(session).Projection is null)
        {EventReply(session,intent.OperationId,false,"event_social_loading");return;}
        if(intent.Action==0){EnterEvent(session,semantic);return;}
        var checkpoint=EventState(session).Checkpoint;
        if(checkpoint is null || checkpoint.State.EventId!=intent.EventId || checkpoint.State.Generation!=intent.InstanceGeneration || checkpoint.State.Revision!=intent.StageRevision ||
            !checkpoint.State.Members.Contains(session.Binding.CharacterId) || checkpoint.InstanceOwner.Owner!=_nodeMembership.Identity)
        {EventReply(session,intent.OperationId,false,"event_checkpoint_changed",checkpoint);return;}
        var members=EventMembers(checkpoint);
        if(members.Length!=checkpoint.State.Members.Length || members.Any(EventBusy))
        {EventReply(session,intent.OperationId,false,"event_members_busy",checkpoint);return;}
        if(intent.Action!=3 && (!NpcCurrentActor(session,intent.ActorSlot,intent.ActorGeneration,out var npc) || npc!=StageNpc(checkpoint.State.Kind,request.MapId)))
        {EventReply(session,intent.OperationId,false,"event_npc_out_of_range",checkpoint);return;}
        if(intent.Action==3 && (intent.Answer is <0 or >1 || intent.Answer==1 &&
            (checkpoint.State.Kind!=PartyEventKind.ToyCastle || !checkpoint.State.BonusStarted || request.MapId!=922011000 ||
             !NpcCurrentActor(session,intent.ActorSlot,intent.ActorGeneration,out var exitNpc) || exitNpc!=2040045)))
        {EventReply(session,intent.OperationId,false,"event_bonus_exit_invalid",checkpoint);return;}
        var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
        var fence=new PartyEventFence(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision);
        long partyRevision=SocialState(session).Projection?.Revision??0;
        int mapId=request.MapId;
        int[] occupants=[];
        if(intent.Action==1)
        {
            try
            {
                var stage=EventPuzzleRules.Requirement(checkpoint.State.Kind,mapId);
                if(stage.Areas>0)occupants=_content.Events.CountOccupants(checkpoint.State,mapId,members.Select(member=>new EventMemberPosition(
                    member.Binding.CharacterId,member.Binding.WorldId,member.Binding.ChannelId,member.Fighter!.MapKey.MapId,member.Fighter.MapKey.InstanceId,member.Fighter.X,member.Fighter.Y,member.Fighter.Stats.Hp)).ToArray());
            }
            catch(InvalidDataException error){EventReply(session,intent.OperationId,false,error.Message,checkpoint);return;}
        }
        ReserveEvent(new(semantic,session,checkpoint.State.EventId,false),members,async()=>
        {
            var coordinator=await EventCoordinator(session.Binding.WorldId);
            if(intent.Action==3)return await _repository.LeaveEventAsync(new(intent.OperationId,coordinator,checkpoint.InstanceOwner,fence,session.Binding.CharacterId,actors,intent.Answer==1));
            if(intent.Action==2)return await _repository.ClaimEventPersonalRewardAsync(new(intent.OperationId,coordinator,checkpoint.InstanceOwner,fence,partyRevision,
                (EventPersonalRewardKind)intent.Answer,actors.Single(actor=>Guid.Parse(actor.Owner.CharacterId)==session.Binding.CharacterId),actors));
            return await _repository.ClearEventStageAsync(new(intent.OperationId,coordinator,checkpoint.InstanceOwner,fence,partyRevision,session.Binding.CharacterId,mapId,actors,occupants),_content.Combat);
        });
    }
    private void EnterEvent(RuntimeSession session,EventSemantic input,bool trustedAdmin=false)
    {
        var kind=(PartyEventKind)input.Kind;
        if(!Enum.IsDefined(kind)||input.EventId!=Guid.Empty || input.Generation!=0 || input.Revision!=0 || input.Answer!=0 ||
            session.Fighter!.MapKey.InstanceId!=Guid.Empty || session.Fighter.MapKey.MapId!=EventEntryNpcMap(kind) ||
            !trustedAdmin && (!NpcCurrentActor(session,input.ActorSlot,input.ActorGeneration,out var npc) || npc!=EventEntryNpc(kind)))
        {EventReply(session,input.OperationId,false,"event_entry_invalid");return;}
        var social=SocialState(session).Projection;
        if(social is null || social.PartyId==Guid.Empty || social.LeaderCharacterId!=session.Binding.CharacterId)
        {EventReply(session,input.OperationId,false,"event_leader_required");return;}
        var members=social.PartyMembers.Select(member=>CurrentEventCharacter(member.CharacterId) is {Closing:false} candidate && candidate.Projection?.Key==session.Projection!.Key?candidate:null).ToArray();
        if(members.Any(member=>member is null) || members.Cast<RuntimeSession>().Any(EventBusy))
        {EventReply(session,input.OperationId,false,"event_party_location");return;}
        var players=members.Cast<RuntimeSession>().OrderBy(member=>member.Binding.CharacterId).ToArray();
        try{_=EventRules.Start(input.OperationId,1,kind,session.Binding.CharacterId,players.Select(member=>new PartyEventMember(member.Binding.CharacterId,member.Fighter!.Stats.Level,member.Binding.WorldId,member.Binding.ChannelId,member.Fighter.MapKey.MapId,Guid.Empty)).ToArray(),DateTimeOffset.UtcNow.ToUnixTimeMilliseconds());}
        catch(InvalidDataException error){EventReply(session,input.OperationId,false,error.Message);return;}
        var actors=players.Select(member=>CaptureEventActor(this,member)).ToArray();
        Guid eventId=input.OperationId;_nodeMembership!.PinInstance(eventId);
        MapLeaseFence? instanceOwner=null;
        ReserveEvent(new(input,session,eventId,true),players,async()=>
        {
            var coordinator=await EventCoordinator(session.Binding.WorldId);
            if(instanceOwner is null)
            {
                foreach(var map in EventRules.Maps(kind))
                {
                    var lease=await _repository.AcquireMapLeaseAsync(_nodeMembership.Identity,new(session.Binding.WorldId,session.Binding.ChannelId,map,eventId));
                    _nodeMembership.Track(lease);if(map==EventRules.EntryMap(kind))instanceOwner=lease.Fence;
                }
            }
            return await _repository.StartEventAsync(new(input.OperationId,coordinator,instanceOwner!,eventId,1,kind,social.PartyId,social.Revision,session.Binding.CharacterId,actors));
        });
    }
    private bool ApplyEventReceipt(AssetOperation operation,object receipt)
    {
        if(operation.Kind!="event")return false;
        if(receipt is not EventExecution execution || !_eventWorks.TryGetValue(operation.Id,out var work))return false;
        var checkpoint=execution.Checkpoint;
        foreach(var participant in operation.Participants.Where(participant=>Matching(participant,operation.Id)))
        {
            var session=participant.Session;var state=EventState(session);
            if(state.Checkpoint is null || state.Checkpoint.State.EventId==checkpoint.State.EventId &&
                (checkpoint.State.Generation>state.Checkpoint.State.Generation || checkpoint.State.Generation==state.Checkpoint.State.Generation && checkpoint.State.Revision>=state.Checkpoint.State.Revision))state.Checkpoint=checkpoint;
            state.LastOperationId=operation.Id;state.NeedsFull=true;state.NextPoll=0;
            if(execution.Characters.SingleOrDefault(value=>value.CharacterId==session.Binding.CharacterId) is {} current)
            {ApplyAssetCharacter(session,current.Assets,operation.Id,"event");session.InventoryNeedsFull=true;}
            session.InventoryOperationId=operation.Id;AbilityState(session).OperationId=operation.Id;AbilityState(session).NeedsFull=true;
            if(state.DepartureOperation==operation.Id)state.DepartureOperation=null;
            if(work.Enter && !session.Closing)StartEventPlacement(session,checkpoint,EventRules.EntryMap(checkpoint.State.Kind),checkpoint.State.EventId,"enter");
            if(execution.Applied && work.BoxDestination is {} box && ReferenceEquals(session,work.Requester) && !session.Closing)
                ApplyEventBoxPlacement(session,operation.Id,box);
            if(work.Semantic.Action==1 && LudiBonusPlacementPending(session,checkpoint))
                StartEventPlacement(session,checkpoint,922011000,checkpoint.State.EventId,"toy-castle-bonus");
            foreach(var reward in (execution.PersonalRewards??[]).Where(value=>work.Semantic.Action==2 && value.CharacterId==work.Requester.Binding.CharacterId && value.CharacterId==session.Binding.CharacterId && value.DestinationMapId!=0 &&
                !execution.Exits.Any(exit=>exit.CharacterId==value.CharacterId && !exit.Acknowledged)))
                if(!session.Closing)StartEventPlacement(session,checkpoint,reward.DestinationMapId,checkpoint.State.EventId,"reward-"+reward.Kind);
            var exit=execution.Exits.SingleOrDefault(value=>value.CharacterId==session.Binding.CharacterId && !value.Acknowledged);
            if(exit is not null)
            {
                if(session.Closing)session.Character=session.Character! with{MapId=exit.MapId,X=0,Y=300,FixedX=null,FixedY=null};
                else StartEventPlacement(session,checkpoint,exit.MapId,Guid.Empty,"exit");
            }
        }
        if(checkpoint.State.Finished)_nodeMembership!.UnpinInstance(checkpoint.State.EventId);
        if(work.Portal is {} portal && work.PortalDestination is {} destination && !work.Requester.Closing)
        {_transfers[work.Requester]=new(){Intent=portal,Destination=destination};TransferReply(work.Requester,portal.TransferId,false,"Pending","Pending");}
        EventReply(work.Requester,operation.Id,true,execution.Receipt.Code,checkpoint);return true;
    }
    private void StartEventPlacement(RuntimeSession session,EventCheckpoint checkpoint,int mapId,Guid instance,string reason)
    {
        if(session.Projection is null || session.Projection.Key.MapId==mapId && session.Projection.Key.InstanceId==instance)return;
        Guid id=new(System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes($"event:{checkpoint.State.EventId:N}:{checkpoint.State.Generation}:{session.Binding.CharacterId:N}:{reason}"))[..16]);
        QueueNpcClose(session);BeginAssetTransfer(session,id,mapId,0,300,instance);
    }
    private bool LudiBonusPlacementPending(RuntimeSession session,EventCheckpoint checkpoint)=>
        !session.Closing && checkpoint.Status=="Active" && !checkpoint.State.Finished && checkpoint.State.Kind==PartyEventKind.ToyCastle &&
        checkpoint.State.BonusStarted && checkpoint.State.ClearedMaps.Contains(922010900) &&
        checkpoint.InstanceOwner.Owner==_nodeMembership?.Identity && checkpoint.State.Members.Contains(session.Binding.CharacterId) &&
        DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<checkpoint.State.Deadline &&
        session.Projection is {} projection && projection.Key.InstanceId==checkpoint.State.EventId && projection.Key.MapId==922010900 && !HasTransferPending(session);
    private void RejectEventOperation(AssetOperation operation,string code)
    {
        if(!_eventWorks.TryGetValue(operation.Id,out var work))return;
        if(work.Enter)_nodeMembership?.UnpinInstance(work.EventId);
        if(work.Portal is {} portal)TransferReply(work.Requester,portal.TransferId,false,code,"Rejected");
        EventReply(work.Requester,operation.Id,false,code,EventState(work.Requester).Checkpoint);
        foreach(var participant in operation.Participants)if(EventState(participant.Session).DepartureOperation==operation.Id)EventState(participant.Session).DepartureOperation=null;
    }
    private void ForgetEventOperation(Guid id)=>_eventWorks.Remove(id);
    private void ForgetEvent(RuntimeSession session){_eventSessions.Remove(session);_boatSessions.Remove(session);}
    private bool TryEventPortal(RuntimeSession session,TransferUse request)
    {
        var map=_content.Preview().Maps.Single(value=>value.MapId==session.Fighter!.MapKey.MapId);
        var portal=map.Portals.SingleOrDefault(value=>value.Id==request.PortalId);
        if(portal?.Kind=="spawn"){TransferReply(session,request.TransferId,false,"spawn_portal_forbidden","Rejected");return true;}
        if(portal?.Kind=="event-box" || map.MapId==LudiBoxRules.MapId && portal?.TargetMapId==922010700)
        {TransferReply(session,request.TransferId,false,"event_box_action_required","Rejected");return true;}
        if(portal?.Kind!="event")return false;
        var checkpoint=EventState(session).Checkpoint;
        if(checkpoint is null || checkpoint.Status!="Active" || checkpoint.InstanceOwner.Owner!=_nodeMembership?.Identity ||
            session.Projection!.Key.InstanceId!=checkpoint.State.EventId || request.TargetChannelId!=session.Binding.ChannelId ||
            request.TargetMapId!=0 && request.TargetMapId!=portal.TargetMapId ||
            Math.Abs((long)session.Fighter!.X-portal.X)>48 || Math.Abs((long)session.Fighter.Y-portal.Y)>96)
        {TransferReply(session,request.TransferId,false,"event_portal_unavailable","Rejected");return true;}
        var members=EventMembers(checkpoint);
        if(members.Length!=checkpoint.State.Members.Length || members.Any(EventBusy))
        {TransferReply(session,request.TransferId,false,"event_members_busy","Rejected");return true;}
        var target=_content.Preview().Maps.Single(value=>value.MapId==portal.TargetMapId).Portals.Single(value=>value.Id==portal.TargetPortal);
        var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
        var fence=new PartyEventFence(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision);
        var semantic=new EventSemantic(request.TransferId,12,(int)checkpoint.State.Kind,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,
            Array.IndexOf(map.Portals,portal)+1,0,portal.TargetMapId);
        var work=new EventWork(semantic,session,checkpoint.State.EventId,false,request,new(portal.TargetMapId,target.X,target.Y,checkpoint.State.EventId));
        if(_assetOperations.ContainsKey(request.TransferId)){TransferReply(session,request.TransferId,false,"Pending","Pending");return true;}
        long partyRevision=SocialState(session).Projection?.Revision??0;
        ReserveEvent(work,members,async()=>await _repository.PortalEventAsync(new(request.TransferId,await EventCoordinator(checkpoint.State.WorldId),
            checkpoint.InstanceOwner,fence,partyRevision,session.Binding.CharacterId,map.MapId,portal.TargetMapId,actors)));
        TransferReply(session,request.TransferId,false,"Pending","Pending");return true;
    }
}
