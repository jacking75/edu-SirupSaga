using System.Buffers.Binary;
using MemoryPack;
using System.Runtime.CompilerServices;

namespace SirupSaga.Transport;

[MemoryPackable]
public partial class NodeEnvelope
{
    public Guid SessionId { get; set; }
    public Guid GatewayId { get; set; }
    public long SessionGeneration { get; set; }
    public long CharacterOwnerEpoch { get; set; }
    public long RouteEpoch { get; set; }
    public byte[] Packet { get; set; } = [];
    public Guid CharacterId { get; set; }
    public Guid AdmissionId { get; set; }
    public int WorldId { get; set; }
    public int ChannelId { get; set; }
    public long AdmissionExpiresAt { get; set; }
}

public static class EnvelopeCodec
{
    private static readonly ConditionalWeakTable<Stream,FrameReader> Readers=new();
    public const int FixedSize = 109;
    public const int MaxSize = 65536 + FixedSize;
    public static byte[] Encode(NodeEnvelope envelope) => MemoryPackSerializer.Serialize(envelope);
    public static NodeEnvelope Decode(ReadOnlySpan<byte> bytes)
    {
        // Eleven members: the original binding/packet followed by admission IDs.
        // Validate its advertised count before the library allocates an array.
        if (bytes.Length < FixedSize || bytes.Length > MaxSize || bytes[0] != 11)
            throw new InvalidDataException("Invalid internal envelope");
        int packetLength = BinaryPrimitives.ReadInt32LittleEndian(bytes.Slice(57, 4));
        if (packetLength is < 0 or > 65536 || bytes.Length != FixedSize + packetLength)
            throw new InvalidDataException("Invalid internal packet length");
        return MemoryPackSerializer.Deserialize<NodeEnvelope>(bytes)
            ?? throw new InvalidDataException("Null internal envelope");
    }
    public static async ValueTask WriteAsync(Stream stream, NodeEnvelope envelope, CancellationToken token)
        =>await WriteBatchAsync(stream,[envelope],token);

    public static async ValueTask WriteBatchAsync(Stream stream,IReadOnlyList<NodeEnvelope> envelopes,CancellationToken token)
    {
        if(envelopes.Count is<1 or>64)throw new InvalidDataException("Invalid internal batch count");
        var encoded=new byte[envelopes.Count][];int size=0;
        for(int i=0;i<encoded.Length;i++){encoded[i]=Encode(envelopes[i]);if(encoded[i].Length>MaxSize)throw new InvalidDataException("Invalid internal frame size");size=checked(size+4+encoded[i].Length);}
        if(size>128*1024+4*64)throw new InvalidDataException("Invalid internal batch size");
        byte[] bytes=new byte[size];int offset=0;
        foreach(var frame in encoded){BinaryPrimitives.WriteInt32LittleEndian(bytes.AsSpan(offset),frame.Length);offset+=4;frame.CopyTo(bytes,offset);offset+=frame.Length;}
        await stream.WriteAsync(bytes,token);
    }
    public static async ValueTask<NodeEnvelope> ReadAsync(Stream stream, CancellationToken token)
    {
        var reader=Readers.GetValue(stream,s=>new(s));
        byte[] prefix = new byte[4];
        await reader.ReadExactlyAsync(prefix, token);
        int length = BinaryPrimitives.ReadInt32LittleEndian(prefix);
        if (length is < FixedSize or > MaxSize) throw new InvalidDataException("Invalid frame length");
        byte[] bytes = new byte[length];
        await reader.ReadExactlyAsync(bytes, token);
        return Decode(bytes);
    }

    // 내부 연결의 단일 reader만 소유한다. 길이/본문마다 작은 socket read를
    // 발행하지 않고 bounded 수신 buffer에서 여러 연속 frame을 분리한다.
    private sealed class FrameReader(Stream stream)
    {
        private readonly byte[] _buffer=new byte[64*1024];
        private int _offset,_count;
        public async ValueTask ReadExactlyAsync(Memory<byte> destination,CancellationToken token)
        {
            while(!destination.IsEmpty)
            {
                if(_count==0)
                {
                    _offset=0;_count=await stream.ReadAsync(_buffer,token);
                    if(_count==0)throw new EndOfStreamException();
                }
                int count=Math.Min(destination.Length,_count);
                _buffer.AsMemory(_offset,count).CopyTo(destination);destination=destination[count..];_offset+=count;_count-=count;
            }
        }
    }
}
