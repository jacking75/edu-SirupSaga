// 이벤트 시계·단계 통과·배 상태(CL21 2·5번). 상단 가운데에 그린다.
// - PQ 시계: EventFull Deadline(서버 epoch ms) 기준 `분:초`. 1분 미만이면 붉게 깜박인다. 끝나면 "시간 종료"를 보이고 서버 퇴장을 기다린다.
// - 단계 통과: 현재 맵이 clearedMaps에 새로 들어오면 "CLEAR" 연출(2.5초)을 한 번 보인다. 포탈 활성 표시는 FieldScene이 한다.
// - 배: 대기 맵이면 노선·상태·출발까지 남은 시간, 항해 맵이면 "항해 중"과 발록 습격 경고를 보인다(습격은 처음 한 번 알림도 띄운다).
import { useEffect, useRef, useState } from "preact/hooks";
import type { App } from "../../app/App";
import { routeName } from "../../state/event/eventRules";
import { eventActive } from "../../state/stores/EventStore";
import { useUi } from "../core/GameRoot";
import { useStore, useTicker } from "../useStore";

const CLEAR_MS = 2500;
const BOAT_STATES: Record<string, string> = { Waiting: "승선 대기", Boarding: "승선 중", Boarded: "승선 완료", Flying: "항해 중", Arrived: "도착" };

export const formatClock = (ms: number): string => {
  const seconds = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

export function EventClock({ app }: { app: App }) {
  const ui = useUi();
  const events = useStore(app.client.state.events);
  const world = useStore(app.client.state.world);
  useTicker(250);
  const full = events.full, mapId = world.baseline?.mapId;
  // 단계 통과 연출: 같은 이벤트에서 현재 맵이 새로 통과 목록에 들어왔을 때만
  const [clearAt, setClearAt] = useState(0);
  const seen = useRef<{ key: string; cleared: boolean }>({ key: "", cleared: false });
  useEffect(() => {
    const key = `${full?.eventId}|${mapId}`;
    const cleared = Boolean(full && mapId !== undefined && full.clearedMaps.includes(mapId));
    if (seen.current.key === key && !seen.current.cleared && cleared && eventActive(full)) setClearAt(performance.now());
    seen.current = { key, cleared };
  }, [full, mapId]);
  // 발록 습격 경고(항해 맵 노선의 invasion이 켜지면 한 번)
  const sailing = mapId !== undefined ? events.rules.routeSailingAt(mapId) : undefined;
  const waiting = mapId !== undefined ? events.rules.routeWaitingAt(mapId) : undefined;
  const sailingBoat = sailing && full?.boats.find(boat => boat.routeId === sailing.id);
  const invasion = Boolean(sailingBoat?.invasion);
  const warned = useRef(false);
  useEffect(() => { if (invasion && !warned.current) ui.toasts.notice("boatInvasion"); warned.current = invasion; }, [invasion]);

  const active = eventActive(full);
  const remaining = active ? Number(full!.deadline) - Date.now() : 0;
  const waitingBoat = waiting && full?.boats.find(boat => boat.routeId === waiting.id);
  const showClear = clearAt > 0 && performance.now() - clearAt < CLEAR_MS;
  return (
    <div class="hud-event-top" data-testid="event-clock">
      {active && (
        <div class={`event-clock${remaining < 60_000 ? " urgent" : ""}`} role="timer" data-testid="event-timer">
          {remaining > 0 ? formatClock(remaining) : "시간 종료"}
        </div>
      )}
      {waitingBoat && (
        <div class="event-boat" data-testid="boat-status">
          <span class="boat-route">{routeName(waitingBoat.routeId)}</span>
          <span class="boat-state">{BOAT_STATES[waitingBoat.state] ?? waitingBoat.state}</span>
          <span class="boat-time">출발까지 {formatClock(Number(waitingBoat.nextDeparture) - Date.now())}</span>
        </div>
      )}
      {sailing && !waitingBoat && (
        <div class={`event-boat${invasion ? " invasion" : ""}`} data-testid="boat-sailing">
          <span class="boat-route">{routeName(sailing.id)}</span>
          <span class="boat-state">{invasion ? "그림자 마왕 습격!" : "항해 중"}</span>
        </div>
      )}
      {showClear && <div class="event-clear" key={clearAt} data-testid="event-clear">CLEAR</div>}
    </div>
  );
}
