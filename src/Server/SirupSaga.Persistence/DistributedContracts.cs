namespace SirupSaga.Persistence;

public sealed record NodeIdentity(string NodeId, Guid Incarnation)
{
    public string OwnerId => NodeId + ":" + Incarnation.ToString("N");
}
public sealed record NodeRegistration(NodeIdentity Identity, string Host, int Port, string HttpBase, bool HostsMaps = true);
public sealed record NodeView(NodeIdentity Identity, string Host, int Port, string HttpBase, long HeartbeatUntil, bool Draining, long Revision, bool HostsMaps = true);
public sealed record MapLeaseFence(CombatLocation Location, NodeIdentity Owner, long OwnerEpoch);
public sealed record MapLeaseView(CombatLocation Location, NodeView Node, long OwnerEpoch, long LeaseUntil, long Revision)
{
    public MapLeaseFence Fence => new(Location, Node.Identity, OwnerEpoch);
}
public sealed record CoordinatorFence(int WorldId, NodeIdentity Owner, long OwnerEpoch);
public sealed record CoordinatorLease(CoordinatorFence Fence, long LeaseUntil);
public sealed record TransferPrepareCommand(Guid TransferId, CoordinatorFence Coordinator, CombatOwner Source,
    MapLeaseFence SourceMap, MapLeaseFence TargetMap, CharacterState Checkpoint, long InventoryRevision,
    int TargetX, int TargetY, long SessionGeneration, long BaselineId, string ContentHash,ScriptPortalBinding? Script=null,string PortalId="");
public sealed record TransferStepCommand(Guid TransferId, CoordinatorFence Coordinator, NodeIdentity Node);
public sealed record TransferRecoveryCommand(Guid TransferId, CoordinatorFence Coordinator, MapLeaseFence NewTarget);
public sealed record TransferReceipt(Guid TransferId, string State, long Revision, string CharacterId,
    string SourceAdmissionId, string TargetAdmissionId, MapLeaseFence SourceMap, MapLeaseFence TargetMap,
    long SourceOwnerEpoch, long TargetOwnerEpoch, long RouteEpoch, long SessionGeneration, long BaselineId,
    string ContentHash, int TargetX, int TargetY, long ExpiresAt);
public sealed record TransferActivation(TransferReceipt Transfer, AdmissionActivation Activation, bool Resumed = false);
public sealed record TransferAttachClaim(Guid GatewayId, Guid SessionId, long SessionGeneration);
public sealed record TransferResumeTicket(string Ticket, Guid TransferId, string CharacterId, string AdmissionId, int WorldId, int ChannelId, long OwnerEpoch, long RouteEpoch, long ExpiresAt);
