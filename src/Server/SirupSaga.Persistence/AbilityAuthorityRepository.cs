using System.Data.Common;
using Mmo.Data;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    private async Task<long> LockSkillAuthority(DbSession s,DbTransaction tx,string characterId,long now,CancellationToken ct)
    {
        Require(await ExecuteAsync(s,"UPDATE AccountSkillAuthorities SET Revision=Revision WHERE AccountId=(SELECT AccountId FROM Characters WHERE CharacterId=@characterId)",new{characterId},tx,ct)==1,"ability_gm_permission_required");
        now=await NowAsync(s,tx,ct);
        var rows=await ReadAsync(s,"SELECT a.CanUseGmSkills,a.ExpiresAt FROM AccountSkillAuthorities a JOIN Characters c ON c.AccountId=a.AccountId WHERE c.CharacterId=@characterId",new{characterId},tx,ct);
        Require(rows.Count==1&&rows[0].Int("CanUseGmSkills")==1&&rows[0].Long("ExpiresAt")>now,"ability_gm_permission_required");
        return rows[0].Long("ExpiresAt");
    }
}
