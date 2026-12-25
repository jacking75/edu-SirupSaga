using System.Security.Cryptography;
using System.Text;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

namespace SirupSaga.GameNode;

public sealed partial class FrameRuntime
{
    private readonly long _boatCycleMilliseconds;
    private sealed class BoatClock
    {
        public BoatWorldSchedule? Value;
        public long ReceivedAt,NextPoll;
        public Guid? Token;
    }
    private sealed class BoatSession
    {
        public BoatPassenger? Passenger;
        public bool Loaded;
        public long NextPoll;
        public Guid? Token;
    }
    private sealed class BoatFlight(long cycle)
    {
        public readonly long Cycle=cycle;
        public bool Attempted;
        public Guid? Token;
    }
    private readonly Dictionary<(int World,int Channel),BoatClock> _boatClocks=[];
    private readonly Dictionary<RuntimeSession,BoatSession> _boatSessions=[];
    private readonly Dictionary<MapInstanceKey,BoatFlight> _boatFlights=[];
    private sealed record BoatSemantic(Guid Operation,int Action,string Route,int Slot,int Generation);
    private readonly Dictionary<Guid,(RuntimeSession Session,BoatSemantic Semantic)> _boatWorks=[];
    private static Guid BoatSystemId(Guid boarding,long revision,string purpose)=>new(SHA256.HashData(Encoding.UTF8.GetBytes($"boat:{boarding:N}:{revision}:{purpose}"))[..16]);
    private BoatSession BoatState(RuntimeSession session)
    {if(!_boatSessions.TryGetValue(session,out var value))_boatSessions.Add(session,value=new());return value;}
    private bool BoatMap(int id)=>_content.Events?.World.Boats.Any(route=>route.TicketId!=0 &&
        new[]{route.StationMapId,route.TicketMapId,route.DepartureMapId,route.FlightMapId,route.CabinMapId,route.ArrivalMapId}.Contains(id))==true;
    private void AcceptBoat(RuntimeSession session,EventIntent intent)
    {
        if(intent.OperationId==Guid.Empty || intent.Kind!=0 || intent.EventId!=Guid.Empty || intent.InstanceGeneration!=0 || intent.StageRevision!=0 ||
            intent.Answer!=0 || intent.ItemId!=0 || intent.Quantity!=0 || intent.DropId!=Guid.Empty || session.Fighter!.MapKey.InstanceId!=Guid.Empty ||
            !NpcCurrentActor(session,intent.ActorSlot,intent.ActorGeneration,out var npc) ||
            _content.Events!.World.Boats.SingleOrDefault(route=>route.Id==intent.RouteId) is not {} route || route.TicketId==0 ||
            _nodeMembership!.Lease(Location(session.Fighter.MapKey)) is not {} lease)
        {EventReply(session,intent.OperationId,false,"boat_unavailable");return;}
        var semantic=new BoatSemantic(intent.OperationId,intent.Action,intent.RouteId,intent.ActorSlot,intent.ActorGeneration);
        if(_assetOperations.ContainsKey(intent.OperationId))
        {EventReply(session,intent.OperationId,false,_boatWorks.TryGetValue(intent.OperationId,out var old)&&old.Semantic==semantic?"Pending":"boat_payload_conflict");return;}
        if(EventBusy(session)||session.Fighter.Dead){EventReply(session,intent.OperationId,false,"event_busy");return;}
        var command=new BoatOperationCommand(intent.OperationId,lease.Fence,CaptureEventActor(this,session),route,intent.Action,npc,_boatCycleMilliseconds);
        _boatWorks.Add(intent.OperationId,(session,semantic));
        Reserve(new(intent.OperationId,"boat",[Participant(session)],async()=>await _repository.CommitBoatOperationAsync(command),
            async()=>await _repository.QueryBoatOperationAsync(intent.OperationId,command.Actor.Owner,command.Actor.Location)){Map=session.Fighter.MapKey});
    }
    private void AdminBoats()
    {
        if(_content.Events is null || _nodeMembership?.Enabled!=true)return;
        long now=Environment.TickCount64;
        foreach(var session in _sessions.Values.Where(session=>!session.Closing && !session.TransferFrozen && !session.LeaseFailed && session.Lease is not null &&
            session.Fighter is not null && session.Projection is not null).ToArray())
        {
            var key=session.Fighter!.MapKey;var state=BoatState(session);
            if((!state.Loaded || BoatMap(key.MapId) || state.Passenger?.Status is "Boarded" or "Flying") && state.Token is null && now>=state.NextPoll && !EventBusy(session))
            {
                var owner=Owner(session);var location=Location(key);
                var context=new IoContext(session.Binding.SessionId,session.Binding.SessionGeneration,session.Lease!.OwnerEpoch,Guid.NewGuid());state.Token=context.RequestToken;state.NextPoll=now+1000;
                if(!_io.Begin(context,()=>_repository.LoadBoatPassengerAsync(owner,location),completion=>
                {
                    if(state.Token!=completion.Context.RequestToken)return;state.Token=null;
                    if(!SocialCurrent(session,completion.Context)||completion.Error is not null)return;
                    state.Passenger=(BoatPassenger?)completion.Result;state.Loaded=true;EventState(session).NeedsFull=true;
                }))state.Token=null;
            }
            if(!BoatMap(key.MapId) || key.InstanceId!=Guid.Empty || _nodeMembership.Lease(Location(key)) is not {} lease)continue;
            var clockKey=(key.WorldId,key.ChannelId);
            if(!_boatClocks.TryGetValue(clockKey,out var clock))_boatClocks.Add(clockKey,clock=new());
            if(clock.Token is null && now>=clock.NextPoll)
            {
                var context=new IoContext(Guid.Empty,0,0,Guid.NewGuid());clock.Token=context.RequestToken;clock.NextPoll=now+500;
                if(!_io.Begin(context,()=>_repository.LoadBoatScheduleAsync(lease.Fence,_boatCycleMilliseconds),completion=>
                {
                    if(clock.Token!=completion.Context.RequestToken)return;clock.Token=null;
                    if(completion.Result is not BoatWorldSchedule schedule)return;
                    clock.Value=schedule;clock.ReceivedAt=Environment.TickCount64;
                    foreach(var viewer in _sessions.Values.Where(viewer=>viewer.Binding.WorldId==schedule.WorldId && viewer.Binding.ChannelId==schedule.ChannelId && viewer.Projection is not null && BoatMap(viewer.Projection.Key.MapId)))EventState(viewer).NeedsFull=true;
                }))clock.Token=null;
            }
            if(clock.Value is not {} known)continue;
            long utc=known.ServerNow+Math.Max(0,now-clock.ReceivedAt);
            if(state.Passenger is {Status:"Boarded" or "Flying"} passenger && !EventBusy(session) && !HasTransferPending(session) &&
                (utc>=passenger.ArrivalAt || passenger.Status=="Boarded" && utc>=passenger.DepartureAt))
            {
                var route=_content.Events.World.Boats.Single(route=>route.Id==passenger.RouteId);
                Guid operation=BoatSystemId(passenger.BoardingOperationId,passenger.Revision,"advance");
                if(_assetOperations.ContainsKey(operation))continue;
                var command=new BoatAdvanceCommand(operation,lease.Fence,CaptureEventActor(this,session),route,passenger.BoardingOperationId,passenger.Revision,_boatCycleMilliseconds);
                _boatWorks.Add(operation,(session,new(operation,8,route.Id,0,0)));
                Reserve(new(operation,"boat-auto",[Participant(session)],async()=>await _repository.AdvanceBoatAsync(command),
                    async()=>await _repository.QueryBoatOperationAsync(operation,command.Actor.Owner,command.Actor.Location)){Map=key});
            }
        }
        AdminBoatInvasions(now);
    }
    private void AdminBoatInvasions(long now)
    {
        foreach(var key in _world.MapKeys().Where(key=>key.InstanceId==Guid.Empty && key.MapId is 200090010 or 200090000))
        {
            if(!_boatClocks.TryGetValue((key.WorldId,key.ChannelId),out var clock)||clock.Value is not {} known ||
                _nodeMembership!.Lease(Location(key)) is not {} lease)continue;
            var schedule=BoatScheduleRules.At(known.ServerNow+Math.Max(0,now-clock.ReceivedAt),_boatCycleMilliseconds);
            if(!_boatFlights.TryGetValue(key,out var flight)||flight.Cycle!=schedule.CycleId)
            {EraseDynamicMobs(key);_boatFlights[key]=flight=new(schedule.CycleId);}
            if(schedule.CycleId!=known.Schedule.CycleId || !known.Invasion || !schedule.InvasionWindow || flight.Attempted || flight.Token is not null)continue;
            var context=new IoContext(Guid.Empty,0,0,Guid.NewGuid());flight.Token=context.RequestToken;
            if(!_io.Begin(context,()=>_repository.TryStartBoatInvasionAsync(lease.Fence,_boatCycleMilliseconds),completion=>
            {
                if(!_boatFlights.TryGetValue(key,out var current)||!ReferenceEquals(current,flight)||flight.Token!=completion.Context.RequestToken)return;
                flight.Token=null;if(completion.Result is not bool claimed)return;flight.Attempted=true;
                if(!claimed || _nodeMembership.Lease(Location(key))?.Fence!=lease.Fence)return;
                var operation=BoatSystemId(Guid.Empty,flight.Cycle,$"invasion:{key.WorldId}:{key.ChannelId}:{key.MapId}");
                SpawnEventMob(key,8150000,450,300,operation,0);SpawnEventMob(key,8150000,620,300,operation,1);
                foreach(var viewer in _sessions.Values.Where(viewer=>viewer.Projection?.Key==key))EventState(viewer).NeedsFull=true;
            }))flight.Token=null;
        }
    }
    private bool ApplyBoat(AssetOperation operation,object result)
    {
        if(result is not BoatExecution execution)return false;
        foreach(var participant in operation.Participants.Where(participant=>Matching(participant,operation.Id)))
        {
            var session=participant.Session;ApplyAssetCharacter(session,execution.Character,operation.Id,"boat");
            var state=BoatState(session);state.Passenger=execution.CurrentPassenger;state.Loaded=true;state.NextPoll=0;
            var events=EventState(session);events.LastOperationId=operation.Id;events.NeedsFull=true;
            session.InventoryOperationId=operation.Id;session.InventoryNeedsFull=true;AbilityState(session).OperationId=operation.Id;AbilityState(session).NeedsFull=true;
            int target=execution.Character.BaseState.MapId;
            // 작업을 확정할 때 현재 SQL 목적지를 적용한다. 과거 영수증의 읽기 조회는 이동하지 않는다.
            if(operation.Kind is "boat" or "boat-auto" && target!=participant.Fighter.MapKey.MapId && execution.CurrentPassenger is {} passenger &&
                passenger.WorldId==session.Binding.WorldId && passenger.ChannelId==session.Binding.ChannelId)
                BeginAssetTransfer(session,BoatSystemId(passenger.BoardingOperationId,passenger.Revision,"map-transfer"),target,0,300);
            EventReply(session,operation.Id,true,execution.Receipt.Code,events.Checkpoint);
        }
        return true;
    }
    private void RejectBoat(AssetOperation operation,string code)
    {
        if(!_boatWorks.TryGetValue(operation.Id,out var work))return;
        var state=BoatState(work.Session);state.Loaded=false;state.NextPoll=Environment.TickCount64+500;
        if(operation.Kind!="boat-auto")EventReply(work.Session,operation.Id,false,code,EventState(work.Session).Checkpoint);
    }
    private EventBoatView[] BoatViews(RuntimeSession session)
    {
        if(session.Fighter is not {} fighter || fighter.MapKey.InstanceId!=Guid.Empty || _content.Events is null ||
            !_boatClocks.TryGetValue((fighter.MapKey.WorldId,fighter.MapKey.ChannelId),out var clock)||clock.Value is not {} known)return [];
        var schedule=BoatScheduleRules.At(known.ServerNow+Math.Max(0,Environment.TickCount64-clock.ReceivedAt),_boatCycleMilliseconds);
        return _content.Events.World.Boats.Where(route=>route.TicketId!=0 &&
            new[]{route.StationMapId,route.TicketMapId,route.DepartureMapId,route.FlightMapId,route.CabinMapId,route.ArrivalMapId}.Contains(fighter.MapKey.MapId)).Select(route=>
        {
            ActorHandle npc(int id)=>_world.ActorSeeds(fighter.MapKey).FirstOrDefault(seed=>seed.Kind==2 && seed.Spawn.ContentId=="npc:"+id)?.Handle??default;
            var board=npc(route.BoardingNpcId);var seller=npc(route.TicketNpcId);var passenger=BoatState(session).Passenger;
            bool raid=_eventMobSources.Any(pair=>pair.Key.MapKey==fighter.MapKey && pair.Key.Rule.MobId==8150000 && pair.Key.Hp>0);
            return new EventBoatView{RouteId=route.Id,State=passenger?.RouteId==route.Id?passenger.Status:schedule.Boarding?"Boarding":"Waiting",
                CycleId=schedule.CycleId,NextDeparture=schedule.NextDeparture,BoardingAllowed=schedule.Boarding && route.StationMapId==fighter.MapKey.MapId,
                Invasion=raid,TicketId=route.TicketId,TicketPrice=route.TicketPrice,BoardingNpcSlot=board.Slot,BoardingNpcGeneration=board.Generation,
                TicketNpcSlot=seller.Slot,TicketNpcGeneration=seller.Generation};
        }).ToArray();
    }
}
