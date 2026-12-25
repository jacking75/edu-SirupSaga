// 정식 클라이언트의 네트워크·상태 조립이다(CL14). REST(ApiClient·SessionStore), 콘텐츠(ContentStore), WebSocket 세션(SessionMachine),
// 게임 명령(GameCommands), 필드 상태(GameState)를 묶고 월드 단계 packet route를 등록한다. DOM·three.js를 import하지 않는다.
//
// - 기존 개발 도구 `features/auth/entry.ts`와 같은 규칙: 세션 수명 알림 순서, 일시정지 사유, baseline 재요청, 인계 중 명령 차단.
// - 모든 기능 Full/Result를 store로 보낸다(CL19~CL25). 운영 Full/Result는 개발 overlay·검증용으로 마지막 값도 `latest`에 남긴다.
// - 연결 방식은 Transport로 바꿀 수 있다. 정식은 SessionMachine(WebSocket)이고 개발 장면은 가짜 서버(debug/fake)다.
import type { ContentPreview } from "../../content";
import { PacketId } from "../../generated/protocol/PacketContract";
import { decodeSafe } from "../../protocolSafety";
import { CashPetFull } from "../../generated/protocol/CashPetFull";
import { CashPetResult } from "../../generated/protocol/CashPetResult";
import { ChairFull } from "../../generated/protocol/ChairFull";
import { ChairResult } from "../../generated/protocol/ChairResult";
import { CommunityFull } from "../../generated/protocol/CommunityFull";
import { CommunityResult } from "../../generated/protocol/CommunityResult";
import { DoorFull } from "../../generated/protocol/DoorFull";
import { DoorResult } from "../../generated/protocol/DoorResult";
import { EconomyFull } from "../../generated/protocol/EconomyFull";
import { EconomyResult } from "../../generated/protocol/EconomyResult";
import { EventFull } from "../../generated/protocol/EventFull";
import { EventResult } from "../../generated/protocol/EventResult";
import { SyrupView } from "../../generated/protocol/SyrupView";
import { RoomFull } from "../../generated/protocol/RoomFull";
import { RoomResult } from "../../generated/protocol/RoomResult";
import { SocialChat } from "../../generated/protocol/SocialChat";
import { SocialFull } from "../../generated/protocol/SocialFull";
import { SocialResult } from "../../generated/protocol/SocialResult";
import { WorldAdminFull } from "../../generated/protocol/WorldAdminFull";
import { WorldAdminResult } from "../../generated/protocol/WorldAdminResult";
import { ApiClient } from "../net/ApiClient";
import { GameCommands } from "../net/commands";
import * as decode from "../net/decoders";
import type { Decoder } from "../net/PacketRouter";
import { SessionMachine, type PauseReason, type SessionIdentity, type SessionState, type SessionTicket } from "../net/SessionMachine";
import { InputMapper, type InputHandlers } from "../sim/InputMapper";
import { defaultBindings } from "../sim/KeyBindings";
import { ContentStore } from "../state/ContentStore";
import { GameEventBus } from "../state/GameEventBus";
import { GameState, type GameSenders, type SessionControl } from "../state/GameState";
import { Scheduler } from "../state/Scheduler";
import { EventRules, type EventRulePack } from "../state/event/eventRules";
import { TransferStore } from "../state/stores/TransferStore";
import { transferBlocked } from "../state/conflicts";
import { TransferUse } from "../../generated/protocol/TransferUse";
import type { TransferResult } from "../../generated/protocol/TransferResult";
import { failureKey } from "./Recovery";
import { StoreBase } from "../state/Store";
import { SessionStore } from "../state/stores/SessionStore";

export type ClientPhase = "idle" | "connecting" | "entering" | "active" | "leaving" | "closed";
export interface ClientStatus {
  phase: ClientPhase;
  /** SessionMachine 상태(로딩 진행 표시) */
  session: SessionState;
  /** 마지막 오류·종료 안내 키(messages.ko.ts)와 서버 코드 */
  error?: { key: string; code?: string };
  /** 입장했던 세션이 닫혔다(연결 끊김 안내) */
  wasInWorld: boolean;
  /** 마지막 소켓 종료 code(CL23 종료 사유) */
  closeCode?: number;
}

