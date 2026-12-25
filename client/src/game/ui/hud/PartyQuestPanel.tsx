// 파티 퀘스트 패널(CL21 2번). 진행 중인 이벤트가 있으면 오른쪽 위에 이벤트 이름·현재 단계·파티원·통과 단계 수·이벤트 아이템 수를 보이고
// 나가기(EventUse Leave)를 제공한다. 남은 작업이 NotFound면 같은 요청 재전송·취소를 고른다. 판정·진행은 모두 EventFull이 정한다.
import type { App } from "../../app/App";
import { eventKindName, FieldEventAction } from "../../state/event/eventRules";
import { eventActive } from "../../state/stores/EventStore";
import { useUi } from "../core/GameRoot";
import { useStore } from "../useStore";

export function PartyQuestPanel({ app }: { app: App }) {
  const ui = useUi();
  const store = app.client.state.events;
  const events = useStore(store);
  useStore(app.client.state.inventory);
  const full = events.full;
  if (!full || !eventActive(full)) return null;
  const mapName = (id: number) => app.client.content.map(id)?.name ?? `맵 ${id}`;
  const cleanup = events.rules.definition(full.kind)?.cleanupItems ?? [];
  const leave = () => void ui.modals.confirm("이벤트 나가기", "이벤트에서 나갑니다. 진행 중인 단계와 이벤트 아이템은 정리됩니다.").then(ok => {
    if (ok && !store.submit(FieldEventAction.Leave)) ui.toasts.notice("busy");
  });
  return (
    <div class="hud-pq" data-testid="pq-panel">
      <div class="pq-title">{eventKindName(full.kind)}</div>
      <div class="pq-stage">{mapName(full.mapId)}{full.clearedMaps.includes(full.mapId) ? " · 통과" : ""}</div>
      <ul class="pq-members">
        {full.participants.map(member => (
          <li key={member.characterId} class={member.present ? "" : "away"}>
            {member.characterId === full.leaderCharacterId && <span class="pq-leader" title="파티장">★</span>}
            {member.name}{member.present && member.mapId !== full.mapId ? <span class="dim"> · {mapName(member.mapId)}</span> : null}
          </li>
        ))}
      </ul>
      <div class="pq-line">통과한 단계 {full.clearedMaps.length}</div>
      {cleanup.length > 0 && <div class="pq-line">{cleanup.map(id => `${app.client.content.itemName(id) ?? `아이템 ${id}`} ${store.count(id)}`).join(" · ")}</div>}
      {full.question && <div class="pq-question">{full.question}{full.questionCompleted ? " (완료)" : ""}</div>}
      <div class="pq-actions">
        {events.pendingState === "waiting" && <span class="dim">처리 중…</span>}
        {events.pendingState === "notFound" && <>
          <button type="button" class="button small" onClick={() => store.retry()}>다시 보내기</button>
          <button type="button" class="button small" onClick={() => store.cancel()}>취소</button>
        </>}
        <button type="button" class="button small" data-testid="pq-leave" disabled={events.pendingState !== "none"} onClick={leave}>나가기</button>
      </div>
    </div>
  );
}
