// 이벤트(PQ·보스·리액터·배·외부 NPC 메뉴) store(CL21). 기존 개발 도구 `features/event/controller.ts`의 상태 규칙을 DOM 없이 옮겼다.
// - 맵 바인딩(baseline·세션 세대·owner·월드·채널·맵·인스턴스)이 맞는 EventFull만 받는다. 같은 이벤트의 generation·단계 revision이 줄면 버린다.
// - 입장 중이면 2초마다 Full을 묻는다(남은 작업이 있으면 그 OperationId로 결과도 함께 묻는다).
// - 작업은 한 번에 하나다. 수락은 같은 OperationId가 Full lastOperationId와 인벤토리 operationId에 모두 반영된 뒤 끝난다.
//   대기 중 코드(Pending·busy)는 다시 묻고, NotFound면 사용자가 재전송·취소를 고른다. 미해결 작업은 캐릭터별로 세션을 넘어 남긴다.
// - NPC·맵 ID는 EventRules(rule pack + 검사된 서버 상수)로 판정한다.
import type { EventFull } from "../../../generated/protocol/EventFull";
import { EventIntent } from "../../../generated/protocol/EventIntent";
import type { EventResult } from "../../../generated/protocol/EventResult";
import type { InventorySnapshot } from "../../../features/inventory/projection";
import type { WorldDrop } from "../../../features/world/combatProjection";
import type { ActorProjection, MapBaseline, MapKey } from "../../../features/world/projection";
import type { CommandBinding } from "../GameState";
import { StoreBase } from "../Store";
import {
  EMPTY_EVENT_ID, EventRules, FieldEventAction, LUDI_BONUS_MAP, LUDI_BOX, PartyEventKind, PERSONAL_REWARD_MAPS, PersonalRewardKind, WorldNpcAction, worldNpcConstants
} from "../event/eventRules";

export interface EventParticipant { characterId: string; name: string; mapId: number; present: boolean }
export interface EventReactor { slot: number; actorGeneration: number; templateId: number; state: number; revision: bigint; retired: boolean; x: number; y: number; requiredItemId: number; requiredQuantity: number; interactionRange: number }
export interface EventBoat { routeId: string; state: string; cycleId: bigint; nextDeparture: bigint; boardingAllowed: boolean; invasion: boolean; ticketId: number; ticketPrice: bigint; boardingNpcSlot: number; boardingNpcGeneration: number; ticketNpcSlot: number; ticketNpcGeneration: number }
export interface FieldEventState extends MapKey {
  sessionGeneration: bigint; eventId: string; instanceGeneration: bigint; stageRevision: bigint;
  lastOperationId: string; kind: PartyEventKind; status: string; deadline: bigint; timerToken: bigint;
  leaderCharacterId: string; clearedMaps: number[]; question: string; questionCompleted: boolean;
  participants: EventParticipant[]; reactors: EventReactor[]; boats: EventBoat[];
}

export interface EventSender {
  use(binding: CommandBinding, intent: EventIntent): void;
  request(binding: CommandBinding, pendingOperationId: string): void;
}

export interface EventDeps {
  actors(): readonly ActorProjection[];
  inventory(): InventorySnapshot | undefined;
  drops(): readonly WorldDrop[];
  /** 인벤토리·능력 store가 준비됐다 */
  assetsReady(): boolean;
  /** 맵의 이벤트 상자 포탈인지(content portal kind "event-box") */
  boxPortal(mapId: number, portalId: string): boolean;
}

export interface EventStoreState {
  full: FieldEventState | undefined;
  pending: EventIntent | undefined;
  pendingState: "none" | "waiting" | "notFound";
  /** 이벤트 창이 보고 있는 NPC(`slot:generation`) */
  focusNpc: string | undefined;
  rules: EventRules;
}

const RETRY_CODES = ["Pending", "event_busy", "event_members_busy", "event_unavailable", "event_io_busy", "reactor_busy"];
const ENDED = ["Closed", "Finished", "TimedOut", "CrashedClosed", "Exited", "Left"];
const guid = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);