/** 연결 방식. connect 결과는 SessionMachine과 같은 순서로 state의 listener·authenticated·closed를 부른다. */
export interface Transport {
  readonly control: SessionControl;
  readonly senders: GameSenders;
  /** 채널·서버 인계(CL23). 없으면(개발 장면) 인계를 쓰지 않는다 */
  readonly transfer?: TransferPort;
  connect(ticket: SessionTicket, recovering: boolean): void;
  leave(): void;
  close(): void;
}

/** 인계 중 세션 제어(SessionMachine Transferring·transfer 일시정지·rebind) */
export interface TransferPort {
  use(intent: TransferUse): void;
  /** 인계 시작: Transferring 상태로 두고 게임 명령·이동을 멈춘다 */
  freeze(): void;
  /** 새 소유권으로 세션을 다시 묶는다(store 새 세션). 멈춘 상태는 유지한다 */
  rebind(identity: SessionIdentity): void;
  /** 인계가 끝났다: 명령·이동 재개 */
  resume(): void;
}

export interface GameClientOptions {
  api?: ApiClient;
  /** rule pack 요청 fetcher(개발 장면은 저장소 파일 경로로 바꾼다) */
  contentFetcher?: typeof fetch;
  /** preview 읽기(기본 /api/content/preview) */
  loadPreview?(): Promise<ContentPreview>;
  /** 연결 방식(기본 WebSocket SessionMachine) */
  transport?(client: GameClient): Transport;
}

export class GameClient {
  readonly api: ApiClient;
  readonly session: SessionStore;
  readonly content: ContentStore;
  readonly bus = new GameEventBus();
  readonly scheduler = new Scheduler();
  readonly status = new ClientStatusStore();
  readonly input: InputMapper;
  readonly state: GameState;
  readonly transport: Transport;
  /** 채널·서버 인계(CL23) */
  readonly transfer: TransferStore;
  /** 운영 Full·Result의 마지막 값(개발 overlay·검증용) */
  readonly latest = new Map<PacketId, unknown>();
  private previewValue: ContentPreview | undefined;
  private inputHandlers: InputHandlers | undefined;
  private readonly options: GameClientOptions;

  constructor(options: GameClientOptions = {}) {
    this.options = options;
    this.api = options.api ?? new ApiClient();
    this.session = new SessionStore(this.api);
    this.content = new ContentStore(options.contentFetcher);
    // 조작 처리기는 필드 장면이 붙인다(ControlSystem). 그 전에는 키를 무시한다.
    this.input = new InputMapper(defaultBindings(), {
      press: (binding, code) => this.inputHandlers?.press(binding, code),
      system: key => this.inputHandlers?.system(key) ?? false,
      pointer: (kind, x, y) => this.inputHandlers?.pointer?.(kind, x, y)
    });
    let transport: Transport | undefined;
    const lazy: SessionControl = {
      connected: () => transport!.control.connected(), canSend: () => transport!.control.canSend(), leaving: () => transport!.control.leaving(),
      pause: reason => transport!.control.pause(reason), resume: reason => transport!.control.resume(reason), activate: () => transport!.control.activate()
    };
    const senders = new Proxy({} as GameSenders, { get: (_, key: keyof GameSenders) => transport!.senders[key] });
    this.state = new GameState({ content: this.content, preview: () => this.previewValue, bus: this.bus, senders, session: lazy, input: this.input, every: (ms, fn) => this.scheduler.every(ms, fn),
      transferPortal: (targetMapId, portalId) => this.transfer.portal(targetMapId, portalId) });
    this.transfer = new TransferStore({
      available: () => Boolean(this.transport.transfer) && this.transport.control.canSend() && !this.state.portalPending && !transferBlocked(this.state.locks(), this.state.inventory.busy),
      send: intent => { this.session.rememberTransfer(intent.transferId, intent.targetChannelId); this.transport.transfer?.use(intent); },
      freeze: () => this.transport.transfer?.freeze(),
      rebind: result => this.rebind(result),
      resume: () => this.transport.transfer?.resume(),
      reconnect: () => this.transport.close()
    });
    // 새 baseline·자산 store가 준비되면 인계를 끝낸다. 끝난 인계는 복구 기록에서 지운다.
    const settle = () => this.transfer.settle(this.state.inventory.ready && this.state.combat.ready && this.state.ability.ready);
    this.state.world.subscribe(({ baseline, loading }) => { this.transfer.project(baseline, loading); settle(); });
    this.state.inventory.subscribe(settle); this.state.combat.subscribe(settle); this.state.ability.subscribe(settle);
    this.transfer.notices(notice => { if (notice.key === "settled") this.session.forgetTransfer(); });
    transport = this.transport = (options.transport ?? (client => new SocketTransport(client)))(this);
  }

