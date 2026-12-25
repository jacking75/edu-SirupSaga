export interface MapKey {
  worldId: number; channelId: number; mapId: number; instanceId: string; baselineId: bigint; ownerEpoch: bigint;
}
export interface ActorProjection {
  slot: number; generation: number; kind: number; contentId: string; name: string; x: number; y: number; revision: bigint;
  hp?: number; maxHp?: number; action?: string;
  /** S1 바라보는 방향(-1 왼쪽, 1 오른쪽). S1 이전 데이터에는 없거나 0이다. */
  facing?: number;
  equipment?: { slot: number; itemId: number }[];
  appearance?: { skin: number; face: number; hair: number; gender: number; revision: bigint } | null;
}
export type ActorChange = MapKey & { slot: number; generation: number; x: number; y: number; fromRevision: bigint; toRevision: bigint; hp?: number; maxHp?: number; action?: string; facing?: number; equipment?: { slot: number; itemId: number }[]; appearance?: ActorProjection["appearance"] };
export interface MapBaseline extends MapKey {
  selfSlot: number; selfGeneration: number; contentHash: string; serverTick: bigint; snapshotId: string; chunkCount: number;
}
export interface SnapshotPart extends MapKey {
  snapshotId: string; contentHash: string; chunkIndex: number; chunkCount: number; actors: ActorProjection[];
}

// 완전한 snapshot 설치 전에는 반쪽 월드를 표시하지 않는다. 슬롯 재사용은 generation으로 구분한다.
export class WorldProjection {
  private baseline: MapBaseline | undefined;
  private readonly chunks = new Map<number, ActorProjection[]>();
  private readonly actors = new Map<number, ActorProjection>();
  private readonly retired = new Map<number, { generation: number; revision: bigint; removed: boolean }>();
  private installed = false;
  private timeout: ReturnType<typeof setTimeout> | undefined;
  private lastRecoveryAt = 0;

  constructor(
    private readonly expected: { worldId: number; channelId: number; ownerEpoch: bigint; contentHash: string },
    private readonly changed: (baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean) => void,
    private readonly recover: (baselineId: bigint) => void
  ) {}

  enter(value: MapBaseline): void {
    if (value.worldId !== this.expected.worldId || value.channelId !== this.expected.channelId || value.contentHash !== this.expected.contentHash || value.ownerEpoch < this.expected.ownerEpoch)
      throw new Error("선택 채널·콘텐츠·owner epoch가 다른 맵 입장이다.");
    if (value.chunkCount < 1 || value.chunkCount > 64 || value.selfSlot < 0 || value.selfGeneration < 1) throw new Error("baseline 상한 또는 actor handle이 유효하지 않다.");
    if (this.baseline && value.ownerEpoch === this.baseline.ownerEpoch && value.baselineId <= this.baseline.baselineId) return;
    this.reset();
    this.baseline = { ...value };
    this.changed(this.baseline, [], true);
    this.timeout = setTimeout(() => this.requestRecovery(), 3000);
  }

  snapshot(value: SnapshotPart): void {
    if (!this.matches(value) || !this.baseline || this.installed) return;
    if (value.snapshotId !== this.baseline.snapshotId || value.contentHash !== this.expected.contentHash || value.chunkCount !== this.baseline.chunkCount || value.chunkIndex < 0 || value.chunkIndex >= value.chunkCount || value.actors.length > 128)
      throw new Error("snapshot 식별자·chunk 상한·콘텐츠가 다르다.");
    if (this.chunks.has(value.chunkIndex)) return;
    this.chunks.set(value.chunkIndex, value.actors.map(actor => ({ ...actor })));
    if (this.chunks.size !== this.baseline.chunkCount) return;
    for (let index = 0; index < this.baseline.chunkCount; index++) {
      for (const actor of this.chunks.get(index)!) {
        this.validateActor(actor);
        if (this.actors.has(actor.slot)) throw new Error("snapshot actor slot이 중복된다.");
        this.actors.set(actor.slot, actor);
      }
    }
    if (this.actors.get(this.baseline.selfSlot)?.generation !== this.baseline.selfGeneration) throw new Error("snapshot의 자기 actor가 없다.");
    this.installed = true;
    this.chunks.clear();
    if (this.timeout) clearTimeout(this.timeout);
    this.publish();
  }

  spawn(key: MapKey, actor: ActorProjection): void {
    if (!this.matches(key) || !this.installed) return;
    this.validateActor(actor);
    const retired = this.retired.get(actor.slot);
    if (retired && (retired.generation > actor.generation || retired.generation === actor.generation && (retired.removed || retired.revision > actor.revision))) return;
    const current = this.actors.get(actor.slot);
    if (current && (current.generation > actor.generation || current.generation === actor.generation && current.revision >= actor.revision)) return;
    this.actors.set(actor.slot, { ...actor });
    this.retired.delete(actor.slot);
    this.publish();
  }