export const eventActive = (state: FieldEventState | undefined): boolean => Boolean(state && state.eventId !== EMPTY_EVENT_ID && !ENDED.includes(state.status));
export const npcIdOf = (actor: ActorProjection): number => actor.kind === 2 && actor.contentId.startsWith("npc:") ? Number(actor.contentId.slice(4)) : 0;
export const refKey = (actor: { slot: number; generation: number }): string => `${actor.slot}:${actor.generation}`;

interface Pending { intent: EventIntent; reply?: EventResult; notFound?: boolean }

export class EventStore extends StoreBase<EventStoreState> {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private suspended = true;
  private conflict = true;
  private pendingValue: Pending | undefined;
  private readonly unresolved = new Map<string, Pending>();
  private nextPoll = 0;
  private readonly stopPolling: () => void;

  constructor(private readonly send: EventSender, private readonly deps: EventDeps, every: (ms: number, fn: () => void) => () => void) {
    super({ full: undefined, pending: undefined, pendingState: "none", focusNpc: undefined, rules: new EventRules(undefined) });
    this.stopPolling = every(500, () => { if (this.binding() && performance.now() >= this.nextPoll) this.requestFull(); });
  }

  get ownPending(): boolean { return Boolean(this.pendingValue); }
  get rules(): EventRules { return this.state.rules; }
  setRules(rules: EventRules): void { this.publish({ ...this.state, rules }); }

  session(generation: bigint, characterId: string): void {
    this.clear();
    this.generation = generation; this.characterId = characterId; this.pendingValue = this.unresolved.get(characterId);
    this.suspended = false; this.nextPoll = 0; this.refresh();
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const next = loading ? undefined : baseline;
    const b = this.baseline;
    const changed = next?.baselineId !== b?.baselineId || next?.ownerEpoch !== b?.ownerEpoch || next?.mapId !== b?.mapId || next?.instanceId !== b?.instanceId;
    this.baseline = next;
    if (changed) { this.nextPoll = 0; this.publish({ ...this.state, full: undefined, focusNpc: undefined }); }
  }

  pause(): void { this.suspended = true; }
  resume(): void { this.suspended = false; this.nextPoll = 0; }
  setConflict(conflict: boolean): void { if (this.conflict !== conflict) { this.conflict = conflict; this.refresh(); } }
  /** 인벤토리·능력 상태가 바뀌었다(수락 결과의 반영을 다시 확인한다) */
  assetsChanged(): void { this.finish(); this.refresh(); }

  clear(): void {
    this.baseline = undefined; this.pendingValue = undefined; this.suspended = true; this.nextPoll = 0;
    this.publish({ ...this.state, full: undefined, pending: undefined, pendingState: "none", focusNpc: undefined });
  }
  dispose(): void { this.stopPolling(); }

  // ---- 수신 ----

  full(value: EventFull): void {
    const key = this.baseline;
    if (!key || value.worldId !== key.worldId || value.channelId !== key.channelId || value.mapId !== key.mapId || value.instanceId !== key.instanceId || value.baselineId !== key.baselineId || value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== this.generation) return;
    if (typeof value.status !== "string" || typeof value.question !== "string" || !guid(value.eventId) || !guid(value.lastOperationId) || !guid(value.leaderCharacterId) ||
      !value.participants || value.participants.length > 6 || value.participants.some(member => !member || !guid(member.characterId) || typeof member.name !== "string") ||
      !value.clearedMaps || value.clearedMaps.length > 64 || new Set(value.clearedMaps).size !== value.clearedMaps.length || value.clearedMaps.some(map => !Number.isInteger(map) || map <= 0) ||
      !value.reactors || value.reactors.length > 128 || value.reactors.some(reactor => !reactor || reactor.slot < 1 || reactor.actorGeneration < 1 || reactor.revision < 1n || reactor.requiredItemId < 0 || reactor.requiredQuantity < 0 || reactor.requiredQuantity > 32767 || reactor.interactionRange < 1 || reactor.interactionRange > 200) ||
      !value.boats || value.boats.length > 64 || value.boats.some(boat => !boat || typeof boat.routeId !== "string" || typeof boat.state !== "string")) throw new Error("이벤트의 참가자·단계·리액터·배 상태가 유효하지 않다.");
    if (value.eventId !== EMPTY_EVENT_ID && (value.instanceGeneration < 1n || value.stageRevision < 1n)) throw new Error("이벤트 generation 또는 단계 revision이 유효하지 않다.");
    if (new Set(value.participants.map(member => member!.characterId)).size !== value.participants.length) throw new Error("이벤트 참가자가 중복된다.");
    const current = this.state.full;
    if (current?.eventId === value.eventId && (value.instanceGeneration < current.instanceGeneration || value.instanceGeneration === current.instanceGeneration && value.stageRevision < current.stageRevision)) return;
    const full: FieldEventState = {
      ...value, kind: value.kind as PartyEventKind, status: value.status, question: value.question, clearedMaps: [...value.clearedMaps],
      participants: value.participants.map(member => ({ ...member!, name: member!.name! })),
      reactors: value.reactors.map(reactor => ({ ...reactor! })),
      boats: value.boats.map(boat => ({ ...boat!, routeId: boat!.routeId!, state: boat!.state! }))
    };
    this.publish({ ...this.state, full });
    this.finish(); this.refresh();
  }

