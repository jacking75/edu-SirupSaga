namespace SirupSaga.Content;

// SQL가 같은 월드 잠금 아래 현재 채널의 live owner와 미완료 NPC 입장 예약을 읽는다.
public sealed record NpcMapPopulation(int MapId, int PlayerCount);
public sealed record NpcTrainingPartyContext(bool IsLeader, int PartySize, int MembersOnMap, int[] MemberLevels);

public sealed record NpcTrainingCourse(int JobId, int LetterItemId, int[] ChamberMaps,
    int ReturnMapId, string Instructor, string JobName, string Town);