  get preview(): ContentPreview | undefined { return this.previewValue; }

  /** 콘텐츠 preview와 rule pack 5종을 받는다(타이틀). */
  async loadContent(): Promise<ContentPreview> {
    const preview = await (this.options.loadPreview?.() ?? this.api.contentPreview());
    this.previewValue = preview;
    this.content.setPreview(preview);
    const [, , , , events] = await Promise.all([this.content.rules("combat"), this.content.rules("items"), this.content.rules("abilities"), this.content.rules("npcs"), this.content.rules<EventRulePack>("events")]);
    this.state.events.setRules(new EventRules(events));
    return preview;
  }

  /** 필드 조작 처리기(ControlSystem)를 붙인다. */
  setInputHandlers(handlers: InputHandlers | undefined): void { this.inputHandlers = handlers; }

  /** 선택 채널 ticket으로 입장한다. 복구 입장은 확정된 이동 기록의 채널이어야 한다. */
  async enter(recovering = false): Promise<void> {
    this.session.setEntering(true);
    this.status.set({ phase: "connecting", error: undefined, wasInWorld: false });
    try {
      const ticket = await this.session.issueTicket(recovering);
      this.state.world.clear();
      this.transport.connect(ticket, recovering);
    } catch (error) {
      this.session.setEntering(false);
      this.status.set({ phase: "closed" });
      throw error;
    }
  }

  /** 퇴장 저장(LeaveWorld)을 요청한다. 확정되면 소켓이 닫힌다. */
  leave(): void {
    if (!this.transport.control.canSend()) { this.transport.close(); return; }
    this.status.set({ phase: "leaving" });
    this.transport.leave();
  }

  /** 입장 대기 시간 초과·화면 이탈 */
  close(): void { this.transport.close(); }

  // ---- 세션 수명(Transport가 부른다) ----

  /** AuthResult 수락 직후 */
  authenticated(identity: SessionIdentity, distributed: boolean): void {
    this.state.authenticated(identity, this.previewValue?.contentHash ?? "", distributed);
    this.status.set({ phase: "entering" });
  }

  sessionState(state: SessionState): void {
    this.scheduler.sync(state);
    const phase: ClientPhase | undefined = state === "Active" ? "active" : state === "Connecting" || state === "Hello" || state === "Authenticating" ? "connecting"
      : state === "Entering" || state === "Recovering" || state === "Transferring" ? "entering" : state === "Leaving" ? "leaving" : undefined;
    // "closed"는 closed(wasInWorld)에서만 정한다. SessionMachine은 Closed 전이를 closed 통지보다 먼저 보내므로
    // 여기서 정하면 구독자가 wasInWorld 없이 닫힘을 먼저 보고 "연결 끊김"을 "로그아웃"으로 잘못 안내한다.
    this.status.set({ session: state, ...(phase ? { phase } : {}) });
  }

  closed(wasInWorld: boolean, closeCode?: number): void {
    this.transfer.clear();
    this.state.closed();
    this.session.setEntering(false);
    this.session.setInWorld(false);
    this.status.set({ phase: "closed", wasInWorld, closeCode });
  }

