// 필드 기능 창 등록(CL17~). HUD가 마운트될 때 창 사양(크기·기본 위치·키)과 공통 끌어 놓기 처리기·결과 안내를 한 번 등록한다.
// 창 본문은 각 파일의 컴포넌트이며 store를 직접 구독한다. 창 ID는 KeyBindings WindowId·메뉴 버튼과 같다.
import type { ComponentChildren } from "preact";
import type { App } from "../../app/App";
import type { InventoryItem } from "../../../features/inventory/projection";
import type { UiServices } from "../core/GameRoot";
import type { WindowSpec } from "../core/WindowManager";
import { CharacterInfoWindow } from "./CharacterInfo";
import { BuddyListWindow, sendSocial } from "./BuddyList";
import { GuildWindow, sendEconomy } from "./Guild";
import { PartyWindow } from "./Party";
import { activeTrade, TradeWindow } from "./Trade";
import { PersonalShopWindow, ShopBrowseWindow } from "./PersonalShop";
import { ReturnsWindow } from "./Returns";
import { lazyComponent } from "../core/lazyComponent";
import { sendRoom } from "./roomActions";

// 미니게임 창은 처음 열 때만 받는다(CL27 청크 분할)
const MiniGameWindow = lazyComponent<{ app: App }>(() => import("./MiniGame").then(module => module.MiniGameWindow), "미니게임을 불러오는 중입니다.");
import { MessengerWindow, sendCommunity } from "./Messenger";
import { RoomAction } from "../../state/stores/RoomStore";
import { CommunityAction } from "../../state/stores/CommunityStore";
import { EconomyAction } from "../../state/stores/EconomyStore";
import { EMPTY_GUID, SocialAction, type SocialState } from "../../state/stores/SocialStore";
import { EquipmentWindow } from "./Equipment";
import { applyScroll, dropItem, InventoryWindow } from "./Inventory";
import { KeyConfigWindow } from "./KeyConfig";
import { QuestLogWindow } from "./QuestLog";
import { SkillsWindow } from "./Skills";
import { StatsWindow } from "./Stats";
import { InventoryAction, itemDef, sendInventory, type ItemDrag } from "./common";
import { bindNpcWindows, NPC_WINDOWS } from "./npc/npcWindows";
import { EventNpcWindow } from "./EventNpc";
import { TeleportRockWindow } from "./TeleportRock";
import { PetStatusWindow } from "./PetStatus";
import { ChannelChangeWindow } from "./ChannelChange";
import { OptionsWindow } from "./Options";
import { SystemMenuWindow } from "./SystemMenu";
import { LazyGmPanel } from "./LazyGmPanel";
import { CashPetAction } from "../../state/stores/CashPetStore";
import { eventDoneText } from "../messages.ko";
import "./windows.css";

type Spec = Omit<WindowSpec, "render"> & { body(app: App): ComponentChildren };

