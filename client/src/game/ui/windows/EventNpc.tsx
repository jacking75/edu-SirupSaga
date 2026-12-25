// 이벤트 NPC 창(CL21). PQ 입장·단계 확인·개인 보상·외부 NPC 메뉴·배 승선권/승선을 고른다.
// NPC를 더블클릭하면 EventStore.openNpc가 포커스를 정하고 이 창이 열린다. 버튼은 서버 계약과 같은 조건일 때만 보이고,
// 처리 중이면 막는다. 결과 문구는 registerWindows의 이벤트 결과 안내가 띄운다.
import type { App } from "../../app/App";
import { eventKindName, FieldEventAction, LUDI_BOX, PartyEventKind, PersonalRewardKind, routeName, WorldNpcAction } from "../../state/event/eventRules";
import { eventActive, npcIdOf } from "../../state/stores/EventStore";
import { useUi } from "../core/GameRoot";
import { useStore, useTicker } from "../useStore";
import { formatNumber } from "./common";

const REWARD_LABELS: Record<PersonalRewardKind, string> = {
  [PersonalRewardKind.CouponPass]: "쿠폰을 통행증으로 교환", [PersonalRewardKind.AlleyPrize]: "최종 보상 받기",
  [PersonalRewardKind.MineKeys]: "폐광 열쇠 7개 교환", [PersonalRewardKind.MineDocuments]: "폐광 문서 32개 교환"
};
const WORLD_LABELS: Record<WorldNpcAction, string> = {
  [WorldNpcAction.JumpEnter]: "점프 퀘스트 입장", [WorldNpcAction.EyeExchange]: "재료를 불의 눈 5개로 교환", [WorldNpcAction.JumpReward]: "점프 퀘스트 보상 받고 나가기",
  [WorldNpcAction.PapRequest]: "준비 퀘스트 받기", [WorldNpcAction.LudiBonusExit]: "보너스 맵 나가기", [WorldNpcAction.LudiPrize]: "완료 보상 받고 나가기", [WorldNpcAction.NellaTown]: "마을로 돌아가기"
};
/** 루디 번호상자 단계의 공개 단서(원본 2040041.js, 서버 LudiBoxRules) */
const LUDI_CLUE = "1, 3, 3, 2, 가운데, 1, 3, 3, 3, 왼쪽, 2, 3, 1, 1, ?";

