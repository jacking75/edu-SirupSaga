using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record BoatPassenger(Guid BoardingOperationId,string CharacterId,int WorldId,int ChannelId,string RouteId,
    long DepartureCycle,long DepartureAt,long ArrivalAt,string Status,long Revision);
public sealed record BoatOperationCommand(Guid OperationId,MapLeaseFence MapOwner,EventActor Actor,BoatRouteDefinition Route,
    int Action,int NpcId,long CycleMilliseconds);
public sealed record BoatAdvanceCommand(Guid OperationId,MapLeaseFence MapOwner,EventActor Actor,BoatRouteDefinition Route,
    Guid BoardingOperationId,long ExpectedRevision,long CycleMilliseconds);
public sealed record BoatReceipt(Guid OperationId,string CharacterId,CombatLocation Source,string RouteId,int Action,string Code,
    int DestinationMapId,BoatPassenger? Passenger);
public sealed record BoatExecution(BoatReceipt Receipt,AssetCharacterSnapshot Character,BoatPassenger? CurrentPassenger,bool Replayed=false);
public sealed record BoatWorldSchedule(int WorldId,int ChannelId,long ServerNow,BoatSchedule Schedule,bool Invasion);
