import type { ActorProjection, MapBaseline } from "../../../features/world/projection";
import type { InventorySnapshot } from "../../../features/inventory/projection";
import { AbilityProjection } from "../../../features/ability/projection";
import { AbilityAction, emptyGuid, type AbilityEventPart, type AbilityFullPart, type AbilityIntent, type AbilityReply, type AbilityRulePack, type AbilitySnapshot } from "../../../features/ability/types";
import type { ContentStore } from "../ContentStore";
import { PendingOperations } from "../PendingOperation";
import { StoreBase } from "../Store";
import type { AssetLock } from "../conflicts";

export interface AbilityBinding { mapId: number; baselineId: bigint; ownerEpoch: bigint; sessionGeneration: bigint }
export interface AbilitySender {
  use(value: AbilityBinding & { intent: AbilityIntent }): void;
  query(value: AbilityBinding & { intent: AbilityIntent }): void;
  full(value: AbilityBinding): void;
}
export interface AbilityState {
  snapshot: AbilitySnapshot | undefined;
  displayed: AbilitySnapshot | undefined;
  inventory: InventorySnapshot | undefined;
  rules: AbilityRulePack | undefined;
  baseline: MapBaseline | undefined;
  actors: ActorProjection[];
  blocked: boolean;
  queryVisible: boolean;
  retryVisible: boolean;
  pending: Readonly<AbilityIntent> | undefined;
  lastResult: AbilityReply | undefined;
  loading: boolean;
  ownPending: boolean;
  suspended: boolean;
  conflict: boolean;
  presentationId: string | undefined;
  /** clear()가 호출되어 화면 입력을 비워야 한다. */
  cleared: number;
}

/** 능력치·스킬·버프 상태, 스킬 사용 대기와 효과 이벤트 순서를 담당한다. DOM을 다루지 않는다. */
export class AbilityStore extends StoreBase<AbilityState> {
  private readonly projection: AbilityProjection;
  private readonly ops = new PendingOperations<Readonly<AbilityIntent>, AbilityReply>();
  private baseline: MapBaseline | undefined;
  private actors: ActorProjection[] = [];
  private generation = 0n;
  private characterId = "";
  private inventory: InventorySnapshot | undefined;
  private displayedInventory: InventorySnapshot | undefined;
  private snapshot: AbilitySnapshot | undefined;
  private displayed: AbilitySnapshot | undefined;
  private rules: AbilityRulePack | undefined;
  private loading = true;
  private suspended = true;
  private conflict = false;
  private readonly displayedByCharacter = new Map<string, AbilitySnapshot>();
  private readonly events = new Set<string>();
  private readonly pendingEvents = new Map<string, AbilityEventPart>();
  private lastResult: AbilityReply | undefined;
  private castSequence = 0n;
  private disposed = false;
  private clears = 0;

  constructor(content: ContentStore, private readonly send: AbilitySender, private readonly effect: (value: AbilityEventPart) => void) {
    super(emptyState());
    this.projection = new AbilityProjection((snapshot, loading) => {
      this.snapshot = snapshot; this.loading = loading; if (snapshot) this.castSequence = this.castSequence > snapshot.lastCastSequence ? this.castSequence : snapshot.lastCastSequence;
      this.finish(); this.refresh();
      const pending = this.ops.current;
      if (snapshot && !loading && pending?.sent && pending.recovery && !pending.result && pending.queries === 0) this.query();
    }, () => { const key = this.binding(); if (key && !this.suspended) this.send.full(key); });
    void content.rules<AbilityRulePack>("abilities").then(rules => {
      if (this.disposed) return;
      if (!rules.ruleVersion || !rules.jobLineage || !Array.isArray(rules.skills)) throw new Error("능력 규칙 계약이 없다.");
      this.rules = rules; this.refresh();
    }).catch(() => { if (!this.disposed) this.notify({ key: "rulesFailed" }); });
  }