  /** 인계 소유권 확정(OwnerTransferred): 새 채널·owner로 세션과 world projection을 다시 묶는다(entry.ts와 같은 순서). */
  private rebind(result: TransferResult): void {
    const identity = this.state.identity;
    if (!identity) throw new Error("인계할 세션이 없다.");
    const next = { ...identity, worldId: result.worldId, channelId: result.channelId, sessionGeneration: result.sessionGeneration, ownerEpoch: result.ownerEpoch };
    this.state.world.clear();
    this.transport.transfer?.rebind(next);
    this.session.selectChannel(result.channelId);
    this.state.authenticated(next, this.previewValue?.contentHash ?? "", true);
  }

  failed(key: string, code?: string): void { this.status.set({ error: { key, code } }); }

  /** 월드 단계 packet route(정식 클라이언트). Transport가 SessionMachine router에 등록할 때 쓴다. */
  registerRoutes(register: <T>(id: PacketId, decoder: Decoder<T>, handle: (value: T) => void) => void): void {
    const state = this.state;
    register(PacketId.MapEnter, decode.decodeMapEnter, value => state.receiveMapEnter(value));
    register(PacketId.SnapshotChunk, decode.decodeSnapshotChunk, value => state.receiveSnapshot(value));
    register(PacketId.ActorSpawn, decode.decodeActorSpawn, value => state.receiveSpawn(value.key, value.actor));
    register(PacketId.ActorDelta, decode.decodeActorDelta, value => state.receiveDelta(value));
    register(PacketId.ActorDeltaBatch, decode.decodeActorDeltaBatch, value => state.receiveDeltaBatch(value));
    register(PacketId.ActorDespawn, decode.decodeActorDespawn, value => state.receiveDespawn(value));
    register(PacketId.MoveAck, decode.decodeMoveAck, value => state.receiveMoveAck(value));
    register(PacketId.PortalResult, decode.decodePortalResult, value => state.receivePortalResult(value));
    register(PacketId.CombatFull, decode.decodeCombatFull, value => state.receiveCombatFull(value));
    register(PacketId.AttackResult, decode.decodeAttackResult, value => state.receiveAttackResult(value));
    register(PacketId.PickupResult, decode.decodePickupResult, value => state.receivePickupResult(value));
    register(PacketId.ReviveResult, decode.decodeReviveResult, value => state.receiveReviveResult(value));
    register(PacketId.InventoryFull, decode.decodeInventoryFull, value => state.receiveInventoryFull(value.full));
    register(PacketId.InventoryDelta, decode.decodeInventoryDelta, value => state.receiveInventoryDelta(value));
    register(PacketId.InventoryResult, decode.decodeInventoryResult, value => state.receiveInventoryResult(value));
    register(PacketId.NpcFull, decode.decodeNpcFull, value => state.receiveNpcFull(value));
    register(PacketId.NpcResult, decode.decodeNpcResult, value => state.receiveNpcResult(value));
    register(PacketId.StorageFull, decode.decodeStorageFull, value => state.receiveStorageFull(value));
    register(PacketId.QuestFull, decode.decodeQuestFull, value => state.receiveQuestFull(value));
    register(PacketId.AbilityFull, decode.decodeAbilityFull, value => state.receiveAbilityFull(value.full));
    register(PacketId.AbilityResult, decode.decodeAbilityResult, value => state.receiveAbilityResult(value));
    register(PacketId.AbilityEvent, decode.decodeAbilityEvent, value => state.receiveAbilityEvent(value));
    register(PacketId.ActorEffectBatch, decode.decodeActorEffectBatch, value => state.receiveEffects(value));
    register(PacketId.DropEventBatch, decode.decodeDropEventBatch, value => state.receiveDropEvents(value));
    const typed = <T>(id: PacketId, type: { deserialize(data: ArrayBuffer): T | null }, handle: (value: T) => void) => register(id, body => decodeSafe(id, body, type), handle);
    typed(PacketId.SyrupView, SyrupView, value => state.receiveSyrupView(value));
    typed(PacketId.DoorFull, DoorFull, value => state.receiveDoorFull(value)); typed(PacketId.DoorResult, DoorResult, value => state.receiveDoorResult(value));
    typed(PacketId.ChairFull, ChairFull, value => state.receiveChairFull(value)); typed(PacketId.ChairResult, ChairResult, value => state.receiveChairResult(value));
    typed(PacketId.CashPetFull, CashPetFull, value => state.receiveCashPetFull(value)); typed(PacketId.CashPetResult, CashPetResult, value => state.receiveCashPetResult(value));
    typed(PacketId.EventFull, EventFull, value => state.receiveEventFull(value)); typed(PacketId.EventResult, EventResult, value => state.receiveEventResult(value));
    register(PacketId.EconomyFull, body => decodeSafe(PacketId.EconomyFull, body, EconomyFull), value => state.receiveEconomyFull(value));
    register(PacketId.EconomyResult, body => decodeSafe(PacketId.EconomyResult, body, EconomyResult), value => state.receiveEconomyResult(value));
    register(PacketId.RoomFull, body => decodeSafe(PacketId.RoomFull, body, RoomFull), value => state.receiveRoomFull(value));
    register(PacketId.RoomResult, body => decodeSafe(PacketId.RoomResult, body, RoomResult), value => state.receiveRoomResult(value));
    register(PacketId.CommunityFull, body => decodeSafe(PacketId.CommunityFull, body, CommunityFull), value => state.receiveCommunityFull(value));
    register(PacketId.CommunityResult, body => decodeSafe(PacketId.CommunityResult, body, CommunityResult), value => state.receiveCommunityResult(value));
    register(PacketId.WorldAdminFull, body => decodeSafe(PacketId.WorldAdminFull, body, WorldAdminFull), value => { this.latest.set(PacketId.WorldAdminFull, value); state.receiveWorldAdminFull(value); });
    register(PacketId.WorldAdminResult, body => decodeSafe(PacketId.WorldAdminResult, body, WorldAdminResult), value => { this.latest.set(PacketId.WorldAdminResult, value); state.receiveWorldAdminResult(value); });
    register(PacketId.SocialFull, body => decodeSafe(PacketId.SocialFull, body, SocialFull), value => state.receiveSocialFull(value));
    register(PacketId.SocialResult, body => decodeSafe(PacketId.SocialResult, body, SocialResult), value => state.receiveSocialResult(value));
    register(PacketId.SocialChat, body => decodeSafe(PacketId.SocialChat, body, SocialChat), value => state.receiveSocialChat(value));
    register(PacketId.CharacterInfoView, decode.decodeCharacterInfoView, value => state.receiveCharacterInfo(value));
  }
}

