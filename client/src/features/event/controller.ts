import type { ContentPreview } from "../../content";
import { EventIntent } from "../../generated/protocol/EventIntent";
import { EventFull } from "../../generated/protocol/EventFull";
import { EventResult } from "../../generated/protocol/EventResult";
import type { ActorProjection, MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
import type { WorldDrop } from "../world/combatProjection";
import { EventView } from "./view";
import { emptyEventId, eventActive, eventEntryKind, isEventNpc, FieldEventAction, PersonalRewardKind, WorldNpcAction, type EventBinding, type FieldEventState, type EventNpc } from "./types";

interface PendingEvent { intent: Readonly<EventIntent>; reply?: EventResult; notFound?: boolean }
const guid = (value: string): boolean => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export class EventController {
  private readonly view: EventView;
  private baseline?: MapBaseline;
  private actors: ActorProjection[] = [];
  private generation = 0n;
  private characterId = "";
  private current?: FieldEventState;
  private pending?: PendingEvent;
  private lastResult?: EventResult;
  private readonly unresolved = new Map<string, PendingEvent>();
  private inventory?: InventorySnapshot;
  private drops: WorldDrop[] = [];
  private dropsStamp = "";
  private readonly bossIds = new Set<number>();
  private assetsReady = false;
  private suspended = true;
  private conflict = true;
  private nextPoll = 0;
  private timer: ReturnType<typeof setInterval>;
  constructor(host: HTMLElement, private readonly content: () => ContentPreview | undefined,
    private readonly send: (binding: EventBinding, intent: EventIntent) => void,
    private readonly request: (binding: EventBinding, pendingOperationId: string) => void,
    private readonly changed: () => void,
    combatRules: () => Promise<{ mobs: { mobId: number; isBoss: boolean }[] }> = () => fetch("/api/content/rules/combat").then(response => { if (!response.ok) throw new Error("combat_rules_unavailable"); return response.json(); })) {
    this.view = new EventView(host, (action, reward) => this.submit(action, reward), () => this.requestFull(), () => this.requestFull(), () => this.retry(), () => this.cancel(), mapId => this.content()?.maps.find(map => map.mapId === mapId)?.name ?? `맵 ${mapId}`, () => this.interactReactor(), action => this.worldNpc(action), (route, action) => this.boat(route, action));
    void combatRules().then(rules => {
      for (const mob of rules.mobs) if (mob.isBoss && Number.isInteger(mob.mobId)) this.bossIds.add(mob.mobId); this.refresh();
    }).catch(() => this.view.status("보스 분류를 불러오지 못했다. 현재 맵의 몬스터 HP를 확인한다."));
    this.timer = setInterval(() => {
      this.view.countdown(this.current);
      if (this.binding() && performance.now() >= this.nextPoll) this.requestFull();
    }, 500);
    this.refresh();
  }
  session(generation: bigint, characterId: string): void {
    this.clear(); this.generation = generation; this.characterId = characterId; this.pending = this.unresolved.get(characterId);
    this.suspended = false; this.nextPoll = 0; this.refresh();
  }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void {
    const next = loading ? undefined : baseline;
    if (next?.baselineId !== this.baseline?.baselineId || next?.ownerEpoch !== this.baseline?.ownerEpoch || next?.mapId !== this.baseline?.mapId || next?.instanceId !== this.baseline?.instanceId) {
      this.current = undefined; this.nextPoll = 0;
    }
    this.baseline = next; this.actors = loading ? [] : actors; this.refresh();
  }
  assets(snapshot: InventorySnapshot | undefined, ready: boolean): void { this.inventory = snapshot; this.assetsReady = ready; this.finish(); this.refresh(); }
  setAssetsReady(ready: boolean): void { if (this.assetsReady === ready) return; this.assetsReady = ready; this.finish(); this.refresh(); }
  setConflict(conflict: boolean): void { if (this.conflict === conflict) return; this.conflict = conflict; this.refresh(); }
  pause(): void { this.suspended = true; this.refresh(); }
  resume(): void { this.suspended = false; this.nextPoll = 0; this.refresh(); }
  get ownPending(): boolean { return Boolean(this.pending); }
  get fullState(): FieldEventState | undefined { return this.current; }
  groundDrops(drops: WorldDrop[]): void {
    const stamp = JSON.stringify(drops, (_, value) => typeof value === "bigint" ? String(value) : value); if (stamp === this.dropsStamp) return;
    this.dropsStamp = stamp; this.drops = drops; this.refresh();
  }
  clear(): void {
    this.baseline = undefined; this.actors = []; this.current = undefined; this.pending = undefined; this.inventory = undefined; this.assetsReady = false;
    this.lastResult = undefined; this.drops = []; this.dropsStamp = ""; this.suspended = true; this.nextPoll = 0; this.refresh();
  }
  private binding(): EventBinding | undefined {
    const key = this.baseline; return key && this.generation > 0n && !this.suspended ? { mapId: key.mapId, baselineId: key.baselineId, ownerEpoch: key.ownerEpoch, sessionGeneration: this.generation } : undefined;
  }
  full(value: EventFull): void {
    const key = this.baseline;
    if (!key || value.worldId !== key.worldId || value.channelId !== key.channelId || value.mapId !== key.mapId || value.instanceId !== key.instanceId || value.baselineId !== key.baselineId || value.ownerEpoch !== key.ownerEpoch || value.sessionGeneration !== this.generation) return;
    if (typeof value.status !== "string" || typeof value.question !== "string" || !guid(value.eventId) || !guid(value.lastOperationId) || !guid(value.leaderCharacterId) ||
      !value.participants || value.participants.length > 6 || value.participants.some(member => !member || !guid(member.characterId) || typeof member.name !== "string") ||
      !value.clearedMaps || value.clearedMaps.length > 64 || new Set(value.clearedMaps).size !== value.clearedMaps.length || value.clearedMaps.some(map => !Number.isInteger(map) || map <= 0) ||
      !value.reactors || value.reactors.length > 128 || value.reactors.some(reactor => !reactor || reactor.slot < 1 || reactor.actorGeneration < 1 || reactor.revision < 1n || reactor.requiredItemId < 0 || reactor.requiredQuantity < 0 || reactor.requiredQuantity > 32767 || reactor.interactionRange < 1 || reactor.interactionRange > 200) || !value.boats || value.boats.length > 64 || value.boats.some(boat => !boat || typeof boat.routeId !== "string" || typeof boat.state !== "string")) throw new Error("이벤트의 참가자·단계·리액터·배 상태가 유효하지 않다.");
    if (value.eventId !== emptyEventId && (value.instanceGeneration < 1n || value.stageRevision < 1n)) throw new Error("이벤트 generation 또는 단계 revision이 유효하지 않다.");
    if (new Set(value.participants.map(member => member!.characterId)).size !== value.participants.length) throw new Error("이벤트 참가자가 중복된다.");
    if (this.current?.eventId === value.eventId && (value.instanceGeneration < this.current.instanceGeneration || value.instanceGeneration === this.current.instanceGeneration && value.stageRevision < this.current.stageRevision)) return;
    this.current = { ...value, status: value.status, question: value.question, clearedMaps: [...value.clearedMaps], participants: value.participants.map(member => ({ ...member!, name: member!.name! })),
      reactors: value.reactors.map(reactor => ({ ...reactor! })), boats: value.boats.map(boat => ({ ...boat!, routeId: boat!.routeId!, state: boat!.state! })) };
    this.finish(); this.refresh();
  }
  result(value: EventResult): void {
    if (value.operationId !== this.pending?.intent.operationId) return;
    if (typeof value.code !== "string" || !guid(value.eventId)) throw new Error("이벤트 결과의 식별자 또는 문자열이 유효하지 않다.");
    this.lastResult = value;
    if (!value.accepted && value.code === "event_operation_not_found") {
      this.pending!.notFound = true; this.pending!.reply = undefined;
      this.view.status("확정 기록이 없다. 원래 요청을 재전송하거나 미확정 요청을 취소한다."); this.refresh(); return;
    }
    this.pending!.notFound = false;
    if (!value.accepted && ["Pending", "event_busy", "event_members_busy", "event_unavailable", "event_io_busy", "reactor_busy"].includes(value.code)) {
      this.view.status(value.code === "Pending" ? "이벤트 작업 확정을 기다리는 중이다." : this.explain(value.code)); this.nextPoll = 0; this.refresh(); return;
    }
    this.pending!.reply = value;
    this.view.status(value.accepted ? "이벤트 결과와 현재 자산 상태를 확인하는 중이다." : this.explain(value.code));
    this.finish(); this.nextPoll = 0; this.refresh();
  }
  openNpc(actor: ActorProjection): boolean {
    if (actor.kind === 2 && this.current?.boats.some(boat => boat.ticketNpcSlot === actor.slot && boat.ticketNpcGeneration === actor.generation || boat.boardingNpcSlot === actor.slot && boat.boardingNpcGeneration === actor.generation)) {
      this.view.focusNpc(`${actor.slot}:${actor.generation}`); this.view.status("현재 NPC의 노선을 확인하고 티켓 구매 또는 승선을 선택한다."); return true;
    }
    const npcId = Number(actor.contentId.split(":")[1]); if (actor.kind !== 2 || !isEventNpc(npcId)) return false;
    this.view.focusNpc(`${actor.slot}:${actor.generation}`);
    if (eventEntryKind(npcId) !== undefined && npcId !== 2030008 && !eventActive(this.current)) this.submit(FieldEventAction.Enter);
    else this.view.status(this.current?.question || (npcId === 2030008 ? "폐광 파티 퀘스트·점프 퀘스트·재료 교환 중 하나를 선택한다." : "현재 NPC의 단계·보상·입장·퇴장을 선택한다."));
    return true;
  }
  private npcs(): EventNpc[] {
    return this.actors.filter(actor => actor.kind === 2 && actor.contentId.startsWith("npc:") && (isEventNpc(Number(actor.contentId.slice(4))) || this.current?.boats.some(boat => boat.ticketNpcSlot === actor.slot && boat.ticketNpcGeneration === actor.generation || boat.boardingNpcSlot === actor.slot && boat.boardingNpcGeneration === actor.generation)))
      .map(actor => ({ value: `${actor.slot}:${actor.generation}`, name: actor.name, templateId: Number(actor.contentId.slice(4)), entryKind: eventEntryKind(Number(actor.contentId.slice(4))) }));
  }
  private submit(action: FieldEventAction, reward = PersonalRewardKind.CouponPass): void {
    const binding = this.binding(), actor = this.actors.find(actor => `${actor.slot}:${actor.generation}` === this.view.npcValue), current = this.current;
    if (!binding || this.pending || this.conflict || !this.assetsReady || !current || !this.inventory || this.inventory.stats.hp <= 0) { this.view.status("현재 맵과 자산 상태를 확인한 뒤 이벤트를 선택한다."); return; }
    if (action !== FieldEventAction.Leave && (!actor || !isEventNpc(Number(actor.contentId.slice(4))))) { this.view.status("현재 맵의 이벤트 NPC를 선택한다."); return; }
    const intent = new EventIntent(); intent.operationId = crypto.randomUUID(); intent.action = action;
    intent.kind = action === FieldEventAction.Enter ? eventEntryKind(Number(actor!.contentId.slice(4))) ?? -1 : current.kind;
    if (intent.kind < 0 || action !== FieldEventAction.Enter && !eventActive(current)) return;
    intent.eventId = action === FieldEventAction.Enter ? emptyEventId : current.eventId;
    intent.instanceGeneration = action === FieldEventAction.Enter ? 0n : current.instanceGeneration; intent.stageRevision = action === FieldEventAction.Enter ? 0n : current.stageRevision;
    intent.actorSlot = actor?.slot ?? 0; intent.actorGeneration = actor?.generation ?? 0; intent.answer = action === FieldEventAction.PersonalReward ? reward : 0;
    intent.dropId = emptyEventId; intent.itemId = 0; intent.quantity = 0; intent.routeId = "";
    this.begin(binding, intent);
  }
  boxPortal(portalId: string): void {
    const binding=this.binding(), current=this.current;
    if(!binding || !current || !eventActive(current) || current.kind!==1 || binding.mapId!==922010600 || this.pending || this.conflict || !this.assetsReady || !this.inventory || this.inventory.stats.hp<=0) return;
    if(!this.content()?.maps.find(map=>map.mapId===binding.mapId)?.portals.some(portal=>portal.id===portalId&&portal.kind==="event-box"))return;
    this.begin(binding,Object.assign(new EventIntent(),{operationId:crypto.randomUUID(),action:FieldEventAction.BoxPortal,kind:current.kind,eventId:current.eventId,
      instanceGeneration:current.instanceGeneration,stageRevision:current.stageRevision,actorSlot:0,actorGeneration:0,answer:0,dropId:emptyEventId,itemId:0,quantity:0,routeId:portalId}));
  }
  private interactReactor(): void {
    const binding = this.binding(), current = this.current, reactor = current?.reactors.find(value => `${value.slot}:${value.actorGeneration}` === this.view.reactorValue);
    if (!binding || !current || !reactor || reactor.retired || current.instanceGeneration < 1n || this.pending || this.conflict || !this.assetsReady || !this.inventory || this.inventory.stats.hp <= 0) return;
    const drop = reactor.requiredItemId ? this.drops.find(value => value.dropId === this.view.reactorDropValue && !value.isMesos && value.itemId === reactor.requiredItemId && value.quantity > 0n && value.quantity <= 32767n && (reactor.requiredQuantity === 0 || value.quantity === BigInt(reactor.requiredQuantity))) : undefined;
    if (reactor.requiredItemId && !drop) { this.view.status("리액터가 요구하는 실제 바닥 아이템과 수량을 선택한다."); return; }
    const intent = Object.assign(new EventIntent(), { operationId: crypto.randomUUID(), action: FieldEventAction.Reactor, kind: 0, eventId: this.baseline!.instanceId,
      instanceGeneration: current.instanceGeneration, stageRevision: reactor.revision, actorSlot: reactor.slot, actorGeneration: reactor.actorGeneration,
      answer: 0, dropId: drop?.dropId ?? emptyEventId, itemId: drop?.itemId ?? 0, quantity: drop ? Number(drop.quantity) : 0, routeId: "" });
    this.begin(binding, intent);
  }
  private worldNpc(action: WorldNpcAction): void {
    const binding = this.binding(), current = this.current, actor = this.actors.find(actor => `${actor.slot}:${actor.generation}` === this.view.npcValue);
    if (!binding || !current || !actor || actor.kind !== 2 || this.pending || this.conflict || !this.assetsReady || !this.inventory || this.inventory.stats.hp <= 0) return;
    const npcId = Number(actor.contentId.slice(4));
    const bonus = action === WorldNpcAction.LudiBonusExit && npcId === 2040045 && current.kind === 1 && current.mapId === 922011000 && eventActive(current);
    const nellaLeave = action === WorldNpcAction.NellaTown && npcId === 9020002 && eventActive(current);
    const normal = current.instanceId === emptyEventId;
    const valid = normal && (action === WorldNpcAction.JumpEnter || action === WorldNpcAction.EyeExchange ? npcId === 2030008 && current.mapId === 211042300 :
      action === WorldNpcAction.JumpReward ? npcId === 2032003 && current.mapId === 280020000 :
      action === WorldNpcAction.PapRequest ? npcId === 2041024 && current.mapId === 220080000 :
      action === WorldNpcAction.LudiPrize ? npcId === 9103003 && current.mapId === 922011100 :
      action === WorldNpcAction.NellaTown ? npcId === 9020002 && current.mapId === 103000890 :
      action === WorldNpcAction.LudiBonusExit && npcId === 2040045 && current.mapId === 922011100);
    if (!bonus && !nellaLeave && !valid) { this.view.status("현재 맵과 NPC에서 이용할 수 있는 메뉴를 선택한다."); return; }
    const eventLeave = bonus || nellaLeave;
    const intent = Object.assign(new EventIntent(), { operationId: crypto.randomUUID(), action: eventLeave ? FieldEventAction.Leave : FieldEventAction.WorldNpc,
      kind: eventLeave ? current.kind : 0, eventId: eventLeave ? current.eventId : emptyEventId, instanceGeneration: eventLeave ? current.instanceGeneration : 0n,
      stageRevision: eventLeave ? current.stageRevision : 0n, actorSlot: actor.slot, actorGeneration: actor.generation, answer: bonus ? 1 : nellaLeave ? 0 : action,
      dropId: emptyEventId, itemId: 0, quantity: 0, routeId: "" });
    this.begin(binding, intent);
  }
  private begin(binding: EventBinding, intent: EventIntent): void {
    this.pending = { intent: Object.freeze(intent) }; this.unresolved.set(this.characterId, this.pending); this.view.status("이벤트 작업의 서버 확정을 기다리는 중이다."); this.refresh(); this.send(binding, intent);
  }
  private boat(routeId: string, action: FieldEventAction.BuyBoatTicket | FieldEventAction.BoardBoat): void {
    const binding = this.binding(), current = this.current, route = current?.boats.find(boat => boat.routeId === routeId);
    if (!binding || !current || current.instanceId !== emptyEventId || !route || this.pending || this.conflict || !this.assetsReady || !this.inventory || this.inventory.stats.hp <= 0) return;
    const slot = action === FieldEventAction.BuyBoatTicket ? route.ticketNpcSlot : route.boardingNpcSlot;
    const generation = action === FieldEventAction.BuyBoatTicket ? route.ticketNpcGeneration : route.boardingNpcGeneration;
    if (!this.actors.some(actor => actor.kind === 2 && actor.slot === slot && actor.generation === generation) || action === FieldEventAction.BoardBoat && !route.boardingAllowed) return;
    this.begin(binding, Object.assign(new EventIntent(), { operationId: crypto.randomUUID(), action, kind: 0, eventId: emptyEventId, instanceGeneration: 0n, stageRevision: 0n,
      actorSlot: slot, actorGeneration: generation, answer: 0, dropId: emptyEventId, itemId: 0, quantity: 0, routeId }));
  }
  requestFull(): void {
    const binding = this.binding(); if (!binding) return;
    this.nextPoll = performance.now() + 2000; this.request(binding, this.pending?.intent.operationId ?? emptyEventId);
  }
  private retry(): void {
    const binding = this.binding(); if (!binding || !this.pending?.notFound || this.conflict || !this.assetsReady) return;
    this.pending.notFound = false; this.pending.reply = undefined; this.view.status("같은 ID와 내용의 원래 이벤트 요청을 다시 보낸다.");
    this.send(binding, Object.assign(new EventIntent(), this.pending.intent)); this.nextPoll = performance.now() + 2000; this.refresh();
  }
  private cancel(): void {
    if (!this.pending?.notFound) return; this.unresolved.delete(this.characterId); this.pending = undefined;
    this.view.status("확정 기록이 없는 원래 요청을 취소했다. 현재 상태에서 다시 선택한다."); this.refresh();
  }
  private finish(): void {
    const pending = this.pending, reply = pending?.reply;
    if (!pending || !reply) return;
    if (reply.accepted && (!this.current || this.current.lastOperationId !== pending.intent.operationId || !this.assetsReady || this.inventory?.operationId !== pending.intent.operationId)) return;
    this.unresolved.delete(this.characterId); this.pending = undefined;
    this.view.status(reply.accepted ? this.success(reply.code!) : this.explain(reply.code!));
  }
  private refresh(): void {
    this.view.render({ state: this.current, characterId: this.characterId, npcs: this.npcs(), blocked: !this.binding() || !this.current || !this.assetsReady || this.conflict || Boolean(this.pending) || !this.inventory || this.inventory.stats.hp <= 0,
      pending: Boolean(this.pending), canQuery: Boolean(this.binding()), canRetry: Boolean(this.pending?.notFound && !this.conflict && this.assetsReady), items: this.inventory?.items ?? [], drops: this.drops,
      bosses: this.actors.filter(actor => actor.kind === 3 && this.bossIds.has(Number(actor.contentId.split(":")[1])) && typeof actor.hp === "number" && typeof actor.maxHp === "number" && actor.maxHp > 0).map(actor => ({ slot: actor.slot, generation: actor.generation, name: actor.name, hp: actor.hp!, maxHp: actor.maxHp! })),
      gates: this.content()?.maps.find(map => map.mapId === this.baseline?.mapId)?.portals.filter(portal => portal.kind === "event").map(portal => ({ id: portal.id, targetMapId: portal.targetMapId })) ?? [] });
    if (import.meta.env.MODE === "verification") Object.assign(window, { sirupSagaEvent: { full: this.current, pending: this.pending?.intent, lastResult: this.lastResult, assetsReady: this.assetsReady, suspended: this.suspended, conflict: this.conflict, drops: this.drops } });
    this.changed();
  }
  private success(code: string): string {
    return ({ Started: "파티 퀘스트 입장을 확정했다.", StageCleared: "현재 단계 통과와 보상을 확정했다.", StageAlreadyCleared: "이미 통과한 단계다. 보상을 다시 지급하지 않았다.", PersonalRewardClaimed: "개인 보상을 확정했다.", PersonalRewardAlreadyClaimed: "이미 받은 개인 보상이다.", Left: "이벤트 퇴장을 확정했다.", JumpEntered: "폐광 점프 퀘스트 입장을 확정했다.", EyeExchanged: "재료를 불의 눈 5개로 교환했다.", JumpRewarded: "점프 퀘스트 보상과 퇴장을 확정했다.", JumpAlreadyRewarded: "용암의 숨결을 보유하고 있어 추가 지급 없이 퇴장했다.", PapQuestStarted: "시계 마왕 준비 퀘스트를 시작했다.", PapPieceRequested: "시계 마왕 조각 퀘스트와 이동을 확정했다.", TicketPurchased: "선택 노선의 티켓 1개를 구매했다.", BoatBoarded: "티켓 1개를 소비하고 승선을 확정했다.", BoatDeparted: "배가 출항했다.", BoatArrived: "배가 목적지에 도착했다.", LudiBonusExited: "장난감 성 통행증과 열쇠를 정리하고 퇴장했다." } as Record<string, string>)[code] ?? "이벤트 작업을 확정했다.";
  }
  private explain(code: string): string {
    const messages: Record<string, string> = { event_unavailable: "현재 이벤트를 이용할 수 없다. 상태를 다시 확인한다.", event_busy: "다른 자산 작업 확정을 기다린다.", event_members_busy: "파티원의 입장과 자산 작업 확정을 기다린다.", event_io_busy: "이벤트 결과 확인이 지연됐다. 원래 요청을 조회한다.",
      event_leader_required: "파티장만 입장하거나 단계를 확인할 수 있다.", event_party_size: "이벤트의 필요한 파티 인원을 확인한다.", event_party_level: "파티원의 입장 레벨 조건을 확인한다.", event_party_location: "파티원이 같은 채널과 맵에 모인 뒤 입장한다.", event_npc_out_of_range: "현재 단계의 이벤트 NPC 가까이 이동한다.", event_entry_invalid: "입장 NPC와 현재 맵을 확인한다.",
      event_checkpoint_changed: "이벤트 단계가 바뀌었다. 최신 상태를 확인한다.", event_generation_changed: "이벤트 입장 상태가 바뀌었다. 현재 상태를 확인한다.", event_revision_changed: "단계 조건이 바뀌었다. 현재 상태를 확인한다.", event_expired: "이벤트가 종료됐다. 같은 채널의 퇴장 확정을 기다린다.", event_portal_locked: "현재 단계의 조건을 먼저 충족한다.", event_puzzle_wrong: "파티원의 발판 위치가 단계 조건과 다르다.", event_question_unavailable: "개인 질문을 받을 수 있는 단계와 파티원 조건을 확인한다.", event_stage_items_missing: "필요한 이벤트 아이템이 부족하다.", inventory_full: "가방을 비운 뒤 보상을 받는다.", event_final_stage_required: "마지막 단계를 먼저 통과한다." };
    Object.assign(messages, { world_npc_level_required: "NPC 메뉴의 레벨 조건을 충족하지 못했다.", world_npc_items_missing: "불의 눈 교환에는 불의 원석 1개·용암의 숨결 1개·좀비의 잃어버린 어금니 30개가 필요하다.", world_npc_quest_prerequisite: "시계 마왕 준비 퀘스트의 선행 조건을 먼저 완료한다.", world_npc_branch_invalid: "현재 맵과 NPC의 메뉴 조건을 확인한다.", boat_boarding_closed: "현재 승선 시간이 아니다. 노선의 다음 출발 시각을 확인한다.", boat_ticket_missing: "해당 노선의 티켓을 먼저 구매한다.", boat_mesos_missing: "티켓 가격만큼의 메소가 부족하다.", boat_passenger_active: "현재 승선한 배의 도착을 기다린다.", boat_ticket_npc: "현재 노선의 티켓 판매 NPC를 선택한다.", boat_boarding_npc: "현재 승강장의 탑승 NPC를 선택한다." });
    return messages[code] ?? `이벤트 작업을 완료하지 못했다. ${code}다.`;
  }
}
