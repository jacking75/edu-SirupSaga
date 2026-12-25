import type { MapBaseline, MapKey } from "./projection";

export interface GrowthStats {
  level: number; job: number; exp: bigint; expToNext: bigint; mesos: bigint;
  hp: number; mp: number; maxHp: number; maxMp: number; ap: number; sp: number;
  strength: number; dexterity: number; intelligence: number; luck: number; statsRevision: bigint;
}
export interface WorldDrop {
  dropId: string; ownerCharacterId: string; isMesos: boolean; itemId: number; quantity: bigint;
  x: number; y: number; ownerUntil: bigint; expiresAt: bigint;
}
export interface CombatPart extends MapKey {
  sessionGeneration: bigint; serverTick: bigint; characterId: string; operationId: string; reason: string; contentHash: string;
  inventoryRevision: bigint; skillRevision: bigint; effectRevision: bigint; stats: GrowthStats; dropSnapshotId: string; dropChunkIndex: number; dropChunkCount: number; drops: WorldDrop[];
}
export interface CombatSnapshot { inventoryRevision: bigint; skillRevision: bigint; effectRevision: bigint; stats: GrowthStats; drops: WorldDrop[]; operationId: string; reason: string; serverTick: bigint }

// 드롭 묶음과 성장 상태를 함께 설치한다. 이전 map/session/epoch의 보상은 새 화면에 섞지 않는다.
export class CombatProjection {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private snapshot: CombatSnapshot | undefined;
  private pending: { head: CombatPart; chunks: Map<number, WorldDrop[]> } | undefined;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private lastRecoveryAt = 0;
  private installedSnapshotId = "";
  private inventoryRevision: bigint | undefined;
  private deferred: { head: CombatPart; snapshot: CombatSnapshot } | undefined;
  private requestedInventoryRevision: bigint | undefined;
  private abilityVersion: { skillRevision: bigint; effectRevision: bigint } | undefined;
  private requestedAbilityVersion = "";

  constructor(private readonly changed: (value: CombatSnapshot | undefined, loading: boolean) => void,
    private readonly recover: () => void,
    private readonly recoverInventory: () => void = () => {},
    private readonly committed: (value: CombatPart) => void = () => {},
    private readonly recoverAbility: () => void = () => {}) {}

