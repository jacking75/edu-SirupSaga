using System.Text.Json.Nodes;
using Mmo.Data;
using SirupSaga.Content;
using SirupSaga.Persistence;

internal static class QuestCreditChecks
{
    internal static async Task Run(GameRepository repo,IDbSessionFactory sessions,ItemRules items,NpcRules production)
    {
        Checks.Ensure(production.RequiredMobKills(2).Length==0,"roger_source_has_no_invented_kill_requirement");
        // Generic kill-credit infrastructure uses an explicit provisional quest
        // fixture. It never adds monster conditions to the product Roger quest.
        var pack=JsonNode.Parse(await File.ReadAllTextAsync("content/rules/npcs.json"))!;
        pack["quests"]!.AsArray().Add(new JsonObject{["questId"]=900001,["minimumLevel"]=1,["requiredKills"]=new JsonArray(new JsonObject{["mobId"]=100100,["count"]=2}),
            ["evidenceStatus"]="provisional",["missing"]=new JsonArray("owned verification fixture only")});
        string fixture=Path.GetFullPath(".runtime/p07-quest-"+Guid.NewGuid().ToString("N")+".json");await File.WriteAllTextAsync(fixture,pack.ToJsonString());
        try
        {
            var rules=NpcRules.Load(fixture,items,CombatRules.Load("content/rules/combat.json"),new string('a',64));var combat=CombatRules.Load("content/rules/combat.json");
            async Task Seed(Checks.Player p)
                =>await Checks.Exec(sessions,"INSERT INTO CharacterQuests(CharacterId,QuestId,Status,Record,Generation,CompletedAt) VALUES(@id,900001,1,'fixture',1,0)",new{id=Checks.Id(p.Character.CharacterId)});
            var player=await Checks.NewPlayer(repo);await Seed(player);
            var command=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),Checks.Location,100100,[new(player.Owner,3,40,40,0)],[]);
            var copies=await Task.WhenAll(Enumerable.Range(0,4).Select(_=>repo.CommitKillRewardAsync(command,combat,questRules:rules)));
            Checks.Ensure(copies.All(r=>r.QuestUpdates!.Single().Quests is{Revision:1}&&r.QuestUpdates!.Single().Quests.Quests.Single().Kills.Single().Count==1)&&
                (await repo.LoadNpcCharacterAsync(player.Character.CharacterId)).Quests.Quests.Single().Kills.Single().Count==1,"kill_same_id_credit_and_exp_once");
            string owner=Checks.Id(player.Character.CharacterId);
            await Checks.Exec(sessions,"UPDATE CharacterQuests SET Status=0,Generation=2,Record='' WHERE CharacterId=@owner AND QuestId=900001",new{owner});
            await Checks.Exec(sessions,"DELETE FROM CharacterQuestKills WHERE CharacterId=@owner",new{owner});
            await Checks.Exec(sessions,"UPDATE NpcCharacterMetadata SET QuestRevision=2 WHERE CharacterId=@owner",new{owner});
            _=await repo.CommitKillRewardAsync(command,combat,questRules:rules);
            Checks.Ensure((await repo.LoadNpcCharacterAsync(player.Character.CharacterId)).Quests is{Revision:2} forfeited&&forfeited.Quests.Single().Kills.Length==0,"old_kill_after_forfeit_no_credit");
            await Checks.Exec(sessions,"UPDATE CharacterQuests SET Status=1,Generation=3 WHERE CharacterId=@owner AND QuestId=900001",new{owner});
            await Checks.Exec(sessions,"UPDATE NpcCharacterMetadata SET QuestRevision=3 WHERE CharacterId=@owner",new{owner});
            var old=await repo.CommitKillRewardAsync(command,combat,questRules:rules);
            var fresh=await repo.LoadNpcCharacterAsync(player.Character.CharacterId);
            Checks.Ensure(old.QuestUpdates!.Single().Quests.Revision==1&&fresh.Quests.Revision==3&&fresh.Quests.Quests.Single() is{Generation:3,Kills.Length:0},"old_receipt_cannot_reexecute_into_new_quest_generation");
            var newKill=command with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(player.Owner,3,40,40,1)]};
            _=await repo.CommitKillRewardAsync(newKill,combat,questRules:rules);
            var completeKill=newKill with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(player.Owner,3,40,40,2)]};
            _=await repo.CommitKillRewardAsync(completeKill,combat,questRules:rules);
            var capped=completeKill with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(player.Owner,3,40,40,3)]};
            var cappedReceipt=await repo.CommitKillRewardAsync(capped,combat,questRules:rules);
            fresh=await repo.LoadNpcCharacterAsync(player.Character.CharacterId);
            Checks.Ensure(fresh.Quests.Revision==5&&fresh.Quests.Quests.Single().Kills.Single().Count==2&&cappedReceipt.QuestUpdates!.Length==0,"required_kill_target_cap_no_extra_revision");
            await Checks.Exec(sessions,"UPDATE CharacterQuests SET Status=2 WHERE CharacterId=@owner",new{owner});
            var afterComplete=capped with{KillRewardId=Guid.NewGuid(),AttackId=Guid.NewGuid(),Participants=[new(player.Owner,3,40,40,4)]};
            _=await repo.CommitKillRewardAsync(afterComplete,combat,questRules:rules);
            Checks.Ensure((await repo.LoadNpcCharacterAsync(player.Character.CharacterId)).Quests.Revision==5,"completed_quest_new_kill_has_no_credit");

            var first=await Checks.NewPlayer(repo);var second=await Checks.NewPlayer(repo);
            if(string.CompareOrdinal(Checks.Id(first.Character.CharacterId),Checks.Id(second.Character.CharacterId))>0)(first,second)=(second,first);
            await Seed(first);await Seed(second);
            await Checks.Exec(sessions,"UPDATE Characters SET StatsRevision=1 WHERE CharacterId=@id",new{id=Checks.Id(second.Character.CharacterId)});
            var rollback=new KillRewardCommand(Guid.NewGuid(),Guid.NewGuid(),Checks.Location,100100,[new(first.Owner,3,40,40,0),new(second.Owner,3,40,40,0)],[]);
            await Checks.Reject(()=>repo.CommitKillRewardAsync(rollback,combat,questRules:rules),"stats_revision_conflict");
            var firstAfter=await repo.LoadNpcCharacterAsync(first.Character.CharacterId);
            Checks.Ensure(firstAfter.Assets.BaseState is{Exp:0,StatsRevision:0}&&firstAfter.Quests.Revision==0&&firstAfter.Quests.Quests.Single().Kills.Length==0&&
                await repo.FindKillRewardAsync(rollback.KillRewardId) is null&&await Checks.Count(sessions,$"SELECT COUNT(*) FROM QuestKillCredits WHERE KillRewardId='{rollback.KillRewardId:N}'")==0,
                "second_participant_failure_rolls_back_first_growth_credit_and_receipt");
        }
        finally{File.Delete(fixture);}
    }
}
