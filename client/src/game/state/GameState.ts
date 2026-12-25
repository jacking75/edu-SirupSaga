// 정식 클라이언트의 필드 상태 조립이다(CL11). 기존 개발 도구 `features/auth/entry.ts`가 controller 사이에 이어 둔
// 상태 연결(표시 보류·자산 잠금·포탈 대기·세션 수명 순서)을 DOM 없이 같은 규칙으로 옮겼다. 판정 규칙은 각 store에 있다.
//
// - 네트워크를 모른다. 명령은 GameSenders(정식: GameCommands, 개발 장면: 가짜 서버)로 내보내고,
//   수신 packet은 GameClient의 route가 receive* 메서드로 넣는다.
// - 세션 수명(session·clear·pause·resume)은 listeners()를 SessionMachine에 기존 entry.ts와 같은 순서로 등록한다.
// - 일회성 연출은 bus(GameEventBus)로 내보낸다(CL12가 packet → 연출 이벤트 변환을 더한다).
import type { SyrupView } from "../../generated/protocol/SyrupView";
import { villageTask, type EpisodeAction } from "./syrup/episode";
import { SyrupStore } from "./stores/SyrupStore";
import { CART_CROSSING, nearbySyrupSlot, SYRUP_TOWN_ID, SYRUP_MAP_ID } from "./syrup/route";
import type { ContentPreview } from "../../content";
import type { CombatPart } from "../../features/world/combatProjection";
import type { MovementAck } from "../../features/world/prediction";
import type { ActorChange, ActorProjection, MapBaseline, MapKey, SnapshotPart } from "../../features/world/projection";
import type { InventoryDeltaPart, InventoryFullPart } from "../../features/inventory/projection";
import type { NpcFullPart, QuestFullPart, StorageFullPart } from "../../features/npc/projection";
import type { AbilityEventPart, AbilityFullPart, AbilityReply } from "../../features/ability/types";
import type { PauseReason, SessionIdentity, SessionListener } from "../net/SessionMachine";
import type { ContentStore } from "./ContentStore";
import type { GameEventBus } from "./GameEventBus";
import { StoreBase } from "./Store";
import { PresentationEvents, type DropBatchPart, type EffectBatchPart } from "./eventsFromPackets";
import { blocked, conflicted, portalBlocked, type AssetLock } from "./conflicts";
import { AbilityStore, type AbilitySender } from "./stores/AbilityStore";
import { CombatStore, type AttackReply, type CombatSender, type PickupReply, type ReviveReply } from "./stores/CombatStore";
import { InventoryStore, type InventoryReply, type InventorySender } from "./stores/InventoryStore";
import { MovementStore, type BoundInput, type InputSource, type MovementDebug } from "./stores/MovementStore";
import { NpcStore, type NpcReply, type NpcSender } from "./stores/NpcStore";
import { WorldStore } from "./stores/WorldStore";
import { SocialStore, type SocialSender } from "./stores/SocialStore";
import { WorldNoticeStore, type WorldAdminSender } from "./stores/WorldNoticeStore";
import type { SocialFull } from "../../generated/protocol/SocialFull";
import type { SocialResult } from "../../generated/protocol/SocialResult";
import type { SocialChat } from "../../generated/protocol/SocialChat";
import type { WorldAdminFull } from "../../generated/protocol/WorldAdminFull";
import type { CharacterInfoView } from "../../generated/protocol/CharacterInfoView";
import { CharacterInfoStore, type CharacterInfoSender } from "./stores/CharacterInfoStore";
import { EconomyStore, type EconomySender } from "./stores/EconomyStore";
import { RoomStore } from "./stores/RoomStore";
import { CommunityStore } from "./stores/CommunityStore";
import type { P14Sender } from "./stores/P14Store";
import type { RoomIntent } from "../../generated/protocol/RoomIntent";
import type { RoomFull } from "../../generated/protocol/RoomFull";
import type { RoomResult } from "../../generated/protocol/RoomResult";
import type { CommunityIntent } from "../../generated/protocol/CommunityIntent";
import type { CommunityFull } from "../../generated/protocol/CommunityFull";
import type { CommunityResult } from "../../generated/protocol/CommunityResult";
import type { EconomyFull } from "../../generated/protocol/EconomyFull";
import type { EconomyResult } from "../../generated/protocol/EconomyResult";
import type { EventFull } from "../../generated/protocol/EventFull";
import type { EventResult } from "../../generated/protocol/EventResult";
import type { DoorFull } from "../../generated/protocol/DoorFull";
import type { DoorResult } from "../../generated/protocol/DoorResult";
import type { DoorUse } from "../../generated/protocol/DoorUse";
import type { ChairFull } from "../../generated/protocol/ChairFull";
import type { ChairResult } from "../../generated/protocol/ChairResult";
import type { ChairUse } from "../../generated/protocol/ChairUse";
import type { CashPetFull } from "../../generated/protocol/CashPetFull";
import type { CashPetResult } from "../../generated/protocol/CashPetResult";
import { EventStore, type EventSender } from "./stores/EventStore";
import { DoorStore } from "./stores/DoorStore";
import { ChairStore } from "./stores/ChairStore";
import { CashPetStore, type CashPetInput } from "./stores/CashPetStore";
import { AdminStore } from "./stores/AdminStore";
import type { WorldAdminResult } from "../../generated/protocol/WorldAdminResult";

