using System.Diagnostics;
using System.Buffers.Binary;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using MemoryPack;
using SirupSaga.Protocol;

string root = Path.GetFullPath(args.ElementAtOrDefault(1) ?? Environment.CurrentDirectory);
string command = args.ElementAtOrDefault(0) ?? "generate";
var nullable = new NullabilityInfoContext();
var wireTypes = typeof(Hello).Assembly.GetTypes().Where(t => t.GetCustomAttribute<GenerateTypeScriptAttribute>() is not null).OrderBy(t => t.Name).ToArray();
string TypeName(Type type) => type.IsArray ? TypeName(type.GetElementType()!) + "[]" :
    type == typeof(long) ? "long" : type == typeof(Guid) ? "Guid" : type == typeof(bool) ? "bool" :
    type == typeof(string) ? "string" : type == typeof(int) ? "int" : wireTypes.Contains(type) ? type.Name : throw new InvalidOperationException("미지원 wire 타입이다.");
var types = wireTypes.Select(t => new
    {
        name = t.Name,
        fields = t.GetProperties().OrderBy(p => p.MetadataToken).Select(p => new
        {
            name = p.Name,
            type = TypeName(p.PropertyType),
            nullable = nullable.Create(p).ReadState == NullabilityState.Nullable,
            elementNullable = nullable.Create(p).ElementType?.ReadState == NullabilityState.Nullable,
            minimum = p.GetCustomAttribute<WireRangeAttribute>()?.Minimum.ToString(System.Globalization.CultureInfo.InvariantCulture),
            maximum = p.GetCustomAttribute<WireRangeAttribute>()?.Maximum.ToString(System.Globalization.CultureInfo.InvariantCulture)
        }).ToArray()
    }).ToArray();
var packets = wireTypes.Where(t => t.GetCustomAttribute<WirePacketAttribute>() is not null)
    .OrderBy(t => t.GetCustomAttribute<WirePacketAttribute>()!.Id).Select(t => new
    {
        id = t.GetCustomAttribute<WirePacketAttribute>()!.Id,
        name = t.Name,
        clientToServer = t.GetCustomAttribute<WirePacketAttribute>()!.ClientToServer,
        fields = types.Single(x => x.name == t.Name).fields
    }).ToArray();
var schema = new
{
    version = 1, maxPacketSize = 65536, maxStringBytes = 4096, maxArrayItems = 128, maxDepth = 8, maxObjects = 1024,
    header = new[] { "TotalSize:u32:0", "PacketId:u16:4", "ProtocolVersion:u16:6", "Sequence:u32:8", "RequestId:u64:12", "Flags:u16:20", "Reserved:u16:22", "Body:MemoryPack:24" },
    packets, types
};
// 해시와 게시 파일이 OS 개행에 좌우되면 Windows의 check가 커밋본과 어긋난다. 개행을 LF로 고정한다.
var indented = new JsonSerializerOptions { WriteIndented = true, NewLine = "\n" };
string schemaJson = JsonSerializer.Serialize(schema, indented);
string hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(schemaJson)));
string cs = "// SirupSaga.ProtocolTool에서 생성한다.\nnamespace SirupSaga.Protocol;\npublic enum PacketId : ushort\n{\n" +
    string.Join("\n", packets.Select(p => $"    {p.name} = {p.id},")) +
    $"\n}}\npublic static class ProtocolContract\n{{\n    public const ushort Version = 1;\n    public const int HeaderSize = 24;\n    public const int MaxPacketSize = 65536;\n    public const string Hash = \"{hash}\";\n}}\n" +
    "internal static class PacketBody\n{\n    public static byte[] Serialize(PacketId id, object value) => (id, value) switch\n    {\n" +
    string.Join("\n", packets.Select(p => $"        (PacketId.{p.name}, {p.name} typed) => MemoryPack.MemoryPackSerializer.Serialize(typed),")) +
    "\n        _ => throw new ProtocolViolationException(\"PacketId와 DTO가 일치하지 않는다.\")\n    };\n    public static object Deserialize(PacketId id, ReadOnlySpan<byte> body) => id switch\n    {\n" +
    string.Join("\n", packets.Select(p => $"        PacketId.{p.name} => MemoryPack.MemoryPackSerializer.Deserialize<{p.name}>(body)!,")) +
    "\n        _ => throw new ProtocolViolationException(\"등록되지 않은 PacketId다.\")\n    };\n}\n";
