using SirupSaga.Content;
namespace SirupSaga.Persistence;
public sealed record CashPetWarp(int MapId,int X,int Y,string? TargetCharacterId=null,long TargetOwnerEpoch=0);
public sealed record CashTeleportTarget(string CharacterId,long OwnerEpoch,int MapId);
public sealed record CashPetCommand(CashPetIntent Intent,CombatOwner Owner,CombatLocation Location,CharacterVitals CurrentVitals,long StatsRevision,CashPetWarp? Warp=null);
public sealed record CashPetReceipt(Guid OperationId,bool Accepted,string Code,CashPetSnapshot CashPet,AssetCharacterSnapshot Character,int EffectItemId=0,string EffectText="",int TargetMapId=0,bool Replayed=false);
public sealed record CashMapEffect(Guid OperationId,int ItemId,string Text,string SourceName,long ExpiresAt);
