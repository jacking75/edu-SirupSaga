using System.Diagnostics;

namespace SirupSaga.GameNode;

public sealed record FrameMeasurement(long Tick,int Sessions,int Maps,int Sections,double AdminMs,double NonSpatialMs,
    double SpatialMs,double MigrateMs,double DeliverMs,double FrameMs,long ProcessAllocatedBytes,int Gen0,int Gen1,int Gen2,
    double SpatialWorkMs,double ReadyWaitMs,double CriticalPathMs,int PeakWorkers,double WorkerUtilization,
    int IoInFlight,long ThreadPoolPending,int WorkerThreads,long OutboundPackets,long OutboundBytes,long ActorDeltas,long CombatFulls,
    double ProjectionWorkMs,double FeatureOutputWorkMs,double EncodeWorkMs,double QueueWorkMs,double CombatInstallMs,long CombatInstallBytes);
public sealed record FramePerformanceSnapshot(bool Enabled,int ProcessorCount,string Runtime,FrameMeasurement[] Samples);

// 프로파일은 선택 실행이다. 시간/할당만 관찰하며 게임 입력, RNG와 외부 효과를 바꾸지 않는다.
public sealed partial class FrameRuntime
{
    private bool _profile;
    // 0에서 section별 전투 목록을 다시 만드는 비용. 틱 thread에서만 쓰므로 thread 할당 카운터가 정확하다.
    private long _profileInstallTicks,_profileInstallBytes;
    private void ProfiledInstallCombatSections()
    {
        if(!_profile){InstallCombatSections();return;}
        long start=Stopwatch.GetTimestamp(),allocated=GC.GetAllocatedBytesForCurrentThread();
        InstallCombatSections();
        _profileInstallTicks+=Stopwatch.GetTimestamp()-start;_profileInstallBytes+=GC.GetAllocatedBytesForCurrentThread()-allocated;
    }
    private long _profilePackets,_profileBytes,_profileDeltas,_profileCombatFulls;
    private long _profileProjectionTicks,_profileFeatureTicks,_profileEncodeTicks,_profileQueueTicks;
    private long DeliverStage(long start,ref long total)
    {
        if(!_profile)return 0;
        long finish=Stopwatch.GetTimestamp();Interlocked.Add(ref total,finish-start);return finish;
    }
    private readonly object _profileLock=new();
    private readonly Queue<FrameMeasurement> _measurements=new(600);
    private long[] _sectionStarts=[],_sectionEnds=[];
    private int[][] _profilePredecessors=[];
    private int _profileTopology=-1;
    private long _spatialStart;
    public FramePerformanceSnapshot Performance
    {
        get{lock(_profileLock)return new(_profile,Environment.ProcessorCount,Environment.Version.ToString(),_measurements.ToArray());}
    }
    private void ProfileSpatial(int section)
    {
        if(!_profile){Spatial(section);return;}
        _sectionStarts[section]=Stopwatch.GetTimestamp();
        try{Spatial(section);}finally{_sectionEnds[section]=Stopwatch.GetTimestamp();}
    }
    private void StartSpatialProfile()
    {
        if(!_profile)return;
        int count=_spatial.NodeCount;
        if(_sectionStarts.Length!=count){_sectionStarts=new long[count];_sectionEnds=new long[count];}
        if(_profileTopology!=_worldTopology || _profilePredecessors.Length!=count)
        {_profilePredecessors=Enumerable.Range(0,count).Select(_world.Predecessors).ToArray();_profileTopology=_worldTopology;}
        Array.Clear(_sectionStarts);Array.Clear(_sectionEnds);_spatialStart=Stopwatch.GetTimestamp();
    }
    private void MeasureFrame(long start,long admin,long nonSpatial,long spatial,long migrate,long deliver,long allocated,int[] gc)
    {
        if(!_profile)return;
        double ms(long ticks)=>ticks*1000d/Stopwatch.Frequency;
        var paths=new double[_sectionStarts.Length];var events=new List<(long At,int Change)>(_sectionStarts.Length*2);
        double work=0,wait=0;
        // DAG predecessors need not precede their successor numerically; compute the longest path by memoization.
        double Path(int index)
        {
            if(paths[index]!=0)return paths[index];
            var preds=_profilePredecessors[index];
            return paths[index]=ms(_sectionEnds[index]-_sectionStarts[index])+(preds.Length==0?0:preds.Max(Path));
        }
        for(int i=0;i<_sectionStarts.Length;i++)
        {
            work+=ms(_sectionEnds[i]-_sectionStarts[i]);
            var preds=_profilePredecessors[i];
            long ready=preds.Length==0?_spatialStart:preds.Max(p=>_sectionEnds[p]);
            wait+=ms(Math.Max(0,_sectionStarts[i]-ready));events.Add((_sectionStarts[i],1));events.Add((_sectionEnds[i],-1));
        }
        int active=0,peak=0;foreach(var item in events.OrderBy(e=>e.At).ThenBy(e=>e.Change)){active+=item.Change;peak=Math.Max(peak,active);}
        double spatialMs=ms(spatial-nonSpatial),critical=paths.Length==0?0:Enumerable.Range(0,paths.Length).Max(Path);
        var sample=new FrameMeasurement(_tick,_sessions.Count,_world.MapCount,_world.SectionCount,ms(admin-start),ms(nonSpatial-admin),spatialMs,
            ms(migrate-spatial),ms(deliver-migrate),ms(deliver-start),GC.GetTotalAllocatedBytes(false)-allocated,
            GC.CollectionCount(0)-gc[0],GC.CollectionCount(1)-gc[1],GC.CollectionCount(2)-gc[2],work,wait,critical,peak,
            spatialMs<=0?0:work/(spatialMs*Environment.ProcessorCount),_io.InFlight,ThreadPool.PendingWorkItemCount,ThreadPool.ThreadCount,
            Interlocked.Exchange(ref _profilePackets,0),Interlocked.Exchange(ref _profileBytes,0),Interlocked.Exchange(ref _profileDeltas,0),Interlocked.Exchange(ref _profileCombatFulls,0),
            ms(Interlocked.Exchange(ref _profileProjectionTicks,0)),ms(Interlocked.Exchange(ref _profileFeatureTicks,0)),
            ms(Interlocked.Exchange(ref _profileEncodeTicks,0)),ms(Interlocked.Exchange(ref _profileQueueTicks,0)),
            ms(_profileInstallTicks),_profileInstallBytes);
        _profileInstallTicks=0;_profileInstallBytes=0;
        lock(_profileLock){if(_measurements.Count==600)_measurements.Dequeue();_measurements.Enqueue(sample);}
    }
}
