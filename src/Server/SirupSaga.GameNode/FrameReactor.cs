using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Physics;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private sealed class ReactorMap(MapLeaseFence fence,long generation,WorldReactorPlacement[] placements)
    {
        public readonly MapLeaseFence Fence=fence;
        public readonly long Generation=generation;
        public readonly WorldReactorPlacement[] Placements=placements;
        public readonly Dictionary<int,ReactorState> States=[];
        public readonly HashSet<int> Respawning=[];
        public Guid? LoadToken;
        public bool Loaded;
        public long RetryAt;
    }
    private sealed record ReactorSemantic(Guid OperationId,Guid InstanceId,long InstanceGeneration,long Revision,int Slot,int ActorGeneration,Guid DropId,int ItemId,int Quantity);
    private sealed record ReactorWork(RuntimeSession Requester,MapInstanceKey Map,ReactorSemantic Semantic);
    private readonly Dictionary<MapInstanceKey,ReactorMap> _reactorMaps=[];
    private readonly Dictionary<Guid,ReactorWork> _reactorWorks=[];
    private ReactorState InitialReactor(MapInstanceKey key,ReactorMap map,int index)
    {
        var placement=map.Placements[index];
        return new(key.InstanceId,map.Generation,index+1,1,placement.TemplateId,placement.X,placement.Y,0,1,false,0);
    }
    private void ReactorChanged(MapInstanceKey key)
    {foreach(var session in _sessions.Values.Where(session=>session.Projection?.Key==key))EventState(session).NeedsFull=true;}
    private void AdminReactors()
    {
        if(_content.Events is null || _nodeMembership?.Enabled!=true)return;
        foreach(var session in _sessions.Values.Where(session=>!session.Closing && !session.TransferFrozen && session.Lease is not null && session.Projection is not null).ToArray())
        {
            var key=session.Projection!.Key;
            var placements=_content.Events.World.InMap(key.MapId);if(placements.Length==0)continue;
            if(_nodeMembership.Lease(Location(key)) is not {} lease)continue;
            if(!_reactorMaps.TryGetValue(key,out var map))
            {
                var checkpoint=EventState(session).Checkpoint;
                long generation=key.InstanceId==Guid.Empty?1:checkpoint?.State.EventId==key.InstanceId?checkpoint.State.Generation:0;
                if(generation==0)continue;
                map=new(lease.Fence,generation,placements);_reactorMaps.Add(key,map);
                for(int index=0;index<placements.Length;++index)map.States.Add(index+1,InitialReactor(key,map,index));
            }
            if(map.Fence!=lease.Fence)continue;
            if(!map.Loaded)
            {
                if(map.LoadToken is not null || Environment.TickCount64<map.RetryAt)continue;
                var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease!.OwnerEpoch,Guid.NewGuid());
                map.LoadToken=context.RequestToken;
                if(!_io.Begin(context,()=>_repository.LoadWorldReactorsAsync(map.Fence,map.Generation),completion=>
                {
                    if(!_reactorMaps.TryGetValue(key,out var current)||!ReferenceEquals(current,map)||map.LoadToken!=completion.Context.RequestToken)return;
                    map.LoadToken=null;
                    if(completion.Result is not WorldReactorSnapshot[] saved){map.RetryAt=Environment.TickCount64+1000;return;}
                    foreach(var snapshot in saved)
                    {
                        int index=Array.FindIndex(map.Placements,placement=>placement.SeedId==snapshot.SeedId);
                        if(index>=0 && snapshot.State.InstanceGeneration==map.Generation)map.States[index+1]=snapshot.State;
                    }
                    map.Loaded=true;ReactorChanged(key);
                }))map.LoadToken=null;
                continue;
            }
            foreach(var pair in map.States.ToArray())
            {
                var state=pair.Value;
                if(!state.Retired || state.RespawnAt==0 || DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()<state.RespawnAt || !map.Respawning.Add(pair.Key))continue;
                var token=new ReactorRespawnToken(state.InstanceId,state.InstanceGeneration,state.Slot,state.ActorGeneration,state.RespawnAt);
                var command=new WorldReactorRespawnCommand(map.Fence,map.Placements[pair.Key-1].SeedId,token);
                var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease!.OwnerEpoch,Guid.NewGuid());
                if(!_io.Begin(context,()=>_repository.RespawnWorldReactorAsync(command,_content.Events.World.Reactors),completion=>
                {
                    map.Respawning.Remove(pair.Key);
                    if(!_reactorMaps.TryGetValue(key,out var current)||!ReferenceEquals(current,map))return;
                    if(completion.Result is WorldReactorSnapshot snapshot && snapshot.State.Revision>=map.States[pair.Key].Revision)
                    {map.States[pair.Key]=snapshot.State;ReactorChanged(key);}
                }))map.Respawning.Remove(pair.Key);
            }
        }
    }
    private void AcceptReactor(RuntimeSession session,EventIntent intent)
    {
        var key=session.Fighter!.MapKey;
        if(intent.OperationId==Guid.Empty || intent.Kind!=0 || intent.Answer!=0 || intent.RouteId.Length!=0 || intent.EventId!=key.InstanceId ||
            _bossMaps.TryGetValue(key,out var boss)&& (boss.Expired || boss.ResetToken is not null) ||
            !_reactorMaps.TryGetValue(key,out var map) || !map.Loaded || intent.InstanceGeneration!=map.Generation ||
            !map.States.TryGetValue(intent.ActorSlot,out var state))
        {EventReply(session,intent.OperationId,false,"reactor_unavailable");return;}
        var semantic=new ReactorSemantic(intent.OperationId,intent.EventId,intent.InstanceGeneration,intent.StageRevision,intent.ActorSlot,intent.ActorGeneration,intent.DropId,intent.ItemId,intent.Quantity);
        if(_assetOperations.ContainsKey(intent.OperationId))
        {EventReply(session,intent.OperationId,false,_reactorWorks.TryGetValue(intent.OperationId,out var pending)&&pending.Semantic==semantic?"Pending":"reactor_payload_conflict");return;}
        if(EventBusy(session)||session.Fighter.Dead){EventReply(session,intent.OperationId,false,"reactor_busy");return;}
        var input=new ReactorInput(intent.OperationId,new(intent.EventId,intent.InstanceGeneration,intent.ActorSlot,intent.ActorGeneration,intent.StageRevision),
            session.Fighter.X,session.Fighter.Y,session.Fighter.Stats.Hp,intent.DropId,intent.ItemId,intent.Quantity);
        var command=new WorldReactorCommand(intent.OperationId,map.Fence,CaptureEventActor(this,session),map.Placements[intent.ActorSlot-1].SeedId,
            InitialReactor(key,map,intent.ActorSlot-1),input);
        var work=new ReactorWork(session,key,semantic);_reactorWorks.Add(intent.OperationId,work);
        Reserve(new(intent.OperationId,"reactor",[Participant(session)],
            async()=>await _repository.CommitWorldReactorAsync(command,_content.Events!.World.Reactors),
            async()=>await _repository.QueryWorldReactorAsync(intent.OperationId,command.Actor.Owner,command.Actor.Location)){Map=key});
    }
    private bool ApplyReactorReceipt(AssetOperation operation,object receipt)
    {
        if(receipt is not WorldReactorExecution execution)return false;
        bool mutation=operation.Kind=="reactor" && _reactorWorks.TryGetValue(operation.Id,out _);
        bool applyEffects=false;
        bool sourceMap=execution.Receipt.Location==Location(operation.Map);
        if(sourceMap && _reactorMaps.TryGetValue(operation.Map,out var map))
        {
            var state=execution.Current?.State??execution.Receipt.State;
            if(map.Generation==state.InstanceGeneration && map.States.TryGetValue(state.Slot,out var before) && state.Revision>before.Revision)
            {
                map.States[state.Slot]=state;
                applyEffects=mutation && execution.Receipt.State==state;
                if(applyEffects)foreach(var effect in execution.Receipt.Effects)
                {
                    if(effect.Kind==ReactorEffectKind.SpawnMob)
                        for(int index=0;index<effect.Quantity;++index)SpawnEventMob(operation.Map,effect.ContentId,effect.X,effect.Y,operation.Id,index);
                }
                ReactorChanged(operation.Map);
            }
        }
        if(sourceMap && _combatMaps.TryGetValue(operation.Map,out var combat))foreach(var drop in execution.Drops)
            if(drop.PickedBy is null && drop.ExpiresAt>DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() && !combat.RemovedDrops.Contains(drop.DropId) && combat.Drops.TryAdd(drop.DropId,drop))
                RecordDropEvent(operation.Map,drop,DropEventPhase.Spawn);
        if(sourceMap && mutation && _reactorWorks[operation.Id].Semantic.DropId is var consumed && consumed!=Guid.Empty &&
            _combatMaps.TryGetValue(operation.Map,out var consumedMap))
        {if(consumedMap.Drops.Remove(consumed,out var used))RecordDropEvent(operation.Map,used,DropEventPhase.Expired);consumedMap.RemovedDrops.Add(consumed);}
        foreach(var participant in operation.Participants.Where(participant=>Matching(participant,operation.Id)))
        {
            var session=participant.Session;ApplyAssetCharacter(session,execution.Character,operation.Id,"reactor");
            var events=EventState(session);events.LastOperationId=operation.Id;events.NeedsFull=true;
            session.InventoryOperationId=operation.Id;session.InventoryNeedsFull=true;AbilityState(session).OperationId=operation.Id;AbilityState(session).NeedsFull=true;
            if(applyEffects)foreach(var effect in execution.Receipt.Effects.Where(effect=>effect.Kind==ReactorEffectKind.Warp))
                BeginAssetTransfer(session,operation.Id,effect.ContentId,effect.X,effect.Y,session.Fighter!.MapKey.InstanceId);
            EventReply(session,operation.Id,true,execution.Receipt.Code,events.Checkpoint);
        }
        return true;
    }
    private void SpawnEventMob(MapInstanceKey key,int mobId,int x,int y,Guid operation,int index,string sourceKind="event")
    {
        var actor=_content.Preview().Actors.Single(value=>value.ContentId=="mob:"+mobId);
        var definition=_content.Preview().Maps.Single(value=>value.MapId==key.MapId);
        var rule=_content.Combat.Mob(mobId);
        var spawn=new Spawn($"{sourceKind}-{operation:N}-{mobId}-{index}",actor.ContentId,x,y,1);
        var handle=_world.SpawnActor(key,spawn,3,actor.Name,rule.MaxHp,rule.MaxHp);
        var physics=PhysicsWorld.FromMap(definition) with{HalfWidth=actor.CollisionBounds.Width/2,Height=actor.CollisionBounds.Height};
        var mob=new CombatMob(handle,rule,physics,x,y,RandomSeed($"{sourceKind}:{key.WorldId}:{key.ChannelId}:{key.MapId}:{key.InstanceId:N}:{operation:N}:{mobId}:{index}")){MapKey=key};
        _combatMaps[key].Mobs.Add((new(key,spawn,handle,3,actor.Name),mob));
        _eventMobSources.Add(mob,operation);
        if(key.InstanceId==Guid.Empty && mobId is 8500000 or 8800000 && !_bossMaps.ContainsKey(key))
            _bossMaps.Add(key,new(Environment.TickCount64+_bossTimeoutMilliseconds));
    }
    private EventReactorView[] ReactorViews(MapInstanceKey key)=>_reactorMaps.TryGetValue(key,out var map)&&map.Loaded
        ?map.States.Values.OrderBy(state=>state.Slot).Select(state=>
        {
            var definition=_content.Events!.World.Definition(state.TemplateId);
            var step=definition.Steps.SingleOrDefault(step=>step.State==state.State);
            return new EventReactorView{Slot=state.Slot,ActorGeneration=state.ActorGeneration,TemplateId=state.TemplateId,
                State=state.State,Revision=state.Revision,Retired=state.Retired,X=state.X,Y=state.Y,
                RequiredItemId=step?.RequiredItemId??0,RequiredQuantity=step?.RequiredQuantity??0,InteractionRange=definition.InteractionRange};
        }).ToArray():[];
    private void RejectReactor(AssetOperation operation,string code)
    {if(_reactorWorks.TryGetValue(operation.Id,out var work))EventReply(work.Requester,operation.Id,false,code,EventState(work.Requester).Checkpoint);}
}
