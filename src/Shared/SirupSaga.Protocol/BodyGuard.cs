using System.Buffers.Binary;
using System.Reflection;
using System.Text;
using MemoryPack;

namespace SirupSaga.Protocol;

/// <summary>MemoryPack 할당 전에 등록된 스키마 전체를 읽어 길이와 정확한 필드 수를 확인한다.</summary>
public static class BodyGuard
{
    public const int MaxStringBytes = 4096;
    public const int MaxArrayItems = 128;
    private static readonly UTF8Encoding StrictUtf8 = new(false, true);
    private static readonly UnicodeEncoding StrictUtf16 = new(false, false, true);
    public const int MaxDepth = 8;
    public const int MaxObjects = 1024;
    private sealed record Field(Type Type, bool Nullable, bool ElementNullable, WireRangeAttribute? Range);
    private static readonly Dictionary<Type, Field[]> Schemas = BuildSchemas();
    private static readonly Dictionary<PacketId, Type> PacketTypes = typeof(Hello).Assembly.GetTypes()
        .Where(t => t.GetCustomAttribute<WirePacketAttribute>() is not null)
        .ToDictionary(t => (PacketId)t.GetCustomAttribute<WirePacketAttribute>()!.Id, t => t);

    private static Dictionary<Type, Field[]> BuildSchemas()
    {
        var nullability = new NullabilityInfoContext();
        return typeof(Hello).Assembly.GetTypes().Where(t => t.GetCustomAttribute<GenerateTypeScriptAttribute>() is not null)
            .ToDictionary(t => t,
                t => t.GetProperties().OrderBy(p => p.MetadataToken)
                    .Select(p => new Field(p.PropertyType, nullability.Create(p).ReadState == NullabilityState.Nullable,
                        nullability.Create(p).ElementType?.ReadState == NullabilityState.Nullable, p.GetCustomAttribute<WireRangeAttribute>())).ToArray());
    }

    public static void Validate(PacketId id, ReadOnlySpan<byte> body)
    {
        if (!PacketTypes.TryGetValue(id, out var type)) throw new ProtocolViolationException("등록되지 않은 PacketId다.");
        if (body.Length > ProtocolContract.MaxPacketSize - ProtocolContract.HeaderSize) throw new ProtocolViolationException("body 크기 상한을 초과한다.");
        int offset = 0, objects = 0;
        ReadObject(body, ref offset, type, false, 0, ref objects);
        if (offset != body.Length) throw new ProtocolViolationException("DTO 뒤에 불필요한 데이터가 있다.");
    }

    private static void ReadObject(ReadOnlySpan<byte> body, ref int offset, Type type, bool nullable, int depth, ref int objects)
    {
        if (depth > MaxDepth || ++objects > MaxObjects) throw new ProtocolViolationException("DTO 중첩/객체 상한을 초과한다.");
        byte count = Take(body, ref offset, 1)[0];
        if (count == 255 && nullable) return;
        if (!Schemas.TryGetValue(type, out var fields) || count != fields.Length) throw new ProtocolViolationException("DTO 필드 수가 일치하지 않는다.");
        foreach (var field in fields) ReadField(body, ref offset, field, depth + 1, ref objects);
    }

    private static ReadOnlySpan<byte> Take(ReadOnlySpan<byte> body, ref int offset, int count)
    {
        if (count < 0 || count > body.Length - offset) throw new ProtocolViolationException("DTO 길이가 부족하다.");
        var value = body.Slice(offset, count);
        offset += count;
        return value;
    }

    private static int Int32(ReadOnlySpan<byte> body, ref int offset) => BinaryPrimitives.ReadInt32LittleEndian(Take(body, ref offset, 4));

    private static void ReadField(ReadOnlySpan<byte> body, ref int offset, Field field, int depth, ref int objects)
    {
        if (field.Type == typeof(string))
        {
            int length = Int32(body, ref offset);
            if (length == -1)
            {
                if (!field.Nullable) throw new ProtocolViolationException("필수 문자열이 null이다.");
                return;
            }
            try
            {
                if (length >= 0)
                {
                    if (length > MaxStringBytes / 2) throw new ProtocolViolationException("UTF-16 문자열 상한을 초과한다.");
                    _ = StrictUtf16.GetCharCount(Take(body, ref offset, length * 2));
                }
                else
                {
                    int byteCount = ~length;
                    int charCount = Int32(body, ref offset);
                    if (byteCount > MaxStringBytes || charCount < 0 || charCount > MaxStringBytes ||
                        StrictUtf8.GetCharCount(Take(body, ref offset, byteCount)) != charCount)
                        throw new ProtocolViolationException("UTF-8 문자열 길이가 유효하지 않다.");
                }
            }
            catch (DecoderFallbackException) { throw new ProtocolViolationException("문자열 인코딩이 유효하지 않다."); }
            return;
        }
        if (field.Type.IsArray)
        {
            int count = Int32(body, ref offset);
            if (count == -1 && field.Nullable) return;
            if (count < 0 || count > MaxArrayItems) throw new ProtocolViolationException("배열 할당 상한을 초과한다.");
            var element = new Field(field.Type.GetElementType()!, field.ElementNullable, false, null);
            for (int i = 0; i < count; ++i) ReadField(body, ref offset, element, depth + 1, ref objects);
            return;
        }
        if (field.Type == typeof(bool))
        {
            if (Take(body, ref offset, 1)[0] > 1) throw new ProtocolViolationException("bool 값이 유효하지 않다.");
            return;
        }
        if (field.Type == typeof(Guid)) { _ = Take(body, ref offset, 16); return; }
        if (field.Type == typeof(long)) { CheckRange(BinaryPrimitives.ReadInt64LittleEndian(Take(body, ref offset, 8)), field.Range); return; }
        if (field.Type == typeof(int)) { CheckRange(Int32(body, ref offset), field.Range); return; }
        if (Schemas.ContainsKey(field.Type)) { ReadObject(body, ref offset, field.Type, field.Nullable, depth, ref objects); return; }
        throw new ProtocolViolationException($"미지원 wire 타입이다: {field.Type.Name}");
    }

    private static void CheckRange(long value, WireRangeAttribute? range)
    {
        if (range is not null && (value < range.Minimum || value > range.Maximum)) throw new ProtocolViolationException("wire 숫자 범위가 유효하지 않다.");
    }
}
