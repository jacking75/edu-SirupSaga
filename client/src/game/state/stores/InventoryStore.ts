import type { MapBaseline } from "../../../features/world/projection";
import type { GrowthStats } from "../../../features/world/combatProjection";
import { InventoryProjection, type InventoryDeltaPart, type InventoryFullPart, type InventoryIdentity, type InventorySnapshot } from "../../../features/inventory/projection";
import type { InventoryIntent } from "../../../features/inventory/view";
import type { ItemRulePack } from "../../../features/inventory/rules";
import type { ContentStore } from "../ContentStore";
import { PendingOperations } from "../PendingOperation";
import { StoreBase } from "../Store";
import type { AssetLock } from "../conflicts";

export interface InventoryBinding { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }
export interface InventoryReply extends InventoryIdentity {
  operationId: string; action: number; accepted: boolean; code: string; status: string; inventoryRevision: bigint; statsRevision: bigint;
}
export interface InventoryState {
  /** 서버 권위 snapshot이다. */
  snapshot: InventorySnapshot | undefined;
  /** 화면에 보일 snapshot이다. NPC 효과 묶음·능력 revision 대기 중에는 이전 값을 유지한다. */
  displayed: InventorySnapshot | undefined;
  rules: ItemRulePack | undefined;
  loading: boolean;
  /** 자체 대기·정지·loading 또는 다른 기능 충돌이다. */
  busy: boolean;
  ownBusy: boolean;
  blocked: boolean;
  ready: boolean;
  pendingIntent: InventoryIntent | undefined;
  lastResult: InventoryReply | undefined;
  queryVisible: boolean;
  retryVisible: boolean;
  npcPresentation: boolean;
}
export interface InventorySender {
  use(value: InventoryBinding & { intent: InventoryIntent }): void;
  query(value: InventoryBinding & { intent: InventoryIntent }): void;
  full(value: InventoryBinding & { revision: bigint }): void;
}

/** 가방·장비·성장 revision 설치와 인벤토리 작업 대기를 담당한다. DOM을 다루지 않는다. */
export class InventoryStore extends StoreBase<InventoryState> {
  private readonly projection: InventoryProjection;
  private readonly ops = new PendingOperations<Readonly<InventoryIntent>, InventoryReply>();
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private snapshot: InventorySnapshot | undefined;
  private rules: ItemRulePack | undefined;
  private loading = true;
  private suspended = false;
  private conflict = false;
  private lastResult: InventoryReply | undefined;
  private presentationId: string | undefined;
  private displayed: InventorySnapshot | undefined;
  private abilityVersion: { skillRevision: bigint; effectRevision: bigint } | undefined;
  private abilityGate = false;
  private readonly displayedByCharacter = new Map<string, InventorySnapshot>();

  constructor(content: ContentStore, private readonly send: InventorySender) {
    super(emptyState());
    this.projection = new InventoryProjection((snapshot, loading) => {
      this.snapshot = snapshot; this.loading = loading;
      if (snapshot && !loading) {
        this.finishIfConfirmed();
        const pending = this.ops.current;
        if (pending && !pending.result && pending.queries === 0) this.query();
      }
      this.refresh();
    }, revision => { const key = this.binding(); if (key && !this.suspended) this.send.full({ ...key, revision }); });
    void content.rules<ItemRulePack>("items").then(rules => {
      if (!rules.ruleVersion || !Array.isArray(rules.items) || !rules.visuals?.attachments) throw new Error("아이템 규칙 계약이 없다.");
      this.rules = rules; this.refresh();
    }).catch(() => this.notify({ key: "rulesFailed" }));
  }

  session(generation: bigint, characterId: string): void {
    this.clear(); this.generation = generation; this.characterId = characterId; this.suspended = false;
    this.ops.restore(characterId, false);
    this.lastResult = undefined; this.projection.session(generation, characterId); this.refresh();
  }
  project(baseline: MapBaseline | undefined, loading: boolean): void {
    const changed = this.baseline?.baselineId !== baseline?.baselineId || this.baseline?.ownerEpoch !== baseline?.ownerEpoch || !baseline;
    this.baseline = baseline; this.projection.project(baseline, loading);
    if (changed) this.refresh();
  }
  full(value: InventoryFullPart): void { this.projection.full(value); }
  delta(value: InventoryDeltaPart): void { this.projection.delta(value); }
  combatStats(key: InventoryIdentity & { inventoryRevision: bigint; skillRevision: bigint; effectRevision: bigint }, stats: GrowthStats): void {
    if (key.inventoryRevision === this.snapshot?.revision) this.projection.applyStats(key, stats);
  }
  requestFull(): void { this.projection.requestFull(); }
  result(value: InventoryReply): void {
    const pending = this.ops.current;
    if (!this.projection.matches(value) || value.operationId !== pending?.intent.operationId || value.action !== pending.intent.action) return;
    if (!["Committed", "Rejected", "NotFound", "Pending"].includes(value.status) || value.accepted !== (value.status === "Committed")) throw new Error("인벤토리 작업 결과 계약이 잘못되었다.");
    this.lastResult = value; this.ops.record(value);
    this.ops.disarm();
    if (value.status === "NotFound") this.notify({ key: "notFound" });
    else if (value.status === "Pending") { this.notify({ key: "pending" }); this.arm(); }
    else {
      this.notify({ key: "result", code: value.code, accepted: value.accepted });
      this.finishIfConfirmed();
      if (this.ops.current) this.projection.requestFull();
    }
    this.refresh();
  }
  pause(): void { this.suspended = true; this.ops.disarm(); this.refresh(); }
  resume(): void { this.suspended = false; this.refresh(); if (this.ops.current) this.query(); }
  setConflict(value: boolean): void { if (this.conflict !== value) { this.conflict = value; this.refresh(); } }
  get busy(): boolean { return this.loading || Boolean(this.ops.current) || this.suspended || this.conflict; }
  get ownBusy(): boolean { return this.loading || Boolean(this.ops.current) || this.suspended; }
  busyKinds(): Set<AssetLock> { return this.ownBusy ? new Set<AssetLock>(["inventory"]) : new Set(); }
  beginNpcPresentation(operationId: string): void {
    if (this.presentationId === operationId) return;
    this.presentationId = operationId; this.displayed = this.displayed ?? this.displayedByCharacter.get(this.characterId) ?? this.snapshot; this.refresh();
  }
  endNpcPresentation(operationId: string): void { if (this.presentationId === operationId) { this.presentationId = undefined; this.refresh(); } }
  get ready(): boolean { return Boolean(this.snapshot) && !this.loading; }
  abilities(skillRevision: bigint, effectRevision: bigint): void {
    if (this.abilityVersion && (skillRevision < this.abilityVersion.skillRevision || effectRevision < this.abilityVersion.effectRevision || this.abilityVersion.skillRevision === skillRevision && this.abilityVersion.effectRevision === effectRevision)) return;
    this.abilityVersion = { skillRevision, effectRevision }; this.refresh();
  }
  requireAbilities(): void { this.abilityGate = true; this.refresh(); }
  clear(): void {
    this.ops.disarm(); this.suspended = true; this.baseline = undefined; this.snapshot = undefined; this.loading = true; this.displayed = undefined; this.presentationId = undefined; this.abilityVersion = undefined;
    this.projection?.clear(); this.refresh();
  }