type Plain<T> = { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] };

/** 맵·세션 바인딩. 서버는 이 값으로 과거 맵·세션·owner의 명령을 거절한다. */
export interface CommandBinding { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }

export interface GameSenders {
  moveInput(input: BoundInput): void;
  baselineRequest(baselineId: bigint): void;
  portalUse(value: CommandBinding & { intentId: string; portalId: string }): void;
  syrupEpisodeUse?(value: CommandBinding & { action: EpisodeAction; routeId: number }): void;
  syrupUse?(value: CommandBinding & { slotId: number; expectedActiveSlotId: number }): void;
  emotionUse(value: CommandBinding & { emotion: number }): void;
  combat: CombatSender;
  inventory: InventorySender;
  npc: NpcSender;
  ability: AbilitySender;
  /** 채팅·친구·파티(CL15). 없으면 보내지 않는다(개발 장면) */
  social?: SocialSender;
  /** 교환·개인상점·반환함·길드(CL19·CL20) */
  economy?: EconomySender;
  /** 미니게임 방(CL20) */
  rooms?: P14Sender<RoomIntent>;
  /** 메신저·명성(CL20) */
  community?: P14Sender<CommunityIntent>;
  /** 월드 공지 읽기(CL15) */
  worldAdmin?: WorldAdminSender;
  /** 다른 캐릭터 정보 조회(S9, CL17) */
  characterInfo?: CharacterInfoSender;
  /** 이벤트·PQ·리액터·배(CL21) */
  event?: EventSender;
  /** 미스틱 도어(CL21) */
  door?(value: Plain<DoorUse>): void;
  /** 의자(CL21) */
  chair?(value: Plain<ChairUse>): void;
  /** 캐시·펫·순간이동 돌(CL21·CL22) */
  cashPet?(value: CashPetInput): void;
}

/** SessionMachine 쪽 제어. 개발 장면은 항상 보낼 수 있는 가짜를 준다. */
export interface SessionControl {
  /** 입장 후·퇴장 요청 전이고 소켓이 열려 있다(baseline 재요청은 인계 중에도 보낸다) */
  connected(): boolean;
  /** connected이고 채널 인계 중이 아니다(게임 명령) */
  canSend(): boolean;
  leaving(): boolean;
  pause(reason: PauseReason): void;
  /** revive 재개는 인계 중이면 하지 않는다(entry.ts 규칙). 구현이 판단한다. */
  resume(reason: PauseReason): void;
  /** 완전한 snapshot을 설치했다(Entering → Active) */
  activate(): void;
}

export interface PortalResultPart extends MapKey { intentId: string; accepted: boolean; code: string | null }
export type PortalPhase = "idle" | "waiting" | "recovering";
export interface FieldStatus {
  portal: PortalPhase;
  /** 분산 실행(AuthResult code active_distributed)이면 포탈이 채널 인계 경로(CL23)를 쓴다. */
  distributed: boolean;
}

export interface GameStateOptions {
  content: ContentStore;
  preview: () => ContentPreview | undefined;
  bus: GameEventBus;
  senders: GameSenders;
  session: SessionControl;
  /** 이동 입력 원천(정식: InputMapper) */
  input: InputSource;
  movementDebug?(value: MovementDebug | undefined): void;
  /** 분산 실행의 포탈(채널 인계 경로, CL23). 보냈으면 true. 없으면 포탈을 쓰지 않고 안내한다. */
  transferPortal?(targetMapId: number, portalId: string): boolean;
  /** 세션 수명에 묶인 주기 작업(정식: SessionScheduler). 없으면 setInterval */
  every?(ms: number, fn: () => void): () => void;
}

