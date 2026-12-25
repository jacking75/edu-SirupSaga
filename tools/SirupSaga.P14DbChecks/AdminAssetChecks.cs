using System.Text.Json;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static partial class Checks
{
    static async Task AdminAssets(GameRepository repo,IDbSessionFactory sessions,ContentCatalog content,CombatOwner gm,CombatOwner target,CombatLocation loc)
    {
        Guid targetId=Guid.Parse(target.CharacterId);
        async Task<AdminActor> Capture()
        {var c=await repo.LoadAssetCharacterAsync(target.CharacterId);var a=c.Abilities??AbilitySnapshot.Empty;return new(target,loc,new(c.BaseState.Hp,c.BaseState.Mp),c.BaseState.StatsRevision,c.Inventory.Revision,a.SkillRevision,a.EffectRevision);}
        async Task<WorldAdminExecution> Apply(string name,string args="")=>await repo.ExecuteWorldAdminAsync(gm,loc,new(Guid.NewGuid(),name,args,targetId),[await Capture()],content);
        var high=await Apply("hp","250");Check(high.Characters.Single().Character.BaseState.Hp==250,"admin_hp_grows_max");var clamped=await Apply("setMaxHP","20");Check(clamped.Characters.Single().Character.BaseState.MaxHp==20&&clamped.Characters.Single().Character.EffectiveStats.Hp<=clamped.Characters.Single().Character.EffectiveStats.MaxHp,"admin_hp_cap_clamp");
        var stale=await Capture();await Apply("str","44");var invalid=new WorldAdminCommand(Guid.NewGuid(),"dex","45",targetId);await Reject(()=>repo.ExecuteWorldAdminAsync(gm,loc,invalid,[stale],content),"admin_target_revision_conflict");Check(await repo.QueryWorldAdminOperationAsync(invalid.OperationId,gm,loc) is null,"admin_stale_no_receipt");
        var killed=await Apply("kill");Check(killed.Characters.Single().Character.BaseState.Hp==0&&killed.Characters.Single().Character.BaseState.MaxHp==20,"admin_kill_preserves_max");var revived=await Apply("revive");Check(revived.Characters.Single().Character.BaseState.Hp==20,"admin_revive_max");
        var before=await repo.LoadAssetCharacterAsync(target.CharacterId);int capacity=before.Inventory.Capacity.Equipment;
        await Sql(sessions,"UPDATE InventoryState SET Equipment=1 WHERE CharacterId=@id",new{id=targetId.ToString("N")});
        var fullCommand=new WorldAdminCommand(Guid.NewGuid(),"loadout",TargetId:targetId);var captured=await Capture();
        try{await repo.ExecuteWorldAdminAsync(gm,loc,fullCommand,[captured],content);throw new PersistenceException("p14_expected_inventory_full");}catch(InventoryException e)when(e.Code=="inventory_full"){}
        var rollback=await repo.LoadAssetCharacterAsync(target.CharacterId);Check(rollback.Inventory.Revision==before.Inventory.Revision&&JsonSerializer.Serialize(rollback.Inventory.Items)==JsonSerializer.Serialize(before.Inventory.Items)&&await repo.QueryWorldAdminOperationAsync(fullCommand.OperationId,gm,loc) is null,"admin_full_loadout_atomic_rollback");
        await Sql(sessions,"UPDATE InventoryState SET Equipment=@capacity WHERE CharacterId=@id",new{id=targetId.ToString("N"),capacity});
        var loadCommand=new WorldAdminCommand(Guid.NewGuid(),"loadout",TargetId:targetId);var load=await repo.ExecuteWorldAdminAsync(gm,loc,loadCommand,[await Capture()],content);
        int[] original=[1372010,1402005,1422013,1412021,1382016,1432030,1442002,1302023,1322045,1312015,1332027,1332026,1462017,1472033,1452020,1092029,1092025,4006001,4006000,4001017,4031179,4031059];
        Check(original.All(id=>load.Characters.Single().Character.Inventory.Items.Any(i=>i.ItemId==id&&i.Quantity==(i.Category==1?1:100))),"admin_exact_22_loadout");
        await Apply("mesos","777");var query=await repo.QueryWorldAdminOperationAsync(loadCommand.OperationId,gm,loc);Check(query is{Replayed:true}&&query.Characters.Single().Character.BaseState.Mesos==777&&query.Receipt.OperationId==loadCommand.OperationId,"admin_historical_receipt_current_assets");
        var replay=await repo.ExecuteWorldAdminAsync(gm,loc,loadCommand,[await Capture()],content);Check(replay.Replayed&&replay.Characters.Single().Character.Inventory.Items.Length==load.Characters.Single().Character.Inventory.Items.Length,"admin_loadout_replay_zero_grant");
        int skill=content.Abilities.Definitions.First(d=>d.Executable&&d.Effect==AbilityEffect.Buff).SkillId;await Apply("skillLv",skill+" 1");
        long now=DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();var buff=new AbilityBuff(Guid.NewGuid(),target.CharacterId,skill,1,content.Abilities.Definitions.Single(d=>d.SkillId==skill).StackGroup,now,now+60000,Guid.NewGuid(),content.Abilities.Version,new());
        await Sql(sessions,"INSERT INTO CharacterBuffs(CharacterId,InstanceId,SourceCharacterId,SkillId,Level,StackGroup,StartedAt,ExpiresAt,OperationId,RulesVersion,AppliedJson) VALUES(@id,@instance,@id,@skill,1,@group,@now,@expires,@operation,@version,@json)",new{id=targetId.ToString("N"),instance=buff.InstanceId.ToString("N"),skill,group=buff.StackGroup,now,expires=buff.ExpiresAt,operation=buff.OperationId.ToString("N"),version=content.Abilities.Version,json=JsonSerializer.Serialize(buff)});
        var reset=await Apply("resetSkills");var state=reset.Characters.Single().Character.Abilities!;Check(state.Skills.Length==0&&state.Buffs.Length==0&&state.Cooldowns.Length==0&&(state.RecoveryTimers?.Length??0)==0,"admin_reset_removes_old_buff");
        await Apply("questFinish","7100");var finished=await Sql(sessions,"SELECT Generation FROM CharacterQuests WHERE CharacterId=@id AND QuestId=7100",new{id=targetId.ToString("N")},true);await Apply("questReset","7100");Check(await Sql(sessions,"SELECT Generation FROM CharacterQuests WHERE CharacterId=@id AND QuestId=7100 AND Status=0",new{id=targetId.ToString("N")},true)>finished,"admin_quest_reset_tombstone");
        Console.WriteLine("P14 named GM asset hp-clamp/staleActor/kill-revive/22loadout/fullbag rollback/skill-reset oldbuff/quest-generation/originalID current query PASS");
    }
}
