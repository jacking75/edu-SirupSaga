using SirupSaga.Content;
namespace SirupSaga.Persistence;
public enum ChairAction{Sit=1,Stand=2,Recover=3,ResetAdmission=4}
public sealed record ChairAuthority(ChairPosture Posture,long OwnerEpoch,CombatLocation Location);
public sealed record ChairCommand(Guid OperationId,ChairAction Action,CombatOwner Owner,CombatLocation Location,
    long ExpectedRevision,Guid ItemInstanceId,long InventoryRevision,long StatsRevision,CharacterVitals CurrentVitals,
    int X,int Y,bool GroundedIdle,long CapturedNextHealAt=0,long CapturedHealSequence=0);
public sealed record ChairReceipt(Guid OperationId,string Code,ChairAuthority Chair,AssetCharacterSnapshot Character,int HpRecovered=0,bool Replayed=false);
public sealed record ChairQuery(ChairReceipt? Receipt,ChairAuthority Chair,AssetCharacterSnapshot Character);