  submit(value: Omit<InventoryIntent, "operationId">): void {
    const key = this.binding();
    if (!key || this.busy || this.conflict || !this.snapshot || !this.rules) return;
    const intent = Object.freeze({ ...value, operationId: crypto.randomUUID() });
    this.ops.begin(this.characterId, intent.operationId, intent);
    this.notify({ key: "submitted" }); this.refresh(); this.send.use({ ...key, intent }); this.ops.markSent(); this.arm();
  }
  query(): void {
    const key = this.binding(), pending = this.ops.current;
    if (!key || !pending || this.suspended || this.loading || pending.characterId !== this.characterId) return;
    this.ops.queried(); this.notify({ key: "querying" });
    this.send.query({ ...key, intent: { ...pending.intent } }); this.arm(); this.refresh();
  }
  retry(): void {
    const key = this.binding(), pending = this.ops.current;
    if (!key || !pending || pending.result?.status !== "NotFound" || this.suspended || this.loading) return;
    this.ops.resend(); this.notify({ key: "resent" });
    this.send.use({ ...key, intent: { ...pending.intent } }); this.ops.markSent(); this.arm(); this.refresh();
  }

  private binding(): InventoryBinding | undefined {
    return this.baseline ? { mapId: this.baseline.mapId, baselineId: this.baseline.baselineId, ownerEpoch: this.baseline.ownerEpoch, sessionGeneration: this.generation } : undefined;
  }
  private arm(): void { this.ops.arm({ query: () => this.query(), stalled: () => { this.notify({ key: "stalled" }); this.refresh(); } }); }
  private finishIfConfirmed(): void {
    const result = this.ops.current?.result, snapshot = this.snapshot;
    if (!result || !["Committed", "Rejected"].includes(result.status) || !snapshot || this.loading || snapshot.revision < result.inventoryRevision || snapshot.stats.statsRevision < result.statsRevision || snapshot.serverTick < result.serverTick) return;
    this.ops.settle();
  }
  private refresh(): void {
    // 같은 자산·성장 revision의 일반 피해는 즉시 표시하고 NPC 효과 묶음만 보류한다.
    const abilityReady = !this.abilityGate || this.snapshot && this.abilityVersion && this.snapshot.skillRevision === this.abilityVersion.skillRevision && this.snapshot.effectRevision === this.abilityVersion.effectRevision;
    if (abilityReady && (!this.presentationId || this.snapshot && this.displayed && this.snapshot.revision === this.displayed.revision && this.snapshot.stats.statsRevision === this.displayed.stats.statsRevision)) this.displayed = this.snapshot;
    if (this.displayed && this.characterId) this.displayedByCharacter.set(this.characterId, this.displayed);
    const pending = this.ops.current;
    this.publish({
      snapshot: this.snapshot, displayed: this.displayed, rules: this.rules, loading: this.loading,
      busy: this.busy, ownBusy: this.ownBusy, blocked: this.busy || this.conflict, ready: this.ready,
      pendingIntent: pending ? { ...pending.intent } : undefined, lastResult: this.lastResult,
      queryVisible: Boolean(pending && this.baseline && !this.suspended && !this.loading),
      retryVisible: Boolean(pending?.result?.status === "NotFound" && !this.suspended && !this.loading),
      npcPresentation: Boolean(this.presentationId)
    });
  }
}

const emptyState = (): InventoryState => ({ snapshot: undefined, displayed: undefined, rules: undefined, loading: true, busy: true, ownBusy: true, blocked: true, ready: false,
  pendingIntent: undefined, lastResult: undefined, queryVisible: false, retryVisible: false, npcPresentation: false });
