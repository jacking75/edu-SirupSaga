using SirupSaga.Content;

namespace SirupSaga.Persistence;

public sealed record MysticDoorPlacement(int SourceX,int SourceY,int TownMapId,int TownX,int TownY);
public sealed record MysticDoorPair(Guid InstanceId,string OwnerCharacterId,int WorldId,int ChannelId,
 int SourceMapId,int SourceX,int SourceY,int TownMapId,int TownX,int TownY,long StartedAt,long ExpiresAt);
public sealed record MysticDoorUseCommand(Guid OperationId,Guid DoorInstanceId,CombatOwner Owner,CombatLocation Location,
 int X,int Y,CharacterVitals CurrentVitals,long StatsRevision,long InventoryRevision,long SkillRevision,long EffectRevision);
public sealed record MysticDoorUseReceipt(Guid OperationId,Guid DoorInstanceId,int SourceMapId,int MapId,int X,int Y,
 AssetCharacterSnapshot Character,bool Replayed=false);