  result(value: EventResult): void {
    const pending = this.pendingValue;
    if (!pending || value.operationId !== pending.intent.operationId) return;
    if (typeof value.code !== "string" || !guid(value.eventId)) throw new Error("이벤트 결과의 식별자 또는 문자열이 유효하지 않다.");
    if (!value.accepted && value.code === "event_operation_not_found") {
      pending.notFound = true; pending.reply = undefined;
      this.notify({ key: "notFound" }); this.refresh(); return;
    }
    pending.notFound = false;
    if (!value.accepted && RETRY_CODES.includes(value.code)) { this.nextPoll = 0; this.refresh(); return; }
    pending.reply = value;
    this.finish(); this.nextPoll = 0; this.refresh();
  }

  // ---- 조회 ----

  /** 현재 맵의 이 NPC를 이벤트 창으로 연다면 true(focusNpc를 정한다). 배 노선 NPC도 포함한다. */
  openNpc(actor: ActorProjection): boolean {
    const npcId = npcIdOf(actor);
    if (!npcId) return false;
    const boat = this.state.full?.boats.some(route => route.ticketNpcSlot === actor.slot && route.ticketNpcGeneration === actor.generation || route.boardingNpcSlot === actor.slot && route.boardingNpcGeneration === actor.generation);
    if (!boat && !this.rules.isEventNpc(npcId)) return false;
    this.publish({ ...this.state, focusNpc: refKey(actor) });
    if (!this.state.full) this.requestFull();
    return true;
  }

  focusedNpc(): ActorProjection | undefined {
    const focus = this.state.focusNpc;
    return focus ? this.deps.actors().find(actor => refKey(actor) === focus) : undefined;
  }

  /** 새 작업을 보낼 수 있는지 */
  get blocked(): boolean {
    const inventory = this.deps.inventory();
    return !this.binding() || !this.state.full || !this.deps.assetsReady() || this.conflict || Boolean(this.pendingValue) || !inventory || inventory.stats.hp <= 0;
  }

  /** 보유 수량(가방 칸만) */
  count(itemId: number): number {
    return this.deps.inventory()?.items.filter(item => item.itemId === itemId && item.slot > 0).reduce((sum, item) => sum + item.quantity, 0) ?? 0;
  }

  // ---- 명령 ----

  /** 이벤트 입장·단계 확인·개인 보상·퇴장(포커스 NPC 기준) */
  submit(action: FieldEventAction, reward = PersonalRewardKind.CouponPass): boolean {
    const binding = this.binding(), current = this.state.full, actor = this.focusedNpc();
    if (!binding || this.blocked || !current) return false;
    if (action !== FieldEventAction.Leave && (!actor || !this.rules.isEventNpc(npcIdOf(actor)))) return false;
    const kind = action === FieldEventAction.Enter ? this.rules.entryKind(npcIdOf(actor!)) ?? -1 : current.kind;
    if (kind < 0 || action !== FieldEventAction.Enter && !eventActive(current)) return false;
    const enter = action === FieldEventAction.Enter;
    return this.begin(binding, {
      action, kind, eventId: enter ? EMPTY_EVENT_ID : current.eventId, instanceGeneration: enter ? 0n : current.instanceGeneration,
      stageRevision: enter ? 0n : current.stageRevision, actorSlot: actor?.slot ?? 0, actorGeneration: actor?.generation ?? 0,
      answer: action === FieldEventAction.PersonalReward ? reward : 0
    });
  }

