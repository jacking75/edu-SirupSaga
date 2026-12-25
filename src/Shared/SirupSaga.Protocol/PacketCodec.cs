using System.Buffers.Binary;

namespace SirupSaga.Protocol;

public sealed class ProtocolViolationException(string message) : Exception(message);
public readonly record struct PacketHeader(PacketId PacketId, uint Sequence, ulong RequestId);
public sealed record DecodedPacket(PacketHeader Header, object Body);

public static class PacketCodec
{
    public static byte[] Encode<T>(PacketId id, uint sequence, ulong requestId, T body)
    {
        if (body is null || sequence == 0) throw new ProtocolViolationException("DTO/sequence가 유효하지 않다.");
        byte[] payload = PacketBody.Serialize(id, body);
        BodyGuard.Validate(id, payload);
        var bytes = new byte[ProtocolContract.HeaderSize + payload.Length];
        if (bytes.Length > ProtocolContract.MaxPacketSize) throw new ProtocolViolationException("패킷 크기 상한을 초과한다.");
        var span = bytes.AsSpan();
        BinaryPrimitives.WriteUInt32LittleEndian(span, (uint)bytes.Length);
        BinaryPrimitives.WriteUInt16LittleEndian(span[4..], (ushort)id);
        BinaryPrimitives.WriteUInt16LittleEndian(span[6..], ProtocolContract.Version);
        BinaryPrimitives.WriteUInt32LittleEndian(span[8..], sequence);
        BinaryPrimitives.WriteUInt64LittleEndian(span[12..], requestId);
        payload.CopyTo(span[ProtocolContract.HeaderSize..]);
        return bytes;
    }

    public static DecodedPacket Decode(ReadOnlySpan<byte> bytes)
    {
        var header = ReadHeader(bytes);
        var id = header.PacketId;
        var body = bytes[ProtocolContract.HeaderSize..];
        BodyGuard.Validate(id, body);
        object decoded = PacketBody.Deserialize(id, body);
        return new(header, decoded);
    }

    public static PacketHeader ReadHeader(ReadOnlySpan<byte> bytes)
    {
        if (bytes.Length < ProtocolContract.HeaderSize || bytes.Length > ProtocolContract.MaxPacketSize ||
            BinaryPrimitives.ReadUInt32LittleEndian(bytes) != bytes.Length ||
            BinaryPrimitives.ReadUInt16LittleEndian(bytes[6..]) != ProtocolContract.Version ||
            BinaryPrimitives.ReadUInt32LittleEndian(bytes[20..]) != 0 || BinaryPrimitives.ReadUInt32LittleEndian(bytes[8..]) == 0)
            throw new ProtocolViolationException("패킷 헤더가 유효하지 않다.");
        var id = (PacketId)BinaryPrimitives.ReadUInt16LittleEndian(bytes[4..]);
        if (!Enum.IsDefined(id)) throw new ProtocolViolationException("등록되지 않은 PacketId다.");
        return new(id, BinaryPrimitives.ReadUInt32LittleEndian(bytes[8..]), BinaryPrimitives.ReadUInt64LittleEndian(bytes[12..]));
    }
}
