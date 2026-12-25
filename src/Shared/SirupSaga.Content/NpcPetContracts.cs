namespace SirupSaga.Content;

// 원본 Go와 현재 서버는 장착 펫 하나를 소유한다. all 효과는 현재 장착 집합 전체에 적용한다.
public sealed record NpcPetContext(long Revision,PetState[] Pets);
public sealed record NpcPetMutation(long ExpectedPetRevision,Guid PrimaryPetId,long PrimaryGeneration,int ClosenessDelta);