  session(generation: bigint, characterId: string): void {
    this.clear(); this.generation = generation; this.characterId = characterId; this.suspended = false; this.castSequence = 0n;
    this.ops.restore(characterId, true); this.displayed = this.displayedByCharacter.get(characterId);
    this.projection.session(generation, characterId); this.refresh();
  }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void {
    const changed = baseline?.baselineId !== this.baseline?.baselineId || baseline?.ownerEpoch !== this.baseline?.ownerEpoch || baseline?.mapId !== this.baseline?.mapId;
    if (changed) {
      this.events.clear();
      this.pendingEvents.clear();
      const pending = this.ops.current;
      if (pending) { pending.result = undefined; pending.queries = 0; pending.recovery = true; this.ops.disarm(); }
      if (!baseline || this.baseline && (this.baseline.mapId !== baseline.mapId || this.baseline.ownerEpoch !== baseline.ownerEpoch || this.baseline.contentHash !== baseline.contentHash)) this.displayed = undefined;
    }
    this.baseline = baseline; this.actors = actors; this.projection.project(baseline, loading); this.refresh();
  }
  assets(snapshot: InventorySnapshot | undefined, displayed: InventorySnapshot | undefined, ready: boolean): void { this.inventory = snapshot; this.displayedInventory = displayed; this.projection.assets(snapshot, ready); this.refresh(); }
  full(value: AbilityFullPart): void { this.projection.full(value); }
  result(value: AbilityReply): void {
    const pending = this.ops.current;
    if (!this.projection.matches(value) || value.operationId !== pending?.intent.operationId || value.action !== pending.intent.action) return;
    if (!["Committed", "Rejected", "NotFound", "Pending"].includes(value.status) || value.accepted !== (value.status === "Committed")) throw new Error("능력 결과 계약이 잘못되었다.");
    this.lastResult = value; this.ops.record(value); this.ops.disarm(); this.finish();
    this.notify(value.status === "Committed" ? { key: "committed" } : value.status === "Pending" ? { key: "pending" } : value.status === "NotFound" ? { key: "notFound" } : { key: "rejected", code: value.code });
    if (this.ops.current && value.status !== "NotFound") this.arm(); this.refresh();
  }
  event(value: AbilityEventPart): void {
    if (!this.projection.matches(value) || this.suspended || this.events.has(value.operationId) || !this.actors.some(actor => actor.slot === value.sourceSlot && actor.generation === value.sourceGeneration)) return;
    if (this.ops.current?.intent.operationId === value.operationId) { this.pendingEvents.set(value.operationId, value); return; }
    this.events.add(value.operationId); if (this.events.size > 256) this.events.delete(this.events.values().next().value!); this.effect(value);
  }
  setConflict(value: boolean): void { if (this.conflict !== value) { this.conflict = value; this.refresh(); } }
  pause(): void { this.suspended = true; this.ops.disarm(); this.refresh(); }
  resume(): void { this.suspended = false; this.refresh(); if (this.ops.current) this.query(); }
  get ownPending(): boolean { return Boolean(this.ops.current); }
  busyKinds(): Set<AssetLock> { return this.ownPending ? new Set<AssetLock>(["ability"]) : new Set(); }
  get ready(): boolean { return Boolean(this.snapshot) && !this.loading; }
  get displayedSnapshot(): AbilitySnapshot | undefined { return this.displayed; }
  dispose(): void { this.clear(); this.disposed = true; }
  clear(): void {
    this.ops.disarm(); this.suspended = true; this.baseline = undefined; this.actors = []; this.ops.detach(); this.inventory = undefined; this.displayedInventory = undefined;
    this.displayed = undefined; this.snapshot = undefined; this.lastResult = undefined; this.loading = true; this.events.clear(); this.pendingEvents.clear();
    this.projection?.clear(); this.clears++; this.refresh();
  }

