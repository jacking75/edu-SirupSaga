using MemoryPack;

namespace SirupSaga.Protocol;

[MemoryPackable, GenerateTypeScript]
public partial class SocialIntent
{
    public Guid OperationId { get; set; }
    [WireRange(0,10)] public int Action { get; set; }
    public string TargetName { get; set; } = "";
    public Guid TargetCharacterId { get; set; }
    public Guid InvitationId { get; set; }
    [WireRange(0,4)] public int ChatChannel { get; set; }
    public string Text { get; set; } = "";
    [WireRange(0,long.MaxValue)] public long ExpectedRevision { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(48,true)]
public partial class SocialUse
{
    public SocialIntent Intent { get; set; } = new();
    [WireRange(1,int.MaxValue)] public int MapId { get; set; }
    [WireRange(1,long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1,long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1,long.MaxValue)] public long OwnerEpoch { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(49,true)]
public partial class SocialRequest
{
    [WireRange(1,int.MaxValue)] public int MapId { get; set; }
    [WireRange(1,long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1,long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1,long.MaxValue)] public long OwnerEpoch { get; set; }
}
[MemoryPackable, GenerateTypeScript]
public partial class SocialMemberView
{
    public Guid CharacterId { get; set; }
    public string Name { get; set; } = "";
    public bool Online { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    [WireRange(0,32767)] public int Hp { get; set; }
    [WireRange(1,32767)] public int MaxHp { get; set; } = 1;
    [WireRange(1,200)] public int Level { get; set; } = 1;
    public int Job { get; set; }
}
[MemoryPackable, GenerateTypeScript]
public partial class SocialInvitationView
{
    public Guid InvitationId { get; set; }
    [WireRange(0,1)] public int Kind { get; set; }
    public Guid FromCharacterId { get; set; }
    public string FromName { get; set; } = "";
    public Guid ToCharacterId { get; set; }
    public string ToName { get; set; } = "";
    public Guid PartyId { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(50,false)]
public partial class SocialFull
{
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public int MapId { get; set; }
    public Guid InstanceId { get; set; }
    public Guid CharacterId { get; set; }
    [WireRange(1,long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1,long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1,long.MaxValue)] public long OwnerEpoch { get; set; }
    [WireRange(0,long.MaxValue)] public long Revision { get; set; }
    public SocialMemberView[] Buddies { get; set; } = [];
    public SocialInvitationView[] Invitations { get; set; } = [];
    public Guid PartyId { get; set; }
    public Guid LeaderCharacterId { get; set; }
    public SocialMemberView[] PartyMembers { get; set; } = [];
    public Guid SnapshotId { get; set; }
    [WireRange(0,3)] public int ChunkIndex { get; set; }
    [WireRange(1,4)] public int ChunkCount { get; set; } = 1;
    [WireRange(20,255)] public int BuddyCapacity { get; set; } = 20;
}
[MemoryPackable, GenerateTypeScript, WirePacket(51,false)]
public partial class SocialResult
{
    public Guid OperationId { get; set; }
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    [WireRange(0,long.MaxValue)] public long Revision { get; set; }
    public long BaselineId { get; set; }
    public long SessionGeneration { get; set; }
    public long OwnerEpoch { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(52,false)]
public partial class SocialChat
{
    public Guid EventId { get; set; }
    public Guid MessageId { get; set; }
    public Guid SenderCharacterId { get; set; }
    public string SenderName { get; set; } = "";
    [WireRange(0,4)] public int Channel { get; set; }
    public string Text { get; set; } = "";
    [WireRange(0,long.MaxValue)] public long MembershipRevision { get; set; }
    public long BaselineId { get; set; }
    public long SessionGeneration { get; set; }
    public long OwnerEpoch { get; set; }
    // Local 채널에서 보낸 사람이 수신자 baseline에 보이는 actor일 때만 채운다. 그 외에는 0/0이다.
    [WireRange(0,int.MaxValue)] public int SenderSlot { get; set; }
    [WireRange(0,int.MaxValue)] public int SenderGeneration { get; set; }
}
[MemoryPackable, GenerateTypeScript, WirePacket(53,true)]
public partial class SocialAck
{
    public Guid EventId { get; set; }
    [WireRange(1,int.MaxValue)] public int MapId { get; set; }
    [WireRange(1,long.MaxValue)] public long BaselineId { get; set; }
    [WireRange(1,long.MaxValue)] public long SessionGeneration { get; set; }
    [WireRange(1,long.MaxValue)] public long OwnerEpoch { get; set; }
}
