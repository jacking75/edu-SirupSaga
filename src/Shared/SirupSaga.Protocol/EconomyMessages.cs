using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable,GenerateTypeScript]
public partial class EconomyInputIntent
{
    public Guid OperationId {get;set;}
    [WireRange(0,21)] public int Action {get;set;}
    public Guid GroupId {get;set;}
    public Guid TargetCharacterId {get;set;}
    public string TargetName {get;set;}="";
    public Guid ItemInstanceId {get;set;}
    [WireRange(0,32767)] public int Quantity {get;set;}
    [WireRange(0,1_000_000_000_000)] public long Mesos {get;set;}
    public Guid InvitationId {get;set;}
    [WireRange(0,5)] public int Role {get;set;}
    public string Text {get;set;}="";
    [WireRange(0,255)] public int EmblemBackground {get;set;}
    [WireRange(0,255)] public int EmblemSymbol {get;set;}
    [WireRange(0,15)] public int EmblemColor {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpectedRevision {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(54,true)]
public partial class EconomyUse
{
    public EconomyInputIntent Intent {get;set;}=new();
    [WireRange(1,int.MaxValue)] public int MapId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(55,true)]
public partial class EconomyRequest
{
    [WireRange(1,int.MaxValue)] public int MapId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyOfferView
{
    public Guid CharacterId {get;set;}
    [WireRange(0,1_000_000_000_000)] public long Mesos {get;set;}
    public InventoryItemView[] Items {get;set;}=[];
    public bool Locked {get;set;}
    public bool Confirmed {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyTradeView
{
    public Guid TradeId {get;set;}
    public Guid A {get;set;}
    public Guid B {get;set;}
    public string State {get;set;}="";
    [WireRange(0,long.MaxValue)] public long Revision {get;set;}
    [WireRange(0,long.MaxValue)] public long OfferRevision {get;set;}
    public EconomyOfferView[] Offers {get;set;}=[];
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyListingView
{
    public Guid ListingId {get;set;}
    public Guid SellerId {get;set;}
    public InventoryItemView Item {get;set;}=new();
    [WireRange(1,1_000_000_000_000)] public long Price {get;set;}=1;
    [WireRange(0,long.MaxValue)] public long Revision {get;set;}
    public string State {get;set;}="";
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyGuildMemberView
{
    public Guid CharacterId {get;set;}
    [WireRange(1,5)] public int Role {get;set;}=5;
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyGuildView
{
    public Guid GuildId {get;set;}
    public string Name {get;set;}="";
    [WireRange(0,long.MaxValue)] public long Revision {get;set;}
    public Guid LeaderId {get;set;}
    public EconomyGuildMemberView[] Members {get;set;}=[];
    public string Notice {get;set;}="";
    public string[] Titles {get;set;}=[];
    [WireRange(0,255)] public int EmblemBackground {get;set;}
    [WireRange(0,255)] public int EmblemSymbol {get;set;}
    [WireRange(0,15)] public int EmblemColor {get;set;}
    [WireRange(0,long.MaxValue)] public long Points {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyGuildInvitationView
{
    public Guid InvitationId {get;set;}
    public Guid GuildId {get;set;}
    public Guid FromId {get;set;}
    public Guid ToId {get;set;}
    [WireRange(0,long.MaxValue)] public long ExpiresAt {get;set;}
    public string Name {get;set;}="";
    public bool CreationContract {get;set;}
    [WireRange(0,6)] public int SignedCount {get;set;}
    [WireRange(0,6)] public int RequiredSignatures {get;set;}
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyReturnView
{
    public Guid ReturnId {get;set;}
    public InventoryItemView Item {get;set;}=new();
}
[MemoryPackable,GenerateTypeScript]
public partial class EconomyBalanceReturnView
{
    public Guid ReturnId {get;set;}
    [WireRange(1,1_000_000_000_000)] public long Mesos {get;set;}=1;
}
[MemoryPackable,GenerateTypeScript,WirePacket(56,false)]
public partial class EconomyFull
{
    public int WorldId {get;set;}
    public int ChannelId {get;set;}
    public int MapId {get;set;}
    public Guid InstanceId {get;set;}
    public Guid CharacterId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
    [WireRange(0,long.MaxValue)] public long Revision {get;set;}
    public Guid SnapshotId {get;set;}
    [WireRange(0,63)] public int ChunkIndex {get;set;}
    [WireRange(1,64)] public int ChunkCount {get;set;}=1;
    [WireRange(0,16)] public int TotalTrades {get;set;}
    [WireRange(0,64)] public int TotalListings {get;set;}
    [WireRange(0,64)] public int TotalReturns {get;set;}
    public EconomyTradeView[] Trades {get;set;}=[];
    public EconomyListingView[] Listings {get;set;}=[];
    public EconomyGuildView? Guild {get;set;}
    public EconomyGuildInvitationView[] Invitations {get;set;}=[];
    public SocialMemberView[] Players {get;set;}=[];
    public EconomyReturnView[] Returns {get;set;}=[];
    public EconomyBalanceReturnView[] BalanceReturns {get;set;}=[];
}
[MemoryPackable,GenerateTypeScript,WirePacket(57,false)]
public partial class EconomyResult
{
    public Guid OperationId {get;set;}
    public bool Accepted {get;set;}
    public string Code {get;set;}="";
    public string Status {get;set;}="";
    [WireRange(0,long.MaxValue)] public long Revision {get;set;}
    public Guid[] ChangedCharacterIds {get;set;}=[];
    public long BaselineId {get;set;}
    public long SessionGeneration {get;set;}
    public long OwnerEpoch {get;set;}
}
[MemoryPackable,GenerateTypeScript,WirePacket(58,true)]
public partial class EconomyAck
{
    public Guid EventId {get;set;}
    [WireRange(1,int.MaxValue)] public int MapId {get;set;}
    [WireRange(1,long.MaxValue)] public long BaselineId {get;set;}
    [WireRange(1,long.MaxValue)] public long SessionGeneration {get;set;}
    [WireRange(1,long.MaxValue)] public long OwnerEpoch {get;set;}
}
