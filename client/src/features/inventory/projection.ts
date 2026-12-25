import type { MapBaseline, MapKey } from "../world/projection";
import type { GrowthStats } from "../world/combatProjection";

export interface ItemStats {
  strength: number; dexterity: number; intelligence: number; luck: number; maxHp: number; maxMp: number;
  weaponAttack: number; magicAttack: number; physicalDefense: number; magicDefense: number;
  accuracy: number; avoidability: number; hands: number; speed: number; jump: number;
}
export interface InventoryItem {
  instanceId: string; itemId: number; category: number; slot: number; quantity: number; flags: number;
  expiresAt: bigint; upgradeSlots: number; scrollLevel: number; stats: ItemStats;
}
export interface InventoryCapacity { equipment: number; use: number; setup: number; etc: number; cash: number }
export interface InventoryIdentity extends MapKey { sessionGeneration: bigint; serverTick: bigint; characterId: string; contentHash: string }
export interface InventoryFullPart extends InventoryIdentity {
  operationId: string; snapshotId: string; chunkIndex: number; chunkCount: number; totalItems: number;
  revision: bigint; skillRevision: bigint; effectRevision: bigint; capacity: InventoryCapacity; stats: GrowthStats; items: InventoryItem[];
}
export interface InventoryDeltaPart extends InventoryIdentity {
  operationId: string; fromRevision: bigint; toRevision: bigint; skillRevision: bigint; effectRevision: bigint; capacity: InventoryCapacity;
  stats: GrowthStats; upserts: InventoryItem[]; removes: string[];
}
export interface InventorySnapshot { revision: bigint; skillRevision: bigint; effectRevision: bigint; capacity: InventoryCapacity; items: InventoryItem[]; stats: GrowthStats; operationId: string; serverTick: bigint }
export const capacityFor = (capacity: InventoryCapacity, category: number): number => [0, capacity.equipment, capacity.use, capacity.setup, capacity.etc, capacity.cash][category] ?? 0;
const cloneItem = (value: InventoryItem): InventoryItem => ({ ...value, stats: { ...value.stats } });
const sameFields = <T extends object>(first: T, second: T) => Object.keys(first).every(key => first[key as keyof T] === second[key as keyof T]);

// 모든 chunk와 자산 revision을 확인한 후 가방·장비·성장을 함께 설치한다.
export class InventoryProjection {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private snapshot: InventorySnapshot | undefined;
  private pending: { head: InventoryFullPart; chunks: Map<number, InventoryItem[]> } | undefined;
  private installedId = "";
  private waitingFull = true;
  private latestStats: { stats: GrowthStats; tick: bigint } | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private lastRecoveryAt = 0;
  constructor(private readonly changed: (value: InventorySnapshot | undefined, loading: boolean) => void,
    private readonly recover: (revision: bigint) => void) {}