  delta(key: ActorChange): void {
    if (this.applyDelta(key)) this.publish();
  }

  deltaBatch(changes: ActorChange[]): void {
    if (changes.length < 1 || changes.length > 16) throw new Error("actor 변화 묶음의 상한이 잘못됐다.");
    let changed = false;
    for (const change of changes) changed = this.applyDelta(change) || changed;
    if (changed) this.publish();
  }

  private applyDelta(key: ActorChange): boolean {
    if (!this.matches(key) || !this.installed) return false;
    const actor = this.actors.get(key.slot);
    if (!actor && (this.retired.get(key.slot)?.generation ?? 0) >= key.generation) return false;
    if (actor && actor.generation !== key.generation) return false;
    if (!actor || actor.revision !== key.fromRevision || key.toRevision <= key.fromRevision) {
      if (!actor || key.toRevision > actor.revision) this.requestRecovery();
      return false;
    }
    if (!Number.isInteger(key.x) || !Number.isInteger(key.y)) throw new Error("actor 좌표가 정수가 아니다.");
    if (key.appearance && actor.appearance && key.appearance.revision < actor.appearance.revision) { this.requestRecovery(); return false; }
    const next = { ...actor, x: key.x, y: key.y, revision: key.toRevision };
    if (key.hp !== undefined) Object.assign(next, { hp: key.hp, maxHp: key.maxHp, action: key.action });
    if (key.facing === -1 || key.facing === 1) next.facing = key.facing;
    if (key.equipment) next.equipment = key.equipment.map(value => ({ ...value }));
    if (key.appearance !== undefined) next.appearance = key.appearance && { ...key.appearance };
    this.validateActor(next);
    this.actors.set(key.slot, next);
    return true;
  }

  despawn(key: MapKey & { slot: number; generation: number; reason: number }): void {
    if (!this.matches(key) || !this.installed) return;
    if (this.actors.get(key.slot)?.generation !== key.generation) return;
    if (![1, 2].includes(key.reason)) throw new Error("등록되지 않은 despawn 원인이다.");
    this.retired.set(key.slot, { generation: key.generation, revision: this.actors.get(key.slot)!.revision, removed: key.reason === 2 });
    this.actors.delete(key.slot);
    this.publish();
  }

  clear(): void {
    this.reset();
    this.changed(undefined, [], false);
  }

  private reset(): void {
    if (this.timeout) clearTimeout(this.timeout);
    this.baseline = undefined;
    this.installed = false;
    this.chunks.clear();
    this.actors.clear();
    this.retired.clear();
  }

  sequenceGap(): void { if (this.baseline) this.requestRecovery(); else this.recover(0n); }

  private matches(key: MapKey): boolean {
    const current = this.baseline;
    return Boolean(current && current.worldId === key.worldId && current.channelId === key.channelId && current.mapId === key.mapId && current.instanceId === key.instanceId && current.baselineId === key.baselineId && current.ownerEpoch === key.ownerEpoch);
  }

  private validateActor(actor: ActorProjection): void {
    const appearance = actor.appearance;
    if (appearance && (!Number.isInteger(appearance.skin) || appearance.skin < 0 || appearance.skin > 255 || !Number.isInteger(appearance.face) || appearance.face < 1 || !Number.isInteger(appearance.hair) || appearance.hair < 1 || ![0, 1].includes(appearance.gender) || appearance.revision < 0n)) throw new Error("actor 외형 계약이 유효하지 않다.");
    if (actor.equipment && (actor.equipment.length > 20 || new Set(actor.equipment.map(value => value.slot)).size !== actor.equipment.length ||
      actor.equipment.some(value => !Number.isInteger(value.slot) || value.slot < -20 || value.slot > -1 || !Number.isInteger(value.itemId) || value.itemId < 1))) throw new Error("actor 장비 계약이 유효하지 않다.");
    if (actor.hp !== undefined && (!Number.isInteger(actor.hp) || actor.hp < 0 || !Number.isInteger(actor.maxHp) || actor.hp > actor.maxHp!)) throw new Error("actor 체력 계약이 유효하지 않다.");
    if (!Number.isInteger(actor.slot) || actor.slot < 0 || !Number.isInteger(actor.generation) || actor.generation < 1 || !Number.isInteger(actor.x) || !Number.isInteger(actor.y) || actor.revision < 0n || ![1, 2, 3, 4, 5].includes(actor.kind))
      throw new Error("actor handle·좌표·종류가 유효하지 않다.");
  }

  private requestRecovery(): void {
    if (!this.baseline || Date.now() - this.lastRecoveryAt < 1000) return;
    this.lastRecoveryAt = Date.now();
    this.recover(this.baseline.baselineId);
    if (!this.installed) this.timeout = setTimeout(() => this.requestRecovery(), 3000);
  }

  private publish(): void { this.changed(this.baseline, [...this.actors.values()].map(actor => ({ ...actor })), !this.installed); }
}
