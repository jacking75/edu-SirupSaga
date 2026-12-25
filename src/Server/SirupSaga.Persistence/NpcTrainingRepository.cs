using System.Data.Common;
using Mmo.Data;
using SirupSaga.Content;
using static SirupSaga.Persistence.DbCommands;

namespace SirupSaga.Persistence;

public sealed partial class GameRepository
{
    // World 배타 잠금 안에서 읽는다. NPC warp가 먼저 저장한 목적 맵도
    // 집계하므로 인계 완료 전 입장 예약이 빈 시험방으로 다시 보이지 않는다.
    private async Task<NpcCharacterState> ReadNpcTraining(DbSession s,DbTransaction tx,string characterId,
        CombatLocation location,NpcCharacterState state,long now,CancellationToken ct)
    {
        var rows=await ReadAsync(s,"SELECT c.MapId,COUNT(DISTINCT c.CharacterId) AS PlayerCount FROM Characters c JOIN CharacterLeases l ON l.CharacterId=c.CharacterId JOIN ChannelAdmissions a ON a.AdmissionId=c.AdmissionId JOIN Accounts account ON account.AccountId=c.AccountId LEFT JOIN CharacterRoutes r ON r.CharacterId=c.CharacterId WHERE c.WorldId=@world AND a.WorldId=@world AND a.ChannelId=@channel AND a.State='active' AND a.ExpiresAt>@now AND a.AuthRevision=account.AuthRevision AND l.OwnerNodeId IS NOT NULL AND l.LeaseUntil>@now AND (r.InstanceId IS NULL OR r.InstanceId=@empty) GROUP BY c.MapId",
            new{world=location.WorldId,channel=location.ChannelId,now,empty=Guid.Empty.ToString("N")},tx,ct);
        int[] rooms=[108000100,108000101,108000102,108000200,108000201,108000202,108000300,108000301,108000302,108000400,108000401,108000402];
        var counts=rows.ToDictionary(row=>row.Int("MapId"),row=>row.Int("PlayerCount"));
        var population=rooms.Union(counts.Keys).Select(map=>new NpcMapPopulation(map,counts.GetValueOrDefault(map))).ToArray();
        var social=await ReadSocialState(s,tx,location.WorldId,ct);var actor=Guid.Parse(characterId);
        var party=social.Parties.SingleOrDefault(value=>value.Members.Contains(actor));
        var members=party is null?[]:await ReadSocialPlayers(s,tx,location.WorldId,now,ct,party.Members);
        var present=members.Where(member=>member.Online&&member.ChannelId==location.ChannelId&&member.MapId==location.MapId&&member.InstanceId==location.InstanceId).ToArray();
        return state with{MapPopulation=population,TrainingParty=new(party?.LeaderCharacterId==actor,
            party?.Members.Length??0,present.Length,present.Select(member=>member.Level).ToArray())};
    }
}
