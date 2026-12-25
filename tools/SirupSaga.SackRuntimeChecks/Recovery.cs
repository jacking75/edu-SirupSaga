using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class Checks
{
    static async Task Recovery(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player p,InventoryItem bag,SackMobSeed killed)
    {
        var route=await repo.ResolveAdmissionRouteAsync(p.Auth.AdmissionId.ToString());
        Check(route.Node.Identity.NodeId=="node-a","recovery_owned_map");
        var owner=new CombatOwner(p.Character.CharacterId,p.Auth.AdmissionId.ToString(),route.Node.Identity.OwnerId,p.Map.OwnerEpoch);
        var asset=await repo.LoadAssetCharacterAsync(owner.CharacterId);
        var use=new InventoryOperationCommand(new(Guid.NewGuid(),asset.Inventory.Revision,InventoryAction.Use,bag.InstanceId,0,0,Guid.Empty,0),owner,route.Location,
            new(asset.EffectiveStats.Hp,asset.EffectiveStats.Mp),asset.BaseState.StatsRevision,Guid.NewGuid(),0,300,route.Fence);
        using(var paused=services.PauseOwnedNode(6503,route.Node.Identity))
        {
            using var deadline=new CancellationTokenSource(TimeSpan.FromSeconds(5));
            var receipt=await repo.ExecuteInventoryAsync(use,deadline.Token,content);
            Check(receipt.Accepted&&receipt.Sack!.Seeds.Length>0&&receipt.Character.Inventory.Items.Single(v=>v.InstanceId==bag.InstanceId).Quantity==2,"recovery_production_tx_consume_seed");
            await services.KillNode(6503);
        }
        await p.ExpectClosed();
        Console.WriteLine("S5 recovery boundary: exact owned child paused; production consumption/seed TX committed; child killed before Frame0 apply (separate from normal WS evidence)");
        string now=sessions.Provider.Name=="mysql"?"CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)":"CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
        await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM GameNodes WHERE NodeId='node-a' AND HeartbeatUntil<="+now,scalar:true)==1,"recovery_node_expired");
        await services.RestartNode(6503);p.ResetSocket();await p.Join(content,1);
        var next=await repo.ResolveAdmissionRouteAsync(p.Auth.AdmissionId.ToString());
        Check(next.Node.Identity.Incarnation!=route.Node.Identity.Incarnation&&next.Fence.OwnerEpoch>route.Fence.OwnerEpoch&&p.Map.OwnerEpoch>owner.OwnerEpoch,"recovery_incarnation_epochs");
        var current=await repo.LoadAssetCharacterAsync(p.Character.CharacterId);
        Check(current.Inventory.Items.Single(v=>v.InstanceId==bag.InstanceId).Quantity==2&&current.BaseState.Exp==asset.BaseState.Exp,"recovery_assets_preserved");
        var alive=await repo.LoadSackMobSeedsAsync(next.Fence);
        Check(!alive.Any(v=>v.SpawnId==killed.SpawnId)&&alive.Any(v=>v.OperationId==use.Intent.OperationId),"recovery_only_alive_seeds");
        await Eventually(()=>Task.FromResult(Actors().Count==alive.Length),"recovery_alive_runtime_exact_count");
        foreach(var template in alive.GroupBy(v=>v.TemplateId))Check(Actors().Count(v=>v.ContentId=="mob:"+template.Key)==template.Count(),"recovery_exact_template_count_"+template.Key);
        var input=new InventoryIntent{OperationId=use.Intent.OperationId,ExpectedRevision=use.Intent.ExpectedRevision,Action=3,InstanceId=bag.InstanceId};
        await p.Send(PacketId.InventoryQuery,new InventoryQuery{Intent=input,MapId=p.Map.MapId,BaselineId=p.Map.BaselineId,SessionGeneration=p.Auth.SessionGeneration,OwnerEpoch=p.Map.OwnerEpoch});
        Check((await p.Wait<InventoryResult>(v=>v.OperationId==input.OperationId&&v.Code!="Pending")).Accepted,"recovery_original_readonly_result");
        await p.Wait<InventoryFull>(v=>v.OperationId==input.OperationId&&v.Items.Any(item=>item.InstanceId==bag.InstanceId&&item.Quantity==2));
        await p.Wait<AbilityFull>(v=>v.OperationId==input.OperationId);
        Check((await repo.LoadAssetCharacterAsync(p.Character.CharacterId)).BaseState.Exp==asset.BaseState.Exp&&Actors().Count==alive.Length,"recovery_query_no_repay_respawn");
        Console.WriteLine("S5 actual commit-before-0 recovery: natural expiry/new incarnation/Alive-only actors/Killed omitted/current original-ID query/one consumption/no reward replay PASS");

        List<ActorView> Actors()=>p.Seen.OfType<ActorSpawn>().Where(v=>v.OwnerEpoch==p.Map.OwnerEpoch&&v.BaselineId==p.Map.BaselineId).Select(v=>v.Actor)
            .Concat(p.Seen.OfType<SnapshotChunk>().Where(v=>v.OwnerEpoch==p.Map.OwnerEpoch&&v.BaselineId==p.Map.BaselineId).SelectMany(v=>v.Actors))
            .Where(v=>v.ContentId.StartsWith("mob:",StringComparison.Ordinal)).DistinctBy(v=>(v.Slot,v.Generation)).ToList();
        async Task Eventually(Func<Task<bool>> predicate,string code)
        {for(int i=0;i<250;i++){if(await predicate())return;await Task.Delay(100);}Check(false,code);}
    }
}
