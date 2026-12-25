using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static async Task AdminRecovery(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,CombatOwner gm,CombatOwner target,CombatLocation location)
    {
        async Task<AdminActor> Actor(CombatOwner owner)
        {var assets=await repo.LoadAssetCharacterAsync(owner.CharacterId);var abilities=assets.Abilities??AbilitySnapshot.Empty;return new(owner,location,new(assets.BaseState.Hp,assets.BaseState.Mp),assets.BaseState.StatsRevision,assets.Inventory.Revision,abilities.SkillRevision,abilities.EffectRevision,50,50);}
        var command=new WorldAdminCommand(Guid.NewGuid(),"spawnMob","100100 2");await repo.ExecuteWorldAdminAsync(gm,location,command,[await Actor(gm)],content,mapCapture:new(null,50,50,[]));
        var seed=GameRepository.WorldAdminSpawnId(command.OperationId,100100,0);var second=GameRepository.WorldAdminSpawnId(command.OperationId,100100,1);
        Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE OperationId=@id AND Status='Alive'",new{id=command.OperationId.ToString("N")},true)==2,"admin_spawn_durable_two_ordinals");
        var current=await repo.LoadAssetCharacterAsync(target.CharacterId);var reward=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),location,100100,[new(target,5,current.BaseState.Hp,current.BaseState.Mp,current.BaseState.StatsRevision)],[],AdminSpawnId:seed);
        var committed=await repo.CommitKillRewardAsync(reward,content.Combat);await repo.CommitKillRewardAsync(reward,content.Combat);
        Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE SpawnId=@id AND Status='Killed' AND KillRewardId=@reward",new{id=seed.ToString("N"),reward=reward.KillRewardId.ToString("N")},true)==1,"admin_seed_kill_same_reward_transaction");
        current=await repo.LoadAssetCharacterAsync(target.CharacterId);await Reject(()=>repo.CommitKillRewardAsync(reward with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(target,5,current.BaseState.Hp,current.BaseState.Mp,current.BaseState.StatsRevision)]},content.Combat),"admin_spawn_already_killed");
        Check((await repo.LoadAssetCharacterAsync(target.CharacterId)).BaseState.StatsRevision==current.BaseState.StatsRevision,"admin_new_kill_id_no_second_experience");
        var stale=reward with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),AdminSpawnId=second,Participants=[new(target,5,current.BaseState.Hp,current.BaseState.Mp,current.BaseState.StatsRevision+1)]};
        await Reject(()=>repo.CommitKillRewardAsync(stale,content.Combat),"stats_revision_conflict");
        Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE SpawnId=@id AND Status='Alive' AND KillRewardId IS NULL",new{id=second.ToString("N")},true)==1&&await repo.FindKillRewardAsync(stale.KillRewardId) is null,"admin_stale_stats_seed_and_reward_rollback");
        long revision=(await repo.LoadAssetCharacterAsync(target.CharacterId)).BaseState.StatsRevision;await repo.QueryWorldAdminOperationAsync(command.OperationId,gm,location);await repo.ExecuteWorldAdminAsync(gm,location,command,[await Actor(gm)],content,mapCapture:new(null,50,50,[]));
        Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE OperationId=@id",new{id=command.OperationId.ToString("N")},true)==2&&(await repo.LoadAssetCharacterAsync(target.CharacterId)).BaseState.StatsRevision==revision,"admin_spawn_replay_query_no_seed_reward_effect");
        var bosses=new WorldAdminCommand(Guid.NewGuid(),"spawnBoss","pap 2");await repo.ExecuteWorldAdminAsync(gm,location,bosses,[await Actor(gm)],content,mapCapture:new(null,50,50,[]));
        for(int ordinal=0;ordinal<2;ordinal++)
        {
            current=await repo.LoadAssetCharacterAsync(target.CharacterId);
            await repo.CommitKillRewardAsync(new(Guid.NewGuid(),Guid.NewGuid(),location,8500000,[new(target,0,current.BaseState.Hp,current.BaseState.Mp,current.BaseState.StatsRevision)],[],AdminSpawnId:GameRepository.WorldAdminSpawnId(bosses.OperationId,8500000,ordinal)),content.Combat);
        }
        Check(await Sql(sessions,"SELECT COUNT(*) FROM WorldAdminMobSeeds WHERE OperationId=@id AND TemplateId=8500001 AND Status='Alive'",new{id=bosses.OperationId.ToString("N")},true)==2,"admin_two_bosses_distinct_next_phase_ordinals");
        var instance=new WorldAdminCommand(Guid.NewGuid(),"createInstance");await repo.ExecuteWorldAdminAsync(gm,location,instance,[await Actor(gm)],content,mapCapture:new(null,50,50,[]));
        var placement=new WorldAdminCommand(Guid.NewGuid(),"changeInstance",instance.OperationId.ToString(),Guid.Parse(target.CharacterId));await repo.ExecuteWorldAdminAsync(gm,location,placement,[await Actor(gm),await Actor(target)],content,mapCapture:new(null,50,50,[]));
        var pending=await repo.LoadWorldAdminPlacementAsync(target,location);Check(pending is not null&&pending.OperationId==placement.OperationId&&pending.Location.InstanceId==instance.OperationId,"admin_guid_placement_checkpoint");
        await Reject(()=>repo.CompleteWorldAdminPlacementAsync(placement.OperationId,target,location),"admin_placement_destination_mismatch");
        await repo.CompleteWorldAdminPlacementAsync(placement.OperationId,target,location with{InstanceId=instance.OperationId});
        Check(await repo.LoadWorldAdminPlacementAsync(target,location) is null,"admin_current_owner_only_destination_ack");
        await repo.QueryWorldAdminOperationAsync(placement.OperationId,gm,location);
        Check(await repo.LoadWorldAdminPlacementAsync(target,location) is null,"admin_original_placement_query_does_not_recreate");
        Console.WriteLine("P14 named durable GM spawn ordinals/kill+EXP same TX/newID denied/stale rollback/current query and GUID pending placement/owner destination ack PASS");
    }
}