export class GameState extends StoreBase<FieldStatus> {
  readonly world: WorldStore;
  readonly movement: MovementStore;
  readonly combat: CombatStore;
  readonly inventory: InventoryStore;
  readonly npc: NpcStore;
  readonly ability: AbilityStore;
  readonly social: SocialStore;
  readonly worldNotices: WorldNoticeStore;
  /** 다른 캐릭터 정보(S9, CL17) */
  readonly characterInfo: CharacterInfoStore;
  /** 교환·개인상점·반환함·길드(CL19·CL20) */
  readonly economy: EconomyStore;
  /** 미니게임 방(CL20) */
  readonly rooms: RoomStore;
  /** 메신저·명성(CL20) */
  readonly community: CommunityStore;
  /** 이벤트·PQ·리액터·배(CL21) */
  readonly events: EventStore;
  /** 미스틱 도어(CL21) */
  readonly doors: DoorStore;
  /** 의자(CL21) */
  readonly chairs: ChairStore;
  /** 캐시·펫·순간이동 돌(CL21·CL22) */
  readonly cashPet: CashPetStore;
  /** 운영(GM) 명령(CL25) */
  readonly admin: AdminStore;
  readonly content: ContentStore;
  readonly bus: GameEventBus;
  /** packet → 일회성 연출 이벤트(CL12) */
  readonly presentation: PresentationEvents;
  private readonly senders: GameSenders;
  private readonly control: SessionControl;
  private readonly options: GameStateOptions;
  private pickupBusy = false;
  private npcPresentationId: string | undefined;
  private abilityPresentationId: string | undefined;
  private portalIntent: string | undefined;
  private portalTimer: ReturnType<typeof setTimeout> | undefined;
  private portalRecovery: { baselineId: bigint; acknowledged: boolean } | undefined;
  private identityValue: SessionIdentity | undefined;
  readonly syrup = new SyrupStore();
  private infoBaseline: bigint | undefined;

