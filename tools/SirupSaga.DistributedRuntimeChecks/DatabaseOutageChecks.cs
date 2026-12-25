using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;
using static Checks;

internal static class DatabaseOutageChecks
{
    public static async Task Run(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player unaffected)
    {
        var proxy=services.SqlProxy??throw new PersistenceException("database_proxy_requires_mysql");
        var source=await repo.ResolveMapRouteAsync(new(1,1,100000000,Guid.Empty));
        var target=await repo.ResolveMapRouteAsync(new(1,2,100000000,Guid.Empty));
        Check(source.Node.Identity.NodeId=="node-a"&&target.Node.Identity.NodeId=="node-b","database_proxy_fixture_nodes");
        await using var player=new Player();await player.Create("db");var cid=Guid.Parse(player.Character.CharacterId).ToString("N");
        await Sql(sessions,"UPDATE Characters SET Hp=17,Mesos=7654 WHERE CharacterId=@cid",new{cid});await player.Join(content,1);
        var before=await repo.LoadAssetCharacterAsync(player.Character.CharacterId);var epoch=player.Map.OwnerEpoch;
        proxy.SetAvailable(false);
        try
        {
            await unaffected.Send(PacketId.Ping,new Ping{Label="other node during source DB outage"});await unaffected.Wait<Pong>(v=>v.Label=="other node during source DB outage");
            for(int i=0;i<220;i++)
            {
                var expired=await Sql(sessions,"SELECT COUNT(*) FROM GameNodes WHERE NodeId='node-a' AND HeartbeatUntil<=@now",new{now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()},true)==1;
                if(expired)break;await Task.Delay(100);
            }
            var moved=await repo.AcquireMapLeaseAsync(target.Node.Identity,source.Location);
            Check(moved.OwnerEpoch>source.OwnerEpoch,"database_outage_map_epoch_fenced");
            try{await repo.SaveAndReleaseAsync(player.Character.CharacterId,epoch,before.BaseState with{Mesos=1},Guid.NewGuid().ToString("D"));throw new PersistenceException("database_outage_old_save_allowed");}
            catch(PersistenceException error)when(error.Code is "node_lease_lost" or "map_lease_lost" or "lease_lost"){}
            await repo.CleanupExpiredAsync();player.ResetSocket();await player.Join(content,1);await player.RequestAssets();
            Check(player.Map.OwnerEpoch>epoch&&player.Inventory.Stats.Hp==17&&player.Inventory.Stats.Mesos==7654,"database_outage_explicit_reentry_assets");
            Check(await Sql(sessions,"SELECT COUNT(*) FROM ChannelAdmissions WHERE CharacterId=@cid AND State='active'",new{cid},true)==1,"database_outage_single_admission");
            proxy.SetAvailable(true);
            for(int i=0;i<80&&(await services.NodeStatus(6503)).Sessions!=0;i++)await Task.Delay(100);
            Check((await services.NodeStatus(6503)).Sessions==0,"database_outage_old_actor_removed_after_reconnect");
            Check((await repo.LoadAssetCharacterAsync(player.Character.CharacterId)).BaseState.Mesos==7654,"database_outage_old_save_no_overwrite");
            await services.KillNode(6503);await services.RestartNode(6503);
            await player.Send(PacketId.Ping,new Ping{Label="new owner after stale DB connection restored"});await player.Wait<Pong>(v=>v.Label=="new owner after stale DB connection restored");
            await player.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await player.Wait<LeaveResult>()).Saved,"database_outage_target_saved_leave");
            Console.WriteLine("Runtime checkpoint: actual per-node MySQL TCP outage/old node-map-character fencing/unaffected owner/explicit reentry/reconnect no overwrite/fresh incarnation");
        }
        finally{proxy.SetAvailable(true);}
    }
}
