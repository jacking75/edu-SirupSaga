// 캐시·펫·순간이동 돌 store(CL21 순간이동 돌, CL22 캐시샵·펫). 기존 개발 도구 `features/cashpet/controller.ts`의 규칙을 DOM 없이 옮겼다.
// - 서버가 입장 중 CashPetFull을 주기적으로 보낸다(요청 없음). 맵 바인딩·세션 세대가 맞고 serverTick이 줄지 않을 때만 받는다.
// - 작업은 한 번에 하나다. 결과가 확정(NotFound 아님)되고 Full serverTick이 결과 tick 이상이며 Full 인벤토리 revision이 표시 가방과 같으면 끝난다.
//   새 맵(baseline)에서 남은 작업이 있으면 같은 의도로 결과를 묻는다(query). NotFound면 사용자가 재전송·취소를 고른다.
import type { CashPetFull } from "../../../generated/protocol/CashPetFull";
import type { CashPetResult } from "../../../generated/protocol/CashPetResult";
import type { CashPetUse } from "../../../generated/protocol/CashPetUse";
import type { InventorySnapshot } from "../../../features/inventory/projection";
import type { MapBaseline } from "../../../features/world/projection";
import { StoreBase } from "../Store";

type Plain<T> = { [K in keyof T as T[K] extends (...args: never[]) => unknown ? never : K]: T[K] };
export type CashPetInput = Plain<CashPetUse>;
const EMPTY = "00000000-0000-0000-0000-000000000000";

/** 서버 CashPetAction */
export enum CashPetAction { Refresh, Query, Purchase, Withdraw, Deposit, EquipPet, UnequipPet, RenamePet, FeedPet, InteractPet, UseCash, IncreaseSlots, AddTeleportMap, DeleteTeleportMap }
/** 순간이동 돌 빈 칸(서버 TeleportRockState) */
export const EMPTY_TELEPORT_MAP = 999999999;
/** 일반·VIP 순간이동의 돌 */
export const TELEPORT_ROCKS = { regular: 5040000, vip: 5041000 } as const;

export interface CashPetState {
  full: CashPetFull | undefined;
  pending: CashPetInput | undefined;
  notFound: boolean;
  lastResult: CashPetResult | undefined;
}

export class CashPetStore extends StoreBase<CashPetState> {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private pendingValue: { input: CashPetInput; result?: CashPetResult; notFound?: boolean } | undefined;
  private readonly unresolved = new Map<string, NonNullable<CashPetStore["pendingValue"]>>();
  private recoveryBaseline = -1n;

  constructor(private readonly send: (input: CashPetInput) => void, private readonly available: () => boolean, private readonly inventory: () => InventorySnapshot | undefined) {
    super({ full: undefined, pending: undefined, notFound: false, lastResult: undefined });
  }

  get ownPending(): boolean { return Boolean(this.pendingValue); }
  get characterIdValue(): string { return this.characterId; }