  constructor(options: GameStateOptions) {
    super({ portal: "idle", distributed: false });
    this.options = options;
    this.content = options.content;
    this.bus = options.bus;
    this.senders = options.senders;
    this.control = options.session;
    const { senders, content, bus } = options;
    this.presentation = new PresentationEvents(bus, () => this.world.get().baseline);
    this.world = new WorldStore(baselineId => { if (this.control.connected()) senders.baselineRequest(baselineId); });
    this.movement = new MovementStore(options.preview, options.input, {
      send: input => { if (this.control.canSend()) senders.moveInput(input); },
      recover: () => this.world.sequenceGap(),
      cleared: () => {},
      debug: value => options.movementDebug?.(value)
    });
    this.combat = new CombatStore(content, {
      attack: value => { if (this.control.canSend()) senders.combat.attack(value); },
      pickup: value => { if (this.control.canSend()) senders.combat.pickup(value); },
      revive: value => { if (this.control.canSend()) senders.combat.revive(value); },
      pickupQuery: value => { if (this.control.canSend()) senders.combat.pickupQuery(value); }
    }, {
      recover: () => this.world.sequenceGap(),
      alive: alive => this.movement.setAlive(alive),
      pauseMovement: () => this.control.pause("revive"),
      recoverInventory: () => this.inventory.requestFull(),
      committed: value => { this.inventory.combatStats(value, value.stats); this.finishPortalRecovery(); },
      settleRevive: () => this.control.resume("revive"),
      recoverAbility: () => { const key = this.binding(); if (key && this.control.canSend()) senders.ability.full(key); }
    });
    this.inventory = new InventoryStore(content, {
      use: value => { if (this.control.canSend()) senders.inventory.use(value); },
      query: value => { if (this.control.canSend()) senders.inventory.query(value); },
      full: value => { if (this.control.canSend()) senders.inventory.full(value); }
    });
    this.npc = new NpcStore({
      open: value => { if (this.control.canSend()) senders.npc.open(value); },
      use: value => { if (this.control.canSend()) senders.npc.use(value); },
      query: value => { if (this.control.canSend()) senders.npc.query(value); },
      request: value => { if (this.control.canSend()) senders.npc.request(value); }
    });
    this.ability = new AbilityStore(content, {
      use: value => { if (this.control.canSend()) senders.ability.use(value); },
      query: value => { if (this.control.canSend()) senders.ability.query(value); },
      full: value => { if (this.control.canSend()) senders.ability.full(value); }
    }, value => this.abilityEffect(value));
    const every = options.every ?? ((ms: number, fn: () => void) => { const handle = setInterval(fn, ms); return () => clearInterval(handle); });
    this.social = new SocialStore({
      use: (binding, intent) => { if (this.control.canSend()) senders.social?.use(binding, intent); },
      request: binding => { if (this.control.canSend()) senders.social?.request(binding); },
      ack: (binding, eventId) => { if (this.control.canSend()) senders.social?.ack(binding, eventId); }
    }, every);
    this.worldNotices = new WorldNoticeStore((binding, intent, readOnly, requestFull) => { if (this.control.canSend()) senders.worldAdmin?.(binding, intent, readOnly, requestFull); }, every);
    this.economy = new EconomyStore({
      use: (binding, intent) => { if (this.control.canSend()) senders.economy?.use(binding, intent); },
      request: binding => { if (this.control.canSend()) senders.economy?.request(binding); }
    }, every);
    this.rooms = new RoomStore((binding, intent, readOnly, requestFull) => { if (this.control.canSend()) senders.rooms?.(binding, intent, readOnly, requestFull); }, every);
    this.community = new CommunityStore((binding, intent, readOnly, requestFull) => { if (this.control.canSend()) senders.community?.(binding, intent, readOnly, requestFull); }, every);
    this.characterInfo = new CharacterInfoStore(value => { if (this.control.canSend()) senders.characterInfo?.(value); }, () => this.binding());
    const assetsReady = () => this.inventory.ready && this.ability.ready;
    const available = (kind: "door" | "cashPet" | "chair") => () => this.control.canSend() && assetsReady() && !blocked(kind, this.locks());
    this.events = new EventStore({
      use: (binding, intent) => { if (this.control.canSend()) senders.event?.use(binding, intent); },
      request: (binding, pendingOperationId) => { if (this.control.canSend()) senders.event?.request(binding, pendingOperationId); }
    }, {
      actors: () => this.world.get().actors,
      inventory: () => this.inventory.get().snapshot,
      drops: () => this.combat.get().drops,
      assetsReady,
      boxPortal: (mapId, portalId) => Boolean(content.map(mapId)?.portals.some(portal => portal.id === portalId && portal.kind === "event-box"))
    }, every);
    this.doors = new DoorStore(value => { if (this.control.canSend()) senders.door?.(value); }, available("door"));
    this.chairs = new ChairStore(value => { if (this.control.canSend()) senders.chair?.(value); }, available("chair"), () => this.inventory.get().snapshot, every);
    this.cashPet = new CashPetStore(value => { if (this.control.canSend()) senders.cashPet?.(value); }, available("cashPet"), () => this.inventory.get().snapshot);
    this.admin = new AdminStore((binding, intent, readOnly, requestFull) => { if (this.control.canSend()) senders.worldAdmin?.(binding, intent, readOnly, requestFull); }, {
      inventoryOperation: () => this.inventory.get().snapshot?.operationId,
      abilityOperation: () => this.ability.get().snapshot?.operationId,
      selfName: () => this.self()?.name ?? ""
    });

    // ---- store 사이 연결(entry.ts와 같은 규칙) ----
    this.combat.subscribe(state => {
      if (state.pickupPending !== this.pickupBusy) { this.pickupBusy = state.pickupPending; this.updateConflicts(); }
      // 확정 성장 상태의 차이로 경험치 획득·자기 레벨업 연출을 낸다(같은 revision 재설치는 무시).
      if (!state.loading) this.presentation.growth(state.snapshot?.stats);
    });
    this.inventory.subscribe(state => {
      this.combat.inventory(state.displayed, state.busy);
      if (state.displayed) this.movement.setAlive(state.displayed.stats.hp > 0);
      this.npc.assets(state.snapshot, state.rules, this.inventory.ready, this.inventory.ownBusy);
      this.ability.assets(state.snapshot, state.displayed, this.inventory.ready);
      this.events.assetsChanged(); this.cashPet.inventoryChanged(); this.admin?.assetsChanged();
      this.updateConflicts(); this.finishPortalRecovery();
    });
    this.npc.subscribe(state => {
      const presentationId = state.presentationId;
      if (presentationId && presentationId !== this.npcPresentationId) {
        this.npcPresentationId = presentationId; this.combat.npcPresentation(true); this.inventory.beginNpcPresentation(presentationId);
      } else if (!presentationId && this.npcPresentationId) {
        const completed = this.npcPresentationId; this.npcPresentationId = undefined;
        this.inventory.endNpcPresentation(completed); this.combat.npcPresentation(false);
      }
      this.updateConflicts(); this.finishPortalRecovery();
    });
    this.ability.subscribe(state => {
      const presentationId = state.presentationId;
      if (presentationId && presentationId !== this.abilityPresentationId) {
        this.abilityPresentationId = presentationId; this.combat.npcPresentation(true); this.inventory.beginNpcPresentation(presentationId);
      } else if (!presentationId && this.abilityPresentationId) {
        const completed = this.abilityPresentationId; this.abilityPresentationId = undefined;
        this.inventory.endNpcPresentation(completed); this.combat.npcPresentation(Boolean(this.npcPresentationId));
      }
      if (state.snapshot) this.inventory.abilities(state.snapshot.skillRevision, state.snapshot.effectRevision);
      // 자산 설치 콜백이 동기 재진입한 경우 가장 최근 확정 표시를 사용한다.
      const display = this.ability.displayedSnapshot ?? state.displayed;
      if (display) this.movement.abilities(display.skillRevision, display.effectRevision);
      this.events.assetsChanged(); this.admin?.assetsChanged();
      this.updateConflicts(); this.finishPortalRecovery();
    });
    this.world.subscribe(({ baseline, actors, loading }) => {
      this.movement.project(baseline, actors, loading);
      const syrup = this.syrup.get();
      if (!baseline || !syrup || syrup.baselineId !== baseline.baselineId || syrup.ownerEpoch !== baseline.ownerEpoch ||
          syrup.mapId !== baseline.mapId || syrup.sessionGeneration !== this.movement.sessionGeneration) this.syrup.clear();
      this.combat.project(baseline, actors, loading);
      this.inventory.project(baseline, loading);
      this.npc.project(baseline, actors, loading);
      this.ability.project(baseline, actors, loading);
      this.social.project(baseline, loading);
      this.economy.project(baseline, loading);
      this.rooms.project(baseline, loading);
      this.community.project(baseline, loading);
      this.worldNotices.project(baseline, loading);
      this.events.project(baseline, loading);
      this.doors.project(baseline, loading);
      this.chairs.project(baseline, loading);
      this.cashPet.project(baseline, loading);
      this.admin.project(baseline, loading);
      if (this.characterInfo.get().target && baseline?.baselineId !== this.infoBaseline) this.characterInfo.clear();
      this.infoBaseline = baseline?.baselineId;
      if (baseline && !loading) this.control.activate();
    });
    // 이벤트·문·의자·캐시 작업의 잠금이 바뀌면 다른 기능의 충돌을 다시 계산한다.
    const locked = { events: false, doors: false, chairs: false, cashPet: false };
    const relock = (key: keyof typeof locked, value: boolean) => { if (locked[key] !== value) { locked[key] = value; this.updateConflicts(); } };
    this.events.subscribe(() => relock("events", this.events.ownPending));
    this.doors.subscribe(() => relock("doors", this.doors.ownPending));
    this.chairs.subscribe(() => relock("chairs", this.chairs.ownPending));
    this.cashPet.subscribe(() => relock("cashPet", this.cashPet.ownPending));
    let adminLocked = false;
    this.admin.subscribe(() => { if (adminLocked !== this.admin.ownPending) { adminLocked = this.admin.ownPending; this.updateConflicts(); } });
    this.inventory.requireAbilities();
    this.movement.requireAbilities();
  }

