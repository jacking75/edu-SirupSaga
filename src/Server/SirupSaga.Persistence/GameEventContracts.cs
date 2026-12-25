using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record EventActor(CombatOwner Owner,CombatLocation Location,long ExpectedStatsRevision,long ExpectedInventoryRevision,CharacterVitals CurrentVitals);
public sealed record EventPattern(int MapId,string Answer);
public sealed record EventMemberQuestion(Guid CharacterId,EventQuestion Question,bool Completed=false);
public sealed record EventCheckpoint(PartyEventState State,Guid PartyId,long PartyRevision,MapLeaseFence InstanceOwner,
    string Status,EventPattern[] Patterns,EventMemberQuestion[] Questions,EventBoxExitIntent[]? BoxExits=null);
public sealed record EventBoxExitIntent(Guid CharacterId,Guid OperationId);
public sealed record EventMemberAssets(Guid CharacterId,AssetCharacterSnapshot Assets,NpcCharacterSnapshot? Npc=null);
public sealed record EventExitIntent(Guid EventId,long Generation,Guid CharacterId,int WorldId,int ChannelId,int MapId,bool Acknowledged);
public sealed record EventReceipt(Guid OperationId,Guid EventId,long Generation,string Action,string Code,long Revision,Guid[] RewardedCharacters);
public sealed record EventPersonalRewardView(Guid CharacterId,EventPersonalRewardKind Kind,int ItemId,int Quantity,int DestinationMapId);
public sealed record EventExecution(EventReceipt Receipt,EventCheckpoint Checkpoint,EventMemberAssets[] Characters,EventExitIntent[] Exits,EventPersonalRewardView[]? PersonalRewards=null,bool Applied=false);
public sealed record EventStartCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,Guid EventId,long Generation,
    PartyEventKind Kind,Guid PartyId,long PartyRevision,Guid LeaderId,EventActor[] Members);
public sealed record BalrogCompleteCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,
    PartyEventFence Fence,long PartyRevision,Guid LeaderId,Guid KillRewardId,EventActor[] Actors);
public sealed record EventStageCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,PartyEventFence Fence,
    long PartyRevision,Guid LeaderId,int MapId,EventActor[] Actors,int[] Occupants);
public sealed record EventPortalCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,PartyEventFence Fence,
    long PartyRevision,Guid CharacterId,int SourceMap,int TargetMap,EventActor[] Actors);
public sealed record EventBoxCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,PartyEventFence Fence,
    long PartyRevision,Guid CharacterId,string PortalId,int X,int Y,EventActor[] Actors);
public sealed record EventLeaveCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,PartyEventFence Fence,
    Guid CharacterId,EventActor[] Actors,bool BonusExit=false);
public sealed record EventTimeoutCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,PartyEventTimer Timer,EventActor[] Actors);
public sealed record EventCrashCloseCommand(Guid OperationId,CoordinatorFence Coordinator,Guid EventId,long Generation,EventActor[]? CurrentActors=null);
public sealed record EventAbandonedCloseCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,
    Guid EventId,long Generation,Guid CharacterId,EventActor[]? CurrentActors=null);
public sealed record EventExitAckCommand(Guid OperationId,CoordinatorFence Coordinator,Guid EventId,long Generation,EventActor Actor);
public enum EventPersonalRewardKind { CouponPass,AlleyPrize,MineKeys,MineDocuments,ToyCastlePrize }
public sealed record EventPersonalRewardCommand(Guid OperationId,CoordinatorFence Coordinator,MapLeaseFence InstanceOwner,PartyEventFence Fence,
    long PartyRevision,EventPersonalRewardKind Kind,EventActor Actor,EventActor[]? Participants=null);