/** CL17 캐릭터 창 */
const CHARACTER_WINDOWS: Spec[] = [
  { id: "inventory", title: "아이템", hotkey: "I", defaultPos: { x: 1040, y: 110 }, size: { width: 300, height: 400 }, body: app => <InventoryWindow app={app} /> },
  { id: "equipment", title: "장비", hotkey: "E", defaultPos: { x: 730, y: 110 }, size: { width: 296, height: 380 }, body: app => <EquipmentWindow app={app} /> },
  { id: "stats", title: "능력치", hotkey: "S", defaultPos: { x: 40, y: 150 }, size: { width: 270, height: 420 }, body: app => <StatsWindow app={app} /> },
  { id: "skills", title: "스킬", hotkey: "K", defaultPos: { x: 330, y: 110 }, size: { width: 320, height: 420 }, body: app => <SkillsWindow app={app} /> },
  { id: "quests", title: "퀘스트", hotkey: "Q", defaultPos: { x: 400, y: 150 }, size: { width: 320, height: 360 }, body: app => <QuestLogWindow app={app} /> },
  { id: "keyConfig", title: "키 설정", defaultPos: { x: 250, y: 160 }, size: { width: 860, height: 380 }, body: app => <KeyConfigWindow app={app} /> },
  { id: "characterInfo", title: "캐릭터 정보", defaultPos: { x: 520, y: 170 }, size: { width: 300, height: 260 }, body: app => <CharacterInfoWindow app={app} /> },
  // CL19 소셜
  { id: "buddy", title: "친구", hotkey: "B", defaultPos: { x: 1010, y: 130 }, size: { width: 330, height: 400 }, body: app => <BuddyListWindow app={app} /> },
  { id: "party", title: "파티", hotkey: "P", defaultPos: { x: 980, y: 150 }, size: { width: 330, height: 360 }, body: app => <PartyWindow app={app} /> },
  { id: "guild", title: "길드", hotkey: "G", defaultPos: { x: 400, y: 120 }, size: { width: 380, height: 450 }, body: app => <GuildWindow app={app} /> },
  // CL20 경제·방
  { id: "trade", title: "교환", defaultPos: { x: 433, y: 140 }, size: { width: 500, height: 380 }, body: app => <TradeWindow app={app} /> },
  { id: "personalShop", title: "내 개인상점", defaultPos: { x: 700, y: 130 }, size: { width: 340, height: 400 }, body: app => <PersonalShopWindow app={app} /> },
  { id: "shopBrowse", title: "개인상점", defaultPos: { x: 520, y: 130 }, size: { width: 340, height: 400 }, body: app => <ShopBrowseWindow app={app} /> },
  { id: "returns", title: "반환함", defaultPos: { x: 520, y: 160 }, size: { width: 320, height: 320 }, body: app => <ReturnsWindow app={app} /> },
  { id: "minigame", title: "미니게임", defaultPos: { x: 283, y: 90 }, size: { width: 800, height: 560 }, body: app => <MiniGameWindow app={app} /> },
  { id: "messenger", title: "메신저", defaultPos: { x: 860, y: 140 }, size: { width: 380, height: 450 }, body: app => <MessengerWindow app={app} /> },
  // CL21 이벤트·순간이동 돌
  { id: "eventNpc", title: "이벤트", defaultPos: { x: 520, y: 140 }, size: { width: 340, height: 400 }, body: app => <EventNpcWindow app={app} /> },
  { id: "teleportRock", title: "순간이동", defaultPos: { x: 500, y: 130 }, size: { width: 340, height: 420 }, body: app => <TeleportRockWindow app={app} /> },
  // CL22 펫
  { id: "petStatus", title: "펫", defaultPos: { x: 760, y: 150 }, size: { width: 340, height: 420 }, body: app => <PetStatusWindow app={app} /> },
  // CL23 채널 변경
  { id: "channelChange", title: "채널 변경", defaultPos: { x: 483, y: 160 }, size: { width: 400, height: 330 }, body: app => <ChannelChangeWindow app={app} /> },
  // CL24 옵션(사운드), CL25가 화면·표시 탭을 더한다
  { id: "options", title: "옵션", defaultPos: { x: 473, y: 60 }, size: { width: 420, height: 620 }, body: app => <OptionsWindow app={app} /> },
  // CL25 시스템 메뉴·GM 도구(GM 창 코드는 처음 열 때 지연 로딩)
  { id: "systemMenu", title: "메뉴", defaultPos: { x: 583, y: 200 }, size: { width: 200, height: 340 }, body: app => <SystemMenuWindow app={app} /> },
  { id: "gmPanel", title: "GM 도구", defaultPos: { x: 900, y: 110 }, size: { width: 420, height: 520 }, body: app => <LazyGmPanel app={app} /> }
];

export function registerFieldWindows(app: App, ui: UiServices, extra: Spec[] = []): () => void {
  const offs = [...CHARACTER_WINDOWS, ...NPC_WINDOWS, ...extra].map(spec => ui.windows.register({ ...spec, render: () => spec.body(app) }));
  offs.push(...bindItemDrops(app, ui), ...bindResultNotices(app, ui), ...bindNpcWindows(app, ui), ...bindRoomWindows(app, ui), ...bindEventNotices(app, ui));
  return () => offs.forEach(off => off());
}

/** 아이템 끌어 놓기: 가방 칸·장비 칸·필드 */
function bindItemDrops(app: App, ui: UiServices): (() => void)[] {
  const items = () => app.client.state.inventory.get().snapshot?.items ?? [];
  const rules = () => app.client.state.inventory.get().rules;
  const at = (category: number, slot: number): InventoryItem | undefined => items().find(item => item.category === category && item.slot === slot);
  return [
    ui.drag.onDrop("bag-slot", (payload, target) => {
      const data = payload.data as ItemDrag;
      const [category, slot] = target.id.split(":").map(Number);
      if (payload.kind === "item") {
        const occupant = at(category, slot);
        // 주문서를 가방의 장비 위에: 강화
        if (occupant && occupant.category === 1 && itemDef(rules(), data.itemId)?.scrollSuccess) { void applyScroll(app, data, occupant); return; }
        if (data.category !== category || data.slot === slot) return;
        sendInventory(app, { action: InventoryAction.Move, instanceId: data.instanceId, targetSlot: slot, quantity: data.quantity });
      } else if (payload.kind === "equipped" && category === 1) {
        sendInventory(app, { action: InventoryAction.Unequip, instanceId: data.instanceId, targetSlot: at(1, slot) ? 0 : slot });
      }
    }),
    ui.drag.onDrop("equip-slot", (payload, target) => {
      if (payload.kind !== "item") return;
      const data = payload.data as ItemDrag;
      const slot = Number(target.id);
      const def = itemDef(rules(), data.itemId);
      const worn = items().find(item => item.slot === slot);
      if (def?.scrollSuccess && worn) { void applyScroll(app, data, worn); return; }
      if (data.category !== 1) return;
      if (!def?.equipSlots.includes(slot)) { app.ui.toasts.notice("equipment_requirements"); return; }
      sendInventory(app, { action: InventoryAction.Equip, instanceId: data.instanceId, targetSlot: slot });
    }),
    ui.drag.onDrop("field", payload => {
      if (payload.kind !== "item") return;
      const data = payload.data as ItemDrag;
      const item = items().find(value => value.instanceId === data.instanceId);
      if (item) void dropItem(app, item);
    })
  ];
}

