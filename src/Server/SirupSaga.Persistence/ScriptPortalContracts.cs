namespace SirupSaga.Persistence;

// source portal 좌표와 Kind는 현재 콘텐츠를 확인한 node가 캡처한다. 클라이언트는 이름만 보낸다.
public sealed record ScriptPortalBinding(string PortalId,int X,int Y);
public sealed record LocalPortalCommand(Guid OperationId,CombatOwner Owner,CombatLocation Source,string PortalId,int OriginalMapId,
    CharacterState Checkpoint,long InventoryRevision,int TargetMapId,int TargetX,int TargetY,ScriptPortalBinding? Script=null);
public sealed record LocalPortalReceipt(Guid OperationId,string Code,int TargetMapId,int TargetX,int TargetY,int SourceMapId,string PortalId,bool Replayed=false);
public sealed record LocalPortalExecution(LocalPortalReceipt Receipt,AssetCharacterSnapshot Character);
