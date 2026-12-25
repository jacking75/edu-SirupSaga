using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed record EventRefresh(EventCheckpoint? Checkpoint,EventExitIntent? Exit,Guid? CheckedBoxExit=null,bool BoxExitResolved=false);
    private static Guid EventSystemOperation(EventCheckpoint checkpoint,Guid character,string reason)=>new(
        System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes($"event:{checkpoint.State.EventId:N}:{checkpoint.State.Generation}:{character:N}:{reason}"))[..16]);
    private void AcceptEventRequest(RuntimeSession session,EventRequest request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=EventState(session);
        if(request.PendingOperationId==Guid.Empty){state.NextPoll=0;state.NeedsFull=true;return;}
        Guid id=request.PendingOperationId;
        if(_assetOperations.ContainsKey(id)){EventReply(session,id,false,"Pending",state.Checkpoint);return;}
        if(EventBusy(session)){EventReply(session,id,false,"event_busy",state.Checkpoint);return;}
        var semantic=new EventSemantic(id,10,0,Guid.Empty,0,0,0,0,0);
        var owner=Owner(session);var location=Location(session.Fighter!.MapKey);Guid character=session.Binding.CharacterId;
        ReserveEvent(new(semantic,session,Guid.Empty,false),[session],async()=>
        {
            if(await _repository.QueryWorldReactorAsync(id,owner,location) is {} reactor)return reactor;
            if(await _repository.QueryWorldNpcAsync(id,owner,location) is {} worldNpc)return worldNpc;
            if(await _repository.QueryBoatOperationAsync(id,owner,location) is {} boat)return boat;
            var execution=await _repository.QueryEventOperationAsync(id)??throw new PersistenceException("event_operation_not_found");
            if(!execution.Characters.Any(value=>value.CharacterId==character))throw new PersistenceException("event_query_forbidden");
            return execution;
        });
    }
    private void InstallEventCheckpoint(RuntimeSession session,EventCheckpoint? checkpoint)
    {
        var state=EventState(session);var previous=state.Checkpoint;
        if(checkpoint is not null && previous is not null && checkpoint.State.EventId==previous.State.EventId &&
            (checkpoint.State.Generation<previous.State.Generation || checkpoint.State.Generation==previous.State.Generation && checkpoint.State.Revision<previous.State.Revision))return;
        state.Checkpoint=checkpoint;state.NeedsFull=true;
        if(checkpoint?.Status=="Active" && checkpoint.InstanceOwner.Owner==_nodeMembership?.Identity)_nodeMembership.PinInstance(checkpoint.State.EventId);
        if(previous?.State.Finished==false && checkpoint?.State.Finished==true)_nodeMembership?.UnpinInstance(previous.State.EventId);
    }
    private void AdminEvents()
    {
        if(_content.Events is null || _nodeMembership?.Enabled!=true)return;
        AdminBalrogEvents();
        foreach(var session in _sessions.Values.ToArray())
        {
            if(session.Lease is null || session.LeaseFailed || session.Fighter is null || session.TransferFrozen)continue;
            var state=EventState(session);
            if(state.Checkpoint is {} checkpoint && checkpoint.Status=="Active" && checkpoint.InstanceOwner.Owner==_nodeMembership.Identity &&
                !session.Closing && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()>=checkpoint.State.Deadline)
            {
                var members=EventMembers(checkpoint);
                if(members.Length==checkpoint.State.Members.Length && members.All(member=>!EventBusy(member)))
                {
                    Guid id=Guid.NewGuid();var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
                    var timer=new PartyEventTimer(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.TimerToken);
                    var semantic=new EventSemantic(id,8,(int)checkpoint.State.Kind,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,0,0,0);
                    ReserveEvent(new(semantic,session,checkpoint.State.EventId,false),members,async()=>await _repository.TimeoutEventAsync(new(id,await EventCoordinator(checkpoint.State.WorldId),checkpoint.InstanceOwner,timer,actors)));
                }
            }
            // stage9 확정 뒤 메모리 적용이 중단돼도 SQL의 bonus checkpoint가 남은 멤버의 인계를 이어 간다.
            // 이미 bonus에 도착한 멤버와 원래 ID 읽기 조회에는 자산 보상이나 추가 인계를 재적용하지 않는다.
            if(state.Checkpoint is {} bonus && LudiBonusPlacementPending(session,bonus) && !EventBusy(session))
            {StartEventPlacement(session,bonus,922011000,bonus.State.EventId,"toy-castle-bonus");continue;}
            if(!session.Closing && state.Checkpoint is {} boxes && boxes.Status=="Active" && !boxes.State.Finished && boxes.InstanceOwner.Owner==_nodeMembership.Identity &&
                !EventBusy(session) && !HasTransferPending(session) && session.Fighter.MapKey.MapId==LudiBoxRules.MapId &&
                session.Fighter.MapKey.InstanceId==boxes.State.EventId && DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<boxes.State.Deadline &&
                boxes.BoxExits?.SingleOrDefault(exit=>exit.CharacterId==session.Binding.CharacterId) is {} boxExit &&
                state.CheckedBoxExit==boxExit.OperationId && !state.BoxExitResolved)
            {QueueNpcClose(session);BeginAssetTransfer(session,boxExit.OperationId,922010700,0,300,boxes.State.EventId);continue;}
            if(state.PollToken is not null || Environment.TickCount64<state.NextPoll || session.AssetOperation is not null)continue;
            var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease.OwnerEpoch,Guid.NewGuid());
            state.PollToken=context.RequestToken;state.NextPoll=Environment.TickCount64+1000;
            // 읽기 조회가 끝난 뒤 0페이즈에서 자산 변경 작업을 예약한다.
            if(!_io.Begin(context,async()=>
            {
                var checkpoint=await _repository.LoadCharacterEventAsync(session.Binding.CharacterId);
                var box=checkpoint?.BoxExits?.SingleOrDefault(exit=>exit.CharacterId==session.Binding.CharacterId);
                var transfer=box is null?null:await _repository.QueryTransferAsync(box.OperationId);
                return new EventRefresh(checkpoint,await _repository.LoadCharacterPendingEventExitAsync(session.Binding.CharacterId),box?.OperationId,
                    transfer?.State is "OwnerTransferred" or "Activated" or "Superseded");
            },completion=>
            {
                if(state.PollToken!=completion.Context.RequestToken)return;state.PollToken=null;
                if(!SocialCurrent(session,completion.Context) || session.TransferFrozen || session.AssetOperation is not null || completion.Result is not EventRefresh refresh)return;
                InstallEventCheckpoint(session,refresh.Checkpoint);
                state.CheckedBoxExit=refresh.CheckedBoxExit;state.BoxExitResolved=refresh.BoxExitResolved;
                if(refresh.Checkpoint is not {} current || EventBusy(session))return;
                if(current.Status=="Active" && current.InstanceOwner.Owner!=_nodeMembership.Identity)
                {
                    QueueEventCrashRecovery(session,current);return;
                }
                if(current.Status=="Active" && current.InstanceOwner.Owner==_nodeMembership.Identity &&
                    current.State.Members.Any(id=>!_sessions.Values.Any(member=>member.Binding.CharacterId==id && member.Lease is not null &&
                        !member.LeaseFailed && (member.Fighter?.MapKey.InstanceId==current.State.EventId || HasTransferPending(member)))))
                {
                    QueueEventAbandonedRecovery(session,current);return;
                }
                if(refresh.Exit is {} exit && !session.Closing)
                {
                    if(session.Projection?.Key.InstanceId==Guid.Empty && session.Projection.Key.MapId==exit.MapId && session.Binding.ChannelId==exit.ChannelId)
                        QueueEventExitAck(session,current);
                    else if(session.Binding.ChannelId==exit.ChannelId)StartEventPlacement(session,current,exit.MapId,Guid.Empty,"exit");
                }
            }))state.PollToken=null;
        }
    }
    private void QueueEventCrashRecovery(RuntimeSession session,EventCheckpoint checkpoint)
    {
        var members=_sessions.Values.Where(value=>value.Lease is not null && !value.LeaseFailed && value.Fighter is not null &&
            checkpoint.State.Members.Contains(value.Binding.CharacterId) && value.Binding.WorldId==checkpoint.State.WorldId && value.Binding.ChannelId==checkpoint.State.ChannelId).OrderBy(value=>value.Binding.CharacterId).ToArray();
        if(members.Any(EventBusy))return;
        Guid id=EventSystemOperation(checkpoint,Guid.Empty,"crash-close");if(_assetOperations.ContainsKey(id))return;
        var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
        var semantic=new EventSemantic(id,9,(int)checkpoint.State.Kind,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,0,0,0);
        ReserveEvent(new(semantic,session,checkpoint.State.EventId,false),members,async()=>
            await _repository.QueryEventOperationAsync(id)??await _repository.RecoverCloseEventAsync(new(id,
                await EventCoordinator(checkpoint.State.WorldId),checkpoint.State.EventId,checkpoint.State.Generation,actors)));
    }
    private void QueueEventAbandonedRecovery(RuntimeSession session,EventCheckpoint checkpoint)
    {
        var absent=checkpoint.State.Members.FirstOrDefault(id=>!_sessions.Values.Any(member=>member.Binding.CharacterId==id &&
            member.Lease is not null && !member.LeaseFailed && (member.Fighter?.MapKey.InstanceId==checkpoint.State.EventId || HasTransferPending(member))));
        if(absent==Guid.Empty)return;
        var members=_sessions.Values.Where(member=>member.Lease is not null && !member.LeaseFailed && member.Fighter is not null &&
            checkpoint.State.Members.Contains(member.Binding.CharacterId) && member.Binding.WorldId==checkpoint.State.WorldId &&
            member.Binding.ChannelId==checkpoint.State.ChannelId).OrderBy(member=>member.Binding.CharacterId).ToArray();
        if(members.Length==0 || members.Any(member=>EventBusy(member) || HasTransferPending(member)))return;
        Guid id=EventSystemOperation(checkpoint,absent,"abandoned-close");if(_assetOperations.ContainsKey(id))return;
        var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
        var semantic=new EventSemantic(id,13,(int)checkpoint.State.Kind,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,0,0,0);
        ReserveEvent(new(semantic,session,checkpoint.State.EventId,false),members,async()=>
            await _repository.QueryEventOperationAsync(id)??await _repository.RecoverAbandonedEventAsync(new(id,
                await EventCoordinator(checkpoint.State.WorldId),checkpoint.InstanceOwner,checkpoint.State.EventId,checkpoint.State.Generation,absent,actors)));
    }
    private void QueueEventExitAck(RuntimeSession session,EventCheckpoint checkpoint)
    {
        Guid id=EventSystemOperation(checkpoint,session.Binding.CharacterId,"exit-ack");if(_assetOperations.ContainsKey(id))return;
        var actor=CaptureEventActor(this,session);
        var semantic=new EventSemantic(id,11,(int)checkpoint.State.Kind,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,0,0,0);
        ReserveEvent(new(semantic,session,checkpoint.State.EventId,false),[session],async()=>
            await _repository.QueryEventOperationAsync(id)??await _repository.AcknowledgeEventExitAsync(new(id,
                await EventCoordinator(checkpoint.State.WorldId),checkpoint.State.EventId,checkpoint.State.Generation,actor)));
    }
    private bool EnsureEventLeave(RuntimeSession session)
    {
        if(_content.Events is null || _nodeMembership?.Enabled!=true)return true;
        var state=EventState(session);
        if(state.PollToken is not null)return false;
        if(state.Checkpoint is not {} checkpoint || checkpoint.State.Finished || !checkpoint.State.Members.Contains(session.Binding.CharacterId))return true;
        if(checkpoint.InstanceOwner.Owner!=_nodeMembership.Identity){if(!EventBusy(session))QueueEventCrashRecovery(session,checkpoint);return false;}
        if(state.DepartureOperation is not null || EventBusy(session))return false;
        var members=EventMembers(checkpoint);
        if(members.Length!=checkpoint.State.Members.Length)
        {QueueEventAbandonedRecovery(session,checkpoint);return false;}
        if(members.Any(EventBusy))return false;
        Guid id=Guid.NewGuid();state.DepartureOperation=id;
        var actors=members.Select(member=>CaptureEventActor(this,member)).ToArray();
        var fence=new PartyEventFence(checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision);
        var semantic=new EventSemantic(id,3,(int)checkpoint.State.Kind,checkpoint.State.EventId,checkpoint.State.Generation,checkpoint.State.Revision,0,0,0);
        ReserveEvent(new(semantic,session,checkpoint.State.EventId,false),members,async()=>await _repository.LeaveEventAsync(new(id,
            await EventCoordinator(checkpoint.State.WorldId),checkpoint.InstanceOwner,fence,session.Binding.CharacterId,actors)));
        return false;
    }
    private static string QuestionPrompt(int index)=>index switch
    {
        0=>"마법사 첫 전직의 최소 레벨만큼 coupon을 모은다.",1=>"궁수 첫 전직의 최소 레벨만큼 coupon을 모은다.",
        2=>"도적 첫 전직의 최소 레벨만큼 coupon을 모은다.",3=>"전사 첫 전직의 최소 레벨만큼 coupon을 모은다.",
        4=>"레벨1에서2가 되는 경험치만큼 coupon을 모은다.",5=>"마법사 전직에 필요한 INT만큼 coupon을 모은다.",
        6=>"도적 전직에 필요한 DEX만큼 coupon을 모은다.",7=>"궁수 전직에 필요한 DEX만큼 coupon을 모은다.",
        8=>"전사 전직에 필요한 STR만큼 coupon을 모은다.",_=>""
    };
    private void CollectEventOutputs(RuntimeSession session)
    {
        if(!_eventSessions.TryGetValue(session,out var state) || session.Projection is not {} projection || session.Lease is null || session.Closing || session.TransferFrozen)return;
        var checkpoint=state.Checkpoint;
        foreach(var reply in state.Replies)session.Results.Add((PacketId.EventResult,0,reply));state.Replies.Clear();
        if(!state.NeedsFull)return;state.NeedsFull=false;
        var question=checkpoint is {State.Kind:PartyEventKind.Alley,Status:"Active"} && projection.Key.InstanceId==checkpoint.State.EventId && projection.Key.MapId==103000800
            ?checkpoint.Questions.SingleOrDefault(value=>value.CharacterId==session.Binding.CharacterId):null;
        session.Results.Add((PacketId.EventFull,0,new EventFull{LastOperationId=state.LastOperationId,WorldId=projection.Key.WorldId,ChannelId=projection.Key.ChannelId,
            MapId=projection.Key.MapId,InstanceId=projection.Key.InstanceId,BaselineId=session.WorldBaseline,OwnerEpoch=session.Lease.OwnerEpoch,SessionGeneration=session.Binding.SessionGeneration,
            EventId=checkpoint?.State.EventId??Guid.Empty,InstanceGeneration=checkpoint?.State.Generation??(_reactorMaps.TryGetValue(projection.Key,out var reactorMap)?reactorMap.Generation:0),StageRevision=checkpoint?.State.Revision??0,Kind=(int)(checkpoint?.State.Kind??PartyEventKind.Alley),
            Status=checkpoint?.Status??(_content.Events is null?"Unavailable":"None"),Deadline=checkpoint?.State.Deadline??0,TimerToken=checkpoint?.State.TimerToken??0,
            LeaderCharacterId=checkpoint?.State.LeaderId??Guid.Empty,ClearedMaps=checkpoint?.State.ClearedMaps??[],Question=question is null?"":QuestionPrompt(question.Question.Index),QuestionCompleted=question?.Completed??false,
            Reactors=ReactorViews(projection.Key),Boats=BoatViews(session),Participants=checkpoint?.State.Members.Select(id=>{var member=CurrentEventCharacter(id);return new EventParticipantView{CharacterId=id,
                Name=member?.Projection is {} memberProjection?_world.Self(memberProjection).Name:id.ToString("N"),MapId=member?.Fighter?.MapKey.MapId??EventRules.EntryMap(checkpoint.State.Kind),Present=member?.Fighter?.MapKey.InstanceId==checkpoint.State.EventId};}).ToArray()??[]}));
    }
}
