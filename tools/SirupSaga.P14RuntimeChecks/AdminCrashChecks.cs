using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;
using SirupSaga.Protocol;

internal static partial class Checks
{
    static async Task AdminCrashRecovery(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,Services services,Player gm,Player member,Player witness,Player cross)
    {
        await gm.Wait<WorldAdminFull>(f=>f.Authorized);var route=await repo.ResolveAdmissionRouteAsync(gm.Auth.AdmissionId.ToString());
        var owner=new CombatOwner(gm.Character.CharacterId,gm.Auth.AdmissionId.ToString(),route.Node.Identity.OwnerId,gm.Map.OwnerEpoch);var location=route.Location;
        Check(route.Node.Identity.NodeId=="node-a"&&route.Fence.Owner==route.Node.Identity,"crash_owned_incarnation_map_fence");
        var assets=await repo.LoadAssetCharacterAsync(gm.Character.CharacterId);var ability=assets.Abilities??AbilitySnapshot.Empty;var actor=new AdminActor(owner,location,new(assets.BaseState.Hp,assets.BaseState.Mp),assets.BaseState.StatsRevision,assets.Inventory.Revision,ability.SkillRevision,ability.EffectRevision,450,300);
        var spawn=new WorldAdminCommand(Guid.NewGuid(),"spawnMob","100100 2");var warp=new WorldAdminCommand(Guid.NewGuid(),"warp","100000000");
        using(var paused=services.PauseOwnedNode(6503,route.Node.Identity))
        {
            using var boundary=new CancellationTokenSource(TimeSpan.FromSeconds(5));
            await repo.ExecuteWorldAdminAsync(owner,location,spawn,[actor],content,ct:boundary.Token,mapCapture:new(route.Fence,450,300,[]));
            await repo.ExecuteWorldAdminAsync(owner,location,warp,[actor],content,ct:boundary.Token,mapCapture:new(route.Fence,450,300,[]));
            Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE OperationId=@id AND Status='Alive'",new{id=spawn.OperationId.ToString("N")},true)==2,"crash_sql_seed_committed_before_zero");
            Check((await repo.LoadWorldAdminPlacementAsync(owner,location,boundary.Token))?.OperationId==warp.OperationId,"crash_sql_placement_committed_before_zero");
            await services.KillNode(6503);
        }
        await gm.ExpectClosed();await member.ExpectClosed();await witness.ExpectClosed();
        Console.WriteLine("P14 recovery boundary: owned GameNode child suspended, production GM TX committed, child killed before phase0 effect; normal WS GM mutation evidence is separate");
        string now=sessions.Provider.Name=="mysql"?"CAST(UNIX_TIMESTAMP(CURRENT_TIMESTAMP(3))*1000 AS SIGNED)":"CAST((julianday('now')-2440587.5)*86400000 AS INTEGER)";
        await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM GameNodes WHERE NodeId='node-a' AND HeartbeatUntil<="+now,scalar:true)==1,"crash_old_node_expired");
        await services.RestartNode(6503);gm.ResetSocket();member.ResetSocket();witness.ResetSocket();await gm.RejectAdmission(2,"admin_placement_channel_mismatch");await gm.Join(content,1);
        Check(gm.Map.MapId==100000000&&gm.Map.ChannelId==1&&gm.Map.InstanceId==Guid.Empty&&gm.Map.OwnerEpoch>owner.OwnerEpoch,"crash_pending_placement_explicit_channel_reentry");
        Check((await repo.LoadAssetCharacterAsync(gm.Character.CharacterId)).BaseState.StatsRevision==assets.BaseState.StatsRevision,"crash_placement_preserved_assets");
        await member.Join(content,1);await witness.Join(content,1);var resumed=await repo.ResolveAdmissionRouteAsync(member.Auth.AdmissionId.ToString());Check(resumed.Node.Identity.NodeId=="node-a"&&resumed.Node.Identity.Incarnation!=route.Node.Identity.Incarnation&&resumed.Fence.OwnerEpoch>route.Fence.OwnerEpoch,"crash_new_node_and_map_fence");
        await Eventually(()=>Task.FromResult(Spawned(member)==2),"crash_two_durable_seed_actors");
        await gm.Send(PacketId.WorldAdminUse,new WorldAdminUse{Intent=new(){OperationId=warp.OperationId,Name=warp.Name,Arguments=warp.Arguments},ReadOnly=true,MapId=gm.Map.MapId,BaselineId=gm.Map.BaselineId,OwnerEpoch=gm.Map.OwnerEpoch,SessionGeneration=gm.Auth.SessionGeneration});
        Check((await gm.Wait<WorldAdminResult>(f=>f.OperationId==warp.OperationId)).Replayed,"crash_original_placement_current_query");
        var memberOwner=new CombatOwner(member.Character.CharacterId,member.Auth.AdmissionId.ToString(),resumed.Node.Identity.OwnerId,member.Map.OwnerEpoch);var current=await repo.LoadAssetCharacterAsync(member.Character.CharacterId);
        var kill=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),resumed.Location,100100,[new(memberOwner,10,current.BaseState.Hp,current.BaseState.Mp,current.BaseState.StatsRevision)],[],AdminSpawnId:GameRepository.WorldAdminSpawnId(spawn.OperationId,100100,0));
        await repo.CommitKillRewardAsync(kill,content.Combat);await repo.CommitKillRewardAsync(kill,content.Combat);var paid=await repo.LoadAssetCharacterAsync(member.Character.CharacterId);
        await Reject(()=>repo.CommitKillRewardAsync(kill with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(memberOwner,10,paid.BaseState.Hp,paid.BaseState.Mp,paid.BaseState.StatsRevision)]},content.Combat),"admin_spawn_already_killed");
        Check((await repo.LoadAssetCharacterAsync(member.Character.CharacterId)).BaseState.Exp==paid.BaseState.Exp&&await Sql(sessions,"SELECT COUNT(*) FROM CombatKills WHERE KillRewardId=@id",new{id=kill.KillRewardId.ToString("N")},true)==1,"crash_recovered_seed_reward_once");
        await services.KillNode(6503);await member.ExpectClosed();await witness.ExpectClosed();await Eventually(async()=>await Sql(sessions,"SELECT COUNT(*) FROM GameNodes WHERE NodeId='node-a' AND HeartbeatUntil<="+now,scalar:true)==1,"crash_second_node_expired");
        await services.RestartNode(6503);member.ResetSocket();witness.ResetSocket();await member.Join(content,1);await witness.Join(content,1);
        await Eventually(()=>Task.FromResult(Spawned(member)==1),"crash_single_remaining_seed_restored");await Task.Delay(1100);
        Check(Spawned(member)==1&&(await repo.LoadAssetCharacterAsync(member.Character.CharacterId)).BaseState.Exp==paid.BaseState.Exp,"crash_killed_seed_not_restored_or_repaid");
        foreach(var p in new[]{gm,member,witness,cross}){await p.Send(PacketId.LeaveWorld,new LeaveWorld());Check((await p.Wait<LeaveResult>()).Saved,"crash_current_saved_leave");}
        await repo.CleanupExpiredAsync();Check(await Sql(sessions,"SELECT SUM(Active+Pending) FROM Channels",scalar:true)==0,"crash_all_counters_released");
        Console.WriteLine("P14 actual recovery fixture new incarnation/explicit-channel placement/alive seeds/normal CombatKills TX/second restart killed seed omitted/original query/assets/counters PASS");
        async Task Eventually(Func<Task<bool>> check,string code){for(int i=0;i<250;i++){if(await check())return;await Task.Delay(100);}Check(false,code);}
        static int Spawned(Player p)=>p.Seen.OfType<ActorSpawn>().Where(s=>s.OwnerEpoch==p.Map.OwnerEpoch&&s.BaselineId==p.Map.BaselineId).Select(s=>s.Actor).Concat(p.Seen.OfType<SnapshotChunk>().Where(s=>s.OwnerEpoch==p.Map.OwnerEpoch&&s.BaselineId==p.Map.BaselineId).SelectMany(s=>s.Actors)).Where(a=>a.ContentId=="mob:100100").Select(a=>(a.Slot,a.Generation)).Distinct().Count();
        async Task Reject(Func<Task> work,string code){try{await work();}catch(PersistenceException e)when(e.Code==code){return;}throw new PersistenceException("p14_actual_expected_"+code);}
    }
}
