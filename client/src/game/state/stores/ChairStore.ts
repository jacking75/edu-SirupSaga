// 의자 store(CL21 7번). 기존 개발 도구 `features/chair/controller.ts`의 규칙을 DOM 없이 옮겼다.
// - ChairFull은 맵 바인딩·세션 세대가 맞고 revision이 줄지 않을 때만 받는다. 착석 상태가 없으면 1초마다 Full을 묻는다.
// - 앉기(action 1, 설치 아이템 instance)·서기(action 2)는 하나만 보낸다. 남은 작업은 1초마다 읽기 전용으로 결과를 묻는다.
//   NotFound면 사용자가 같은 ID·내용의 재전송 또는 취소를 고른다. 미해결 작업은 캐릭터별로 세션을 넘어 남긴다.
// 다른 사람의 앉은 모습은 actor action `chair:<itemId>`로 그린다(서버가 주변에 알린다).
import type { ChairFull } from "../../../generated/protocol/ChairFull";
import type { ChairResult } from "../../../generated/protocol/ChairResult";
import type { ChairUse } from "../../../generated/protocol/ChairUse";
import type { InventorySnapshot } from "../../../features/inventory/projection";
import type { MapBaseline } from "../../../features/world/projection";
import { StoreBase } from "../Store";

type Plain<T> = { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] };
const EMPTY = "00000000-0000-0000-0000-000000000000";

export interface ChairState { full: ChairFull | undefined; pending: boolean }

/** 의자(설치 아이템 301xxxx) */
export const isChairItem = (itemId: number, category: number): boolean => Math.trunc(itemId / 10000) === 301 && category === 3;

export class ChairStore extends StoreBase<ChairState> {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private character = "";
  private pendingValue: Plain<ChairUse> | undefined;
  private readonly unresolved = new Map<string, Plain<ChairUse>>();
  private retryAt = 0;
  private notFound = false;
  private readonly stopPolling: () => void;

  constructor(private readonly send: (value: Plain<ChairUse>) => void, private readonly available: () => boolean,
    private readonly inventory: () => InventorySnapshot | undefined, every: (ms: number, fn: () => void) => () => void) {
    super({ full: undefined, pending: false });
    this.stopPolling = every(1000, () => {
      if (!this.binding() || !this.available() || Date.now() < this.retryAt) return;
      this.retryAt = Date.now() + 1000;
      if (this.pendingValue) { if (!this.notFound) this.query(); } else if (!this.state.full) this.request();
    });
  }

  get ownPending(): boolean { return Boolean(this.pendingValue); }
  /** 앉아 있는 의자 아이템 ID(0이면 서 있다) */
  get seated(): number { return this.state.full?.itemId ?? 0; }

  session(generation: bigint, character: string): void {
    if (this.pendingValue) this.unresolved.set(this.character, this.pendingValue);
    this.generation = generation; this.character = character; this.pendingValue = this.unresolved.get(character); this.baseline = undefined; this.retryAt = 0; this.notFound = false;
    this.publish({ full: undefined, pending: Boolean(this.pendingValue) });
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (loading || !baseline) { this.baseline = undefined; this.publish({ ...this.state, full: undefined }); return; }
    const b = this.baseline;
    if (b?.baselineId !== baseline.baselineId || b?.ownerEpoch !== baseline.ownerEpoch || b?.mapId !== baseline.mapId || b?.instanceId !== baseline.instanceId) { this.retryAt = 0; this.publish({ ...this.state, full: undefined }); }
    this.baseline = baseline;
  }

  clear(): void {
    if (this.pendingValue) this.unresolved.set(this.character, this.pendingValue);
    this.pendingValue = undefined; this.baseline = undefined;
    this.publish({ full: undefined, pending: false });
  }
  dispose(): void { this.stopPolling(); }

  full(value: ChairFull): void {
    const b = this.baseline;
    if (!b || value.mapId !== b.mapId || value.worldId !== b.worldId || value.channelId !== b.channelId || value.instanceId !== b.instanceId || value.baselineId !== b.baselineId || value.ownerEpoch !== b.ownerEpoch || value.sessionGeneration !== this.generation) return;
    if (this.state.full && value.revision < this.state.full.revision) return;
    this.publish({ ...this.state, full: value });
  }

  result(value: ChairResult): void {
    const b = this.baseline, pending = this.pendingValue;
    if (!b || !pending || value.mapId !== b.mapId || value.baselineId !== b.baselineId || value.ownerEpoch !== b.ownerEpoch || value.sessionGeneration !== this.generation || value.operationId !== pending.operationId) return;
    if (value.status === "Committed" || value.status === "Rejected") {
      this.pendingValue = undefined; this.unresolved.delete(this.character);
      this.publish({ ...this.state, pending: false });
      this.notify({ key: value.accepted ? "committed" : "rejected", code: value.code ?? "", accepted: value.accepted, value: pending.action });
    } else if (value.status === "NotFound" && !this.notFound) {
      this.notFound = true;
      this.notify({ key: "notFound" });
    }
  }

  /** NotFound 작업을 같은 ID·내용으로 다시 보낸다(사용자 확인 뒤) */
  retry(): void {
    const binding = this.binding(), pending = this.pendingValue;
    if (!this.notFound || !binding || !pending || !this.available()) return;
    this.notFound = false;
    this.send({ ...pending, ...binding, readOnly: false });
  }

  /** NotFound 작업을 버린다 */
  cancel(): void {
    if (!this.notFound) return;
    this.notFound = false; this.pendingValue = undefined; this.unresolved.delete(this.character);
    this.publish({ ...this.state, pending: false });
  }

  /** 앉는다. 보냈으면 true */
  sit(itemInstanceId: string): boolean { return this.use(1, itemInstanceId); }
  /** 일어난다. 앉아 있지 않으면 보내지 않는다 */
  stand(): boolean { return this.seated > 0 && this.use(2, EMPTY); }

  private use(action: number, item: string): boolean {
    const binding = this.binding(), inventory = this.inventory(), full = this.state.full;
    if (!binding || !full || !inventory || this.pendingValue || !this.available() || !item) return false;
    this.pendingValue = { ...binding, operationId: crypto.randomUUID(), action, itemInstanceId: item, expectedRevision: full.revision,
      inventoryRevision: inventory.revision, statsRevision: inventory.stats.statsRevision, readOnly: false, requestFull: false };
    this.unresolved.set(this.character, this.pendingValue);
    this.send(this.pendingValue);
    this.publish({ ...this.state, pending: true });
    return true;
  }

  private binding(): Pick<ChairUse, "mapId" | "baselineId" | "sessionGeneration" | "ownerEpoch"> | undefined {
    const b = this.baseline;
    return b ? { mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch } : undefined;
  }

  private request(): void {
    const binding = this.binding(); if (!binding) return;
    this.send({ ...binding, operationId: EMPTY, action: 1, itemInstanceId: EMPTY, expectedRevision: 0n, inventoryRevision: 0n, statsRevision: 0n, readOnly: false, requestFull: true });
  }

  private query(): void { const binding = this.binding(); if (this.pendingValue && binding && this.available()) this.send({ ...this.pendingValue, ...binding, readOnly: true }); }
}
