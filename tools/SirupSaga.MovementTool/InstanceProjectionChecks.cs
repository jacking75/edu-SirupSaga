using SirupSaga.Content;
using SirupSaga.GameNode;
using Mmo.Core;

internal static class InstanceProjectionChecks
{
    public static void Run(ContentCatalog content)
    {
        static void Check(bool condition,string code){if(!condition)throw new InvalidOperationException("instance_projection_"+code);}
        var world=new WorldProjection(content);
        var normalKey=new MapInstanceKey(1,2,100000000,Guid.Empty);
        var normal=world.Join(normalKey,"normal",0,300);
        int baseSections=world.SectionCount,baseMaps=world.MapCount;
        Check(!world.RetireEmptyInstance(normalKey),"normal_map_not_retired");
        var reusable=Guid.NewGuid();
        for(int iteration=0;iteration<100;++iteration)
        {
            // 해제 대상 맵보다 뒤에 살아 있는 다른 instance를 배치하여
            // 압축된 offset의 DAG/이웃/actor 조회도 검사한다.
            var retiringKey=normalKey with {InstanceId=iteration%2==0?reusable:Guid.NewGuid()};
            var keeperKey=normalKey with {InstanceId=Guid.NewGuid()};
            var retiring=world.Join(retiringKey,"retiring",0,300);
            var keeper=world.Join(keeperKey,"keeper",0,300);
            int sectionBefore=world.Section(keeper);
            Check(!world.RetireEmptyInstance(retiringKey),"live_instance_not_retired");
            world.Leave(retiring);Check(world.RetireEmptyInstance(retiringKey),"empty_instance_retired");
            int sectionAfter=world.Section(keeper);
            Check(sectionAfter<sectionBefore && world.Self(keeper).Name=="keeper" && world.Self(normal).Name=="normal","compaction_preserves_living_actors");
            var keeperNeighbors=world.OwnedNeighborSections(sectionAfter);
            Check(keeperNeighbors.All(value=>value>=baseSections && value<world.SectionCount),"compacted_neighbors_remain_in_same_map");
            Check(world.Visible(normal).All(actor=>actor.Name!="keeper"),"compaction_preserves_instance_aoi");
            var graph=new StaticGraph(world.SectionCount,world.Predecessors,_=>{});graph.RunFrameSingleThreaded();graph.RunFrame();
            world.Leave(keeper);Check(world.RetireEmptyInstance(keeperKey),"second_empty_instance_retired");
            Check(world.SectionCount==baseSections && world.MapCount==baseMaps,"repeated_instance_dag_and_map_memory_return_to_base");
        }
        world.PublishViewSnapshot();var oldView=world.Visible(normal,true).Single(a=>a.Name=="normal");
        Check(world.UpdateActor(normalKey,normal.Handle,new(44,300,1,2,"walking")),"published_actor_update");world.PublishViewSnapshot();
        var currentView=world.Visible(normal,true).Single(a=>a.Name=="normal");
        Check(oldView.X==0 && currentView.X==44 && currentView.Hp==1 && currentView.Revision>oldView.Revision,"published_snapshot_does_not_mutate_prior_baseline");
        world.Leave(normal);var first=world.Join(normalKey,"first",0,300);world.PublishViewSnapshot();var firstView=world.Visible(first,true).Single(a=>a.Name=="first");
        world.Leave(first);var second=world.Join(normalKey,"second",0,300);world.PublishViewSnapshot();var secondView=world.Visible(second,true).Single(a=>a.Name=="second");
        Check(firstView.Slot==secondView.Slot && firstView.Generation<secondView.Generation && firstView.Revision==secondView.Revision && firstView.Name=="first", "published_cache_fences_reused_slot_with_equal_revision");
        Console.WriteLine("Instance projection PASS: repeated GUID lifecycle, live actor isolation, DAG/neighbor reindex, immutable prior snapshots and equal-revision slot generation fence. SQL/runtime lease release is checked separately.");
    }
}
