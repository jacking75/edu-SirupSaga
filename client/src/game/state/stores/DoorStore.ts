// 미스틱 도어 store(CL21 6번). 기존 개발 도구 `features/ability/door.ts`의 규칙을 DOM 없이 옮겼다.
// - DoorFull은 맵 바인딩·세션 세대가 맞고 serverTick이 줄지 않을 때만 받는다. 문은 현재 맵 문만 온다.
// - 이동(DoorUse action 0)은 하나만 보낸다. 결과가 Pending이면 기다린다.
//   NotFound면 사용자가 같은 ID 재전송 또는 취소를 고른다. 새 맵(baseline)에 들어왔는데 결과를 못 받았으면 같은 ID로 결과를 묻는다(복구).
import type { DoorFull } from "../../../generated/protocol/DoorFull";
import type { DoorResult } from "../../../generated/protocol/DoorResult";
import type { DoorUse } from "../../../generated/protocol/DoorUse";
import type { MapBaseline } from "../../../features/world/projection";
import { StoreBase } from "../Store";

export interface DoorEntry { instanceId: string; ownerCharacterId: string; canUse: boolean; x: number; y: number; targetMapId: number; expiresAt: bigint }
export interface DoorState { doors: DoorEntry[]; pending: boolean; notFound: boolean }
type Plain<T> = { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] };

/** 문 사용 범위(서버 MysticDoorRepository: |dx| ≤ 48, |dy| ≤ 96) */
export const DOOR_RANGE = { x: 48, y: 96 } as const;

export class DoorStore extends StoreBase<DoorState> {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private tick = -1n;
  private pendingValue: { operationId: string; doorInstanceId: string; notFound?: boolean } | undefined;
  private readonly unresolved = new Map<string, { operationId: string; doorInstanceId: string; notFound?: boolean }>();
  private recoveryBaseline = -1n;

  constructor(private readonly send: (value: Plain<DoorUse>) => void, private readonly available: () => boolean) {
    super({ doors: [], pending: false, notFound: false });
  }

  get ownPending(): boolean { return Boolean(this.pendingValue); }

  session(generation: bigint, characterId: string): void {
    this.clear();
    this.generation = generation; this.characterId = characterId; this.pendingValue = this.unresolved.get(characterId);
    this.refresh();
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (!baseline || loading) { this.baseline = undefined; this.tick = -1n; this.publish({ ...this.state, doors: [] }); return; }
    if (this.baseline?.baselineId !== baseline.baselineId || this.baseline.ownerEpoch !== baseline.ownerEpoch) { this.tick = -1n; this.publish({ ...this.state, doors: [] }); }
    this.baseline = baseline;
    this.recover();
  }

  clear(): void { this.baseline = undefined; this.pendingValue = undefined; this.characterId = ""; this.recoveryBaseline = -1n; this.tick = -1n; this.publish({ doors: [], pending: false, notFound: false }); }

  full(value: DoorFull): void {
    const key = this.baseline;
    if (!key || value.sessionGeneration !== this.generation || value.ownerEpoch !== key.ownerEpoch || value.baselineId !== key.baselineId || value.worldId !== key.worldId || value.channelId !== key.channelId || value.mapId !== key.mapId || value.instanceId !== key.instanceId || value.serverTick < this.tick) return;
    if (!Array.isArray(value.doors) || value.doors.length > 128) throw new Error("문 Full 배열이 유효하지 않다.");
    const ids = new Set<string>();
    const doors = value.doors.map(door => {
      if (!door || ids.has(door.instanceId) || door.mapId !== key.mapId || door.expiresAt < 1n) throw new Error("문 위치·식별자가 유효하지 않다.");
      ids.add(door.instanceId);
      return { instanceId: door.instanceId, ownerCharacterId: door.ownerCharacterId, canUse: door.canUse, x: door.x, y: door.y, targetMapId: door.targetMapId, expiresAt: door.expiresAt };
    });
    this.tick = value.serverTick;
    this.publish({ ...this.state, doors });
  }

  result(value: DoorResult): void {
    const pending = this.pendingValue;
    if (value.sessionGeneration !== this.generation || !pending || value.operationId !== pending.operationId || value.doorInstanceId !== pending.doorInstanceId || value.status === "Pending") return;
    if (value.status === "NotFound") pending.notFound = true;
    else { this.pendingValue = undefined; this.unresolved.delete(this.characterId); }
    this.refresh();
    if (value.status !== "NotFound") this.notify({ key: value.accepted ? "committed" : "rejected", code: value.code ?? "", accepted: value.accepted });
    else this.notify({ key: "notFound" });
  }

  /** 범위 안의 쓸 수 있는 문 */
  doorInRange(x: number, y: number): DoorEntry | undefined {
    return this.state.doors.find(door => Math.abs(door.x - x) <= DOOR_RANGE.x && Math.abs(door.y - y) <= DOOR_RANGE.y);
  }

  /** 문으로 이동한다. 보냈으면 true */
  use(door: DoorEntry): boolean {
    const key = this.baseline;
    if (!key || !door.canUse || !this.available() || this.pendingValue) return false;
    this.pendingValue = { operationId: crypto.randomUUID(), doorInstanceId: door.instanceId };
    this.unresolved.set(this.characterId, this.pendingValue);
    this.recoveryBaseline = key.baselineId;
    this.transmit(0);
    this.refresh();
    return true;
  }

  /** NotFound 작업을 같은 ID로 다시 보낸다(사용자 확인 뒤) */
  retry(): void { if (this.pendingValue?.notFound && this.available()) { this.pendingValue.notFound = false; this.transmit(0); this.refresh(); } }
  /** NotFound 작업을 버린다 */
  cancel(): void { if (this.pendingValue?.notFound) { this.pendingValue = undefined; this.unresolved.delete(this.characterId); this.refresh(); } }

  private recover(): void {
    if (this.pendingValue && this.baseline && this.available() && this.recoveryBaseline !== this.baseline.baselineId) {
      this.recoveryBaseline = this.baseline.baselineId;
      this.transmit(1);
    }
  }

  private transmit(action: number): void {
    const key = this.baseline, pending = this.pendingValue;
    if (!key || !pending) return;
    this.send({ operationId: pending.operationId, doorInstanceId: pending.doorInstanceId, action, mapId: key.mapId, baselineId: key.baselineId, sessionGeneration: this.generation, ownerEpoch: key.ownerEpoch });
  }

  private refresh(): void { this.publish({ ...this.state, pending: Boolean(this.pendingValue), notFound: Boolean(this.pendingValue?.notFound) }); }
}
