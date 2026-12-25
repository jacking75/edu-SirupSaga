using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record WorldNpcCommand(Guid OperationId,MapLeaseFence MapOwner,EventActor Actor,int NpcId,WorldNpcAction Action);
public sealed record WorldNpcReceipt(Guid OperationId,string CharacterId,CombatLocation Source,int NpcId,WorldNpcAction Action,string Code,NpcWarp? Warp);
public sealed record WorldNpcExecution(WorldNpcReceipt Receipt,NpcCharacterSnapshot Character,bool Replayed=false);
