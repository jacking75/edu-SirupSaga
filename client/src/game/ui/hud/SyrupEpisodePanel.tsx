import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import { episodeRoute, EPISODE_ROUTES, EPISODE_TITLE, EPISODE_RESULT_TEXT, nearEpisodeFork } from "../../state/syrup/episode";
import { CART_CROSSING, SYRUP_MAP_ID } from "../../state/syrup/route";
import { playtestEnrolled, playtestFriendLink } from "../../playtest";
import { useStore } from "../useStore";

const routeIds = [1, 2] as const;

export function SyrupEpisodePanel({ app, x, y }: { app: App; x?: number; y?: number }) {
  const state = app.client.state;
  const view = useStore(state.syrup);
  const party = useStore(state.social).full;
  const [journal, setJournal] = useState(false);
  const [friendLink, setFriendLink] = useState<string>();
  if (!view) return null;
  const firstRoute = episodeRoute(view.firstRouteId);
  const nearFork = view.mapId === SYRUP_MAP_ID && x !== undefined && y !== undefined && nearEpisodeFork({ x, y });
  if (!nearFork && !firstRoute) return null;

  const selected = episodeRoute(view.selectedRouteId);
  const recorded = firstRoute && EPISODE_ROUTES[firstRoute];
  const locked = view.saving || view.cartPhase === CART_CROSSING || view.mode === "episode" && view.cartPhase === 2;
  const canHelp = Boolean(firstRoute && (party?.partyMembers?.length === 2 || view.memberCount > 1));
  const chooses = nearFork && (!firstRoute || canHelp || view.mode === "episode");
  const partyWaiting = view.memberCount > 1 && selected && view.readyCount < view.memberCount;
  const notice = view.resultCode && EPISODE_RESULT_TEXT[view.resultCode];
  const text = view.saving ? "기록을 남기고 있다."
    : notice ? notice
    : view.mode === "episode" && view.cartPhase === 2 ? "수레가 건넜다. 광장으로 돌아가자."
    : partyWaiting ? `${EPISODE_ROUTES[selected].destination} · 동의 ${view.readyCount}/${view.memberCount}`
    : view.mode === "episode" && selected ? `${EPISODE_ROUTES[selected].name}의 길을 잇는다.`
    : chooses && !view.tutorialCompleted ? "광장의 작은 시럽 다리를 먼저 건너자."
    : chooses && canHelp ? "함께 도울 주민을 고른다."
    : chooses ? "오늘 저녁까지 이을 길은 하나다."
    : nearFork ? "개인 연습 · 첫 기록은 일지에 남는다."
    : undefined;

  return <aside class="hud-syrup" aria-label={EPISODE_TITLE} data-testid="syrup-episode">
    <div class="hud-syrup-heading">
      <strong>{EPISODE_TITLE}</strong>
      {firstRoute && <button type="button" class="button small" aria-expanded={journal} onClick={() => setJournal(value => !value)}>일지</button>}
    </div>
    {text && <p aria-live="polite">{text}</p>}
    {view.mode === "episode" && view.memberNames && view.memberNames.length > 1 &&
      <p>함께 건너는 사람 · {view.memberNames.join(", ")}</p>}
    {chooses && <div class="hud-syrup-routes">
      {routeIds.map(route => <button type="button" class="button small" key={route}
        data-testid={`syrup-choose-${route}`} disabled={locked || !view.tutorialCompleted}
        aria-pressed={selected === route && view.selfReady}
        onClick={() => state.useSyrupEpisode("choose", route)}>
        {selected === route && view.memberCount > 1 ? (view.selfReady ? "동의함 · " : "동의 · ") : ""}
        {EPISODE_ROUTES[route].destination}
      </button>)}
    </div>}
    {nearFork && view.mode === "episode" && !locked &&
      <button type="button" class="button small" onClick={() => state.useSyrupEpisode("practice")} data-testid="syrup-practice">개인 연습으로 돌아가기</button>}
    {journal && recorded && view.visitStage > 0 && <img class="syrup-journal-scene" src="/playtest/last-bottle-scene.webp"
      alt="숲의 두 갈래 물길에서 출발을 기다리는 우편 수레와 등유 수레" />}
    {journal && recorded && <div class="hud-syrup-journal" data-testid="syrup-journal">
      <i class={`syrup-keepsake syrup-keepsake-${firstRoute}`} aria-hidden="true" />
      <div>
        <strong>{recorded.keepsake}</strong>
        <p>{view.visitStage === 0 ? "광장에서 배달 뒤의 모습을 볼 수 있다." : recorded.arrival}</p>
        {view.visitStage === 2 && <p>{recorded.errand}</p>}
        {view.visitStage === 3 && <p>{recorded.completed}</p>}
      </div>
    </div>}
    {journal && view.visitStage > 0 && playtestEnrolled() && <>
      <button type="button" class="button small" onClick={() => setFriendLink(playtestFriendLink())}>친구와 같이 해보기</button>
      {friendLink && <input class="syrup-friend-link" aria-label="친구 초대 링크" readOnly value={friendLink}
        onFocus={event => event.currentTarget.select()} />}
    </>}
  </aside>;
}