export class ClientStatusStore extends StoreBase<ClientStatus> {
  constructor() { super({ phase: "idle", session: "Idle", wasInWorld: false }); }
  set(value: Partial<ClientStatus>): void { this.publish({ ...this.state, ...value }); }
}

/**
 * WebSocket SessionMachine 연결(정식). entry.ts의 세션 이벤트·listener 순서·제어를 그대로 따른다.
 * 채널 인계(TransferResult)는 GameClient.transfer(TransferStore)가 맡고, 여기서는 세션 쪽 제어(TransferPort)를 준다.
 */
export class SocketTransport implements Transport {
  readonly machine: SessionMachine;
  readonly control: SessionControl;
  readonly senders: GameSenders;
  readonly transfer: TransferPort;
  private transferBusy = false;

  constructor(private readonly client: GameClient) {
    const contentHash = () => client.preview?.contentHash;
    this.machine = new SessionMachine({ connect: () => new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws`), contentHash }, {
      authenticated: (identity, result) => { client.authenticated(identity, result.code === "active_distributed"); client.transfer.session(identity.sessionGeneration, result.code === "active_distributed"); },
      left: () => client.session.forgetTransfer(),
      closed: (wasInWorld, code) => { this.transferBusy = false; client.closed(wasInWorld, code); },
      failure: error => { const reason = failureKey(error); client.failed(reason.key, reason.code); },
      socketError: () => client.failed("disconnected"),
      entryTimeout: () => client.failed("entryTimeout"),
      gap: () => client.state.world.sequenceGap(),
      state: state => client.sessionState(state)
    });
    const machine = this.machine;
    this.control = {
      connected: () => machine.connectedWorld,
      canSend: () => !this.transferBusy && machine.connectedWorld,
      leaving: () => machine.leaving,
      pause: (reason: PauseReason) => machine.pause(reason),
      resume: (reason: PauseReason) => { if (reason !== "revive" || !this.transferBusy) machine.resume(reason); },
      activate: () => machine.activate()
    };
    const send = (id: PacketId, body: Uint8Array) => { machine.send(id, body); };
    const commands = new GameCommands(send, () => this.control.canSend());
    const control = new GameCommands(send, () => machine.connectedWorld);
    this.senders = {
      moveInput: input => commands.moveInput(input),
      baselineRequest: baselineId => control.baselineRequest(baselineId),
      syrupUse: value => commands.syrupUse(value),
      syrupEpisodeUse: value => commands.syrupEpisodeUse(value),
      portalUse: value => commands.portalUse(value),
      emotionUse: value => commands.emotionUse(value),
      combat: { attack: value => commands.attackUse(value), pickup: value => commands.dropPickup(value), revive: value => commands.reviveUse(value), pickupQuery: value => commands.pickupQuery(value) },
      inventory: { use: value => commands.inventoryUse(value), query: value => commands.inventoryQuery(value), full: value => commands.inventoryRequest(value) },
      npc: { open: value => commands.npcOpen(value), use: value => commands.npcUse(value), query: value => commands.npcQuery(value), request: value => commands.npcRequest(value) },
      ability: { use: value => commands.abilityUse(value), query: value => commands.abilityQuery(value), full: value => commands.abilityRequest(value) },
      social: { use: (binding, intent) => commands.socialUse(binding, intent), request: binding => commands.socialRequest(binding), ack: (binding, eventId) => commands.socialAck(binding, eventId) },
      worldAdmin: (binding, intent, readOnly, requestFull) => commands.worldAdminUse(binding, intent, readOnly, requestFull),
      characterInfo: value => commands.characterInfoQuery(value),
      economy: { use: (binding, intent) => commands.economyUse(binding, intent), request: binding => commands.economyRequest(binding) },
      rooms: (binding, intent, readOnly, requestFull) => commands.roomUse(binding, intent, readOnly, requestFull),
      community: (binding, intent, readOnly, requestFull) => commands.communityUse(binding, intent, readOnly, requestFull),
      event: { use: (binding, intent) => commands.eventUse(binding, intent), request: (binding, pendingOperationId) => commands.eventRequest(binding, pendingOperationId) },
      door: value => commands.doorUse(value),
      chair: value => commands.chairUse(value),
      cashPet: value => commands.cashPetUse(value)
    };
    // 세션 수명 알림: 입장 표시 → 필드 store(entry.ts와 같은 순서)
    machine.addListener({ session: () => client.session.setInWorld(true) });
    for (const listener of client.state.sessionListeners()) machine.addListener(listener);
    const route = <T>(id: PacketId, decoder: Decoder<T>, handle: (value: T) => void) => machine.router.register({ id, phase: "world", decode: decoder, handle });
    client.registerRoutes(route);
    const pauseTransfer = () => { this.transferBusy = true; machine.pause("transfer"); };
    this.transfer = {
      use: intent => control.transferUse(intent),
      freeze: () => { machine.beginTransfer(); pauseTransfer(); },
      rebind: identity => { machine.rebind(identity); pauseTransfer(); },
      resume: () => { this.transferBusy = false; machine.resume("transfer"); machine.activate(); }
    };
    route(PacketId.TransferResult, decode.decodeTransferResult, result => {
      client.transfer.result(result);
      // 소유권이 넘어간 인계·서버 이동은 끊겨도 같은 채널로 이어 들어갈 수 있게 기록한다(끝나면 GameClient가 지운다).
      if (result.code === "ServerWarp" || result.accepted && (result.state === "OwnerTransferred" || result.state === "Activated")) client.session.rememberTransfer(result.transferId, result.channelId);
      else if ((result.state === "Rejected" || result.state === "Cancelled") && client.session.get().recoveryTransfer?.id === result.transferId) client.session.forgetTransfer();
    });
  }

  connect(ticket: SessionTicket, recovering: boolean): void { this.machine.connect(ticket, recovering); }
  leave(): void { this.machine.pause("leave"); this.machine.leave(); }
  close(): void { this.machine.close(); }
}

export type { SessionTicket };
