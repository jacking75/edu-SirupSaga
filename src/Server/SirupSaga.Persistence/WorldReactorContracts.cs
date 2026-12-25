using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record WorldReactorSnapshot(string SeedId,ReactorState State);
public sealed record WorldReactorCommand(Guid OperationId,MapLeaseFence MapOwner,EventActor Actor,string SeedId,
    ReactorState Initial,ReactorInput Input);
public sealed record WorldReactorReceipt(Guid OperationId,string CharacterId,CombatLocation Location,string SeedId,
    ReactorState State,string Code,ReactorEffect[] Effects,Guid[] DropIds);
public sealed record WorldReactorExecution(WorldReactorReceipt Receipt,AssetCharacterSnapshot Character,CombatDrop[] Drops,WorldReactorSnapshot? Current=null);
public sealed record WorldReactorRespawnCommand(MapLeaseFence MapOwner,string SeedId,ReactorRespawnToken Token);