  session(generation: bigint, characterId: string): void {
    this.clear();
    this.generation = generation; this.characterId = characterId; this.pendingValue = this.unresolved.get(characterId);
    this.refresh();
  }

  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (!baseline || loading) { this.baseline = undefined; this.publish({ ...this.state, full: undefined }); return; }
    if (this.baseline?.baselineId !== baseline.baselineId || this.baseline.ownerEpoch !== baseline.ownerEpoch) this.publish({ ...this.state, full: undefined });
    this.baseline = baseline;
    this.settle();
  }

  clear(): void {
    this.baseline = undefined; this.pendingValue = undefined; this.characterId = ""; this.recoveryBaseline = -1n;
    this.publish({ full: undefined, pending: undefined, notFound: false, lastResult: undefined });
  }

  full(value: CashPetFull): void {
    const b = this.baseline;
    if (!b || value.sessionGeneration !== this.generation || value.baselineId !== b.baselineId || value.ownerEpoch !== b.ownerEpoch || value.mapId !== b.mapId || value.instanceId !== b.instanceId || value.serverTick < (this.state.full?.serverTick ?? -1n)) return;
    if (!value.productVersion || !Array.isArray(value.products) || value.products.length > 100 || !Array.isArray(value.locker) || value.locker.length > 100 || !Array.isArray(value.pets) || value.pets.length > 128 || !Array.isArray(value.effects) || value.effects.length > 1) throw new Error("펫·캐시 Full 배열이 유효하지 않다.");
    if (value.teleportRevision < 0n || !Array.isArray(value.regularTeleportMaps) || value.regularTeleportMaps.length !== 5 || !Array.isArray(value.vipTeleportMaps) || value.vipTeleportMaps.length !== 10 || [...value.regularTeleportMaps, ...value.vipTeleportMaps].some(map => !Number.isSafeInteger(map) || map < 1 || map > 2147483647)) throw new Error("순간이동 저장 목록이 유효하지 않다.");
    const ids = new Set<string>(), sns = new Set<number>();
    for (const p of value.products) { if (!p || sns.has(p.sn) || p.price < 1 || !Array.isArray(p.packageItems)) throw new Error("캐시 상품이 유효하지 않다."); sns.add(p.sn); }
    for (const i of value.locker) { if (!i || ids.has(i.instanceId) || i.quantity < 1) throw new Error("캐시 보관함이 유효하지 않다."); ids.add(i.instanceId); }
    ids.clear();
    for (const p of value.pets) { if (!p || ids.has(p.instanceId) || p.generation < 1n || p.ownerGeneration < 1n || p.fullness < 0 || p.fullness > 100) throw new Error("펫 generation·상태가 유효하지 않다."); ids.add(p.instanceId); }
    for (const effect of value.effects) if (!effect || effect.itemId < 5120000 || effect.itemId > 5120009 || effect.expiresAt < 1n) throw new Error("캐시 효과가 유효하지 않다.");
    this.publish({ ...this.state, full: value });
    this.settle();
  }

  result(value: CashPetResult): void {
    const pending = this.pendingValue;
    if (value.sessionGeneration !== this.generation || !pending || value.operationId !== pending.input.operationId || value.status === "Pending") return;
    pending.result = value; pending.notFound = value.status === "NotFound";
    this.publish({ ...this.state, lastResult: value });
    if (pending.notFound) this.notify({ key: "notFound" });
    else if (!value.accepted) this.notify({ key: "rejected", code: value.code ?? "", accepted: false, value: pending.input.action });
    this.settle();
  }

  /** 인벤토리가 바뀌었다(결과 반영을 다시 확인한다) */
  inventoryChanged(): void { this.settle(); }

  /** 작업을 보낸다. 보낼 수 없으면(입장 전·Full 없음·대기 중·가방 revision 불일치) false */
  submit(action: CashPetAction, fields: Partial<CashPetInput> = {}): boolean {
    const b = this.baseline, s = this.state.full, inventory = this.inventory();
    if (!b || !s || !inventory || !this.available() || this.pendingValue || s.inventoryRevision !== inventory.revision) return false;
    const input: CashPetInput = {
      operationId: crypto.randomUUID(), query: false, action, accountRevision: s.accountRevision, petRevision: s.petRevision, inventoryRevision: inventory.revision,
      teleportRevision: s.teleportRevision, productVersion: s.productVersion, sn: 0, currency: 0, instanceId: EMPTY, text: "", value: 0, targetValue: 0,
      mapId: b.mapId, baselineId: b.baselineId, sessionGeneration: this.generation, ownerEpoch: b.ownerEpoch, ...fields
    };
    if (!Number.isSafeInteger(input.value) || input.value < 0 || input.value > 2147483647 || !Number.isSafeInteger(input.targetValue) || input.targetValue < 0 || input.targetValue > 2147483647) return false;
    this.pendingValue = { input };
    this.unresolved.set(this.characterId, this.pendingValue);
    this.recoveryBaseline = b.baselineId;
    this.transmit(input, false);
    this.refresh();
    return true;
  }

  /** NotFound 작업을 같은 의도로 다시 보낸다(사용자 확인 뒤) */
  retry(): void { const pending = this.pendingValue; if (pending?.notFound) { pending.notFound = false; pending.result = undefined; this.transmit(pending.input, false); this.refresh(); } }
  /** NotFound 작업을 버린다 */
  cancel(): void { if (this.pendingValue?.notFound) { this.unresolved.delete(this.characterId); this.pendingValue = undefined; this.refresh(); } }

  /** 가방 revision이 Full과 같고 대기 작업이 없다 */
  get ready(): boolean {
    const s = this.state.full, inventory = this.inventory();
    return Boolean(s && inventory && !this.pendingValue && this.available() && s.inventoryRevision === inventory.revision);
  }

  private settle(): void {
    const pending = this.pendingValue, result = pending?.result, s = this.state.full, inventory = this.inventory();
    if (pending && result && !pending.notFound && s && inventory && s.serverTick >= result.serverTick && s.inventoryRevision === inventory.revision) {
      this.pendingValue = undefined; this.unresolved.delete(this.characterId);
      if (result.accepted) this.notify({ key: "committed", code: result.code ?? "", accepted: true, value: pending.input.action });
    }
    this.refresh();
    if (this.pendingValue && this.baseline && this.available() && this.recoveryBaseline !== this.baseline.baselineId) {
      this.recoveryBaseline = this.baseline.baselineId;
      this.transmit(this.pendingValue.input, true);
    }
  }

  private transmit(input: CashPetInput, query: boolean): void {
    const b = this.baseline;
    if (!b || !this.available()) return;
    this.send({ ...input, query, mapId: b.mapId, baselineId: b.baselineId, ownerEpoch: b.ownerEpoch, sessionGeneration: this.generation });
  }

  private refresh(): void {
    const pending = this.pendingValue;
    if (this.state.pending !== pending?.input || this.state.notFound !== Boolean(pending?.notFound)) this.publish({ ...this.state, pending: pending?.input, notFound: Boolean(pending?.notFound) });
  }
}
