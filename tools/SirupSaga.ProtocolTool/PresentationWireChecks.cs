using System.Text.Json;
using SirupSaga.Protocol;

// CL03 표현용 S2C의 C# → TypeScript → C# 왕복이다. 중첩 배열·int[] 피해 줄·음수 좌표·한글 이름의
// 필드 순서나 숫자 손실이 생기면 브라우저가 다른 대상에 피해 숫자를 띄우므로 실제 생성 reader/writer로 비교한다.
internal static class PresentationWireChecks
{
    private static readonly Guid Id = Guid.Parse("01234567-89ab-cdef-0123-456789abcdef");
    private static ActorEffectBatch Effects() => new()
    {
        WorldId = 1, ChannelId = 2, MapId = 100000000, InstanceId = Id, BaselineId = long.MaxValue, OwnerEpoch = 9007199254740993, ServerTick = 9007199254740993,
        Effects =
        [
            new() { AttackId = Id, SourceSlot = int.MaxValue, SourceGeneration = 2, Kind = 2, Stance = 1, Direction = -1, SkillId = 4111005, Value = 30, ServerTick = long.MaxValue,
                Targets = [new() { Slot = 7, Generation = int.MaxValue, Damages = [0, int.MaxValue, 17], CriticalMask = 0b101, Miss = false },
                    new() { Slot = 8, Generation = 1, Damages = [], Miss = true }] },
            new() { SourceSlot = 3, SourceGeneration = 1, Kind = 5, Value = 7, ServerTick = 0 }
        ]
    };
    private static DropEventBatch Drops() => new()
    {
        WorldId = 1, ChannelId = 2, MapId = 100000000, InstanceId = Id, BaselineId = 1, OwnerEpoch = 9007199254740993, ServerTick = long.MaxValue,
        Events = [new() { DropId = Id, Phase = 2, FromX = -257, FromY = -300, X = 32767, Y = 300, PickerSlot = int.MaxValue, PickerGeneration = 3 },
            new() { DropId = Id, Phase = 1, FromX = int.MinValue, FromY = 0, X = -1, Y = 0 }]
    };
    private static CharacterInfoView Info() => new()
    {
        QueryId = Id, Accepted = true, Code = "Accepted", WorldId = 1, ChannelId = 2, MapId = 100000000, InstanceId = Id, BaselineId = long.MaxValue,
        OwnerEpoch = 9007199254740993, TargetSlot = 9, TargetGeneration = int.MaxValue, Name = "한글 캐릭터 🧁", Level = 200, Job = 412,
        Fame = -30000, GuildName = "시럽 길드", Equipment = [new() { Slot = -11, ItemId = 1302000 }, new() { Slot = -1, ItemId = 1002140 }]
    };
    internal static void Echo(string directory, bool write)
    {
        void One<T>(string name, PacketId packet, T value) where T : class
        {
            string file = Path.Combine(directory, name + (write ? ".csharp.bin" : ".typescript.bin"));
            if (write) File.WriteAllBytes(file, PacketCodec.Encode(packet, 10, 0, value));
            else if (JsonSerializer.Serialize(PacketCodec.Decode(File.ReadAllBytes(file)).Body) != JsonSerializer.Serialize(value))
                throw new InvalidOperationException("Presentation cross-language echo differs: " + name);
        }
        One("effects", PacketId.ActorEffectBatch, Effects());
        One("drop-events", PacketId.DropEventBatch, Drops());
        One("character-info", PacketId.CharacterInfoView, Info());
        if (!write) Console.WriteLine("Protocol presentation echo PASS: 효과 대상별 int[] 피해·치명타 mask·빈 Miss, 드롭 음수 좌표·picker, 정보 창 한글·음수 명성·장비다.");
    }
}