  /** 루디브리엄 번호상자 포탈(↑) */
  boxPortal(portalId: string): boolean {
    const binding = this.binding(), current = this.state.full;
    if (!binding || !current || !eventActive(current) || current.kind !== PartyEventKind.ToyCastle || binding.mapId !== LUDI_BOX.mapId || this.blocked) return false;
    if (!this.deps.boxPortal(binding.mapId, portalId)) return false;
    return this.begin(binding, { action: FieldEventAction.BoxPortal, kind: current.kind, eventId: current.eventId, instanceGeneration: current.instanceGeneration, stageRevision: current.stageRevision, routeId: portalId });
  }

  /** 범위 안 리액터(상호작용 거리 = 서버 InteractionRange, 가로·세로 각각) */
  reactorInRange(x: number, y: number): EventReactor | undefined {
    let best: EventReactor | undefined, bestDistance = Infinity;
    for (const reactor of this.state.full?.reactors ?? []) {
      if (reactor.retired) continue;
      const dx = Math.abs(reactor.x - x), dy = Math.abs(reactor.y - y);
      if (dx > reactor.interactionRange || dy > reactor.interactionRange) continue;
      if (dx + dy < bestDistance) { best = reactor; bestDistance = dx + dy; }
    }
    return best;
  }

  /**
   * 리액터 상호작용. 필요 아이템이 있으면 리액터 근처 바닥에 떨어진 같은 아이템(수량 일치) 중 가장 가까운 것을 쓴다.
   * 결과: "sent" | "missingItem"(필요 아이템 드롭 없음) | "blocked"
   */
  interactReactor(reactor: EventReactor): "sent" | "missingItem" | "blocked" {
    const binding = this.binding(), current = this.state.full;
    if (!binding || !current || reactor.retired || current.instanceGeneration < 1n || this.blocked) return "blocked";
    let drop: WorldDrop | undefined;
    if (reactor.requiredItemId) {
      const fits = this.deps.drops().filter(value => !value.isMesos && value.itemId === reactor.requiredItemId && value.quantity > 0n && value.quantity <= 32767n && (reactor.requiredQuantity === 0 || value.quantity === BigInt(reactor.requiredQuantity)));
      drop = fits.sort((a, b) => Math.abs(a.x - reactor.x) - Math.abs(b.x - reactor.x))[0];
      if (!drop) return "missingItem";
    }
    return this.begin(binding, {
      action: FieldEventAction.Reactor, kind: 0, eventId: this.baseline!.instanceId, instanceGeneration: current.instanceGeneration, stageRevision: reactor.revision,
      actorSlot: reactor.slot, actorGeneration: reactor.actorGeneration, dropId: drop?.dropId ?? EMPTY_EVENT_ID, itemId: drop?.itemId ?? 0, quantity: drop ? Number(drop.quantity) : 0
    }) ? "sent" : "blocked";
  }

