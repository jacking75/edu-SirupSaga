using System.Buffers.Binary;
using System.Text.Json;
using MemoryPack;
using SirupSaga.Protocol;

internal static class NpcWireChecks
{
    private static readonly Guid Id=Guid.Parse("01234567-89ab-cdef-0123-456789abcdef");
    internal static NpcAppearanceView Appearance()=>new(){Skin=3,Face=20000,Hair=31000,Gender=1,Revision=9007199254740993};
    private static NpcInputIntent Intent()=>new(){OperationId=Id,ConversationId=Id,ExpectedStepId=long.MaxValue,Action=6,Text="한글 대화 🧪",Number=int.MaxValue,
        ItemInstanceId=Id,Quantity=32767,MesosAmount=int.MaxValue,ExpectedInventoryRevision=long.MaxValue,ExpectedStorageRevision=9007199254740993};
    private static NpcUse Use()=>new(){Intent=Intent(),MapId=100000000,BaselineId=long.MaxValue,SessionGeneration=7,OwnerEpoch=9007199254740993};
    private static QuestFull Quests()=>new(){WorldId=1,ChannelId=2,MapId=100000000,CharacterId=Id,ContentHash="content",OperationId=Id,SnapshotId=Id,
        BaselineId=long.MaxValue,OwnerEpoch=9007199254740993,SessionGeneration=7,ServerTick=long.MaxValue,ChunkIndex=1023,ChunkCount=1024,TotalQuests=4096,Revision=long.MaxValue,
        Quests=[new(){QuestId=2,Status=1,Record=new string('한',1365)+"a",Generation=9007199254740993,CompletedAt=0,Kills=[new(){MobId=100100,Count=2}]}]};
    private static NpcFull Full()=>new(){WorldId=1,ChannelId=2,MapId=100000000,CharacterId=Id,ContentHash="content",OperationId=Id,
        BaselineId=long.MaxValue,OwnerEpoch=9007199254740993,SessionGeneration=7,ServerTick=long.MaxValue,InventoryRevision=long.MaxValue,StatsRevision=long.MaxValue,QuestRevision=long.MaxValue,StorageRevision=long.MaxValue,Appearance=Appearance(),
        Conversation=new(){ConversationId=Id,NpcId=2000,ScriptSha=new string('a',64),ScriptVersion="source",NodeKey="대화",StepId=long.MaxValue,ExpiresAt=long.MaxValue},
        View=new(){Title="로저 🧪",Markup=[new(){Kind="text",Text=new string('한',1364)+"🧪"},new(){Kind="text",Text="끝"}],AllowedActions=[0,1,18],Choices=[new(){Id=0,Label="선택 🧪",Value=7}],MinNumber=1,MaxNumber=100,MaxTextBytes=256,ShopEntries=[new(){ItemId=1302000,Price=long.MaxValue}],CanBack=true}};
    private static StorageFull Storage()=>new(){WorldId=1,ChannelId=2,MapId=100000000,CharacterId=Id,ContentHash="content",OperationId=Id,SnapshotId=Id,
        BaselineId=long.MaxValue,OwnerEpoch=9007199254740993,SessionGeneration=7,ServerTick=long.MaxValue,ChunkCount=2,ChunkIndex=1,TotalItems=255,Revision=long.MaxValue,Capacity=255,Mesos=long.MaxValue,
        Items=[new(){InstanceId=Id,ItemId=1002000,Category=1,Slot=255,Quantity=1,ExpiresAt=long.MaxValue,UpgradeSlots=3,ScrollLevel=2,Stats=new(){Strength=17,Luck=9,MaxHp=80}}]};
    internal static void Echo(string directory,bool write)
    {
        void One<T>(string name,PacketId id,T value) where T:class
        {
            var file=Path.Combine(directory,name+(write?".csharp.bin":".typescript.bin"));
            if(write)File.WriteAllBytes(file,PacketCodec.Encode(id,8,ulong.MaxValue,value));
            else if(JsonSerializer.Serialize(PacketCodec.Decode(File.ReadAllBytes(file)).Body)!=JsonSerializer.Serialize(value))throw new InvalidOperationException("NPC cross-language echo differs: "+name);
        }
        One("npc",PacketId.NpcFull,Full());One("npc-use",PacketId.NpcUse,Use());One("quests",PacketId.QuestFull,Quests());One("storage",PacketId.StorageFull,Storage());
        One("npc-query",PacketId.NpcQuery,new NpcQuery{OpenIntent=null,Intent=Intent(),MapId=100000000,BaselineId=1,SessionGeneration=7,OwnerEpoch=1});
        var closed=Full();closed.Conversation=null;closed.View=null;One("npc-null",PacketId.NpcFull,closed);
    }
    internal static void Hostile(Action<byte[]> reject)
    {
        void Bad<T>(PacketId id,T value)
        {
            var body=MemoryPackSerializer.Serialize(value);var packet=new byte[24+body.Length];
            BinaryPrimitives.WriteInt32LittleEndian(packet,packet.Length);BinaryPrimitives.WriteUInt16LittleEndian(packet.AsSpan(4),(ushort)id);
            BinaryPrimitives.WriteUInt16LittleEndian(packet.AsSpan(6),1);BinaryPrimitives.WriteInt32LittleEndian(packet.AsSpan(8),1);body.CopyTo(packet,24);reject(packet);
        }
        var use=Use();use.Intent.Action=19;Bad(PacketId.NpcUse,use);use=Use();use.Intent.ExpectedStepId=0;Bad(PacketId.NpcUse,use);
        use=Use();use.Intent.Number=(long)int.MaxValue+1;Bad(PacketId.NpcUse,use);use=Use();use.Intent=null!;Bad(PacketId.NpcUse,use);
        var full=Full();full.Appearance.Gender=2;Bad(PacketId.NpcFull,full);full=Full();full.View!.Markup[0].Text=new string('한',1366);Bad(PacketId.NpcFull,full);
        var quests=Quests();quests.ChunkCount=1025;Bad(PacketId.QuestFull,quests);quests=Quests();quests.TotalQuests=4097;Bad(PacketId.QuestFull,quests);
        quests=Quests();quests.Quests[0].Kills=[null!];Bad(PacketId.QuestFull,quests);
        quests=Quests();quests.Quests=Enumerable.Range(0,8).Select(_=>new QuestStateView{QuestId=2,Generation=1,Kills=Enumerable.Range(0,128).Select(_=>new QuestKillView{MobId=100100}).ToArray()}).ToArray();
        Bad(PacketId.QuestFull,quests);
    }
}
