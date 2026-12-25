using System.Buffers.Binary;
using System.Text.Json;
using MemoryPack;
using SirupSaga.Protocol;

internal static class AbilityWireChecks
{
    private static readonly Guid Id=Guid.Parse("01234567-89ab-cdef-0123-456789abcdef");
    private static AbilityFull Full()=>new()
    {
        WorldId=1,ChannelId=2,MapId=100000000,CharacterId=Id,ContentHash="content",OperationId=Id,RulesVersion="규칙 🧪",
        SnapshotId=Id,BaselineId=long.MaxValue,OwnerEpoch=9007199254740993,SessionGeneration=7,ServerTick=long.MaxValue,ServerNow=long.MaxValue,
        ChunkIndex=63,ChunkCount=64,TotalSkills=1024,TotalCooldowns=1024,TotalBuffs=128,
        StatsRevision=long.MaxValue,InventoryRevision=9007199254740993,SkillRevision=long.MaxValue,EffectRevision=9007199254740993,LastCastSequence=9000000000000,
        BaseStats=new(){Level=30,Job=130,Exp=long.MaxValue,MaxHp=50,MaxMp=50,Strength=12,Dexterity=5,Intelligence=4,Luck=4},
        EffectiveStats=new(){Level=30,Job=130,Exp=long.MaxValue,MaxHp=80,MaxMp=80,Hp=75,Mp=65,Strength=12,Dexterity=5,Intelligence=4,Luck=4,StatsRevision=long.MaxValue},
        Skills=[new(){SkillId=1301007,Level=30}],Cooldowns=[new(){SkillId=1301007,ReadyAt=long.MaxValue,OperationId=Id}],
        Buffs=[new(){InstanceId=Id,SourceCharacterId=Id,SkillId=1301007,Level=30,StackGroup="하이퍼 바디 🧪",StartedAt=9007199254740993,ExpiresAt=long.MaxValue,
            OperationId=Id,RulesVersion="규칙 🧪",Bonuses=new(){Strength=-32767,Speed=140,Jump=-17,MagicAttack=32767},
            MaxHpPercent=60,MaxMpPercent=60,MagicGuardPercent=100,PowerGuardPercent=100,MesoGuardPercent=100,MesosPerAbsorbedHp=int.MaxValue,
            HolySymbolPercent=50,RecoveryHp=32767,RecoveryPeriodMs=60000,NextRecoveryAt=long.MaxValue,LastRecoveryTick=9007199254740993,
            ShadowDamagePercent=1000,ShadowExtraHits=16}]
    };
    private static AbilityUse Use()=>new(){MapId=100000000,BaselineId=long.MaxValue,SessionGeneration=7,OwnerEpoch=9007199254740993,
        Intent=new(){OperationId=Id,Action=2,SkillId=1301007,CastSequence=9000000000000,Direction=-1,ExpectedStatsRevision=long.MaxValue,
            ExpectedInventoryRevision=9007199254740993,ExpectedSkillRevision=long.MaxValue,ExpectedEffectRevision=9007199254740993,
            Targets=[new(){Slot=int.MaxValue,Generation=int.MaxValue}]}};
    internal static void Echo(string directory,bool write)
    {
        void One<T>(string name,PacketId packet,T value) where T:class
        {
            string file=Path.Combine(directory,name+(write?".csharp.bin":".typescript.bin"));
            if(write)File.WriteAllBytes(file,PacketCodec.Encode(packet,9,ulong.MaxValue,value));
            else if(JsonSerializer.Serialize(PacketCodec.Decode(File.ReadAllBytes(file)).Body)!=JsonSerializer.Serialize(value))
                throw new InvalidOperationException("Ability cross-language echo differs: "+name);
        }
        One("ability",PacketId.AbilityFull,Full());One("ability-use",PacketId.AbilityUse,Use());
    }
    internal static void Hostile(Action<byte[]> reject)
    {
        void Bad<T>(PacketId id,T value)
        {
            var body=MemoryPackSerializer.Serialize(value);var packet=new byte[24+body.Length];
            BinaryPrimitives.WriteInt32LittleEndian(packet,packet.Length);BinaryPrimitives.WriteUInt16LittleEndian(packet.AsSpan(4),(ushort)id);
            BinaryPrimitives.WriteUInt16LittleEndian(packet.AsSpan(6),1);BinaryPrimitives.WriteInt32LittleEndian(packet.AsSpan(8),1);body.CopyTo(packet,24);reject(packet);
        }
        var full=Full();full.SkillRevision=-1;Bad(PacketId.AbilityFull,full);
        full=Full();full.EffectRevision=-1;Bad(PacketId.AbilityFull,full);
        full=Full();full.InventoryRevision=-1;Bad(PacketId.AbilityFull,full);
        full=Full();full.ChunkCount=65;Bad(PacketId.AbilityFull,full);
        full=Full();full.Buffs=[null!];Bad(PacketId.AbilityFull,full);
        full=Full();full.Buffs[0].Bonuses.Strength=-32768;Bad(PacketId.AbilityFull,full);
        full=Full();full.Buffs[0].RecoveryPeriodMs=60001;Bad(PacketId.AbilityFull,full);
        var use=Use();use.Intent.ExpectedEffectRevision=-1;Bad(PacketId.AbilityUse,use);
        use=Use();use.Intent.CastSequence=9000000000001;Bad(PacketId.AbilityUse,use);
        use=Use();use.Intent.Targets=[null!];Bad(PacketId.AbilityUse,use);
        var movement=new MoveAck{BaselineId=1,OwnerEpoch=1,SessionGeneration=1,SpeedPercent=141};Bad(PacketId.MoveAck,movement);
    }
}