  /** 외부 NPC 메뉴(점프 퀘스트·불의 눈·파풀라투스·루디 보너스/보상·넬라). 보이는 메뉴만 고를 수 있다. */
  worldNpcMenus(): WorldNpcAction[] {
    const current = this.state.full, actor = this.focusedNpc();
    if (!current || !actor) return [];
    const npcId = npcIdOf(actor), normal = current.instanceId === EMPTY_EVENT_ID, active = eventActive(current);
    const at = (action: keyof typeof WorldNpcAction) => worldNpcConstants[action].npcId === npcId && worldNpcConstants[action].mapId === current.mapId;
    const menus: WorldNpcAction[] = [];
    if (normal && at("JumpEnter")) menus.push(WorldNpcAction.JumpEnter, WorldNpcAction.EyeExchange);
    if (normal && at("JumpReward")) menus.push(WorldNpcAction.JumpReward);
    if (normal && at("PapRequest")) menus.push(WorldNpcAction.PapRequest);
    if (npcId === worldNpcConstants.LudiBonusExit.npcId && (normal && current.mapId === worldNpcConstants.LudiBonusExit.mapId || active && current.kind === PartyEventKind.ToyCastle && current.mapId === LUDI_BONUS_MAP)) menus.push(WorldNpcAction.LudiBonusExit);
    if (normal && at("LudiPrize")) menus.push(WorldNpcAction.LudiPrize);
    if (npcId === worldNpcConstants.NellaTown.npcId && (active || normal && current.mapId === worldNpcConstants.NellaTown.mapId)) menus.push(WorldNpcAction.NellaTown);
    return menus;
  }

  worldNpc(action: WorldNpcAction): boolean {
    const binding = this.binding(), current = this.state.full, actor = this.focusedNpc();
    if (!binding || !current || !actor || this.blocked || !this.worldNpcMenus().includes(action)) return false;
    // 진행 중 이벤트 안의 루디 보너스 출구·넬라는 이벤트 퇴장으로 보낸다(서버 계약).
    const bonus = action === WorldNpcAction.LudiBonusExit && current.kind === PartyEventKind.ToyCastle && current.mapId === LUDI_BONUS_MAP && eventActive(current);
    const nellaLeave = action === WorldNpcAction.NellaTown && eventActive(current);
    const leave = bonus || nellaLeave;
    return this.begin(binding, {
      action: leave ? FieldEventAction.Leave : FieldEventAction.WorldNpc, kind: leave ? current.kind : 0, eventId: leave ? current.eventId : EMPTY_EVENT_ID,
      instanceGeneration: leave ? current.instanceGeneration : 0n, stageRevision: leave ? current.stageRevision : 0n,
      actorSlot: actor.slot, actorGeneration: actor.generation, answer: bonus ? 1 : nellaLeave ? 0 : action
    });
  }

  /** 포커스 NPC가 이 노선의 티켓 판매·승선 NPC인 노선 */
  boatRoutesOfFocus(): EventBoat[] {
    const actor = this.focusedNpc();
    return actor ? this.state.full?.boats.filter(route => route.ticketNpcSlot === actor.slot && route.ticketNpcGeneration === actor.generation || route.boardingNpcSlot === actor.slot && route.boardingNpcGeneration === actor.generation) ?? [] : [];
  }

  boat(routeId: string, action: FieldEventAction.BuyBoatTicket | FieldEventAction.BoardBoat): boolean {
    const binding = this.binding(), current = this.state.full, route = current?.boats.find(boat => boat.routeId === routeId);
    if (!binding || !current || current.instanceId !== EMPTY_EVENT_ID || !route || this.blocked) return false;
    const ticket = action === FieldEventAction.BuyBoatTicket;
    const slot = ticket ? route.ticketNpcSlot : route.boardingNpcSlot, generation = ticket ? route.ticketNpcGeneration : route.boardingNpcGeneration;
    if (!this.deps.actors().some(actor => actor.kind === 2 && actor.slot === slot && actor.generation === generation) || !ticket && !route.boardingAllowed) return false;
    return this.begin(binding, { action, kind: 0, eventId: EMPTY_EVENT_ID, actorSlot: slot, actorGeneration: generation, routeId });
  }