  get identity(): SessionIdentity | undefined { return this.identityValue; }
  get distributed(): boolean { return this.state.distributed; }

  /**
   * SessionMachine에 등록할 listener 목록이다. 순서는 entry.ts와 같다(포탈 대기 정리 → 이동 → 전투 → 인벤토리 → NPC → 능력).
   * 일시정지 사유별 참여: 전투는 revive에서 멈추지 않는다.
   */
  sessionListeners(): SessionListener[] {
    const all = new Set<PauseReason>(["leave", "portal", "transfer", "revive"]);
    return [
      { session: () => this.syrup.clear(), clear: () => this.syrup.clear() },
      { session: identity => { if (identity.characterId !== this.identityValue?.characterId) this.presentation.reset(); this.identityValue = identity; }, clear: () => this.resetPortal() },
      { session: identity => this.movement.session(identity.sessionGeneration), clear: () => this.movement.clear(), reasons: all, pause: () => this.movement.pause(), resume: () => this.movement.resume() },
      { session: identity => this.combat.session(identity.sessionGeneration, identity.characterId), clear: () => this.combat.clear(), reasons: new Set<PauseReason>(["leave", "portal", "transfer"]), pause: () => this.combat.pause(), resume: () => this.combat.resume() },
      { session: identity => this.inventory.session(identity.sessionGeneration, identity.characterId), clear: () => this.inventory.clear(), reasons: all, pause: () => this.inventory.pause(), resume: () => this.inventory.resume() },
      { session: identity => this.npc.session(identity.sessionGeneration, identity.characterId), clear: () => this.npc.clear(), reasons: all, pause: () => this.npc.pause(), resume: () => this.npc.resume() },
      { session: identity => this.ability.session(identity.sessionGeneration, identity.characterId), clear: () => this.ability.clear(), reasons: all, pause: () => this.ability.pause(), resume: () => this.ability.resume() },
      { session: identity => this.social.session(identity.sessionGeneration, identity.characterId), clear: () => this.social.clear() },
      { session: identity => this.economy.session(identity.sessionGeneration, identity.characterId), clear: () => this.economy.clear() },
      { session: identity => this.rooms.session(identity.sessionGeneration, identity.characterId), clear: () => this.rooms.clear() },
      { session: identity => this.community.session(identity.sessionGeneration, identity.characterId), clear: () => this.community.clear() },
      { session: identity => this.worldNotices.session(identity.sessionGeneration, identity.characterId), clear: () => this.worldNotices.clear() },
      { session: identity => this.events.session(identity.sessionGeneration, identity.characterId), clear: () => this.events.clear(), reasons: new Set<PauseReason>(["leave", "transfer"]), pause: () => this.events.pause(), resume: () => this.events.resume() },
      { session: identity => this.doors.session(identity.sessionGeneration, identity.characterId), clear: () => this.doors.clear() },
      { session: identity => this.chairs.session(identity.sessionGeneration, identity.characterId), clear: () => this.chairs.clear() },
      { session: identity => this.cashPet.session(identity.sessionGeneration, identity.characterId), clear: () => this.cashPet.clear() },
      { session: identity => this.admin.session(identity.sessionGeneration, identity.characterId), clear: () => this.admin.clear() }
    ];
  }