  session(generation: bigint, characterId: string): void { this.clear(); this.generation = generation; this.characterId = characterId; }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (!baseline || loading) { this.clear(); return; }
    if (!this.matches(baseline)) {
      this.clear(); this.baseline = baseline;
      this.changed(undefined, true);
      this.timeout = setTimeout(() => this.requestRecovery(), 3000);
    }
  }

  matches(key: MapKey & { sessionGeneration?: bigint }): boolean {
    const current = this.baseline;
    return Boolean(current && current.worldId === key.worldId && current.channelId === key.channelId &&
      current.mapId === key.mapId && current.instanceId === key.instanceId && current.baselineId === key.baselineId &&
      current.ownerEpoch === key.ownerEpoch && (key.sessionGeneration === undefined || key.sessionGeneration === this.generation));
  }

  full(value: CombatPart): void {
    if (!this.matches(value) || value.characterId !== this.characterId || value.contentHash !== this.baseline?.contentHash || value.dropSnapshotId === this.installedSnapshotId) return;
    if (this.inventoryRevision !== undefined && value.inventoryRevision < this.inventoryRevision) return;
    if (this.abilityVersion && (value.skillRevision < this.abilityVersion.skillRevision || value.effectRevision < this.abilityVersion.effectRevision)) return;
    if (value.serverTick < 0n || value.stats.statsRevision < 0n || value.stats.hp > value.stats.maxHp || value.stats.mp > value.stats.maxMp ||
      value.dropChunkCount < 1 || value.dropChunkCount > 64 || value.dropChunkIndex < 0 || value.dropChunkIndex >= value.dropChunkCount || value.drops.length > 128)
      throw new Error("전투 full state 또는 드롭 chunk 상한이 유효하지 않다.");
    if (this.snapshot && (value.serverTick < this.snapshot.serverTick || value.stats.statsRevision < this.snapshot.stats.statsRevision)) return;
    if (this.pending && (value.serverTick < this.pending.head.serverTick || value.stats.statsRevision < this.pending.head.stats.statsRevision)) return;
    if (!this.pending || value.dropSnapshotId !== this.pending.head.dropSnapshotId) {
      const hadPending = Boolean(this.pending);
      this.pending = { head: value, chunks: new Map() };
      this.changed(this.snapshot, true);
      // 새 tick의 반쪽 snapshot이 반복되어도 누락 복구 기한을 계속 미루지 않는다.
      if (!hadPending) {
        if (this.timeout) clearTimeout(this.timeout);
        this.timeout = setTimeout(() => this.requestRecovery(), 3000);
      }
    }
    const pending = this.pending, head = pending.head;
    const statsEqual = Object.entries(head.stats).every(([key, field]) => value.stats[key as keyof GrowthStats] === field);
    if (value.dropChunkCount !== head.dropChunkCount || value.serverTick !== head.serverTick || !statsEqual ||
      value.inventoryRevision !== head.inventoryRevision || value.skillRevision !== head.skillRevision || value.effectRevision !== head.effectRevision || value.operationId !== head.operationId || value.reason !== head.reason) throw new Error("전투 snapshot의 성장·tick·operation이 chunk마다 다르다.");
    if (pending.chunks.has(value.dropChunkIndex)) return;
    pending.chunks.set(value.dropChunkIndex, value.drops.map(drop => ({ ...drop })));
    if (pending.chunks.size !== head.dropChunkCount) return;
    const drops: WorldDrop[] = [], ids = new Set<string>();
    for (let index = 0; index < head.dropChunkCount; index++) for (const drop of pending.chunks.get(index)!) {
      if (ids.has(drop.dropId) || drop.quantity < 1n || !Number.isInteger(drop.x) || !Number.isInteger(drop.y) || drop.ownerUntil > drop.expiresAt)
        throw new Error("드롭 ID·수량·좌표·만료 계약이 다르다.");
      ids.add(drop.dropId); drops.push(drop);
    }
    const snapshot = { inventoryRevision: head.inventoryRevision, skillRevision: head.skillRevision, effectRevision: head.effectRevision, stats: { ...head.stats }, drops, operationId: head.operationId, reason: head.reason, serverTick: head.serverTick };
    this.pending = undefined;
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined;
    if (this.inventoryRevision === head.inventoryRevision && this.abilitiesMatch(head)) this.install(head, snapshot);
    else {
      if (!this.deferred || head.inventoryRevision > this.deferred.head.inventoryRevision ||
        head.inventoryRevision === this.deferred.head.inventoryRevision && head.serverTick >= this.deferred.head.serverTick && head.stats.statsRevision >= this.deferred.head.stats.statsRevision)
        this.deferred = { head, snapshot };
      this.changed(this.snapshot, true);
      if (this.inventoryRevision !== head.inventoryRevision && this.requestedInventoryRevision !== head.inventoryRevision) { this.requestedInventoryRevision = head.inventoryRevision; this.recoverInventory(); }
      const version = `${head.skillRevision}:${head.effectRevision}`;
      if (!this.abilitiesMatch(head) && this.requestedAbilityVersion !== version) { this.requestedAbilityVersion = version; this.recoverAbility(); }
    }
  }
  inventory(revision: bigint, skillRevision = 0n, effectRevision = 0n): void {
    this.inventoryRevision = revision;
    this.abilityVersion = { skillRevision, effectRevision };
    if (this.pending && this.pending.head.inventoryRevision < revision) this.pending = undefined;
    if (this.deferred && this.deferred.head.inventoryRevision < revision) this.deferred = undefined;
    if (this.snapshot && (this.snapshot.inventoryRevision !== revision || !this.abilitiesMatch(this.snapshot))) { this.snapshot = undefined; this.changed(undefined, true); }
    if (this.deferred?.head.inventoryRevision === revision && this.abilitiesMatch(this.deferred.head)) {
      const value = this.deferred; this.deferred = undefined; this.install(value.head, value.snapshot);
    }
  }
  private install(head: CombatPart, snapshot: CombatSnapshot): void {
    if (this.snapshot && (snapshot.serverTick < this.snapshot.serverTick || snapshot.stats.statsRevision < this.snapshot.stats.statsRevision)) return;
    this.snapshot = snapshot; this.installedSnapshotId = head.dropSnapshotId; this.requestedInventoryRevision = undefined; this.requestedAbilityVersion = "";
    this.changed(snapshot, false); this.committed(head);
  }
  applyStats(stats: GrowthStats, operationId: string, serverTick: bigint): void {
    if (!this.snapshot || stats.statsRevision < this.snapshot.stats.statsRevision || serverTick < this.snapshot.serverTick) return;
    this.snapshot = { ...this.snapshot, stats: { ...stats }, operationId, serverTick, reason: "inventory" };
    this.changed(this.snapshot, Boolean(this.pending));
  }

  clear(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.timeout = undefined; this.baseline = undefined; this.snapshot = undefined; this.pending = undefined; this.installedSnapshotId = "";
    this.inventoryRevision = undefined; this.deferred = undefined; this.requestedInventoryRevision = undefined;
    this.abilityVersion = undefined; this.requestedAbilityVersion = "";
    this.changed(undefined, false);
  }
  private abilitiesMatch(value: { skillRevision: bigint; effectRevision: bigint }): boolean { return this.abilityVersion?.skillRevision === value.skillRevision && this.abilityVersion.effectRevision === value.effectRevision; }

  private requestRecovery(): void {
    if (!this.baseline) return;
    if (Date.now() - this.lastRecoveryAt >= 1000) { this.lastRecoveryAt = Date.now(); this.recover(); }
    this.timeout = setTimeout(() => this.requestRecovery(), 3000);
  }
}