/** 인벤토리·능력 결과 안내(거절 문구·강화 결과·응답 지연) */
function bindResultNotices(app: App, ui: UiServices): (() => void)[] {
  const { inventory, ability } = app.client.state;
  return [
    inventory.notices(notice => {
      if (notice.key === "result" && notice.code) {
        if (!notice.accepted) ui.toasts.notice("rejected", notice.code);
        else if (notice.code.startsWith("scroll_")) ui.toasts.notice(notice.code);
      } else if (notice.key === "notFound" || notice.key === "stalled") ui.toasts.notice(notice.key);
    }),
    ability.notices(notice => {
      if (notice.key === "rejected" && notice.code) ui.toasts.notice("rejected", notice.code);
      else if (notice.key === "notFound" || notice.key === "stalled") ui.toasts.notice(notice.key);
    }),
    // 친구·파티 요청 거절 문구(채팅 거절은 채팅 줄로 보인다, CL15)
    app.client.state.social.subscribe(socialRejections(ui)),
    app.client.state.economy.notices(notice => { if (notice.key === "rejected" && notice.code && notice.code !== "Pending") ui.toasts.notice("rejected", notice.code); })
  ];
}

/** 교환·방 창 자동 열기와 방·커뮤니티 결과 안내(CL20) */
function bindRoomWindows(app: App, ui: UiServices): (() => void)[] {
  let trade: string | undefined;
  let room: string | undefined;
  return [
    // 나와 관련된 교환이 생기면(신청 받음·열림) 교환 창을 연다. 끝나면 닫는다.
    app.client.state.economy.subscribe(() => {
      const current = activeTrade(app);
      if (current && current.tradeId !== trade) { trade = current.tradeId; ui.windows.open("trade"); }
      else if (!current && trade) { trade = undefined; ui.windows.close("trade"); }
    }),
    // 방에 들어가면 미니게임 창을 연다
    app.client.state.rooms.subscribe(() => {
      const current = app.client.state.rooms.myRoom()?.roomId;
      if (current && current !== room) ui.windows.open("minigame");
      room = current;
    }),
    app.client.state.rooms.notices(notice => { if (notice.key === "rejected" && notice.code) ui.toasts.notice("rejected", notice.code); else if (notice.key === "notFound") ui.toasts.notice("notFound"); }),
    app.client.state.community.notices(notice => {
      if (notice.key === "rejected" && notice.code) ui.toasts.notice("rejected", notice.code);
      else if (notice.key === "notFound") ui.toasts.notice("notFound");
      else if (notice.key === "committed" && (notice.value === CommunityAction.FameUp || notice.value === CommunityAction.FameDown)) ui.toasts.notice(notice.value === CommunityAction.FameUp ? "fameUp" : "fameDown");
    })
  ];
}

/** 캐시·펫 작업 확정 안내 키(messages.ko NOTICES) */
const CASH_DONE: Partial<Record<CashPetAction, string>> = {
  [CashPetAction.Purchase]: "cashPurchased", [CashPetAction.Withdraw]: "cashWithdrawn", [CashPetAction.Deposit]: "cashDeposited", [CashPetAction.EquipPet]: "petEquipped",
  [CashPetAction.UnequipPet]: "petUnequipped", [CashPetAction.RenamePet]: "petRenamed", [CashPetAction.FeedPet]: "petFed", [CashPetAction.InteractPet]: "petInteracted",
  [CashPetAction.IncreaseSlots]: "slotsIncreased", [CashPetAction.UseCash]: "cashUsed"
};