  session(generation: bigint, characterId: string): void { this.clear(); this.generation = generation; this.characterId = characterId; }
  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (!baseline || loading) { this.clear(); return; }
    if (!this.matches(baseline)) {
      this.clear(); this.baseline = baseline; this.changed(undefined, true); this.armTimeout();
    }
  }
  matches(key: MapKey & { sessionGeneration?: bigint; characterId?: string; contentHash?: string }): boolean {
    const current = this.baseline;
    return Boolean(current && current.worldId === key.worldId && current.channelId === key.channelId && current.mapId === key.mapId &&
      current.instanceId === key.instanceId && current.baselineId === key.baselineId && current.ownerEpoch === key.ownerEpoch &&
      (key.sessionGeneration === undefined || key.sessionGeneration === this.generation) &&
      (key.characterId === undefined || key.characterId === this.characterId) && (key.contentHash === undefined || key.contentHash === current.contentHash));
  }
  full(value: InventoryFullPart): void {
    if (!this.matches(value) || value.snapshotId === this.installedId) return;
    this.validateHeader(value.capacity, value.stats, value.serverTick); this.validateAbilities(value);
    if (value.revision < 0n || value.chunkCount < 1 || value.chunkCount > 11 || value.chunkIndex < 0 || value.chunkIndex >= value.chunkCount ||
      value.totalItems < 0 || value.totalItems > 1310 || value.items.length > 128) throw new Error("인벤토리 snapshot 상한이 잘못되었다.");
    if (this.snapshot && (value.revision < this.snapshot.revision || value.serverTick < this.snapshot.serverTick || value.skillRevision < this.snapshot.skillRevision || value.effectRevision < this.snapshot.effectRevision)) return;
    if (this.pending && (value.revision < this.pending.head.revision || value.serverTick < this.pending.head.serverTick || value.skillRevision < this.pending.head.skillRevision || value.effectRevision < this.pending.head.effectRevision)) return;
    if (!this.pending || value.snapshotId !== this.pending.head.snapshotId) {
      const hadPending = Boolean(this.pending);
      this.pending = { head: value, chunks: new Map() }; this.waitingFull = true; this.changed(this.snapshot, true);
      if (!hadPending) this.armTimeout();
    }
    const pending = this.pending, head = pending.head;
    if (head.revision !== value.revision || head.serverTick !== value.serverTick || head.operationId !== value.operationId || head.totalItems !== value.totalItems ||
      head.chunkCount !== value.chunkCount || head.skillRevision !== value.skillRevision || head.effectRevision !== value.effectRevision || !sameFields(head.capacity, value.capacity) || !sameFields(head.stats, value.stats)) throw new Error("인벤토리 chunk의 자산·성장 계약이 다르다.");
    if (pending.chunks.has(value.chunkIndex)) return;
    pending.chunks.set(value.chunkIndex, value.items.map(cloneItem));
    if (pending.chunks.size !== head.chunkCount) return;
    const items = Array.from({ length: head.chunkCount }, (_, index) => pending.chunks.get(index)!).flat();
    if (items.length !== head.totalItems) throw new Error("인벤토리 전체 item 수가 다르다.");
    this.install(head.revision, head, items); this.installedId = head.snapshotId;
  }
  delta(value: InventoryDeltaPart): void {
    if (!this.matches(value)) return;
    this.validateHeader(value.capacity, value.stats, value.serverTick); this.validateAbilities(value);
    const current = this.snapshot;
    if (current && (value.skillRevision < current.skillRevision || value.effectRevision < current.effectRevision)) return;
    if (current && value.toRevision <= current.revision) return;
    if (!current || this.pending || value.fromRevision !== current.revision) { this.requestFull(); return; }
    if (value.toRevision <= value.fromRevision || value.upserts.length > 128 || value.removes.length > 128 || value.serverTick < current.serverTick)
      throw new Error("인벤토리 delta의 revision·성장 계약이 잘못되었다.");
    if (new Set(value.removes).size !== value.removes.length || new Set(value.upserts.map(item => item.instanceId)).size !== value.upserts.length ||
      value.upserts.some(item => value.removes.includes(item.instanceId))) throw new Error("인벤토리 delta의 item ID가 중복된다.");
    const items = new Map(current.items.map(item => [item.instanceId, cloneItem(item)]));
    for (const id of value.removes) if (!items.delete(id)) { this.requestFull(); return; }
    for (const item of value.upserts) items.set(item.instanceId, cloneItem(item));
    this.install(value.toRevision, value, [...items.values()]);
  }
  requestFull(): void {
    if (!this.baseline) return;
    this.waitingFull = true; this.changed(this.snapshot, true);
    if (Date.now() - this.lastRecoveryAt >= 1000) { this.lastRecoveryAt = Date.now(); this.recover(this.snapshot?.revision ?? 0n); }
    this.armTimeout();
  }
  clear(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined; this.baseline = undefined; this.snapshot = undefined; this.pending = undefined; this.installedId = ""; this.waitingFull = true; this.latestStats = undefined;
    this.changed(undefined, true);
  }
  private armTimeout(): void { if (this.timeout) clearTimeout(this.timeout); this.timeout = setTimeout(() => this.requestFull(), 3000); }
  applyStats(key: InventoryIdentity & { skillRevision: bigint; effectRevision: bigint }, stats: GrowthStats): void {
    if (!this.matches(key) || !this.snapshot || key.skillRevision !== this.snapshot.skillRevision || key.effectRevision !== this.snapshot.effectRevision) return;
    this.validateHeader(this.snapshot.capacity, stats, key.serverTick);
    if (!this.keepStats(stats, key.serverTick)) return;
    if (sameFields(this.snapshot.stats, stats)) return;
    this.snapshot = { ...this.snapshot, stats: { ...stats } };
    this.changed(this.snapshot, this.waitingFull);
  }
  private keepStats(stats: GrowthStats, tick: bigint): boolean {
    if (this.latestStats && (stats.statsRevision < this.latestStats.stats.statsRevision || tick < this.latestStats.tick)) return false;
    this.latestStats = { stats: { ...stats }, tick }; return true;
  }
  private validateHeader(capacity: InventoryCapacity, stats: GrowthStats, tick: bigint): void {
    if (tick < 0n || Object.values(capacity).some(value => !Number.isInteger(value) || value < 1 || value > 255) ||
      stats.statsRevision < 0n || stats.mesos < 0n || stats.hp < 0 || stats.hp > stats.maxHp || stats.mp < 0 || stats.mp > stats.maxMp)
      throw new Error("인벤토리 정원·성장 값이 잘못되었다.");
  }
  private validateAbilities(value: { skillRevision: bigint; effectRevision: bigint }): void { if (typeof value.skillRevision !== "bigint" || typeof value.effectRevision !== "bigint" || value.skillRevision < 0n || value.effectRevision < 0n) throw new Error("인벤토리의 능력 revision 참조가 잘못되었다."); }
  private install(revision: bigint, value: Pick<InventoryFullPart, "capacity" | "stats" | "operationId" | "serverTick" | "skillRevision" | "effectRevision">, items: InventoryItem[]): void {
    if (items.length > 1310 || new Set(items.map(item => item.instanceId)).size !== items.length || new Set(items.map(item => `${item.category}:${item.slot}`)).size !== items.length)
      throw new Error("인벤토리 instance·slot이 중복된다.");
    for (const item of items) {
      if (item.category < 1 || item.category > 5 || Math.floor(item.itemId / 1_000_000) !== item.category || item.slot === 0 ||
        item.slot > capacityFor(value.capacity, item.category) || item.slot < -20 || item.slot < 0 && item.category !== 1 ||
        item.quantity < 1 || item.quantity > 32767 || item.category === 1 && item.quantity !== 1 || item.expiresAt < 0n ||
        Object.values(item.stats).some(stat => !Number.isInteger(stat) || stat < 0 || stat > 32767)) throw new Error("인벤토리 item 수량·slot·stat 계약이 잘못되었다.");
    }
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined; this.pending = undefined;
    this.keepStats(value.stats, value.serverTick); this.waitingFull = false;
    this.snapshot = { revision, skillRevision: value.skillRevision, effectRevision: value.effectRevision, capacity: { ...value.capacity }, stats: { ...this.latestStats!.stats }, operationId: value.operationId, serverTick: value.serverTick, items: items.map(cloneItem) };
    this.changed(this.snapshot, false);
  }
}
