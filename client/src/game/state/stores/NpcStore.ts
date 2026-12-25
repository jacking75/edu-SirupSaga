import type { ActorProjection, MapBaseline } from "../../../features/world/projection";
import type { InventoryIdentity, InventorySnapshot } from "../../../features/inventory/projection";
import type { ItemRulePack } from "../../../features/inventory/rules";
import { NpcProjection, type NpcFullPart, type NpcSnapshot, type QuestFullPart, type StorageFullPart } from "../../../features/npc/projection";
import type { NpcAppearance, NpcIntent, NpcPage, QuestSnapshot } from "../../../features/npc/types";
import { PendingOperations, emptyGuid } from "../PendingOperation";
import { StoreBase } from "../Store";
import type { AssetLock } from "../conflicts";

export interface NpcBinding { mapId: number; baselineId: bigint; ownerEpoch: bigint; sessionGeneration: bigint }
export interface NpcOpenIntent { operationId: string; actorSlot: number; actorGeneration: number }
export interface NpcCommand { openIntent?: Readonly<NpcOpenIntent>; intent?: Readonly<NpcIntent> }
export interface NpcReply extends InventoryIdentity { operationId: string; conversationId: string; stepId: bigint; accepted: boolean; code: string; status: string; inventoryRevision: bigint; statsRevision: bigint; questRevision: bigint; storageRevision: bigint; appearanceRevision: bigint }
export interface NpcSender {
  open(value: NpcBinding & { intent: NpcOpenIntent }): void;
  use(value: NpcBinding & { intent: NpcIntent }): void;
  query(value: NpcBinding & NpcCommand): void;
  request(value: NpcBinding & { conversationId: string }): void;
}
export interface NpcState {
  page: NpcPage | undefined;
  inventory: InventorySnapshot | undefined;
  quests: QuestSnapshot | undefined;
  appearance: NpcAppearance | undefined;
  blocked: boolean;
  queryVisible: boolean;
  retryVisible: boolean;
  targets: { value: string; label: string }[];
  displayed: NpcSnapshot | undefined;
  snapshot: NpcSnapshot | undefined;
  loading: boolean;
  pending: Readonly<NpcCommand> | undefined;
  ownPending: boolean;
  lastResult: NpcReply | undefined;
  conflict: boolean;
  suspended: boolean;
  /** 결과 확정 전 화면을 고정할 작업 ID다. 인벤토리·능력 표시 보류에 쓴다. */
  presentationId: string | undefined;
}

/** NPC 대화·상점·창고·퀘스트 상태와 작업 대기를 담당한다. DOM을 다루지 않는다. */
export class NpcStore extends StoreBase<NpcState> {
  private readonly projection: NpcProjection;
  private readonly ops = new PendingOperations<Readonly<NpcCommand>, NpcReply>();
  private baseline: MapBaseline | undefined;
  private actors: ActorProjection[] = [];
  private generation = 0n;
  private characterId = "";
  private inventory: InventorySnapshot | undefined;
  private displayedInventory: InventorySnapshot | undefined;
  private rulesValue: ItemRulePack | undefined;
  private snapshot: NpcSnapshot | undefined;
  private displayed: NpcSnapshot | undefined;
  private loading = true;
  private suspended = false;
  private conflict = true;
  private lastResult: NpcReply | undefined;

  constructor(private readonly send: NpcSender, private readonly openEvent?: (actor: ActorProjection) => boolean) {
    super(emptyState());
    this.projection = new NpcProjection((snapshot, loading) => {
      this.snapshot = snapshot; this.loading = loading; this.finish(); this.refresh();
      const pending = this.ops.current;
      if (snapshot && !loading && pending?.sent && pending.recovery && !pending.result && pending.queries === 0) this.query();
    }, () => { const key = this.binding(); if (key && !this.suspended) this.send.request({ ...key, conversationId: this.snapshot?.full.conversation?.conversationId ?? emptyGuid }); });
  }

  get rules(): ItemRulePack | undefined { return this.rulesValue; }
  session(generation: bigint, characterId: string): void {
    this.clear(); this.generation = generation; this.characterId = characterId; this.suspended = false;
    this.ops.restore(characterId, true);
    this.projection.session(generation, characterId); this.refresh();
  }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void {
    if (baseline?.baselineId !== this.baseline?.baselineId) {
      this.displayed = undefined;
      const pending = this.ops.current;
      if (pending) { pending.queries = 0; pending.result = undefined; pending.recovery = true; this.ops.disarm(); }
    }
    this.baseline = baseline; this.actors = actors; this.projection.project(baseline, loading); this.refresh();
  }
  assets(snapshot: InventorySnapshot | undefined, rules: ItemRulePack | undefined, ready: boolean, ownBusy: boolean): void { this.inventory = snapshot; this.rulesValue = rules; this.conflict = ownBusy; this.projection.assets(snapshot, ready); this.refresh(); }
  setConflict(value: boolean): void { if (this.conflict !== value) { this.conflict = value; this.refresh(); } }
  full(value: NpcFullPart): void { this.projection.npc(value); }
  quest(value: QuestFullPart): void { this.projection.quest(value); }
  storage(value: StorageFullPart): void { this.projection.store(value); }
  result(value: NpcReply): void {
    const pending = this.ops.current;
    const operationId = pending?.intent.openIntent?.operationId ?? pending?.intent.intent?.operationId;
    if (!this.projection.matches(value) || value.operationId !== operationId) return;
    if (!["Committed", "Rejected", "NotFound", "Pending"].includes(value.status) || value.accepted !== (value.status === "Committed")) throw new Error("NPC 작업 결과 계약이 잘못되었다.");
    this.lastResult = value; this.ops.record(value); this.ops.disarm();
    this.notify(value.status === "Committed" ? { key: "committed" } : value.status === "Pending" ? { key: "pending" } : value.status === "NotFound" ? { key: "notFound" } : { key: "rejected", code: value.code });
    this.finish(); if (this.ops.current && value.status !== "NotFound") this.arm(); this.refresh();
  }
  pause(): void { this.suspended = true; this.ops.disarm(); this.refresh(); }
  resume(): void { this.suspended = false; this.refresh(); if (this.ops.current) this.query(); }
  get ownPending(): boolean { return Boolean(this.ops.current); }
  busyKinds(): Set<AssetLock> { return this.ownPending ? new Set<AssetLock>(["npc"]) : new Set(); }
  clear(): void {
    this.ops.disarm(); this.suspended = true; this.baseline = undefined; this.actors = []; this.ops.detach(); this.inventory = undefined; this.displayedInventory = undefined;
    this.snapshot = undefined; this.displayed = undefined; this.loading = true; this.lastResult = undefined; this.projection?.clear(); this.refresh();
  }

  /** `slot:generation` 문자열로 고른 NPC와 대화를 시작한다. */
  open(value: string): void {
    const [actorSlot, actorGeneration] = value.split(":").map(Number), key = this.binding();
    if (!key || this.blocked() || !this.actors.some(actor => actor.kind === 2 && actor.slot === actorSlot && actor.generation === actorGeneration)) return;
    const actor = this.actors.find(actor => actor.kind === 2 && actor.slot === actorSlot && actor.generation === actorGeneration)!;
    if (this.openEvent?.(actor)) return;
    const intent = Object.freeze({ operationId: crypto.randomUUID(), actorSlot, actorGeneration });
    this.begin({ openIntent: intent }); this.send.open({ ...key, intent }); this.ops.markSent(); this.arm();
  }
  submit(value: Omit<NpcIntent, "operationId">): void {
    const key = this.binding(); if (!key || this.blocked()) return;
    const intent = Object.freeze({ ...value, operationId: crypto.randomUUID() });
    this.begin({ intent }); this.send.use({ ...key, intent }); this.ops.markSent(); this.arm();
  }
  query(): void {
    const key = this.binding(), pending = this.ops.current;
    if (!key || !pending?.sent || this.suspended || this.loading) return;
    this.ops.queried(); this.send.query({ ...key, ...pending.intent }); this.arm(); this.refresh();
  }
  retry(): void {
    const key = this.binding(), pending = this.ops.current;
    if (!key || !pending || pending.result?.status !== "NotFound" || this.suspended || this.loading || this.conflict) return;
    this.ops.resend();
    if (pending.intent.openIntent) this.send.open({ ...key, intent: { ...pending.intent.openIntent } }); else this.send.use({ ...key, intent: { ...pending.intent.intent! } });
    this.ops.markSent(); this.arm(); this.refresh();
  }

