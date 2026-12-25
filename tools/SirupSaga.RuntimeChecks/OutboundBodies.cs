using SirupSaga.Protocol;

// 서버는 한 프레임에 바뀐 actor가 둘 이상이면 ActorDeltaBatch로 묶어 보낸다.
// 검사는 개별 ActorDelta를 기다리므로 decode 직후에 풀어서 순서를 보존한다.
internal static class OutboundBodies
{
    public static IReadOnlyList<object> Unbatch(object body) =>
        body is ActorDeltaBatch batch ? batch.Deltas : [body];
}
