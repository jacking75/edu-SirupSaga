// 필드 HUD 뿌리(CL15, 4.1절 배치). 각 영역은 store를 직접 구독한다(채팅 로그는 따로 memo).
// - ControlSystem의 화면 훅(App.hudUi)을 여기서 채운다: 창 키(M은 미니맵 접기), Enter(채팅 입력 열기), Esc(채팅 입력 닫기).
// - 접기 상태(퀵슬롯·미니맵·퀘스트 도우미)는 캐릭터별로 브라우저에 저장한다(sirupsaga.hud.{characterId}).
import "./hud.css";
import type { ComponentChildren } from "preact";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";
import type { App } from "../../app/App";
import type { AbilityBuff, AbilityRulePack } from "../../../features/ability/types";
import { AbilityAction } from "../../../features/ability/types";
import type { KeyBindingMap, WindowId } from "../../sim/KeyBindings";
import { SocialAction } from "../../state/stores/SocialStore";
import { useUi } from "../core/GameRoot";
import { useStore, useTicker } from "../useStore";
import { BuffBar } from "./BuffBar";
import { ChatPanel } from "./ChatLog";
import type { ChatFocus } from "./ChatInput";
import { ExpBar } from "./ExpBar";
import { MenuButtons, type MenuActions } from "./MenuButtons";
import { MinimapPanel } from "./MinimapPanel";
import { NoticeTicker } from "./NoticeTicker";
import { invitationNotifications, NotifierColumn, type Notification } from "./NotifierColumn";
import { QuestHelper, questLines, availableQuests, type QuestRule } from "./QuestHelper";
import { QuickSlots } from "./QuickSlots";
import { StatusPanel } from "./StatusPanel";
import { ChatBalloons, InvitePopup, PartyHpBars } from "./SocialHud";
import { ShopSigns } from "./ShopSigns";
import { EventClock } from "./EventClock";
import { BossHpBar } from "./BossHpBar";
import { PartyQuestPanel } from "./PartyQuestPanel";
import { SyrupEpisodePanel } from "./SyrupEpisodePanel";
import { returnCount } from "../windows/Returns";
import { pendingAssets } from "../../app/Recovery";
import { openPlayerMenu, registerFieldWindows } from "../windows/registerWindows";

interface Folds { quickslots: boolean; minimap: boolean; quests: boolean }
const foldKey = (characterId: string) => `sirupsaga.hud.${characterId}`;
function readFolds(characterId: string): Folds {
  try { return { quickslots: false, minimap: false, quests: false, ...JSON.parse(localStorage.getItem(foldKey(characterId)) ?? "{}") as Partial<Folds> }; } catch { return { quickslots: false, minimap: false, quests: false }; }
}

/** AbilityFull serverNow와 받은 때의 로컬 시각 차이로 서버 시각을 추정한다(쿨타임·버프 남은 시간). */
export function useServerClock(serverNow: bigint | undefined): () => number {
  const offset = useMemo(() => serverNow === undefined ? 0 : Number(serverNow) - Date.now(), [serverNow]);
  return () => Date.now() + offset;
}

