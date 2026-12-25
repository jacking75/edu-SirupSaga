namespace SirupSaga.Content;

public sealed record NpcGuildContext(Guid GuildId, int Rank, long EconomyRevision,
    Guid PartyId, bool PartyLeader, int PartyMembersOnMap);

// NPC 영수증과 같은 TX에서 기존 길드 권위를 변경한다. 클라이언트 UI cache는 사용하지 않는다.
public sealed record NpcGuildMutation(string Action, string Text = "", int EmblemBackground = 0,
    int EmblemSymbol = 0, int EmblemColor = 0, int MinimumPartyMembers = 5);
