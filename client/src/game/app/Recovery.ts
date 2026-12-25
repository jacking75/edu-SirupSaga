// 연결 끊김·세션 종료·미해결 작업 안내(CL23). 판단 규칙만 둔다(화면 전환·창은 App이 한다).
// - 세션 종료 사유: ProtocolError 코드(`코드: 메시지`로 오는 ProtocolViolation)와 WebSocket close code를 사용자 문구 키로 바꾼다.
//   Gateway는 세션을 끝낼 때 소켓을 abort하므로 브라우저에서는 1006(비정상 종료)으로 보인다. 1000은 클라이언트가 정상으로 닫은 경우다.
// - 끊김 복구: 인계 중이었으면(같은 캐릭터·월드의 저장된 TransferId) "같은 채널로 다시 접속"을 제안한다. 아니면 채널 선택으로만 돌아간다.
//   다른 채널로 자동 입장하지 않는다.
// - 미해결 자산 작업: 재접속 뒤에도 남은 작업(새로고침을 넘어 보존된 PendingOperation 포함)이 있는 기능 이름 목록. 각 store가 새 세션에서
//   결과를 스스로 다시 묻고(Query), 화면은 결과가 확정될 때까지 "처리 결과 확인 중"을 보인다.
import type { RecoveryTransfer, SessionStoreState } from "../state/stores/SessionStore";
import type { GameState } from "../state/GameState";

/** ProtocolError·인증 거절 코드 중 문구 키가 따로 있는 것 */
const PROTOCOL_KEYS: Record<string, string> = { VersionMismatch: "versionMismatch", InvalidPacket: "protocolError" };

/** SessionMachine failure(error) → 안내 키 */
export function failureKey(error: unknown): { key: string; code?: string } {
  const text = error instanceof Error ? error.message : String(error);
  if (/VersionMismatch|프로토콜·콘텐츠/.test(text)) return { key: "versionMismatch" };
  const code = /^([A-Za-z_]+): /.exec(text)?.[1];
  if (code) return { key: PROTOCOL_KEYS[code] ?? "protocolError", code };
  // 인증 거절(AuthResult code)은 코드만 메시지로 온다(ticket_invalid_or_consumed 등)
  if (/^[a-z_]+$/.test(text)) return { key: "rejected", code: text };
  return { key: "disconnected" };
}

/** WebSocket close code → 안내 키(오류 안내가 따로 없을 때) */
export function closeKey(code: number | undefined, wasInWorld: boolean): string {
  if (code === 1000) return wasInWorld ? "disconnected" : "loggedOut";
  if (code === 1001) return "serverGoingAway";
  if (code === 1008 || code === 1002 || code === 1003) return "protocolError";
  if (code === 1011) return "serverError";
  return "disconnected";
}

/** 끊긴 세션을 같은 채널로 다시 이을 수 있는 이동 기록 */
export function recoverableTransfer(session: SessionStoreState): RecoveryTransfer | undefined {
  const recovery = session.recoveryTransfer;
  return recovery && recovery.characterId === session.characterId && recovery.worldId === session.worldId ? recovery : undefined;
}

/** 결과가 아직 확정되지 않은 자산 작업이 있는 기능 */
export function pendingAssets(state: GameState): string[] {
  const names: string[] = [];
  if (state.inventory.get().pendingIntent) names.push("아이템");
  if (state.npc.ownPending) names.push("NPC");
  if (state.ability.ownPending) names.push("스킬·능력치");
  if (state.economy.get().pending) names.push("교환·상점");
  if (state.rooms.get().pending) names.push("미니게임");
  if (state.community.get().pending) names.push("메신저·명성");
  if (state.events.ownPending) names.push("이벤트");
  if (state.doors.ownPending) names.push("미스틱 도어");
  if (state.chairs.ownPending) names.push("의자");
  if (state.cashPet.ownPending) names.push("캐시·펫");
  return names;
}