string ts = "// SirupSaga.ProtocolTool에서 생성한다.\nexport enum PacketId {\n" +
    string.Join("\n", packets.Select(p => $"  {p.name} = {p.id},")) +
    $"\n}}\nexport const ProtocolHash = '{hash}';\nexport const HeaderSize = 24;\nexport const MaxPacketSize = 65536;\nexport const TypeSchemas = " + JsonSerializer.Serialize(types.ToDictionary(t => t.name, t => t.fields)) + " as const;\nexport const BodySchemas = " + JsonSerializer.Serialize(packets) + " as const;\n" + """
export function encodePacket(packetId: PacketId, sequence: number, requestId: bigint, body: Uint8Array): Uint8Array {
  if (!BodySchemas.some(x => x.id === packetId) || !Number.isInteger(sequence) || sequence < 1 || sequence > 4294967295 || requestId < 0n || requestId > 18446744073709551615n)
    throw new Error('패킷 식별자와 순번이 유효하지 않다.');
  const bytes = new Uint8Array(HeaderSize + body.length);
  if (bytes.length > MaxPacketSize) throw new Error('패킷 크기 상한을 초과한다.');
  const view = new DataView(bytes.buffer);
  view.setUint32(0, bytes.length, true); view.setUint16(4, packetId, true); view.setUint16(6, 1, true);
  view.setUint32(8, sequence, true); view.setBigUint64(12, requestId, true);
  bytes.set(body, HeaderSize);
  return bytes;
}
export function decodePacket(data: ArrayBuffer) {
  if (data.byteLength < HeaderSize || data.byteLength > MaxPacketSize) throw new Error('패킷 크기가 유효하지 않다.');
  const view = new DataView(data);
  const packetId = view.getUint16(4, true) as PacketId;
  if (view.getUint32(0, true) !== data.byteLength || view.getUint16(6, true) !== 1 || view.getUint32(20, true) !== 0 || view.getUint32(8, true) === 0 || !BodySchemas.some(x => x.id === packetId))
    throw new Error('패킷 헤더가 유효하지 않다.');
  return { packetId, sequence: view.getUint32(8, true), requestId: view.getBigUint64(12, true), body: data.slice(HeaderSize) };
}
""";
var outputs = new Dictionary<string, string>
{
    ["src/Shared/SirupSaga.Protocol/PacketContract.g.cs"] = cs,
    ["client/src/generated/protocol/PacketContract.ts"] = ts.Replace("\r\n", "\n") + "\n",
    ["src/Shared/SirupSaga.Protocol/protocol-manifest.json"] = JsonSerializer.Serialize(new { hash, schema }, indented) + "\n"
};
void BuildTypeScript(string directory)
{
    var start = new ProcessStartInfo("dotnet") { WorkingDirectory = root, UseShellExecute = false };
    foreach (string arg in new[] { "build", "src/Shared/SirupSaga.Protocol/SirupSaga.Protocol.csproj", "-t:Rebuild", "--nologo",
        "-p:MemoryPackGenerator_TypeScriptOutputDirectory=" + directory,
        "-p:ArtifactsPath=" + Path.Combine(directory, "build") }) start.ArgumentList.Add(arg);
    using var process = Process.Start(start)!;
    process.WaitForExit();
    if (process.ExitCode != 0) throw new InvalidOperationException("독립 TS 재생성 빌드가 실패했다.");
}
void PublishText(string path, string content)
{
    Directory.CreateDirectory(Path.GetDirectoryName(path)!);
    string temporary = path + "." + Guid.NewGuid().ToString("N") + ".tmp";
    try
    {
        File.WriteAllText(temporary, content, new UTF8Encoding(false));
        File.Move(temporary, path, overwrite: true);
    }
    finally { if (File.Exists(temporary)) File.Delete(temporary); }
}
if (command is "generate" or "check")
{
    string temporaryRoot = Path.Combine(Path.GetTempPath(), "SirupSaga-protocol-" + Guid.NewGuid().ToString("N"));
    Directory.CreateDirectory(temporaryRoot);
    try
    {
    // 일반 빌드의 scratch와 별개로 정식 DTO 생성 전체가 성공한 후 파일을 게시한다.
    // generate 동안 DTO/소비자를 수정하지 않고 check로 최종 집합을 비교한다.
    BuildTypeScript(temporaryRoot);
    if (command == "generate")
    {
        foreach (string path in Directory.GetFiles(temporaryRoot, "*.ts"))
            PublishText(Path.Combine(root, "client/src/generated/protocol", Path.GetFileName(path)), File.ReadAllText(path));
    }
    foreach (var (relative, content) in outputs)
    {
        string path = Path.Combine(root, relative);
        if (command == "generate") PublishText(path, content);
        else if (!File.Exists(path) || File.ReadAllText(path).Replace("\r\n", "\n") != content.Replace("\r\n", "\n"))
            throw new InvalidOperationException($"생성 계약이 다르다: {relative}");
    }
    if (command == "check")
    {
        string temp = temporaryRoot;
        var checkedNames = Directory.GetFiles(Path.Combine(root, "client/src/generated/protocol"), "*.ts").Select(Path.GetFileName).Where(n => n != "PacketContract.ts").Order().ToArray();
        var rebuiltNames = Directory.GetFiles(temp, "*.ts").Select(Path.GetFileName).Order().ToArray();
        if (!checkedNames.SequenceEqual(rebuiltNames)) throw new InvalidOperationException("생성 파일 목록이 다르다.");
        foreach (string path in Directory.GetFiles(temp, "*.ts"))
            if (File.ReadAllText(path).Replace("\r\n", "\n") != File.ReadAllText(Path.Combine(root, "client/src/generated/protocol", Path.GetFileName(path))).Replace("\r\n", "\n"))
                throw new InvalidOperationException($"독립 TS 재생성 결과가 다르다: {Path.GetFileName(path)}");
        Console.WriteLine($"Protocol 재생성 비교 PASS: {rebuiltNames.Length} TS 파일, schema {hash}");
    }
    else Console.WriteLine($"Protocol 생성 PASS: schema {hash}");
    }
    finally
    {
        string temporaryBase = Path.TrimEndingDirectorySeparator(Path.GetFullPath(Path.GetTempPath())) + Path.DirectorySeparatorChar;
        string resolved = Path.GetFullPath(temporaryRoot);
        if (!resolved.StartsWith(temporaryBase, StringComparison.OrdinalIgnoreCase) ||
            !Path.GetFileName(resolved).StartsWith("SirupSaga-protocol-", StringComparison.Ordinal))
            throw new InvalidOperationException("프로토콜 임시 경로가 지정한 범위 밖이다.");
        if (Directory.Exists(resolved)) Directory.Delete(resolved, recursive: true);
    }
    return;
}
if (command is "fixture" or "check-echo")
{
    string dir = Path.GetFullPath(args.ElementAtOrDefault(2) ?? Path.Combine(root, "artifacts/protocol"));
    Directory.CreateDirectory(dir);
    Guid operation = Guid.Parse("01234567-89ab-cdef-0123-456789abcdef");
    long[] values = [long.MinValue, -9007199254740993, 0, 9007199254740993, long.MaxValue];
    foreach (var (label, samples, name) in new (string?, long[]?, string)[] { ("한글 왕복 🧁", values, "unicode"), (null, null, "null"), ("", [], "empty") })
    {
        string path = Path.Combine(dir, name + (command == "fixture" ? ".csharp.bin" : ".typescript.bin"));
        if (command == "fixture") File.WriteAllBytes(path, PacketCodec.Encode(PacketId.Ping, 1, ulong.MaxValue, new Ping { ClientTime = long.MaxValue, OperationId = operation, Label = label, Samples = samples }));
        else
        {
            var result = PacketCodec.Decode(File.ReadAllBytes(path));
            var ping = (Ping)result.Body;
            if (result.Header.RequestId != ulong.MaxValue || ping.OperationId != operation || ping.ClientTime != long.MaxValue || ping.Label != label ||
                ((samples is null) != (ping.Samples is null)) || (samples is not null && !samples.SequenceEqual(ping.Samples!)))
                throw new InvalidOperationException("C# → TypeScript → C# 왕복이 일치하지 않는다.");
        }
    }
    Console.WriteLine($"Protocol {command} PASS: 한글/emoji, Int64 양끝/2^53 경계, Guid, UInt64, null/empty");
    string worldPath = Path.Combine(dir, "world" + (command == "fixture" ? ".csharp.bin" : ".typescript.bin"));
    if (command == "fixture") File.WriteAllBytes(worldPath, PacketCodec.Encode(PacketId.SnapshotChunk, 4, 0, WorldFixture()));
    else
    {
        var world = (SnapshotChunk)PacketCodec.Decode(File.ReadAllBytes(worldPath)).Body;
        if (world.BaselineId != long.MaxValue || world.OwnerEpoch != 9007199254740993 || world.Actors.Length != 1 ||
            world.Actors[0].Name != "한글 actor" || world.Actors[0].X != -257 || world.Actors[0].Revision != long.MaxValue ||
            world.Actors[0].Appearance?.Revision != 9007199254740993 || world.Actors[0].Hp != 17 || world.Actors[0].MaxHp != 50 || world.Actors[0].Action != "hit")
            throw new InvalidOperationException("Nested actor cross-language echo differs");
    }
    string movementPath = Path.Combine(dir, "movement" + (command == "fixture" ? ".csharp.bin" : ".typescript.bin"));
    if (command == "fixture") File.WriteAllBytes(movementPath, PacketCodec.Encode(PacketId.MoveAck, 5, 0, MovementFixture()));
    else
    {
        var movement = (MoveAck)PacketCodec.Decode(File.ReadAllBytes(movementPath)).Body;
        if (movement.State.X != -65792 || movement.State.Vx != -4096 || movement.State.ClimbingId != "rope:한글" ||
            movement.LastAcceptedInput != 9_000_000_000_000 || movement.BaselineId != long.MaxValue || !movement.State.JumpHeld ||
            movement.InputOrigin is not {ClientTick:9_000_000_000_000,ServerTick:9007199254740993})
            throw new InvalidOperationException("Nested fixed physics cross-language echo differs");
    }
    string combatPath = Path.Combine(dir, "combat" + (command == "fixture" ? ".csharp.bin" : ".typescript.bin"));
    if (command == "fixture") File.WriteAllBytes(combatPath, PacketCodec.Encode(PacketId.CombatFull, 6, 0, CombatFixture()));
    else
    {
        var actual = (CombatFull)PacketCodec.Decode(File.ReadAllBytes(combatPath)).Body;
        if (JsonSerializer.Serialize(actual) != JsonSerializer.Serialize(CombatFixture()))
            throw new InvalidOperationException("Nested combat stats/drop cross-language echo differs");
        Console.WriteLine("Protocol combat echo PASS: 성장 Int64/Guid/만료 시각/드롭 음수 좌표·actor HP/action이다.");
    }
    string inventoryPath=Path.Combine(dir,"inventory"+(command=="fixture"?".csharp.bin":".typescript.bin"));
    if(command=="fixture") File.WriteAllBytes(inventoryPath,PacketCodec.Encode(PacketId.InventoryFull,7,ulong.MaxValue,InventoryFixture()));
    else if(JsonSerializer.Serialize((InventoryFull)PacketCodec.Decode(File.ReadAllBytes(inventoryPath)).Body)!=JsonSerializer.Serialize(InventoryFixture()))
        throw new InvalidOperationException("Inventory nested item stats cross-language echo differs");
    NpcWireChecks.Echo(dir,command=="fixture");
    AbilityWireChecks.Echo(dir,command=="fixture");
    PresentationWireChecks.Echo(dir,command=="fixture");
    return;
}
if (command == "selftest")
{
    var valid = PacketCodec.Encode(PacketId.Ping, 1, ulong.MaxValue, new Ping { ClientTime = long.MaxValue, OperationId = Guid.NewGuid(), Label = null, Samples = null });
    _ = PacketCodec.Decode(valid);
    void Reject(byte[] bytes)
    {
        try { _ = PacketCodec.Decode(bytes); }
        catch (ProtocolViolationException) { return; }
        throw new InvalidOperationException("손상 패킷이 거절되지 않았다.");
    }
    byte[] Mutate(Action<byte[]> edit) { var copy = (byte[])valid.Clone(); edit(copy); return copy; }
    Reject(Mutate(b => BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(53), int.MaxValue)));
    Reject(Mutate(b => BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(53), 129)));
    Reject(Mutate(b => BinaryPrimitives.WriteInt32LittleEndian(b.AsSpan(49), int.MaxValue)));
    Reject(Mutate(b => b[24] = 3));
    Reject(Mutate(b => b[6] = 2));
    Reject(Mutate(b => b[20] = 1));
    Reject(Mutate(b => b[4] = 255));
    Reject(Mutate(b => BinaryPrimitives.WriteUInt32LittleEndian(b.AsSpan(8), 0)));
    Reject(valid[..^1]);
    var trailing = valid.Concat(new byte[] { 1 }).ToArray();
    BinaryPrimitives.WriteUInt32LittleEndian(trailing, (uint)trailing.Length);
    Reject(trailing);
    Reject(new byte[65537]);
    var world = WorldFixture();
    _ = PacketCodec.Decode(PacketCodec.Encode(PacketId.SnapshotChunk, 1, 0, world));
    byte[] RawWorld(SnapshotChunk value)
    {
        var body = MemoryPackSerializer.Serialize(value);
        var result = new byte[24 + body.Length]; valid.AsSpan(0, 24).CopyTo(result);
        BinaryPrimitives.WriteUInt32LittleEndian(result, (uint)result.Length);
        BinaryPrimitives.WriteUInt16LittleEndian(result.AsSpan(4), (ushort)PacketId.SnapshotChunk);
        body.CopyTo(result.AsSpan(24)); return result;
    }
    world.Actors[0].Generation = 0; Reject(RawWorld(world));
    world = WorldFixture(); world.Actors = [null!]; Reject(RawWorld(world));
    world = WorldFixture(); world.Actors = null!; Reject(RawWorld(world));
    world = WorldFixture(); world.ChunkCount = 65; Reject(RawWorld(world));
    byte[] RawMovement(PacketId id, byte[] body)
    {
        var result = new byte[24 + body.Length]; valid.AsSpan(0, 24).CopyTo(result);
        BinaryPrimitives.WriteUInt32LittleEndian(result, (uint)result.Length);
        BinaryPrimitives.WriteUInt16LittleEndian(result.AsSpan(4), (ushort)id);
        body.CopyTo(result.AsSpan(24)); return result;
    }
    var input = new MoveInput { InputSequence = 1, SessionGeneration = 1, OwnerEpoch = 1, MapId = 100000000, BaselineId = 1, Horizontal = 2 };
    Reject(RawMovement(PacketId.MoveInput, MemoryPackSerializer.Serialize(input)));
    input.Horizontal = 0; input.InputSequence = 9_000_000_000_001;
    Reject(RawMovement(PacketId.MoveInput, MemoryPackSerializer.Serialize(input)));
    input.InputSequence = 1; input.ClientTick = -1;
    Reject(RawMovement(PacketId.MoveInput, MemoryPackSerializer.Serialize(input)));
    var movement = MovementFixture(); movement.State = null!;
    Reject(RawMovement(PacketId.MoveAck, MemoryPackSerializer.Serialize(movement)));
    movement = MovementFixture(); movement.InputOrigin = null;
    _ = PacketCodec.Decode(PacketCodec.Encode(PacketId.MoveAck, 1, 0, movement));
    movement = MovementFixture(); movement.InputOrigin!.ClientTick = -1;
    Reject(RawMovement(PacketId.MoveAck, MemoryPackSerializer.Serialize(movement)));
    movement = MovementFixture(); movement.InputOrigin!.ClientTick = 9_000_000_000_001;
    Reject(RawMovement(PacketId.MoveAck, MemoryPackSerializer.Serialize(movement)));
    movement = MovementFixture(); movement.InputOrigin!.ServerTick = -1;
    Reject(RawMovement(PacketId.MoveAck, MemoryPackSerializer.Serialize(movement)));
    var originBody = MemoryPackSerializer.Serialize(MovementFixture());
    Reject(RawMovement(PacketId.MoveAck, originBody[..^1]));
    originBody[^17] = 1; // 마지막 nullable 원점은 정확히 두 필드를 가진다.
    Reject(RawMovement(PacketId.MoveAck, originBody));
    var combat = CombatFixture(); combat.Stats = null!;
    Reject(RawMovement(PacketId.CombatFull, MemoryPackSerializer.Serialize(combat)));
    combat = CombatFixture(); combat.Drops = [null!];
    Reject(RawMovement(PacketId.CombatFull, MemoryPackSerializer.Serialize(combat)));
    combat = CombatFixture(); combat.Drops = Enumerable.Repeat(combat.Drops[0], 129).ToArray();
    Reject(RawMovement(PacketId.CombatFull, MemoryPackSerializer.Serialize(combat)));
    combat = CombatFixture(); combat.DropChunkCount = 65;
    Reject(RawMovement(PacketId.CombatFull, MemoryPackSerializer.Serialize(combat)));
    combat = CombatFixture(); combat.Stats.Hp = -1;
    Reject(RawMovement(PacketId.CombatFull, MemoryPackSerializer.Serialize(combat)));
    combat=CombatFixture(); combat.InventoryRevision=-1;
    Reject(RawMovement(PacketId.CombatFull,MemoryPackSerializer.Serialize(combat)));
    var attack = new AttackUse { AttackId = Guid.NewGuid(), AttackSequence = 9_000_000_000_001, TargetSlot = 1, TargetGeneration = 1, Direction = 1, Kind = 0,
        MapId = 100000000, BaselineId = 1, SessionGeneration = 1, OwnerEpoch = 1 };
    Reject(RawMovement(PacketId.AttackUse, MemoryPackSerializer.Serialize(attack)));
    attack.AttackSequence = 1; attack.Kind = 2;
    Reject(RawMovement(PacketId.AttackUse, MemoryPackSerializer.Serialize(attack)));
    var inventory=InventoryFixture();
    _=PacketCodec.Decode(PacketCodec.Encode(PacketId.InventoryFull,7,0,inventory));
    inventory.Items[0].Stats=null!; Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    inventory=InventoryFixture(); inventory.Items=[null!]; Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    inventory=InventoryFixture(); inventory.Items=Enumerable.Repeat(inventory.Items[0],129).ToArray(); Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    inventory=InventoryFixture(); inventory.Items[0].Quantity=32768; Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    inventory=InventoryFixture(); inventory.ChunkCount=12; Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    inventory=InventoryFixture(); inventory.TotalItems=1311; Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    inventory=InventoryFixture(); inventory.Capacity.Use=256; Reject(RawMovement(PacketId.InventoryFull,MemoryPackSerializer.Serialize(inventory)));
    NpcWireChecks.Hostile(Reject);
    AbilityWireChecks.Hostile(Reject);
    var invUse=new InventoryUse{MapId=100000000,BaselineId=1,SessionGeneration=1,OwnerEpoch=1,Intent=new(){Action=7}};
    Reject(RawMovement(PacketId.InventoryUse,MemoryPackSerializer.Serialize(invUse)));
    invUse.Intent.Action=0; invUse.Intent.Quantity=-1; Reject(RawMovement(PacketId.InventoryUse,MemoryPackSerializer.Serialize(invUse)));
    invUse.Intent.Quantity=1; invUse.Intent.TargetSlot=-21; Reject(RawMovement(PacketId.InventoryUse,MemoryPackSerializer.Serialize(invUse)));
    Console.WriteLine("Protocol hostile C# PASS: 거짓 배열/문자열 길이, 객체 count, header version/flags/id, truncation/trailing, 64KiB 상한");
    return;
}
throw new ArgumentException("generate, check, fixture, check-echo 명령을 사용한다.");