export function Hud({ app }: { app: App }) {
  const ui = useUi();
  const client = app.client, state = client.state;
  const characterId = state.identity?.characterId ?? "";
  const combat = useStore(state.combat);
  const ability = useStore(state.ability);
  const inventory = useStore(state.inventory);
  const npc = useStore(state.npc);
  const world = useStore(state.world);
  const social = useStore(state.social);
  const notices = useStore(state.worldNotices);
  const [folds, setFolds] = useState<Folds>(() => readFolds(characterId));
  const bindings = useStore(app.keys);
  const chatFocus = useRef<ChatFocus>({ current: null, blur: null }).current;
  const fold = (key: keyof Folds) => setFolds(current => {
    const next = { ...current, [key]: !current[key] };
    try { localStorage.setItem(foldKey(characterId), JSON.stringify(next)); } catch { /* 저장소 없음 */ }
    return next;
  });
  const openWindow = (id: WindowId | "cashShop" | "events" | "settings" | "messenger" | "minigame" | "personalShop" | "returns" | "trade" | "petStatus") => {
    if (id === "minimap") { fold("minimap"); return; }
    if (id === "cashShop") { app.openCashShop(); return; }
    if (id === "settings") { ui.windows.toggle("options"); return; }
    if (ui.windows.spec(id)) ui.windows.toggle(id);
    else ui.toasts.notice("windowUnavailable");
  };
  // 기능 창(CL17~) 등록: 창 사양·아이템 끌어 놓기·결과 안내
  useEffect(() => registerFieldWindows(app, ui), []);
  // ControlSystem 화면 훅
  useEffect(() => {
    // Esc: 채팅 입력 닫기 → 맨 앞 창 닫기 → 시스템 메뉴(CL25)
    const escape = () => {
      if (chatFocus.blur?.()) return true;
      const front = ui.windows.frontId;
      if (front) ui.windows.close(front); else ui.windows.open("systemMenu");
      return true;
    };
    app.hudUi = { toggleWindow: openWindow, openChat: () => chatFocus.current?.() ?? false, escape,
      playerMenu: (target, x, y) => openPlayerMenu(app, target, x, y), openEventNpc: () => ui.windows.open("eventNpc") };
    app.chatUi = { whisper: name => chatFocus.whisper?.(name) };
    return () => { app.hudUi = {}; app.chatUi = undefined; };
  }, [characterId]);
  const changeBindings = (next: KeyBindingMap) => app.keys.set(next);
  const menu: MenuActions = {
    openWindow,
    systemMenu: () => ui.windows.toggle("systemMenu")
  };
  const stats = combat.stats;
  const self = state.self();
  const name = self?.name ?? client.session.character?.name ?? "";
  const abilityRules = client.content.loadedRules<AbilityRulePack>("abilities");
  const skills = abilityRules?.skills ?? [];
  const displayedAbility = ability.displayed ?? ability.snapshot;
  const mapId = world.baseline?.mapId;
  const mapName = (mapId !== undefined ? client.preview?.maps.find(map => map.mapId === mapId)?.name : undefined) ?? "";
  // 알림: 초대 + 받을 수 있는 퀘스트
  const questRules = client.content.loadedRules<{ quests?: QuestRule[] }>("npcs")?.quests ?? [];
  const quests = (npc.displayed?.quests ?? npc.quests)?.quests ?? [];
  const respond = (action: SocialAction, invitationId: string) => { if (!state.social.submit(action, { invitationId })) ui.toasts.notice("busy"); };
  const notifications: Notification[] = invitationNotifications(social.full, characterId, respond, (x, y, title, accept, decline) =>
    ui.menu.show(x, y, [{ label: "수락", action: accept }, { label: "거절", action: decline }], title));
  const available = stats ? availableQuests(quests, questRules, stats.level).length : 0;
  if (available > 0) notifications.push({ id: "quest-available", kind: "quest", label: `받을 수 있는 퀘스트 ${available}개`, activate: () => openWindow("quests") });
  // 반환함(CL20): 받을 아이템·메소가 있으면 알린다
  useStore(state.economy);
  const returns = returnCount(app);
  if (returns > 0) notifications.push({ id: "returns", kind: "returns", label: `반환함에 받을 물건 ${returns}개`, activate: () => openWindow("returns") });
  // 재접속 뒤 결과가 확정되지 않은 자산 작업(CL23 6번): 각 store가 결과를 다시 묻는 동안 알린다. 처음 비면 이 화면에서는 끝낸다.
  const [recovering, setRecovering] = useState(true);
  const unresolved = recovering ? pendingAssets(state) : [];
  useEffect(() => { if (recovering && unresolved.length === 0 && inventory.displayed) setRecovering(false); });
  if (unresolved.length > 0) notifications.unshift({ id: "pending", kind: "pending", label: `처리 결과 확인 중: ${unresolved.join(", ")}`, activate: () => ui.toasts.show(`이전 작업(${unresolved.join(", ")})의 처리 결과를 서버에 확인하고 있습니다.`) });
  const lines = questLines(quests, questRules, id => client.content.mob(id)?.name as string | undefined, inventory.displayed, id => client.content.itemName(id));
  const cancelBuff = (buff: AbilityBuff) => {
    if (!state.ability.submit(AbilityAction.CancelBuff, 0, buff.skillId, 0, 0, [], buff.instanceId)) ui.toasts.notice("busy");
  };
  return (
    <div class={`hud${folds.quickslots ? " quickslots-collapsed" : ""}`} data-testid="hud">
      <ChatBalloons app={app} />
      <ShopSigns app={app} />
      <NoticeTicker message={notices.message} notices={notices.notices} />
      <BossHpBar app={app} />
      <EventClock app={app} />
      <PartyQuestPanel app={app} />
      <SyrupEpisodePanel app={app} x={self?.x} y={self?.y} />
      <PartyHpBars app={app} />
      <InvitePopup app={app} />
      <div class="hud-left">
        {app.minimapHost && <MinimapPanel host={app.minimapHost} collapsed={folds.minimap} mapName={mapName} onToggle={() => fold("minimap")} />}
        <NotifierColumn items={notifications} />
      </div>
      <Timed serverNow={displayedAbility?.serverNow}>{serverNow => (
        <BuffBar buffs={displayedAbility?.buffs ?? []} ailments={displayedAbility?.ailments ?? []} skills={skills} serverNow={serverNow} cancel={cancelBuff} />
      )}</Timed>
      <QuestHelper lines={lines} collapsed={folds.quests} onToggle={() => fold("quests")} />
      <ChatPanel social={state.social} focusRef={chatFocus} />
      <StatusPanel stats={stats} name={name} />
      <MenuButtons actions={menu} />
      <Timed serverNow={displayedAbility?.serverNow}>{serverNow => (
        <QuickSlots collapsed={folds.quickslots} onToggle={() => fold("quickslots")} onChange={changeBindings}
          data={{ bindings, ability: displayedAbility, inventory: inventory.displayed, skills, itemName: id => client.content.itemName(id), serverNow }} />
      )}</Timed>
      <ExpBar stats={stats} />
    </div>
  );
}

/** 250ms마다 다시 그리며 서버 시각을 넘긴다(쿨타임·버프 남은 시간). Hud 밖에 두어 Hud가 다시 그려져도 다시 붙지 않는다. */
function Timed({ serverNow, children }: { serverNow: bigint | undefined; children: (now: number) => ComponentChildren }) {
  useTicker(250);
  const clock = useServerClock(serverNow);
  return <>{children(clock())}</>;
}