export function EventNpcWindow({ app }: { app: App }) {
  const ui = useUi();
  const store = app.client.state.events;
  const events = useStore(store);
  useStore(app.client.state.world);
  useStore(app.client.state.inventory);
  useTicker(1000);
  const actor = store.focusedNpc();
  if (!actor) return <div class="event-npc-window"><p class="dim">NPC가 보이지 않습니다. 가까이 가서 다시 말을 거세요.</p></div>;
  const full = events.full, rules = events.rules, npcId = npcIdOf(actor);
  const active = eventActive(full), blocked = store.blocked;
  const run = (ok: boolean) => { if (!ok) ui.toasts.notice("busy"); };
  const entryKind = rules.entryKind(npcId);
  const definition = entryKind !== undefined ? rules.definition(entryKind) : undefined;
  const stage = store.stageCheck();
  const rewards = store.personalRewards();
  const menus = store.worldNpcMenus();
  const boats = store.boatRoutesOfFocus();
  const box = active && full!.kind === PartyEventKind.ToyCastle && full!.mapId === LUDI_BOX.mapId && npcId === LUDI_BOX.clueNpcId;
  const sections = [];
  if (entryKind !== undefined && !active) sections.push(
    <section key="entry" class="event-section">
      <h4>{eventKindName(entryKind)}</h4>
      {definition && <p class="dim">파티 {definition.minimumMembers}명 이상 · 레벨 {definition.minimumLevel}~{definition.maximumLevel} · 제한 시간 {Math.round(definition.durationMilliseconds / 60000)}분</p>}
      <p class="dim">파티장이 파티원과 함께 이 맵에 모인 뒤 입장합니다.</p>
      <button type="button" class="button primary" data-testid="event-enter" disabled={blocked} onClick={() => run(store.submit(FieldEventAction.Enter))}>파티 입장</button>
    </section>
  );
  if (stage.visible) sections.push(
    <section key="stage" class="event-section">
      <p>{full!.clearedMaps.includes(full!.mapId) ? "이 단계를 통과했습니다. 다음 포탈로 이동하세요." : "조건을 채웠으면 파티장이 확인을 받습니다."}</p>
      <button type="button" class="button primary" data-testid="event-stage" disabled={blocked || !stage.enabled} onClick={() => run(store.submit(FieldEventAction.Stage))}>
        {stage.enabled ? "단계 조건 확인" : store.isLeader ? "단계 NPC에게 확인을 받으세요" : "파티장만 확인할 수 있습니다"}
      </button>
    </section>
  );
  if (full?.question && active) sections.push(<section key="question" class="event-section"><p class="event-question">{full.question}{full.questionCompleted ? " (완료)" : ""}</p></section>);
  if (box) sections.push(<section key="box" class="event-section"><p>{store.isLeader ? `공개 단서: ${LUDI_CLUE} — 번호상자 앞에서 ↑ 키로 이동하세요.` : "번호상자 앞에서 ↑ 키로 이동하세요. 단서는 파티장에게 보입니다."}</p></section>);
  if (rewards.length) sections.push(
    <section key="rewards" class="event-section">
      {rewards.map(reward => <button key={reward.kind} type="button" class="button" disabled={blocked || !reward.enabled} onClick={() => run(store.submit(FieldEventAction.PersonalReward, reward.kind))}>{REWARD_LABELS[reward.kind]}</button>)}
    </section>
  );
  if (menus.length) sections.push(
    <section key="menus" class="event-section">
      {menus.map(menu => <button key={menu} type="button" class="button" data-testid={`event-world-${menu}`} disabled={blocked} onClick={() => run(store.worldNpc(menu))}>{WORLD_LABELS[menu]}</button>)}
    </section>
  );
  for (const route of boats) {
    const tickets = store.count(route.ticketId);
    const seller = route.ticketNpcSlot === actor.slot && route.ticketNpcGeneration === actor.generation;
    const boarding = route.boardingNpcSlot === actor.slot && route.boardingNpcGeneration === actor.generation;
    sections.push(
      <section key={`boat-${route.routeId}`} class="event-section" data-testid="event-boat">
        <h4>{routeName(route.routeId)}</h4>
        <p class="dim">다음 출발 {new Date(Number(route.nextDeparture)).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} · 승선권 {tickets}장{route.boardingAllowed ? " · 지금 승선할 수 있습니다" : ""}</p>
        {seller && <button type="button" class="button" data-testid="boat-buy" disabled={blocked} onClick={() => run(store.boat(route.routeId, FieldEventAction.BuyBoatTicket))}>승선권 구매 ({formatNumber(route.ticketPrice)} 메소)</button>}
        {boarding && <button type="button" class="button primary" data-testid="boat-board" disabled={blocked || !route.boardingAllowed || tickets < 1} onClick={() => run(store.boat(route.routeId, FieldEventAction.BoardBoat))}>{route.boardingAllowed ? "승선" : "승선 시간이 아닙니다"}</button>}
      </section>
    );
  }
  if (active) sections.push(
    <section key="leave" class="event-section">
      <button type="button" class="button small" disabled={blocked} onClick={() => void ui.modals.confirm("이벤트 나가기", "이벤트에서 나갑니다.").then(ok => { if (ok) run(store.submit(FieldEventAction.Leave)); })}>이벤트 나가기</button>
    </section>
  );
  return (
    <div class="event-npc-window" data-testid="event-npc">
      <div class="event-npc-name">{actor.name}</div>
      {!full && <p class="dim">이벤트 정보를 받는 중입니다.</p>}
      {full && sections.length === 0 && <p class="dim">지금은 이용할 수 있는 메뉴가 없습니다.</p>}
      {sections}
      {events.pendingState === "waiting" && <div class="window-status">처리 중…</div>}
      {events.pendingState === "notFound" && (
        <div class="event-section">
          <p>처리 결과를 찾지 못했습니다.</p>
          <button type="button" class="button small" onClick={() => store.retry()}>같은 요청 다시 보내기</button>
          <button type="button" class="button small" onClick={() => store.cancel()}>취소</button>
        </div>
      )}
    </div>
  );
}
