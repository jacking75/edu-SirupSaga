using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using SqlKata;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // Called only inside the original KillReward transaction, after its kill
    // row exists and this participant's owner/character row has been fenced.
    // Quest 2 remains source-accurate: an empty RequiredMobKills gives no credit.
    private async Task<NpcQuestSnapshot?> ApplyQuestKillCredits(DbSession s,DbTransaction tx,string killId,string characterId,int mobId,NpcRules rules,CancellationToken ct)
    {
        var active=await SelectAsync(s,new Query("CharacterQuests").Where("CharacterId",characterId).Where("Status",1).OrderBy("QuestId"),tx,ct);
        bool changed=false;
        long revision=0;
        foreach(var quest in active)
        {
            var requirements=rules.RequiredMobKills(quest.Int("QuestId"));
            Require(requirements.Length<=32&&requirements.All(k=>k.MobId>0&&k.Count>0)&&requirements.Select(k=>k.MobId).Distinct().Count()==requirements.Length,"invalid_quest_kill_requirements");
            var target=requirements.FirstOrDefault(k=>k.MobId==mobId);
            if(target is null)continue;
            var generation=quest.Long("Generation");
            // The uniqueness key intentionally excludes generation. An old kill
            // cannot award another count after forfeit/restart of the quest.
            string insert=sessions.Provider.Name=="mysql"?"INSERT IGNORE":"INSERT OR IGNORE";
            int credited=await ExecuteAsync(s,$"{insert} INTO QuestKillCredits(KillRewardId,CharacterId,QuestId,Generation,MobId) SELECT @killId,@characterId,@questId,@generation,@mobId WHERE EXISTS(SELECT 1 FROM CharacterQuests WHERE CharacterId=@characterId AND QuestId=@questId AND Status=1 AND Generation=@generation)",
                new{killId,characterId,questId=quest.Int("QuestId"),generation,mobId},tx,ct);
            if(credited==0)continue;
            var previous=(await SelectAsync(s,new Query("CharacterQuestKills").Where("CharacterId",characterId).Where("QuestId",quest.Int("QuestId")).Where("MobId",mobId),tx,ct)).SingleOrDefault();
            int count=previous?.Int("Count")??0;
            Require(count>=0,"invalid_quest_kill_count");
            if(count>=target.Count)continue;
            if(!changed)
            {
                await ExecuteAsync(s,$"{insert} INTO NpcCharacterMetadata(CharacterId) VALUES(@characterId)",new{characterId},tx,ct);
                revision=(await SelectAsync(s,new Query("NpcCharacterMetadata").Where("CharacterId",characterId),tx,ct)).Single().Long("QuestRevision");
                Require(revision<long.MaxValue,"quest_revision_overflow");
            }
            if(previous is null)
                await ExecuteAsync(s,"INSERT INTO CharacterQuestKills(CharacterId,QuestId,MobId,Count) VALUES(@characterId,@questId,@mobId,1)",new{characterId,questId=quest.Int("QuestId"),mobId},tx,ct);
            else
                Require(await ExecuteAsync(s,"UPDATE CharacterQuestKills SET Count=@next WHERE CharacterId=@characterId AND QuestId=@questId AND MobId=@mobId AND Count=@expected AND EXISTS(SELECT 1 FROM CharacterQuests WHERE CharacterId=@characterId AND QuestId=@questId AND Status=1 AND Generation=@generation)",
                    new{characterId,questId=quest.Int("QuestId"),mobId,next=count+1,expected=count,generation},tx,ct)==1,"quest_generation_conflict");
            changed=true;
        }
        if(!changed)return null;
        Require(await ExecuteAsync(s,"UPDATE NpcCharacterMetadata SET QuestRevision=QuestRevision+1 WHERE CharacterId=@characterId AND QuestRevision=@expected",new{characterId,expected=revision},tx,ct)==1,"quest_revision_conflict");
        return (await ReadNpcCharacter(s,tx,characterId,ct)).Quests;
    }
}
