using Mmo.Core;
using MemoryPack;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using SirupSaga.Physics;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class NpcSessionState
    {
        public NpcCharacterSnapshot? Character;
        public NpcConversationSnapshot? Dialog;
        public bool NeedsFull = true, Loading;
        public long Baseline, NextRequest;
        public Guid OperationId;
        public readonly List<NpcResult> Replies = [];
        public readonly Queue<QuestFull> QuestPages=[];
    }
    private sealed record NpcWork(NpcOpenSemantic? Open, NpcIntent? Use);
    private sealed record NpcWarpWork(AssetOperation Operation, AssetParticipant Participant, NpcWarp Warp);
    private readonly Dictionary<RuntimeSession, NpcSessionState> _npcSessions = [];
    private readonly Dictionary<Guid, NpcWork> _npcWork = [];
    private readonly List<NpcWarpWork> _npcWarps = [];
    private sealed record NpcCloseWork(RuntimeSession Session,NpcCloseCommand Command);
    private readonly List<NpcCloseWork> _npcCloses=[];
    private NpcRules NpcRules => _content.Npcs;
    private NpcSessionState NpcState(RuntimeSession session)
    {
        if (!_npcSessions.TryGetValue(session,out var state)) _npcSessions.Add(session,state=new());
        return state;
    }
    private static NpcIntent NpcSemantic(NpcInputIntent v) => new(v.OperationId,v.ConversationId,v.ExpectedStepId,
        (NpcAction)v.Action,v.Choice,v.Number,v.Text,v.ItemInstanceId,v.Quantity,v.MesosAmount,v.ExpectedInventoryRevision,v.ExpectedStorageRevision);
    private static NpcOpenSemantic NpcSemantic(NpcOpenIntent v) => new(v.OperationId,v.ActorSlot,v.ActorGeneration);
    private bool NpcTransitionPending(RuntimeSession session) => _npcWarps.Any(w=>ReferenceEquals(w.Participant.Session,session));
    private bool NpcCurrentActor(RuntimeSession session,int slot,int generation,out int npcId)
    {
        npcId=0;
        if(session.Projection is not {} projection || session.Fighter is not {} fighter ||
            _world.FindActor(projection.Key,new(slot,generation)) is not {Kind:2} actor ||
            !actor.ContentId.StartsWith("npc:",StringComparison.Ordinal) || !int.TryParse(actor.ContentId.AsSpan(4),out npcId))return false;
        return Math.Abs((long)fighter.X-actor.X)<=NpcRules.InteractionDistancePixels && Math.Abs((long)fighter.Y-actor.Y)<=NpcRules.InteractionDistancePixels;
    }
    private bool NpcAvailable(RuntimeSession session,Guid id,NpcWork semantic,bool readOnly=false)
    {
        if(id==Guid.Empty){NpcReply(session,id,Guid.Empty,0,false,"InvalidOperation","Rejected");return false;}
        if(_assetOperations.TryGetValue(id,out var pending))
        {
            bool same=_npcWork.TryGetValue(id,out var original)&&original==semantic&&pending.Participants.Any(p=>ReferenceEquals(p.Session,session));
            NpcReply(session,id,semantic.Use?.ConversationId??Guid.Empty,semantic.Use?.ExpectedStepId??0,false,
                same?"Pending":"npc_payload_conflict",same?"Pending":"Rejected");return false;
        }
        if(session.AssetOperation is not null || session.Fighter!.DeathId is not null || session.Fighter.AbilityContact is not null || session.Fighter.AbilityHitRecovery is not null || session.Fighter.AbilityComboHit is not null || session.Fighter.AbilityDropHit is not null || NpcTransitionPending(session) || HasNpcClose(session))
        {NpcReply(session,id,semantic.Use?.ConversationId??Guid.Empty,semantic.Use?.ExpectedStepId??0,false,"AssetBusy",readOnly?"Pending":"Rejected");return false;}
        if(!readOnly && session.Fighter!.Dead){NpcReply(session,id,Guid.Empty,0,false,"Dead","Rejected");return false;}
        return true;
    }
    private void ReserveNpc(AssetOperation operation,NpcWork semantic)
    {
        async Task<object> Work()
        {try{return await operation.Work();}catch(NpcException error){throw new PersistenceException(error.Code);}}
        async Task<object?> Find()
        {try{return await operation.Find();}catch(NpcException error){throw new PersistenceException(error.Code);}}
        _npcWork[operation.Id]=semantic;
        Reserve(new(operation.Id,operation.Kind,operation.Participants,Work,Find){Map=operation.Map});
    }
    private void ForgetNpcOperation(Guid id)=>_npcWork.Remove(id);
    private sealed record NpcResolved(NpcOperationReceipt Receipt,NpcCharacterSnapshot Character,NpcConversationSnapshot? Dialog,bool AllowWarp);
    private async Task<object> ResolveNpcReceipt(NpcOperationReceipt receipt,NpcOperationQuery query,long capturedStatsRevision)
    {
        // Proof remains the original receipt. Presentation and assets are read
        // from the current owner; an old Open receipt cannot reopen an old dialog.
        var current=await _repository.QueryNpcAsync(query,NpcRules);
        return new NpcResolved(receipt,current.Character,current.Snapshot,receipt.Snapshot.Character.Assets.BaseState.StatsRevision>capturedStatsRevision);
    }
    private void AcceptNpcOpen(RuntimeSession session,NpcOpen request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var intent=NpcSemantic(request.Intent);var semantic=new NpcWork(intent,null);
        if(!NpcAvailable(session,intent.OperationId,semantic))return;
        if(!NpcCurrentActor(session,intent.ActorSlot,intent.ActorGeneration,out int npcId))
        {NpcReply(session,intent.OperationId,Guid.Empty,0,false,"NpcOutOfRange","Rejected");return;}
        try
        {
            if(NpcRules.OpeningWarpDestinations(npcId).Any(warp=>!NpcWarpAvailable(warp.MapId,warp.X,warp.Y)))
            {NpcReply(session,intent.OperationId,Guid.Empty,0,false,"NpcWarpUnavailable","Rejected");return;}
        }
        catch(NpcException error){NpcReply(session,intent.OperationId,Guid.Empty,0,false,error.Code,"Rejected");return;}
        var fighter=session.Fighter!;
        var command=new NpcOpenCommand(intent,Owner(session),Location(fighter.MapKey),session.Binding.SessionGeneration,npcId,
            new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,_content.Hash,session.WorldBaseline,fighter.X,fighter.Y);
        var query=new NpcOperationQuery(command.Owner,command.Location,command.SessionGeneration,session.WorldBaseline,intent,null);
        ReserveNpc(new(intent.OperationId,"npc-open",[Participant(session)],
            async()=>await ResolveNpcReceipt(await _repository.OpenNpcAsync(command,NpcRules),query,command.ExpectedStatsRevision),
            async()=>await _repository.FindNpcOperationAsync(intent.OperationId) is {} receipt?await ResolveNpcReceipt(receipt,query,command.ExpectedStatsRevision):null)
            {Map=fighter.MapKey},semantic);
    }
    private void AcceptNpcUse(RuntimeSession session,NpcUse request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var intent=NpcSemantic(request.Intent);var semantic=new NpcWork(null,intent);
        if(!NpcAvailable(session,intent.OperationId,semantic))return;
        var state=NpcState(session);var dialog=state.Dialog;
        if(dialog is null || dialog.Conversation.ConversationId!=intent.ConversationId ||
            dialog.Binding.SessionGeneration!=session.Binding.SessionGeneration || dialog.Binding.OwnerEpoch!=session.Lease!.OwnerEpoch ||
            dialog.Binding.BaselineId!=session.WorldBaseline ||
            dialog.Binding.Location!=Location(session.Fighter!.MapKey) ||
            (intent.Action!=NpcAction.Cancel && !NpcCurrentActor(session,dialog.Binding.ActorSlot,dialog.Binding.ActorGeneration,out _)))
        {NpcReply(session,intent.OperationId,intent.ConversationId,intent.ExpectedStepId,false,"NpcConversationUnavailable","Rejected");return;}
        try
        {
            if(NpcRules.PendingWarpDestinations(dialog.Conversation,intent).Any(warp => !NpcWarpAvailable(warp.MapId,warp.X,warp.Y)))
            {NpcReply(session,intent.OperationId,intent.ConversationId,intent.ExpectedStepId,false,"NpcWarpUnavailable","Rejected");return;}
        }
        catch(NpcException error)
        {NpcReply(session,intent.OperationId,intent.ConversationId,intent.ExpectedStepId,false,error.Code,"Rejected");return;}
        var fighter=session.Fighter!;
        var command=new NpcOperationCommand(intent,Owner(session),Location(fighter.MapKey),session.Binding.SessionGeneration,
            new(fighter.Stats.Hp,fighter.Stats.Mp),fighter.StatsRevision,Guid.NewGuid(),session.WorldBaseline,fighter.X,fighter.Y);
        var query=new NpcOperationQuery(command.Owner,command.Location,command.SessionGeneration,session.WorldBaseline,null,intent);
        ReserveNpc(new(intent.OperationId,"npc-use",[Participant(session)],
            async()=>await ResolveNpcReceipt(await _repository.ExecuteNpcAsync(command,NpcRules),query,command.ExpectedStatsRevision),
            async()=>await _repository.FindNpcOperationAsync(intent.OperationId) is {} receipt?await ResolveNpcReceipt(receipt,query,command.ExpectedStatsRevision):null)
            {Map=fighter.MapKey},semantic);
    }
    private void AcceptNpcQuery(RuntimeSession session,NpcQuery request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        if((request.OpenIntent is null)==(request.Intent is null))return;
        var semantic=new NpcWork(request.OpenIntent is null?null:NpcSemantic(request.OpenIntent),request.Intent is null?null:NpcSemantic(request.Intent));
        Guid id=semantic.Open?.OperationId??semantic.Use!.OperationId;
        if(!NpcAvailable(session,id,semantic,readOnly:true))return;
        var query=new NpcOperationQuery(Owner(session),Location(session.Fighter!.MapKey),session.Binding.SessionGeneration,session.WorldBaseline,semantic.Open,semantic.Use);
        ReserveNpc(new(id,"npc-query",[Participant(session)],async()=>await _repository.QueryNpcAsync(query,NpcRules),
            async()=>await _repository.QueryNpcAsync(query,NpcRules)){Map=session.Fighter.MapKey},semantic);
    }
    private void AcceptNpcRequest(RuntimeSession session,NpcRequest request)
    {
        if(!CombatFence(session,request.MapId,request.BaselineId,request.SessionGeneration,request.OwnerEpoch))return;
        var state=NpcState(session);
        if(Environment.TickCount64<state.NextRequest || session.AssetOperation is not null)return;
        state.NextRequest=Environment.TickCount64+1000;
        var command=new NpcConversationRequest(Owner(session),Location(session.Fighter!.MapKey),session.Binding.SessionGeneration,request.ConversationId,session.WorldBaseline);
        Guid id=Guid.NewGuid();string characterId=session.Lease!.CharacterId;
        ReserveNpc(new(id,"npc-request",[Participant(session)],async()=>new NpcRefresh(await _repository.LoadNpcCharacterAsync(characterId),
            await _repository.LoadNpcConversationAsync(command,NpcRules)),async()=>null){Map=session.Fighter.MapKey},new(null,null));
    }
    private sealed record NpcRefresh(NpcCharacterSnapshot Character,NpcConversationSnapshot? Dialog);
    internal bool NpcWarpAvailable(int mapId,int x,int y)
    {
        var map=_content.Preview().Maps.SingleOrDefault(m=>m.MapId==mapId);
        if(map is null)return false;
        try
        {
            var world=PhysicsWorld.FromMap(map);
            if(x<map.Bounds.X+world.HalfWidth || x>map.Bounds.X+map.Bounds.Width-world.HalfWidth ||
                y<map.Bounds.Y+world.Height || y>map.Bounds.Y+map.Bounds.Height)return false;
            var state=PhysicsEngine.CreateState(world,x,y);
            return state.FootholdId>0 && state.X==(long)x*256 && state.Y==(long)y*256;
        }
        catch(PhysicsException){return false;}
    }
    private void RegisterNpc(RuntimeSession session,NpcCharacterSnapshot? character)
    {
        if(character is null)throw new InvalidOperationException("NPC 활성화 snapshot이 누락되었다.");
        var state=NpcState(session);state.Character=character;state.NeedsFull=true;
    }
    private void AdminNpc()
    {
        foreach(var session in _sessions.Values)
        {
            if(session.Lease is not null && !session.LeaseFailed && session.AssetOperation is null)
            {
                var close=_npcCloses.FirstOrDefault(c=>ReferenceEquals(c.Session,session));
                if(close is not null)
                {
                    _npcCloses.Remove(close);Guid closeId=Guid.NewGuid();
                    ReserveNpc(new(closeId,"npc-close",[Participant(session)],async()=>await _repository.CloseNpcConversationAsync(close.Command),
                        async()=>await _repository.CloseNpcConversationAsync(close.Command)){Map=session.Fighter!.MapKey},new(null,null));
                    continue;
                }
            }
            if(session.Closing || session.TransferFrozen || session.Lease is null || session.Fighter is null)continue;
            var state=NpcState(session);
            if(state.Dialog is {} dialog && (dialog.Binding.Location!=Location(session.Fighter.MapKey) ||
                dialog.Binding.BaselineId!=session.WorldBaseline || session.Fighter.Dead ||
                !NpcCurrentActor(session,dialog.Binding.ActorSlot,dialog.Binding.ActorGeneration,out _) ||
                dialog.Conversation.ExpiresAt<=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()))
                QueueNpcClose(session);
            if(state.Character is not null || state.Loading || session.AssetOperation is not null || session.Fighter.DeathId is not null)continue;
            state.Loading=true;Guid id=Guid.NewGuid();string characterId=session.Lease.CharacterId;
            ReserveNpc(new(id,"npc-load",[Participant(session)],async()=>new NpcRefresh(await _repository.LoadNpcCharacterAsync(characterId),null),
                async()=>null){Map=session.Fighter.MapKey},new(null,null));
        }
        AdminTimedNpc();
    }
    // Shared ApplyAsset calls this before combat result dispatch. It releases the
    // operation normally unless HasNpcWarp(operation.Id) retains it until C.
    private bool ApplyNpcReceipt(AssetOperation operation,object receipt)
    {
        if(!operation.Kind.StartsWith("npc-",StringComparison.Ordinal))return false;
        foreach(var participant in operation.Participants.Where(p=>Matching(p,operation.Id)))
        {
            var session=participant.Session;var state=NpcState(session);state.Loading=false;
            if(operation.Kind=="npc-close" && receipt is bool)
            {state.NeedsFull=true;continue;}
            if(receipt is NpcQueryResult query)
            {
                InstallNpcCharacter(session,query.Character,operation.Id);
                InstallNpcDialog(session,query.Snapshot);
                var original=query.Receipt;
                NpcReply(session,operation.Id,original?.Snapshot.Conversation.ConversationId??Guid.Empty,
                    original?.Snapshot.Conversation.StepId??0,original?.Accepted??false,original?.Code??"NotFound",query.Status);
                // Query reports proof and fresh state. It never re-applies a
                // historical warp; ambiguous original IO resolves via Find.
            }
            else if(receipt is NpcResolved resolved)
            {
                var result=resolved.Receipt;
                if(result.Accepted && NpcRules.Definition(result.Snapshot.Conversation.NpcId).NeedsPet)
                {CashPetState(session).RetryAt=0;_cashPetSent.TryRemove(session,out _);}
                bool changed=InstallNpcCharacter(session,resolved.Character,operation.Id);
                InstallNpcDialog(session,resolved.Dialog);
                if(participant.Fighter.Dead || session.Closing)QueueNpcClose(session);
                if(result.Accepted && result.Warp is {} warp && resolved.AllowWarp && changed && !session.LeaseFailed &&
                    operation.Map==participant.Fighter.MapKey)
                {
                    operation.RetryAt=long.MaxValue;
                    _npcWarps.Add(new(operation,participant,warp));
                }
                NpcReply(session,operation.Id,result.Snapshot.Conversation.ConversationId,result.Snapshot.Conversation.StepId,
                    result.Accepted,result.Code,result.Accepted?"Committed":"Rejected");
            }
            else if(receipt is NpcRefresh refresh)
            {InstallNpcCharacter(session,refresh.Character,operation.Id);InstallNpcDialog(session,refresh.Dialog);}
            else throw new InvalidOperationException("NPC IO completion contract mismatch");
            state.OperationId=operation.Id;state.NeedsFull=true;session.InventoryNeedsFull=true;
        }
        return true;
    }
    private bool InstallNpcCharacter(RuntimeSession session,NpcCharacterSnapshot incoming,Guid operationId)
    {
        bool changed=ApplyAssetCharacter(session,incoming.Assets,operationId,"npc");
        var state=NpcState(session);var old=state.Character;
        state.Character=incoming with
        {
            Appearance=old is not null && old.Appearance.Revision>incoming.Appearance.Revision?old.Appearance:incoming.Appearance,
            Quests=old is not null && old.Quests.Revision>incoming.Quests.Revision?old.Quests:incoming.Quests
        };
        return changed;
    }
    private void InstallNpcDialog(RuntimeSession session,NpcConversationSnapshot? incoming)
    {
        var state=NpcState(session);
        if(incoming is null){state.Dialog=null;return;}
        var binding=incoming.Binding;
        if(binding.Location!=Location(session.Fighter!.MapKey) || binding.SessionGeneration!=session.Binding.SessionGeneration ||
            binding.OwnerEpoch!=session.Lease!.OwnerEpoch || binding.BaselineId!=session.WorldBaseline)return;
        if(state.Dialog is {} previous && previous.Conversation.ConversationId==incoming.Conversation.ConversationId &&
            previous.Conversation.StepId>incoming.Conversation.StepId)return;
        state.Dialog=incoming;
    }
    private bool HasNpcWarp(Guid operationId)=>_npcWarps.Any(w=>w.Operation.Id==operationId);
    private bool HasNpcClose(RuntimeSession session)=>!session.LeaseFailed && _npcCloses.Any(c=>ReferenceEquals(c.Session,session));
    // Portal, socket close and baseline replacement call this before removing
    // the old binding. FinalSave waits for this queue and shared pending IO.
    private void QueueNpcClose(RuntimeSession session)
    {
        if(!_npcSessions.TryGetValue(session,out var state) || state.Dialog is not {} dialog || session.Lease is null)return;
        var command=new NpcCloseCommand(Owner(session),dialog.Binding.Location,dialog.Binding.SessionGeneration,
            dialog.Binding.BaselineId,dialog.Conversation.ConversationId,dialog.Conversation.StepId);
        var prior=_npcCloses.FirstOrDefault(c=>ReferenceEquals(c.Session,session) && c.Command.ConversationId==command.ConversationId);
        if(prior is not null && prior.Command.ExpectedStepId<command.ExpectedStepId)_npcCloses.Remove(prior);
        if(prior is null || prior.Command.ExpectedStepId<command.ExpectedStepId)_npcCloses.Add(new(session,command));
        state.Dialog=null;state.NeedsFull=true;
    }
    // C publishes a copied appearance along with the current actor state. The
    // resulting actor revision drives both self and remote full/delta delivery.
    private void PublishNpcAppearance()
    {
        if(CurrentPhase!=LogicPhase.Migrate)throw new InvalidOperationException("NPC appearance publish requires C");
        foreach(var (session,state) in _npcSessions)
        {
            if(state.Dialog is not null && (session.Closing || session.Projection?.NeedsBaseline==true))QueueNpcClose(session);
            if(session.Projection is not {} projection || state.Character is not {} character ||
                session.Lease is null || session.LeaseFailed || _world.FindActor(projection.Key,projection.Handle) is not {} actor)continue;
            var appearance=character.Appearance;
            if(actor.Appearance is {} previous && previous.Revision>appearance.Revision)continue;
            _world.UpdateActor(projection.Key,projection.Handle,new(actor.X,actor.Y,actor.Hp,actor.MaxHp,actor.Action,actor.Equipment,
                new(){Skin=appearance.Skin,Face=appearance.Face,Hair=appearance.Hair,Gender=appearance.Gender,Revision=appearance.Revision}));
        }
    }
    // Apply only after the surrounding kill completion has matched the current
    // character owner/generation. Older quest receipts cannot reopen abandonments.
    private void InstallNpcQuestCredit(RuntimeSession session,NpcQuestSnapshot incoming,Guid operationId)
    {
        var state=NpcState(session);
        if(state.Character is not {} current || incoming.Revision<=current.Quests.Revision)return;
        state.Character=current with{Quests=incoming};state.NeedsFull=true;state.OperationId=operationId;
    }
    private void PublishNpcWarps()
    {
        if(CurrentPhase!=LogicPhase.Migrate)throw new InvalidOperationException("NPC warp publish requires C");
        foreach(var work in _npcWarps)
        {
            var participant=work.Participant;var session=participant.Session;
            if(Matching(participant,work.Operation.Id))
            {
                var warp=work.Warp;
                QueueNpcClose(session);
                if (BeginAssetTransfer(session, work.Operation.Id, warp.MapId, warp.X, warp.Y))
                {
                    var movingState = NpcState(session); movingState.Dialog = null; movingState.NeedsFull = true;
                    ReleaseAsset(work.Operation); _npcWork.Remove(work.Operation.Id); continue;
                }
                session.Movement!.ResetForTransition(warp.MapId,warp.X,warp.Y);
                var physical=session.Movement.State;
                session.Character=session.Character! with{MapId=warp.MapId,X=physical.X/256,Y=physical.Y/256,FixedX=physical.X,FixedY=physical.Y};
                if(session.Projection is {} projection)
                {
                    _world.Relocate(projection,warp.MapId,session.Character.X,session.Character.Y);
                    projection.NeedsBaseline=true;
                    participant.Fighter.ResetMap(projection.Handle,session.Character.X,session.Character.Y);
                    participant.Fighter.MapKey=projection.Key;
                    SynchronizeTopology();SetSection(session,_world.Section(projection));
                }
                var state=NpcState(session);state.Dialog=null;state.NeedsFull=true;
            }
            ReleaseAsset(work.Operation);_npcWork.Remove(work.Operation.Id);
        }
        _npcWarps.Clear();
    }
    private void RejectNpcOperation(AssetOperation operation,string code)
    {
        foreach(var p in operation.Participants.Where(p=>Matching(p,operation.Id)))
        {
            var state=NpcState(p.Session);state.Loading=false;state.NeedsFull=true;
            var semantic=_npcWork.GetValueOrDefault(operation.Id);
            NpcReply(p.Session,operation.Id,semantic?.Use?.ConversationId??Guid.Empty,semantic?.Use?.ExpectedStepId??0,false,code,"Rejected");
            if(code=="lease_lost"){p.Session.LeaseFailed=true;p.Session.Closing=true;CloseSocketSession(p.Session);}
        }
    }
    private void NpcReply(RuntimeSession session,Guid id,Guid conversation,long step,bool accepted,string code,string status)
    {
        var state=NpcState(session);state.NeedsFull=true;
        if(status is "Committed" or "Rejected")state.OperationId=id;
        if(state.Replies.Count<8)state.Replies.Add(new(){OperationId=id,ConversationId=conversation,StepId=step,Accepted=accepted,Code=code,Status=status});
    }
    private void ForgetNpc(RuntimeSession session)
    {_npcSessions.Remove(session);_npcCloses.RemoveAll(c=>ReferenceEquals(c.Session,session));}
    private void CollectNpcOutputs(RuntimeSession session)
    {
        if(session.Closing || session.Lease is null || session.Projection is not {} projection || session.Fighter is not {} fighter ||
            !_npcSessions.TryGetValue(session,out var state) || state.Character is not {} character)return;
        var key=projection.Key;
        var currentDialog=state.Dialog is {} bound && bound.Binding.Location==Location(key) && bound.Binding.BaselineId==session.WorldBaseline?bound:null;
        long storageRevision=currentDialog?.Storage?.Revision??0;
        foreach(var reply in state.Replies)
        {
            reply.WorldId=key.WorldId;reply.ChannelId=key.ChannelId;reply.MapId=key.MapId;reply.InstanceId=key.InstanceId;
            reply.BaselineId=session.WorldBaseline;reply.OwnerEpoch=session.Lease.OwnerEpoch;reply.SessionGeneration=session.Binding.SessionGeneration;
            reply.ServerTick=_tick;reply.CharacterId=session.Binding.CharacterId;reply.ContentHash=_content.Hash;
            reply.InventoryRevision=fighter.Inventory!.Revision;reply.StatsRevision=fighter.StatsRevision;
            reply.QuestRevision=character.Quests.Revision;reply.AppearanceRevision=character.Appearance.Revision;reply.StorageRevision=storageRevision;
            session.Results.Add((PacketId.NpcResult,0,reply));
        }
        state.Replies.Clear();
        if(!state.NeedsFull && state.Baseline==session.WorldBaseline){SendNpcQuestPages(session,state);return;}
        var dialog=currentDialog;var view=dialog?.View;
        if(view is not null && (view.Markup.Length>128 || view.Choices.Length>128 || view.ShopEntries.Length>128))
            throw new ProtocolViolationException("NPC view exceeds wire bounds");
        session.Results.Add((PacketId.NpcFull,0,new NpcFull
        {
            WorldId=key.WorldId,ChannelId=key.ChannelId,MapId=key.MapId,InstanceId=key.InstanceId,BaselineId=session.WorldBaseline,
            OwnerEpoch=session.Lease.OwnerEpoch,SessionGeneration=session.Binding.SessionGeneration,ServerTick=_tick,
            CharacterId=session.Binding.CharacterId,ContentHash=_content.Hash,OperationId=state.OperationId,
            Conversation=dialog is null?null:new(){ConversationId=dialog.Conversation.ConversationId,NpcId=dialog.Conversation.NpcId,
                ScriptSha=dialog.Conversation.ScriptSha,ScriptVersion=dialog.Conversation.ScriptVersion,NodeKey=dialog.Conversation.NodeKey,
                StepId=dialog.Conversation.StepId,State=(int)dialog.Conversation.State,ExpiresAt=dialog.Conversation.ExpiresAt},
            View=view is null?null:new(){Title=view.Title,Markup=view.Markup.Select(v=>new NpcMarkupView{Kind=v.Kind,Text=v.Text,Value=v.Value}).ToArray(),
                AllowedActions=view.AllowedActions.Select(a=>(int)a).ToArray(),Choices=view.Choices.Select(v=>new NpcChoiceView{Id=v.Id,Label=v.Label,Value=v.Value}).ToArray(),
                MinNumber=view.MinNumber,MaxNumber=view.MaxNumber,MaxTextBytes=view.MaxTextBytes,CanBack=view.CanBack,
                ShopEntries=view.ShopEntries.Select(v=>new NpcShopEntryView{ItemId=v.ItemId,Price=v.Price,CanSell=_content.Items.Definition(v.ItemId).SellPrice.HasValue,SellPrice=_content.Items.Definition(v.ItemId).SellPrice??0,
                    CanRecharge=v.UnitPrice.HasValue,RechargeUnitPriceMillionths=checked((long)((v.UnitPrice??0)*1000000))}).ToArray()},
            Appearance=new(){Skin=character.Appearance.Skin,Face=character.Appearance.Face,Hair=character.Appearance.Hair,Gender=character.Appearance.Gender,Revision=character.Appearance.Revision},
            InventoryRevision=fighter.Inventory!.Revision,StatsRevision=fighter.StatsRevision,QuestRevision=character.Quests.Revision,StorageRevision=storageRevision
        }));
        if(dialog?.Storage is {} storage)
        {
            if(storage.Items.Length>255)throw new ProtocolViolationException("NPC storage exceeds wire bounds");
            Guid snapshot=Guid.NewGuid();int chunks=Math.Max(1,(storage.Items.Length+127)/128);
            for(int index=0;index<chunks;index++)session.Results.Add((PacketId.StorageFull,0,new StorageFull
            {WorldId=key.WorldId,ChannelId=key.ChannelId,MapId=key.MapId,InstanceId=key.InstanceId,BaselineId=session.WorldBaseline,
                OwnerEpoch=session.Lease.OwnerEpoch,SessionGeneration=session.Binding.SessionGeneration,ServerTick=_tick,CharacterId=session.Binding.CharacterId,
                ContentHash=_content.Hash,OperationId=state.OperationId,SnapshotId=snapshot,ChunkIndex=index,ChunkCount=chunks,TotalItems=storage.Items.Length,
                Revision=storage.Revision,Capacity=storage.Capacity,Mesos=storage.Mesos,Items=storage.Items.Skip(index*128).Take(128).Select(ItemView).ToArray()}));
        }
        var quests=character.Quests;
        if(quests.Quests.Length>4096 || quests.Quests.Any(q=>q.Kills.Length>128))throw new ProtocolViolationException("NPC quest state exceeds wire bounds");
        Guid questSnapshot=Guid.NewGuid();
        var questHead=new QuestFull
        {WorldId=key.WorldId,ChannelId=key.ChannelId,MapId=key.MapId,InstanceId=key.InstanceId,BaselineId=session.WorldBaseline,
            OwnerEpoch=session.Lease.OwnerEpoch,SessionGeneration=session.Binding.SessionGeneration,ServerTick=_tick,CharacterId=session.Binding.CharacterId,
            ContentHash=_content.Hash,OperationId=state.OperationId,SnapshotId=questSnapshot,ChunkCount=1,
            TotalQuests=quests.Quests.Length,Revision=quests.Revision};
        var questViews=quests.Quests.Select(q=>new QuestStateView
            {QuestId=q.QuestId,Status=q.Status,Record=q.Record,Generation=q.Generation,CompletedAt=q.CompletedAt,
                Kills=q.Kills.Select(k=>new QuestKillView{MobId=k.MobId,Count=k.Count}).ToArray()}).ToArray();
        state.QuestPages.Clear();
        foreach(var page in NpcQuestChunks(questHead,questViews))state.QuestPages.Enqueue(page);
        SendNpcQuestPages(session,state);
        state.Baseline=session.WorldBaseline;state.NeedsFull=false;state.OperationId=Guid.Empty;
    }
    private static void SendNpcQuestPages(RuntimeSession session,NpcSessionState state)
    {
        foreach(var page in TakeNpcQuestPages(state.QuestPages))
            session.Results.Add((PacketId.QuestFull,0,page));
    }
    internal const int NpcQuestFrameByteBudget=128*1024;
    internal static QuestFull[] TakeNpcQuestPages(Queue<QuestFull> pending)
    {
        var result=new List<QuestFull>();int bytes=0;
        while(result.Count<16 && pending.TryPeek(out var page))
        {
            int packetBytes=checked(ProtocolContract.HeaderSize+MemoryPackSerializer.Serialize(page).Length);
            if(packetBytes>ProtocolContract.MaxPacketSize)throw new ProtocolViolationException("Quest packet exceeds the wire bound");
            if(bytes+packetBytes>NpcQuestFrameByteBudget)break;
            result.Add(pending.Dequeue());bytes+=packetBytes;
        }
        return result.ToArray();
    }
    internal static QuestFull[] NpcQuestChunks(QuestFull head,QuestStateView[] values)
    {
        if(values.Length>4096)throw new ProtocolViolationException("Quest state exceeds the total bound");
        int overhead=MemoryPackSerializer.Serialize(head).Length,bytes=overhead,objects=1;
        var groups=new List<QuestStateView[]>();var current=new List<QuestStateView>();
        void Flush(){groups.Add(current.ToArray());current.Clear();bytes=overhead;objects=1;}
        foreach(var value in values)
        {
            int cost=MemoryPackSerializer.Serialize(value).Length,nodeCost=checked(1+value.Kills.Length);
            if(value.Kills.Length>BodyGuard.MaxArrayItems || nodeCost+1>BodyGuard.MaxObjects ||
                overhead+cost>ProtocolContract.MaxPacketSize-ProtocolContract.HeaderSize)
                throw new ProtocolViolationException("Single quest state exceeds the wire bound");
            if(current.Count==BodyGuard.MaxArrayItems || objects+nodeCost>BodyGuard.MaxObjects ||
                bytes+cost>ProtocolContract.MaxPacketSize-ProtocolContract.HeaderSize)Flush();
            current.Add(value);bytes+=cost;objects+=nodeCost;
        }
        if(current.Count>0 || groups.Count==0)Flush();
        if(groups.Count>1024)throw new ProtocolViolationException("Quest chunks exceed the wire bound");
        return groups.Select((quests,index)=>
        {
            var page=new QuestFull{WorldId=head.WorldId,ChannelId=head.ChannelId,MapId=head.MapId,InstanceId=head.InstanceId,
                BaselineId=head.BaselineId,OwnerEpoch=head.OwnerEpoch,SessionGeneration=head.SessionGeneration,ServerTick=head.ServerTick,
                CharacterId=head.CharacterId,ContentHash=head.ContentHash,OperationId=head.OperationId,SnapshotId=head.SnapshotId,
                ChunkIndex=index,ChunkCount=groups.Count,TotalQuests=values.Length,Revision=head.Revision,Quests=quests};
            BodyGuard.Validate(PacketId.QuestFull,MemoryPackSerializer.Serialize(page));return page;
        }).ToArray();
    }
}
