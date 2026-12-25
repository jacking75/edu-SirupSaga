using MemoryPack;

namespace SirupSaga.Protocol;

[AttributeUsage(AttributeTargets.Class)]
public sealed class WirePacketAttribute(ushort id, bool clientToServer) : Attribute
{
    public ushort Id { get; } = id;
    public bool ClientToServer { get; } = clientToServer;
}

[MemoryPackable, GenerateTypeScript, WirePacket(1, true)]
public partial class Hello
{
    public string ProtocolHash { get; set; } = "";
    public string ContentHash { get; set; } = "";
    public string? Label { get; set; }
    public Guid OperationId { get; set; }
    public long ClientTime { get; set; }
    public long[]? Samples { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(2, false)]
public partial class HelloResult
{
    public bool Accepted { get; set; }
    public string ProtocolHash { get; set; } = "";
    public string ContentHash { get; set; } = "";
    public string? Message { get; set; }
    public long SessionGeneration { get; set; }
    public long ServerTick { get; set; }
    public Guid OperationId { get; set; }
    public long[]? Samples { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(3, true)]
public partial class Ping
{
    public long ClientTime { get; set; }
    public Guid OperationId { get; set; }
    public string? Label { get; set; }
    public long[]? Samples { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(4, false)]
public partial class Pong
{
    public long ClientTime { get; set; }
    public long ServerTick { get; set; }
    public Guid OperationId { get; set; }
    public string? Label { get; set; }
    public long[]? Samples { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(5, false)]
public partial class ProtocolError
{
    public string Code { get; set; } = "";
    public string Message { get; set; } = "";
}

[MemoryPackable, GenerateTypeScript, WirePacket(6, true)]
public partial class Authenticate
{
    public string Ticket { get; set; } = "";
}

[MemoryPackable, GenerateTypeScript, WirePacket(7, false)]
public partial class AuthResult
{
    public bool Accepted { get; set; }
    public string Code { get; set; } = "";
    public Guid CharacterId { get; set; }
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public Guid AdmissionId { get; set; }
    public long OwnerEpoch { get; set; }
    public long SessionGeneration { get; set; }
}

[MemoryPackable, GenerateTypeScript, WirePacket(8, true)]
public partial class LeaveWorld;

[MemoryPackable, GenerateTypeScript, WirePacket(9, false)]
public partial class LeaveResult
{
    public bool Saved { get; set; }
}