static SnapshotChunk WorldFixture() => new()
{
    WorldId = 1, ChannelId = 1, MapId = 100000000, InstanceId = Guid.Empty,
    BaselineId = long.MaxValue, OwnerEpoch = 9007199254740993, SnapshotId = Guid.Parse("01234567-89ab-cdef-0123-456789abcdef"),
    ContentHash = "content", ChunkIndex = 0, ChunkCount = 1,
    Actors = [new ActorView { Appearance=NpcWireChecks.Appearance(), Slot = 7, Generation = 2, Kind = 1, ContentId = "character:test", Name = "한글 actor", X = -257, Y = 300, Revision = long.MaxValue, Hp = 17, MaxHp = 50, Action = "hit",Equipment=[new(){Slot=-11,ItemId=1302000}] }]
};

static InventoryFull InventoryFixture()=>new()
{
    WorldId=1,ChannelId=2,MapId=100000000,InstanceId=Guid.Empty,BaselineId=long.MaxValue,OwnerEpoch=9007199254740993,SessionGeneration=7,
    ServerTick=9007199254740993,CharacterId=Guid.Parse("01234567-89ab-cdef-0123-456789abcdef"),ContentHash="content",
    OperationId=Guid.Parse("abcdefab-0123-4567-89ab-cdef01234567"),SnapshotId=Guid.Parse("01234567-89ab-cdef-0123-456789abcdef"),
    ChunkIndex=0,ChunkCount=1,TotalItems=1,Revision=long.MaxValue,Capacity=new(){Equipment=255,Use=255,Setup=255,Etc=255,Cash=255},Stats=CombatFixture().Stats,
    Items=[new(){InstanceId=Guid.Parse("abcdefab-0123-4567-89ab-cdef01234567"),ItemId=1302000,Category=1,Slot=-11,Quantity=1,Flags=32767,
        ExpiresAt=long.MaxValue,UpgradeSlots=255,ScrollLevel=255,Stats=new(){Strength=32767,Dexterity=32767,Intelligence=32767,Luck=32767,MaxHp=32767,MaxMp=32767,
        WeaponAttack=32767,MagicAttack=32767,PhysicalDefense=32767,MagicDefense=32767,Accuracy=32767,Avoidability=32767,Hands=32767,Speed=32767,Jump=32767}}]
};
static MoveAck MovementFixture() => new()
{
    WorldId = 1, ChannelId = 1, MapId = 100000000, InstanceId = Guid.Empty,
    BaselineId = long.MaxValue, OwnerEpoch = 9007199254740993, SessionGeneration = 7, ServerTick = long.MaxValue,
    LastAcceptedInput = 9_000_000_000_000, PhysicsVersion = "sirupsaga-fixed-1", ContentHash = "content",
    SpeedPercent=140,JumpPercent=123,SkillRevision=9007199254740993,EffectRevision=long.MaxValue,
    InputOrigin=new(){ClientTick=9_000_000_000_000,ServerTick=9007199254740993},
    State = new PhysicsFrame { X = -65792, Y = 76800, Vx = -4096, Vy = -320, FootholdId = 0, ClimbingId = "rope:한글", DropRemaining = 3,
        DroppedFootholdId = 9, JumpHeld = true, DropHeld = false, Action = "climb" }
};
static CombatFull CombatFixture() => new()
{
    InventoryRevision=9007199254740993,
    WorldId = 1, ChannelId = 2, MapId = 100000000, InstanceId = Guid.Empty,
    BaselineId = long.MaxValue, OwnerEpoch = 9007199254740993, SessionGeneration = 7, ServerTick = 9007199254740993,
    CharacterId = Guid.Parse("01234567-89ab-cdef-0123-456789abcdef"), ContentHash = "content", OperationId = Guid.Parse("abcdefab-0123-4567-89ab-cdef01234567"), Reason = "획득 🧁",
    Stats = new GrowthState { Level = 200, Job = 0, Exp = long.MaxValue, ExpToNext = 0, Mesos = long.MaxValue, Hp = 0, Mp = 17, MaxHp = 50, MaxMp = 50,
        Ap = 995, Sp = 577, Strength = 32767, Dexterity = 5, Intelligence = 4, Luck = 4, StatsRevision = long.MaxValue },
    DropSnapshotId = Guid.Parse("abcdefab-0123-4567-89ab-cdef01234567"), DropChunkIndex = 0, DropChunkCount = 1,
    Drops = [new WorldDropView { DropId = Guid.Parse("01234567-89ab-cdef-0123-456789abcdef"), OwnerCharacterId = Guid.Parse("abcdefab-0123-4567-89ab-cdef01234567"),
        IsMesos = true, ItemId = 0, Quantity = 9007199254740993, X = -257, Y = 300, OwnerUntil = 9007199254740993, ExpiresAt = long.MaxValue }]
};