  /** AuthResult 수락 직후(listener session 다음). 기대 월드·채널·owner로 새 world projection을 만든다. */
  authenticated(identity: SessionIdentity, contentHash: string, distributed: boolean): void {
    this.identityValue = identity;
    this.publish({ ...this.state, distributed });
    this.world.session({ worldId: identity.worldId, channelId: identity.channelId, ownerEpoch: identity.ownerEpoch, contentHash });
  }

  /** 소켓 종료(listener clear 다음) */
  closed(): void {
    this.world.clear();
    this.identityValue = undefined;
    this.publish({ portal: "idle", distributed: false });
  }

  /** 현재 맵·세션 바인딩. 입장 전이면 undefined */
  binding(): CommandBinding | undefined {
    const key = this.movement.binding;
    return key ? { mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.movement.sessionGeneration } : undefined;
  }

  /** 자기 actor(이름·장비). snapshot 설치 전이면 undefined */
  self(): ActorProjection | undefined {
    const { baseline, actors } = this.world.get();
    return baseline ? actors.find(actor => actor.slot === baseline.selfSlot && actor.generation === baseline.selfGeneration) : undefined;
  }

  /** F1~F7 표정(S8). 서버가 초당 2회로 제한하고 S2 효과로 모두에게(자신 포함) 보낸다. */
  emote(emotion: number): boolean {
    const key = this.binding();
    if (!key || !this.control.canSend() || !Number.isInteger(emotion) || emotion < 1 || emotion > 7) return false;
    this.senders.emotionUse({ ...key, emotion });
    return true;
  }

  locks(): Set<AssetLock> {
    const value = new Set<AssetLock>();
    if (this.pickupBusy) value.add("pickup");
    if (this.inventory.ownBusy) value.add("inventory");
    if (this.npc.ownPending) value.add("npc");
    if (this.ability.ownPending) value.add("ability");
    if (this.events?.ownPending) value.add("event");
    if (this.doors?.ownPending) value.add("door");
    if (this.cashPet?.ownPending) value.add("cashPet");
    if (this.chairs?.ownPending) value.add("chair");
    if (this.admin?.ownPending) value.add("worldAdmin");
    return value;
  }

  /** 기능 간 충돌을 다시 계산한다(entry.ts updateConflicts의 정식 클라이언트 부분). */
  updateConflicts(): void {
    let current = this.locks();
    this.inventory.setConflict(conflicted("inventory", current)); current = this.locks();
    this.npc.setConflict(conflicted("npc", current)); current = this.locks();
    this.ability.setConflict(conflicted("ability", current)); current = this.locks();
    this.events?.setConflict(conflicted("event", current));
  }

  // ---- 포탈(entry.ts 포탈 버튼·PortalResult·MoveAck 복구와 같은 규칙) ----

  get portalPending(): boolean { return Boolean(this.portalIntent); }

  /** 포탈을 쓸 수 없는 이유. 쓸 수 있으면 undefined */
  portalBlockedReason(): "busy" | "none" | "offline" | undefined {
    if (!this.control.canSend()) return "offline";
    if (this.portalIntent || portalBlocked(this.locks(), this.inventory.busy, { worldAdmin: true, chair: true })) return "busy";
    if (!this.movement.nearbyPortal) return "none";
    return undefined;
  }

