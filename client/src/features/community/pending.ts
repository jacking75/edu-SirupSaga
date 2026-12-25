// P14 작업 대기(새로고침을 넘어 보존)는 정식 클라이언트 공용 game/state/PendingOperation의 PendingIntent로 옮겼다(CL20).
// 기존 개발 도구(rooms·community controller)는 이 경로로 계속 가져다 쓴다.
export { PendingIntent, emptyGuid as empty } from "../../game/state/PendingOperation";
export type P14Binding = { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint };
