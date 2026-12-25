import type { MapBaseline } from "../world/projection";
import type { InventoryIdentity, InventoryItem, InventorySnapshot } from "../inventory/projection";
import type { NpcAppearance, NpcChoice, NpcMarkupNode, NpcShopEntry, QuestSnapshot, QuestState, StorageSnapshot } from "./types";

export interface NpcConversation { conversationId: string; npcId: number; stepId: bigint; state: number; expiresAt: bigint }
export interface NpcDialog { title: string; markup: NpcMarkupNode[]; allowedActions: number[]; choices: NpcChoice[]; minNumber: bigint; maxNumber: bigint; maxTextBytes: number; shopEntries: NpcShopEntry[]; canBack: boolean }
export interface NpcFullPart extends InventoryIdentity {
  operationId: string; conversation: NpcConversation | null; view: NpcDialog | null; appearance: NpcAppearance;
  inventoryRevision: bigint; statsRevision: bigint; questRevision: bigint; storageRevision: bigint;
}
export interface QuestFullPart extends InventoryIdentity { operationId: string; snapshotId: string; chunkIndex: number; chunkCount: number; totalQuests: number; revision: bigint; quests: QuestState[] }
export interface StorageFullPart extends InventoryIdentity { operationId: string; snapshotId: string; chunkIndex: number; chunkCount: number; totalItems: number; revision: bigint; capacity: number; mesos: bigint; items: InventoryItem[] }
export interface NpcSnapshot { full: NpcFullPart; quests: QuestSnapshot; storage?: StorageSnapshot }

// 대화와 그 효과가 가리키는 자산·퀘스트·창고 revision을 함께 확정한다.
export class NpcProjection {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private inventory: InventorySnapshot | undefined;
  private inventoryReady = false;
  private full: NpcFullPart | undefined;
  private installed: NpcSnapshot | undefined;
  private quests: (QuestSnapshot & { tick: bigint }) | undefined;
  private storage: (StorageSnapshot & { tick: bigint }) | undefined;
  private questParts: { head: QuestFullPart; chunks: Map<number, QuestState[]>; startedAt: number } | undefined;
  private storageParts: { head: StorageFullPart; chunks: Map<number, InventoryItem[]>; startedAt: number } | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private lastRecovery = 0;
  constructor(private readonly changed: (snapshot: NpcSnapshot | undefined, loading: boolean) => void, private readonly recover: () => void) {}
  session(generation: bigint, characterId: string): void { this.clear(); this.generation = generation; this.characterId = characterId; }
  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (!baseline || loading) { this.clear(); return; }
    if (!this.matches(baseline)) { this.clear(); this.baseline = baseline; this.arm(); }
  }
  matches(key: Partial<InventoryIdentity>): boolean {
    const current = this.baseline;
    return Boolean(current && current.worldId === key.worldId && current.channelId === key.channelId && current.mapId === key.mapId && current.instanceId === key.instanceId && current.baselineId === key.baselineId && current.ownerEpoch === key.ownerEpoch &&
      (key.sessionGeneration === undefined || key.sessionGeneration === this.generation) && (key.characterId === undefined || key.characterId === this.characterId) && (key.contentHash === undefined || key.contentHash === current.contentHash));
  }
  assets(snapshot: InventorySnapshot | undefined, ready: boolean): void { this.inventory = snapshot; this.inventoryReady = ready; this.install(); }
  npc(value: NpcFullPart): void {
    if (!this.matches(value) || value.serverTick < 0n || (this.full && value.serverTick < this.full.serverTick)) return;
    if ([value.inventoryRevision, value.statsRevision, value.questRevision, value.storageRevision, value.appearance.revision].some(revision => revision < 0n)) throw new Error("NPC 효과 revision이 잘못되었다.");
    if (Boolean(value.conversation) !== Boolean(value.view)) throw new Error("NPC 대화와 화면 계약이 다르다.");
    if (this.installed && value.appearance.revision < this.installed.full.appearance.revision) return;
    this.full = value; this.install();
  }
  quest(value: QuestFullPart): void {
    if (!this.matches(value) || !this.newer(value, this.quests)) return;
    this.header(value, value.totalQuests, 4096, 1024);
    if (!this.questParts || this.questParts.head.snapshotId !== value.snapshotId) {
      if (this.questParts && !this.newer(value, { revision: this.questParts.head.revision, tick: this.questParts.head.serverTick })) return;
      if (this.questParts && value.revision === this.questParts.head.revision && value.serverTick === this.questParts.head.serverTick) return;
      this.questParts = { head: value, chunks: new Map(), startedAt: Date.now() }; this.arm();
    }
    const part = this.questParts, head = part.head;
    if (head.revision !== value.revision || head.chunkCount !== value.chunkCount || head.totalQuests !== value.totalQuests || head.serverTick !== value.serverTick || head.operationId !== value.operationId) throw new Error("퀘스트 chunk 계약이 다르다.");
    if (part.chunks.has(value.chunkIndex)) return;
    part.chunks.set(value.chunkIndex, value.quests.map(quest => ({ ...quest, kills: quest.kills.map(kill => ({ ...kill })) })));
    this.progress();
    if (part.chunks.size !== head.chunkCount) return;
    const quests = Array.from({ length: head.chunkCount }, (_, index) => part.chunks.get(index)!).flat();
    if (quests.length !== head.totalQuests || new Set(quests.map(quest => quest.questId)).size !== quests.length || quests.some(quest => quest.questId < 1 || quest.status < 0 || quest.status > 2 || quest.generation < 1n || quest.kills.some(kill => kill.mobId < 1 || kill.count < 0))) throw new Error("퀘스트 전체 상태가 잘못되었다.");
    this.quests = { revision: head.revision, quests, tick: head.serverTick }; this.questParts = undefined; this.install();
  }
  store(value: StorageFullPart): void {
    if (!this.matches(value) || !this.newer(value, this.storage)) return;
    this.header(value, value.totalItems, 255, 2);
    if (value.capacity < 1 || value.capacity > 255 || value.mesos < 0n || value.items.length > 128) throw new Error("창고 상한이 잘못되었다.");
    if (!this.storageParts || this.storageParts.head.snapshotId !== value.snapshotId) {
      if (this.storageParts && !this.newer(value, { revision: this.storageParts.head.revision, tick: this.storageParts.head.serverTick })) return;
      if (this.storageParts && value.revision === this.storageParts.head.revision && value.serverTick === this.storageParts.head.serverTick) return;
      this.storageParts = { head: value, chunks: new Map(), startedAt: Date.now() }; this.arm();
    }
    const part = this.storageParts, head = part.head;
    if (head.revision !== value.revision || head.chunkCount !== value.chunkCount || head.totalItems !== value.totalItems || head.capacity !== value.capacity || head.mesos !== value.mesos || head.serverTick !== value.serverTick || head.operationId !== value.operationId) throw new Error("창고 chunk 계약이 다르다.");
    if (part.chunks.has(value.chunkIndex)) return;
    part.chunks.set(value.chunkIndex, value.items.map(item => ({ ...item, stats: { ...item.stats } })));
    this.progress();
    if (part.chunks.size !== head.chunkCount) return;
    const items = Array.from({ length: head.chunkCount }, (_, index) => part.chunks.get(index)!).flat();
    if (items.length !== head.totalItems || items.length > head.capacity || new Set(items.map(item => item.instanceId)).size !== items.length || new Set(items.map(item => item.slot)).size !== items.length || items.some(item => item.slot < 1 || item.slot > head.capacity || item.quantity < 1 || item.quantity > 32767)) throw new Error("창고 전체 아이템 상태가 잘못되었다.");
    this.storage = { revision: head.revision, capacity: head.capacity, mesos: head.mesos, items, tick: head.serverTick }; this.storageParts = undefined; this.install();
  }
  request(): void { if (this.baseline && Date.now() - this.lastRecovery >= 1000) { this.lastRecovery = Date.now(); this.recover(); } this.arm(); }
  clear(): void { if (this.timeout) clearTimeout(this.timeout); this.timeout = undefined; this.baseline = undefined; this.inventory = undefined; this.inventoryReady = false; this.full = undefined; this.installed = undefined; this.quests = undefined; this.storage = undefined; this.questParts = undefined; this.storageParts = undefined; this.changed(undefined, true); }
  private install(): void {
    const full = this.full, inventory = this.inventory, quests = this.quests;
    const needsStorage = full?.view?.allowedActions.some(action => action >= 10 && action <= 13) ?? false;
    if (!full || !inventory || !this.inventoryReady || !quests || this.questParts || inventory.revision < full.inventoryRevision || inventory.stats.statsRevision < full.statsRevision || quests.revision < full.questRevision || quests.tick < full.serverTick || (needsStorage && (!this.storage || this.storageParts || this.storage.revision < full.storageRevision || this.storage.tick < full.serverTick))) {
      this.changed(this.installed, true); if (this.baseline) this.arm(); return;
    }
    if (this.timeout) clearTimeout(this.timeout); this.timeout = undefined;
    if (!needsStorage && full.storageRevision === 0n) { this.storage = undefined; this.storageParts = undefined; }
    this.installed = { full, quests: { revision: quests.revision, quests: quests.quests }, storage: this.storage };
    this.changed(this.installed, false);
  }
  private newer(value: { revision: bigint; serverTick: bigint }, current?: { revision: bigint; tick: bigint }): boolean { return value.revision >= 0n && value.serverTick >= 0n && (!current || value.revision >= current.revision && value.serverTick >= current.tick); }
  private header(value: { chunkIndex: number; chunkCount: number }, total: number, maximum: number, chunks: number): void { if (!Number.isInteger(value.chunkCount) || value.chunkCount < 1 || value.chunkCount > chunks || !Number.isInteger(value.chunkIndex) || value.chunkIndex < 0 || value.chunkIndex >= value.chunkCount || total < 0 || total > maximum) throw new Error("NPC 전체 snapshot 상한이 잘못되었다."); }
  private progress(): void { if (this.timeout) clearTimeout(this.timeout); this.timeout = undefined; this.arm(); }
  private arm(): void {
    if (this.timeout) return;
    const starts = [this.questParts?.startedAt, this.storageParts?.startedAt].filter((value): value is number => value !== undefined);
    const remaining = starts.length ? Math.max(1, Math.min(...starts.map(start => 60000 - (Date.now() - start)))) : 3000;
    this.timeout = setTimeout(() => {
      this.timeout = undefined;
      if (this.questParts && Date.now() - this.questParts.startedAt >= 60000) this.questParts = undefined;
      if (this.storageParts && Date.now() - this.storageParts.startedAt >= 60000) this.storageParts = undefined;
      this.request();
    }, Math.min(3000, remaining));
  }
}