  /** 가까운 포탈을 쓴다. 보냈으면 true */
  usePortal(): boolean {
    const portal = this.movement.nearbyPortals.find(value => value.kind !== "event-box");
    const key = this.movement.binding;
    if (!portal || !key || this.portalIntent || this.inventory.busy || !this.control.canSend()) return false;
    if (portalBlocked(this.locks(), this.inventory.busy, { worldAdmin: true, chair: true })) return false;
    if (this.state.distributed) {
      if (!this.options.transferPortal) { this.notify({ key: "portalTransferUnavailable" }); return false; }
      return this.options.transferPortal(portal.targetMapId, portal.id);
    }
    this.portalIntent = crypto.randomUUID();
    this.control.pause("portal");
    this.publish({ ...this.state, portal: "waiting" });
    this.senders.portalUse({ intentId: this.portalIntent, portalId: portal.id, mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.movement.sessionGeneration });
    this.portalTimer = setTimeout(() => {
      this.portalTimer = undefined;
      this.portalRecovery = { baselineId: this.movement.binding?.baselineId ?? key.baselineId, acknowledged: false };
      this.world.sequenceGap();
      this.publish({ ...this.state, portal: "recovering" });
      this.notify({ key: "portalDelayed" });
    }, 5000);
    return true;
  }

  // ---- 수신(GameClient route가 decode한 값을 넣는다) ----

  receiveMapEnter(value: MapBaseline): void { this.world.enter(value); }
  receiveSnapshot(value: SnapshotPart): void { this.world.snapshot(value); }
  receiveSpawn(key: MapKey, actor: ActorProjection): void { this.world.spawn(key, actor); }
  receiveDelta(value: ActorChange): void { this.world.delta(value); }
  receiveDeltaBatch(values: ActorChange[]): void { this.world.deltaBatch(values); }
  receiveDespawn(value: MapKey & { slot: number; generation: number; reason: number }): void { this.world.despawn(value); }

  get syrupView(): SyrupView | undefined { return this.syrup.get(); }
  get hasSyrup(): boolean { return Boolean(this.senders.syrupUse); }

  receiveSyrupView(value: SyrupView): void {
    const key = this.binding();
    const previous = this.syrup.get();
    if (!key || (key.mapId !== SYRUP_MAP_ID && key.mapId !== SYRUP_TOWN_ID) || value.mapId !== key.mapId || value.baselineId !== key.baselineId ||
        value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== key.sessionGeneration ||
        (previous && value.serverTick <= previous.serverTick)) return;
    this.movement.setSyrupView(value);
    this.syrup.full(value);
  }

  /** 범위 안 홈에 키 입력을 소비한다. 활성 홈과 시점이 맞을 때만 서버에 보낸다. */
  useSyrup(position: { x: number; y: number }): boolean {
    const syrup = this.syrup.get();
    if (!syrup) return false;
    const town = villageTask(syrup, position);
    if (town?.near && town.action) return this.useSyrupEpisode(town.action, town.routeId);
    const slot = nearbySyrupSlot(syrup, position);
    if (!slot) return false;
    const desired = syrup.activeSlotId || syrup.flowSlotId;
    const key = this.binding();
    const locked = syrup.saving || syrup.mode === "tutorial" && syrup.activeSlotId > 0 ||
      syrup.mode === "episode" && (syrup.bugBlocking || syrup.cartPhase > 0);
    if (!locked && key && this.control.canSend() && !this.movement.blocked && slot.id === desired && syrup.cartPhase !== CART_CROSSING) {
      this.senders.syrupUse?.({ ...key, slotId: slot.id, expectedActiveSlotId: syrup.activeSlotId });
    }
    return true;
  }

  useSyrupEpisode(action: EpisodeAction, routeId = 0): boolean {
    const view = this.syrup.get(), key = this.binding();
    if (!view || !key || this.movement.blocked || !this.control.canSend() || !this.senders.syrupEpisodeUse) return false;
    this.senders.syrupEpisodeUse({ ...key, action, routeId });
    return true;
  }

  receiveMoveAck(value: MovementAck): void {
    const accepted = this.movement.acknowledge(value);
    if (accepted && this.portalRecovery && value.baselineId > this.portalRecovery.baselineId) { this.portalRecovery.acknowledged = true; this.finishPortalRecovery(); }
  }

  receivePortalResult(value: PortalResultPart): void {
    if (value.intentId !== this.portalIntent || this.portalRecovery) return;
    const key = this.movement.binding;
    if (!key || value.worldId !== key.worldId || value.channelId !== key.channelId || value.mapId !== key.mapId || value.instanceId !== key.instanceId || value.baselineId !== key.baselineId || value.ownerEpoch !== key.ownerEpoch)
      throw new Error("포탈 결과의 현재 맵이 다르다.");
    if (this.portalTimer) clearTimeout(this.portalTimer);
    this.portalTimer = undefined;
    this.portalIntent = undefined;
    if (this.control.leaving()) return;
    this.control.resume("portal");
    this.publish({ ...this.state, portal: "idle" });
    this.notify(value.accepted ? { key: "portalUsed" } : { key: "portalRejected", code: value.code ?? "" });
  }

