using MemoryPack;
using SirupSaga.GameNode;
using SirupSaga.Protocol;

internal static class NpcQuestChunkChecks
{
    public static void Run()
    {
        var head=new QuestFull{WorldId=1,ChannelId=1,MapId=100000000,BaselineId=1,OwnerEpoch=1,SessionGeneration=1,
            CharacterId=Guid.NewGuid(),ContentHash=new string('a',64),SnapshotId=Guid.NewGuid(),ChunkCount=1};
        var quests=Enumerable.Range(1,4096).Select(id=>new QuestStateView{QuestId=id,Status=1,Record=new string('q',2000),Generation=1,
            Kills=Enumerable.Range(1,128).Select(mob=>new QuestKillView{MobId=mob,Count=3}).ToArray()}).ToArray();
        var pages=FrameRuntime.NpcQuestChunks(head,quests);
        var pending=new Queue<QuestFull>(pages);var received=new List<QuestStateView>();int frames=0,expectedPage=0;
        while(pending.Count>0)
        {
            var frame=FrameRuntime.TakeNpcQuestPages(pending);frames++;
            if(frame.Length is <1 or >16)throw new InvalidOperationException("퀘스트 페이지 진행/count 예산 위반이다.");
            int bytes=0;
            foreach(var page in frame)
            {
                var packet=PacketCodec.Encode(PacketId.QuestFull,1,0,page);bytes+=packet.Length;
                var decoded=(QuestFull)PacketCodec.Decode(packet).Body;
                if(decoded.SnapshotId!=head.SnapshotId || decoded.ChunkIndex!=expectedPage++ || decoded.TotalQuests!=4096)
                    throw new InvalidOperationException("큰 퀘스트 snapshot 순서/identity가 손실됐다.");
                received.AddRange(decoded.Quests);
            }
            if(bytes>FrameRuntime.NpcQuestFrameByteBudget)throw new InvalidOperationException("퀘스트 frame 128KiB 예산 위반이다.");
        }
        if(!received.Select(v=>v.QuestId).SequenceEqual(quests.Select(v=>v.QuestId)) || received.Any(v=>v.Kills.Length!=128||v.Record.Length!=2000))
            throw new InvalidOperationException("큰 퀘스트 상태가 chunk 전송 중 유실됐다.");
        var small=new Queue<QuestFull>(Enumerable.Range(0,20).Select(_=>head));
        if(FrameRuntime.TakeNpcQuestPages(small).Length!=16 || small.Count!=4)throw new InvalidOperationException("작은 퀘스트 count 예산 위반이다.");
        Console.WriteLine($"Runtime quest chunks PASS: 4096개·긴 record·128 kills, {pages.Length}페이지/{frames}프레임, packet/객체/배열·128KiB/16개 예산·전체 복구다.");
    }
}