/** 이벤트·문·의자·캐시(순간이동) 결과 안내(CL21). NotFound는 이벤트·캐시 창이 재전송 버튼을 보이고, 창이 없는 문·의자는 확인 창으로 묻는다. */
function bindEventNotices(app: App, ui: UiServices): (() => void)[] {
  const { events, doors, chairs } = app.client.state;
  const rejected = (code: string | undefined) => { if (code) ui.toasts.notice("rejected", code); };
  const confirmRetry = (store: { retry(): void; cancel(): void }) => void ui.modals.confirm("처리 결과 확인", "처리 결과를 찾지 못했습니다. 같은 요청을 다시 보낼까요?", { ok: "다시 보내기", cancel: "취소" })
    .then(ok => ok ? store.retry() : store.cancel());
  return [
    events.notices(notice => {
      if (notice.key === "committed" && notice.code) ui.toasts.show(eventDoneText(notice.code));
      else if (notice.key === "rejected") rejected(notice.code);
      else if (notice.key === "notFound") ui.toasts.notice("notFound");
    }),
    doors.notices(notice => { if (notice.key === "rejected") rejected(notice.code); else if (notice.key === "notFound") confirmRetry(doors); }),
    chairs.notices(notice => { if (notice.key === "rejected") rejected(notice.code); else if (notice.key === "notFound") confirmRetry(chairs); }),
    bindCashNotices(app, ui)
  ];
}

/** 캐시·펫·순간이동 결과 안내. HUD가 내려간 캐시샵 장면도 같은 안내를 붙인다. */
export function bindCashNotices(app: App, ui: UiServices): () => void {
  return app.client.state.cashPet.notices(notice => {
    if (notice.key === "rejected" && notice.code) ui.toasts.notice("rejected", notice.code);
    else if (notice.key === "notFound") ui.toasts.notice("notFound");
    else if (notice.key === "committed" && notice.value === CashPetAction.AddTeleportMap) ui.toasts.notice("teleportSaved");
    else if (notice.key === "committed" && notice.value === CashPetAction.DeleteTeleportMap) ui.toasts.notice("teleportDeleted");
    else if (notice.key === "committed" && notice.value !== undefined && CASH_DONE[notice.value as CashPetAction]) ui.toasts.notice(CASH_DONE[notice.value as CashPetAction]!);
  });
}

function socialRejections(ui: UiServices): (state: SocialState) => void {
  let last: string | undefined;
  return state => {
    const result = state.lastResult;
    if (!result || result.operationId === last) return;
    last = result.operationId;
    if (!result.accepted && result.action !== SocialAction.Chat && !["Pending", "social_unavailable", "social_io_busy"].includes(result.code)) ui.toasts.notice("rejected", result.code);
  };
}

/** 다른 플레이어 우클릭 메뉴(CL17 정보, CL19 파티·친구·귓속말·길드 초대). 교환·명성은 CL20이 more로 더한다. */
export function openPlayerMenu(app: App, target: { slot: number; generation: number }, x: number, y: number, more: (name: string) => { label: string; action(): void; disabled?: boolean }[] = () => []): void {
  const actor = app.client.state.world.get().actors.find(value => value.slot === target.slot && value.generation === target.generation && value.kind === 1);
  if (!actor) return;
  const social = app.client.state.social.get().full;
  const inParty = Boolean(social && social.partyId !== EMPTY_GUID);
  const leader = social?.leaderCharacterId === app.client.state.social.characterId;
  const guild = app.client.state.economy.get().full?.guild;
  app.ui.menu.show(x, y, [
    { label: "정보", action: () => {
      if (!app.client.state.characterInfo.query({ ...target, name: actor.name })) app.ui.toasts.notice("busy");
      app.ui.windows.open("characterInfo");
    } },
    { label: inParty ? "파티 초대" : "파티 초대(먼저 파티를 만드세요)", disabled: !inParty || !leader, action: () => { sendSocial(app, SocialAction.PartyInvite, { targetName: actor.name }); } },
    { label: "친구 추가", action: () => { sendSocial(app, SocialAction.BuddyInvite, { targetName: actor.name }); } },
    { label: "귓속말", action: () => app.chatUi?.whisper(actor.name) },
    ...(guild ? [{ label: "길드 초대", action: () => { sendEconomy(app, EconomyAction.GuildInvite, { groupId: guild.guildId, targetName: actor.name }); } }] : []),
    { label: "교환 신청", action: () => { sendEconomy(app, EconomyAction.TradeInvite, { targetName: actor.name }); } },
    ...(app.client.state.rooms.myRoom()?.players?.[0]?.characterId === app.client.state.rooms.characterId ? [{ label: "게임 초대", action: () => { sendRoom(app, RoomAction.Invite, { targetName: actor.name }); } }] : []),
    ...(app.client.state.community.myWindow() ? [{ label: "메신저 초대", action: () => { sendCommunity(app, CommunityAction.InviteWindow, { targetName: actor.name }); } }] : []),
    { label: "명성 올리기", action: () => { sendCommunity(app, CommunityAction.FameUp, { targetName: actor.name }); } },
    { label: "명성 내리기", action: () => { sendCommunity(app, CommunityAction.FameDown, { targetName: actor.name }); } },
    ...more(actor.name)
  ], actor.name);
}