  receiveCombatFull(value: CombatPart): void { this.combat.full(value); }
  receiveAttackResult(value: AttackReply): void { this.combat.attackResult(value); this.presentation.attackResult(value); }
  receivePickupResult(value: PickupReply): void { this.combat.pickupResult(value); this.presentation.pickup(value); }
  /** S2 ActorEffectBatch: 연출 전용(놓쳐도 HP·성장은 Delta·Full로 수렴한다) */
  receiveEffects(value: EffectBatchPart): void { this.presentation.effects(value); }
  /** S5 DropEventBatch: 연출 전용(권위 목록은 CombatFull.Drops) */
  receiveDropEvents(value: DropBatchPart): void { this.presentation.dropEvents(value); }
  receiveReviveResult(value: ReviveReply): void { this.combat.reviveResult(value, this.control.leaving()); }
  receiveInventoryFull(value: InventoryFullPart): void { this.inventory.full(value); }
  receiveInventoryDelta(value: InventoryDeltaPart): void { this.inventory.delta(value); }
  receiveInventoryResult(value: InventoryReply): void { this.inventory.result(value); }
  receiveNpcFull(value: NpcFullPart): void { this.npc.full(value); }
  receiveNpcResult(value: NpcReply): void { this.npc.result(value); }
  receiveStorageFull(value: StorageFullPart): void { this.npc.storage(value); }
  receiveQuestFull(value: QuestFullPart): void { this.npc.quest(value); }
  receiveAbilityFull(value: AbilityFullPart): void { this.ability.full(value); }
  receiveAbilityResult(value: AbilityReply): void { this.ability.result(value); }
  receiveAbilityEvent(value: AbilityEventPart): void { this.ability.event(value); }
  receiveSocialFull(value: SocialFull): void { this.social.full(value); }
  receiveSocialResult(value: SocialResult): void { this.social.result(value); }
  receiveSocialChat(value: SocialChat): void {
    this.social.chat(value);
    // 지역 채팅 말풍선(S6 SenderSlot/Generation, CL19). 연출 전용이라 놓쳐도 로그는 그대로다.
    if (value.channel === 0 && value.senderGeneration > 0 && value.text) {
      this.bus.emit({ kind: "chat", source: { slot: value.senderSlot, generation: value.senderGeneration }, channel: "local", name: value.senderName ?? "", text: value.text });
    }
  }
  receiveEconomyFull(value: EconomyFull): void { this.economy.full(value); }
  receiveEconomyResult(value: EconomyResult): void { this.economy.result(value); }
  receiveRoomFull(value: RoomFull): void { this.rooms.full(value); }
  receiveRoomResult(value: RoomResult): void { this.rooms.result(value); }
  receiveCommunityFull(value: CommunityFull): void { this.community.full(value); }
  receiveCommunityResult(value: CommunityResult): void { this.community.result(value); }
  receiveWorldAdminFull(value: WorldAdminFull): void { this.worldNotices.full(value); this.admin.full(value); }
  receiveWorldAdminResult(value: WorldAdminResult): void { this.admin.result(value); }
  receiveCharacterInfo(value: CharacterInfoView): void { this.characterInfo.receive(value); }
  receiveEventFull(value: EventFull): void { this.events.full(value); }
  receiveEventResult(value: EventResult): void { this.events.result(value); }
  receiveDoorFull(value: DoorFull): void { this.doors.full(value); }
  receiveDoorResult(value: DoorResult): void { this.doors.result(value); }
  receiveChairFull(value: ChairFull): void { this.chairs.full(value); }
  receiveChairResult(value: ChairResult): void { this.chairs.result(value); }
  receiveCashPetFull(value: CashPetFull): void { this.cashPet.full(value); }
  receiveCashPetResult(value: CashPetResult): void { this.cashPet.result(value); }

  /** 능력 효과 이벤트(AbilityStore가 순서·중복을 정리한 뒤) → 스킬 시각 효과 */
  private abilityEffect(value: AbilityEventPart): void { this.presentation.abilityEvent(value); }

  private finishPortalRecovery(): void {
    if (this.portalRecovery && this.movement.acknowledgedBaselineId > this.portalRecovery.baselineId) this.portalRecovery.acknowledged = true;
    if (!this.portalRecovery || !this.portalRecovery.acknowledged || !this.inventory.ready || !this.combat.ready || !this.ability.ready || !this.control.canSend()) return;
    this.portalRecovery = undefined; this.portalIntent = undefined;
    this.control.resume("portal");
    this.publish({ ...this.state, portal: "idle" });
    this.notify({ key: "portalRecovered" });
  }

  private resetPortal(): void {
    if (this.portalTimer) clearTimeout(this.portalTimer);
    this.portalTimer = undefined; this.portalIntent = undefined; this.portalRecovery = undefined;
    if (this.state.portal !== "idle") this.publish({ ...this.state, portal: "idle" });
  }
}