  /** 능력 작업을 보낸다. 보냈으면 OperationId(S2 스킬 효과의 AttackId와 같다), 막혔으면 undefined다. */
  submit(action: AbilityAction, stat: number, skillId: number, amount: number, direction: number, targets: { slot: number; generation: number }[], buffInstanceId = emptyGuid): string | undefined {
    const key = this.binding(), snapshot = this.snapshot, inventory = this.inventory;
    if (!key || !snapshot || !inventory || this.blocked()) return undefined;
    const intent: AbilityIntent = { operationId: crypto.randomUUID(), action, stat, skillId, amount, direction, targets: targets.map(target => Object.freeze({ ...target })), buffInstanceId,
      castSequence: action === AbilityAction.Cast ? ++this.castSequence : 0n, expectedInventoryRevision: inventory.revision, expectedStatsRevision: inventory.stats.statsRevision, expectedSkillRevision: snapshot.skillRevision, expectedEffectRevision: snapshot.effectRevision };
    Object.freeze(intent.targets); Object.freeze(intent);
    this.ops.begin(this.characterId, intent.operationId, intent);
    this.notify({ key: "waiting" }); this.refresh(); this.send.use({ ...key, intent }); this.ops.markSent(); this.arm();
    return intent.operationId;
  }
  query(): void {
    const key = this.binding(), pending = this.ops.current;
    if (!key || !pending?.sent || this.suspended || this.loading) return;
    this.ops.queried(); this.send.query({ ...key, intent: { ...pending.intent, targets: pending.intent.targets.map(target => ({ ...target })) } }); this.arm(); this.refresh();
  }
  retry(): void {
    const key = this.binding(), pending = this.ops.current;
    if (!key || !pending || pending.result?.status !== "NotFound" || this.suspended || this.loading || this.conflict) return;
    this.ops.resend(); this.send.use({ ...key, intent: { ...pending.intent, targets: pending.intent.targets.map(target => ({ ...target })) } }); this.ops.markSent(); this.arm(); this.refresh();
  }

  private binding(): AbilityBinding | undefined { return this.baseline ? { mapId: this.baseline.mapId, baselineId: this.baseline.baselineId, ownerEpoch: this.baseline.ownerEpoch, sessionGeneration: this.generation } : undefined; }
  private finish(): void {
    const snapshot = this.snapshot, inventory = this.inventory, reply = this.ops.current?.result;
    if (!snapshot || !inventory || this.loading || !reply || !["Committed", "Rejected"].includes(reply.status) || snapshot.operationId !== reply.operationId || snapshot.serverTick < reply.serverTick || snapshot.inventoryRevision < reply.inventoryRevision || snapshot.statsRevision < reply.statsRevision || snapshot.skillRevision < reply.skillRevision || snapshot.effectRevision < reply.effectRevision || inventory.revision < reply.inventoryRevision || inventory.stats.statsRevision < reply.statsRevision) return;
    this.ops.settle();
  }
  private blocked(): boolean { return this.loading || this.suspended || this.conflict || Boolean(this.ops.current) || !this.inventory || this.inventory.stats.hp === 0 || !this.rules; }
  private arm(): void { this.ops.arm({ query: () => this.query(), stalled: () => this.notify({ key: "stalled" }) }); }
  private refresh(): void {
    const pending = this.ops.current;
    const presentationId = pending && pending.result?.status !== "NotFound" ? pending.intent.operationId : undefined;
    const assets = this.displayedInventory, full = this.snapshot;
    if (!presentationId && full && assets && assets.revision >= full.inventoryRevision && assets.stats.statsRevision >= full.statsRevision && assets.skillRevision === full.skillRevision && assets.effectRevision === full.effectRevision) this.displayed = full;
    if (this.displayed && this.characterId) this.displayedByCharacter.set(this.characterId, this.displayed);
    this.publish({
      snapshot: this.snapshot, displayed: this.displayed, inventory: this.displayedInventory, rules: this.rules, baseline: this.baseline, actors: this.actors, blocked: this.blocked(),
      queryVisible: Boolean(pending && this.baseline && !this.suspended && !this.loading),
      retryVisible: Boolean(pending?.result?.status === "NotFound" && !this.suspended && !this.loading && !this.conflict),
      pending: pending?.intent, lastResult: this.lastResult, loading: this.loading, ownPending: this.ownPending, suspended: this.suspended, conflict: this.conflict, presentationId, cleared: this.clears
    });
    if (!this.ops.current && this.displayed) { const event = this.pendingEvents.get(this.displayed.operationId); if (event) { this.pendingEvents.delete(event.operationId); this.event(event); } }
  }
}

const emptyState = (): AbilityState => ({ snapshot: undefined, displayed: undefined, inventory: undefined, rules: undefined, baseline: undefined, actors: [], blocked: true, queryVisible: false, retryVisible: false,
  pending: undefined, lastResult: undefined, loading: true, ownPending: false, suspended: true, conflict: false, presentationId: undefined, cleared: 0 });