  private binding(): NpcBinding | undefined { return this.baseline ? { mapId: this.baseline.mapId, baselineId: this.baseline.baselineId, ownerEpoch: this.baseline.ownerEpoch, sessionGeneration: this.generation } : undefined; }
  private begin(semantic: NpcCommand): void {
    const frozen = Object.freeze(semantic);
    this.ops.begin(this.characterId, frozen.openIntent?.operationId ?? frozen.intent!.operationId, frozen);
    this.notify({ key: "waiting" }); this.refresh();
  }
  private finish(): void {
    const reply = this.ops.current?.result, snapshot = this.snapshot, inventory = this.inventory;
    if (!reply || !["Committed", "Rejected"].includes(reply.status) || !snapshot || snapshot.full.operationId !== reply.operationId || this.loading || !inventory || snapshot.full.serverTick < reply.serverTick || inventory.revision < reply.inventoryRevision || inventory.stats.statsRevision < reply.statsRevision || snapshot.quests.revision < reply.questRevision || snapshot.full.appearance.revision < reply.appearanceRevision || (reply.storageRevision > 0n && (snapshot.storage?.revision ?? -1n) < reply.storageRevision)) return;
    this.ops.settle();
  }
  private blocked(): boolean { return this.loading || this.suspended || this.conflict || Boolean(this.ops.current) || !this.inventory || this.inventory.stats.hp === 0; }
  private arm(): void { this.ops.arm({ query: () => this.query(), stalled: () => { this.notify({ key: "stalled" }); this.refresh(); } }); }
  private refresh(): void {
    const pending = this.ops.current;
    const presentationId = pending && pending.result?.status !== "NotFound" ? pending.intent.openIntent?.operationId ?? pending.intent.intent?.operationId : undefined;
    if (!presentationId) this.displayed = this.snapshot;
    if (!presentationId || !this.displayedInventory || this.inventory && this.inventory.revision === this.displayedInventory.revision && this.inventory.stats.statsRevision === this.displayedInventory.stats.statsRevision) this.displayedInventory = this.inventory;
    const full = this.displayed?.full, conversation = full?.conversation, dialog = full?.view;
    const page: NpcPage | undefined = conversation && dialog ? { ...dialog, conversationId: conversation.conversationId, npcId: conversation.npcId, stepId: conversation.stepId, closed: conversation.state !== 0, storage: this.displayed?.storage, quests: this.displayed!.quests } : undefined;
    const blocked = this.blocked();
    this.publish({
      page, inventory: this.displayedInventory, quests: this.displayed?.quests, appearance: full?.appearance, blocked,
      queryVisible: Boolean(pending && this.baseline && !this.loading && !this.suspended),
      retryVisible: Boolean(pending?.result?.status === "NotFound" && !this.loading && !this.suspended && !this.conflict),
      targets: this.actors.filter(actor => actor.kind === 2).map(actor => ({ value: `${actor.slot}:${actor.generation}`, label: actor.name })),
      displayed: this.displayed, snapshot: this.snapshot, loading: this.loading, pending: pending?.intent, ownPending: Boolean(pending),
      lastResult: this.lastResult, conflict: this.conflict, suspended: this.suspended, presentationId
    });
  }
}

const emptyState = (): NpcState => ({ page: undefined, inventory: undefined, quests: undefined, appearance: undefined, blocked: true, queryVisible: false, retryVisible: false, targets: [],
  displayed: undefined, snapshot: undefined, loading: true, pending: undefined, ownPending: false, lastResult: undefined, conflict: true, suspended: false, presentationId: undefined });