  /** 개인 보상 버튼 표시 조건(서버 EventPersonalRewardRepository와 같은 맵·역할) */
  personalRewards(): { kind: PersonalRewardKind; enabled: boolean }[] {
    const current = this.state.full, actor = this.focusedNpc();
    if (!current || !eventActive(current)) return [];
    const leader = current.leaderCharacterId === this.characterId;
    const stageNpc = Boolean(actor && npcIdOf(actor) === this.rules.stageNpc(current.kind, current.mapId));
    const out: { kind: PersonalRewardKind; enabled: boolean }[] = [];
    if (current.kind === PartyEventKind.Alley && current.mapId === PERSONAL_REWARD_MAPS.kerningCoupon && !leader)
      out.push({ kind: PersonalRewardKind.CouponPass, enabled: stageNpc && Boolean(current.question) && !current.questionCompleted });
    if (current.kind === PartyEventKind.Alley && current.mapId === PERSONAL_REWARD_MAPS.kerningPrize)
      out.push({ kind: PersonalRewardKind.AlleyPrize, enabled: stageNpc && current.clearedMaps.includes(PERSONAL_REWARD_MAPS.kerningPrize) });
    if (current.kind === PartyEventKind.AbandonedMine && current.mapId === PERSONAL_REWARD_MAPS.zakumExchange)
      out.push({ kind: PersonalRewardKind.MineKeys, enabled: stageNpc }, { kind: PersonalRewardKind.MineDocuments, enabled: stageNpc });
    return out;
  }

  /** 단계 확인 버튼: 파티장 + 현재 단계 NPC. 폐광·발록·번호상자 단계는 NPC 확인이 없다. */
  stageCheck(): { visible: boolean; enabled: boolean } {
    const current = this.state.full, actor = this.focusedNpc();
    const visible = eventActive(current) && current!.kind !== PartyEventKind.AbandonedMine && current!.kind !== PartyEventKind.ShadowLordEasy && !(current!.kind === PartyEventKind.ToyCastle && current!.mapId === LUDI_BOX.mapId);
    const enabled = visible && current!.leaderCharacterId === this.characterId && Boolean(actor && npcIdOf(actor) === this.rules.stageNpc(current!.kind, current!.mapId));
    return { visible, enabled };
  }

  get isLeader(): boolean { return this.state.full?.leaderCharacterId === this.characterId; }

  requestFull(): void {
    const binding = this.binding(); if (!binding) return;
    this.nextPoll = performance.now() + 2000;
    this.send.request(binding, this.pendingValue?.intent.operationId ?? EMPTY_EVENT_ID);
  }

  retry(): void {
    const binding = this.binding(), pending = this.pendingValue;
    if (!binding || !pending?.notFound || this.conflict || !this.deps.assetsReady()) return;
    pending.notFound = false; pending.reply = undefined;
    this.send.use(binding, Object.assign(new EventIntent(), pending.intent)); this.nextPoll = performance.now() + 2000; this.refresh();
  }

  cancel(): void {
    if (!this.pendingValue?.notFound) return;
    this.unresolved.delete(this.characterId); this.pendingValue = undefined; this.refresh();
  }

  // ---- 내부 ----

  private binding(): CommandBinding | undefined {
    const key = this.baseline;
    return key && this.generation > 0n && !this.suspended ? { mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.generation } : undefined;
  }

  private begin(binding: CommandBinding, fields: Partial<EventIntent>): boolean {
    const intent = Object.assign(new EventIntent(), { operationId: crypto.randomUUID(), routeId: "", dropId: EMPTY_EVENT_ID, eventId: EMPTY_EVENT_ID }, fields);
    this.pendingValue = { intent: Object.freeze(intent) as EventIntent };
    this.unresolved.set(this.characterId, this.pendingValue);
    this.refresh();
    this.send.use(binding, intent);
    return true;
  }

  private finish(): void {
    const pending = this.pendingValue, reply = pending?.reply;
    if (!pending || !reply) return;
    if (reply.accepted && (this.state.full?.lastOperationId !== pending.intent.operationId || !this.deps.assetsReady() || this.deps.inventory()?.operationId !== pending.intent.operationId)) return;
    this.unresolved.delete(this.characterId); this.pendingValue = undefined;
    this.notify({ key: reply.accepted ? "committed" : "rejected", code: reply.code ?? "", accepted: reply.accepted, value: pending.intent.action });
  }

  private refresh(): void {
    const pending = this.pendingValue;
    this.publish({ ...this.state, pending: pending?.intent, pendingState: !pending ? "none" : pending.notFound ? "notFound" : "waiting" });
  }
}
