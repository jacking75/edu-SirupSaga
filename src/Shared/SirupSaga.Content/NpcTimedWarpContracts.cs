namespace SirupSaga.Content;

// 기한은 SQL의 생성 시각으로 정한다. 계산에서는 기간과 두 정규화 목적지만 계획한다.
public sealed record NpcTimedWarpPlan(string RouteId, int TransitMapId, int DurationMilliseconds, NpcWarp Destination);
