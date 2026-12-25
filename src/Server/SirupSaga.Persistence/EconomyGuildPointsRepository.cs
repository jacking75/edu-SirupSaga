using System.Text.Json;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // 원본 NX가 없는 P10 자체 재구성 정책: 확정 처치의 보상 기여 길드별 1점이다.
    // client 점수 입력은 받지 않으며 동일 KillRewardId의 각 guild에는 한 번만 적립한다.
    public Task CreditGuildPointsForKillAsync(Guid killRewardId,int world,CancellationToken ct=default)
    {
        Require(killRewardId!=Guid.Empty && world>0,"guild_point_kill_invalid");
        return TransactionAsync(async(s,tx,now,token)=>
        {
            await LockEconomyWorld(s,tx,world,token);
            var id=killRewardId.ToString("N");
            var rows=await ReadAsync(s,"SELECT o.ResultJson FROM CombatOperations o JOIN CombatKills k ON k.KillRewardId=o.OperationId WHERE o.OperationId=@id AND o.Kind='kill' AND k.WorldId=@world",new{id,world},tx,token);
            Require(rows.Count==1,"guild_point_kill_not_committed");
            var reward=JsonSerializer.Deserialize<KillRewardReceipt>(rows[0].Text("ResultJson"))??throw new PersistenceException("guild_point_receipt_invalid");
            var participants=reward.Characters.Select(p=>Guid.Parse(p.CharacterId)).ToHashSet();var state=await ReadEconomy(s,tx,world,token);
            var guilds=state.Guilds.ToArray();bool changed=false;
            for(int index=0;index<guilds.Length;index++)
            {
                var guild=guilds[index];if(!guild.Members.Any(m=>participants.Contains(m.CharacterId)))continue;
                if(await ScalarAsync(s,"SELECT COUNT(*) FROM EconomyGuildPointCredits WHERE KillRewardId=@id AND GuildId=@guild",new{id,guild=guild.GuildId.ToString("N")},tx,token)>0)continue;
                await ExecuteAsync(s,"INSERT INTO EconomyGuildPointCredits(KillRewardId,GuildId,Amount) VALUES(@id,@guild,1)",new{id,guild=guild.GuildId.ToString("N")},tx,token);
                guilds[index]=guild with{Revision=checked(guild.Revision+1),Points=checked(guild.Points+1)};changed=true;
            }
            if(changed)
            {
                var after=state with{Revision=checked(state.Revision+1),Guilds=guilds};await WriteEconomy(s,tx,world,state,after,token);
                var players=await ReadSocialPlayers(s,tx,world,now,token);await EmitEconomyOutbox(s,tx,world,Guid.NewGuid(),after.Revision,players.Select(p=>p.CharacterId).ToArray(),now,token);
            }
            return true;
        },ct);
    }
}
