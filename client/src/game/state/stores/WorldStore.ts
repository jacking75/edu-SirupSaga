import { WorldProjection, type ActorChange, type ActorProjection, type MapBaseline, type MapKey, type SnapshotPart } from "../../../features/world/projection";
import { StoreBase } from "../Store";

/** despawn 한 건. reason 1은 시야 이탈, 2는 맵에서 제거(사망 등)다. */
export interface WorldDespawn { slot: number; generation: number; reason: number }
export interface WorldState {
  baseline: MapBaseline | undefined; actors: ActorProjection[]; loading: boolean;
  /**
   * 이번 게시를 일으킨 despawn이다(다음 게시에는 비어 있다). actor 목록만으로는 사라진 원인을 알 수 없어서 둔다.
   * 렌더러는 reason 2면 사망 연출 뒤에, reason 1이면 즉시 view를 지운다(CL10).
   */
  despawns: readonly WorldDespawn[];
}
export interface WorldExpectation { worldId: number; channelId: number; ownerEpoch: bigint; contentHash: string }

const NO_DESPAWNS: readonly WorldDespawn[] = [];

/**
 * 맵 baseline·actor 목록 store다. 완전한 snapshot 설치 전에는 반쪽 월드를 내보내지 않는다.
 * 세션(입장·채널 인계)마다 기대 월드·채널·owner epoch로 새 projection을 만든다.
 */
export class WorldStore extends StoreBase<WorldState> {
  private projection: WorldProjection | undefined;
  private pendingDespawns: readonly WorldDespawn[] = NO_DESPAWNS;

  constructor(private readonly requestBaseline: (baselineId: bigint) => void) {
    super({ baseline: undefined, actors: [], loading: false, despawns: NO_DESPAWNS });
  }

  /** 입장 또는 인계 직후 호출한다. 이전 projection의 상태는 버린다. */
  session(expected: WorldExpectation): void {
    this.projection?.clear();
    this.projection = new WorldProjection(expected, (baseline, actors, loading) => {
      const despawns = this.pendingDespawns;
      this.pendingDespawns = NO_DESPAWNS;
      this.publish({ baseline, actors, loading, despawns });
    }, baselineId => this.requestBaseline(baselineId));
  }

  get active(): boolean { return Boolean(this.projection); }
  enter(value: MapBaseline): void { this.projection?.enter(value); }
  snapshot(value: SnapshotPart): void { this.projection?.snapshot(value); }
  spawn(key: MapKey, actor: ActorProjection): void { this.projection?.spawn(key, actor); }
  delta(value: ActorChange): void { this.projection?.delta(value); }
  deltaBatch(values: ActorChange[]): void { this.projection?.deltaBatch(values); }
  despawn(value: MapKey & { slot: number; generation: number; reason: number }): void {
    // projection이 받아들여 게시할 때만 원인이 state에 실린다. 무시된 despawn은 다음 게시에 섞이지 않는다.
    this.pendingDespawns = [{ slot: value.slot, generation: value.generation, reason: value.reason }];
    try { this.projection?.despawn(value); } finally { this.pendingDespawns = NO_DESPAWNS; }
  }
  /** 수신 순번 공백·예측 정체·응답 지연 때 baseline을 다시 받는다. 1초에 한 번으로 제한된다. */
  sequenceGap(): void { this.projection?.sequenceGap(); }

  /** 소켓 종료 시 호출한다. projection을 비우고 버린다. */
  clear(): void {
    const projection = this.projection;
    this.projection = undefined;
    projection?.clear();
  }
}
