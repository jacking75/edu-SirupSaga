import { CombatProjection, type CombatPart, type CombatSnapshot, type GrowthStats, type WorldDrop } from "../../../features/world/combatProjection";
import type { ActorProjection, MapBaseline, MapKey } from "../../../features/world/projection";
import type { InventorySnapshot } from "../../../features/inventory/projection";
import type { ContentStore } from "../ContentStore";
import { PendingOperations } from "../PendingOperation";
import { StoreBase } from "../Store";
import type { AssetLock } from "../conflicts";

export interface AttackReply extends MapKey {
  sessionGeneration: bigint; serverTick: bigint; attackId: string; accepted: boolean; code: string;
  sourceSlot: number; sourceGeneration: number; targetSlot: number; targetGeneration: number;
  damage: number; targetHp: number; killed: boolean; killRewardId: string; kind: number; direction: number;
  /** CL03 S3. 치명타·빗나감 표시(피해 숫자 색). 이전 기록 재생에는 없을 수 있다. */
  critical?: boolean; miss?: boolean;
}
export interface PickupReply extends MapKey {
  sessionGeneration: bigint; serverTick: bigint; operationId: string; dropId: string; accepted: boolean; code: string;
  isMesos: boolean; itemId: number; quantity: bigint; itemBalance: bigint; status: string;
}
export interface ReviveReply extends MapKey { sessionGeneration: bigint; serverTick: bigint; intentId: string; accepted: boolean; code: string }
export interface ReviveHandling { handled: boolean; accepted: boolean }
export interface CombatBinding { mapId: number; baselineId: bigint; sessionGeneration: bigint; ownerEpoch: bigint }
export interface CombatPolicy { meleeRangePixels: number; rangedRangePixels: number; verticalRangePixels: number }
interface PickupIntent { operationId: string; dropId: string }

export interface CombatSender {
  attack(value: CombatBinding & { attackId: string; attackSequence: bigint; targetSlot: number; targetGeneration: number; direction: number; kind: number }): void;
  pickup(value: CombatBinding & { operationId: string; dropId: string }): void;
  revive(value: CombatBinding & { intentId: string }): void;
  pickupQuery(value: CombatBinding & { operationId: string; dropId: string }): void;
}
export interface CombatHooks {
  recover(): void;
  alive(value: boolean): void;
  pauseMovement(): void;
  recoverInventory?(): void;
  committed?(value: CombatPart): void;
  settleRevive?(): void;
  recoverAbility?(): void;
}
export interface CombatState {
  /** 표시할 성장 상태다. NPC 효과 묶음 확정 전에는 인벤토리가 확정한 값을 쓴다. */
  stats: GrowthStats | undefined;
  snapshot: CombatSnapshot | undefined;
  drops: WorldDrop[];
  actors: ActorProjection[];
  characterId: string;
  loading: boolean;
  suspended: boolean;
  policy: CombatPolicy | undefined;
  weaponId: number;
  inventoryBusy: boolean;
  attacking: boolean;
  /** 드롭 획득 요청이 응답을 기다리는 중이다(버튼 잠금). */
  pickingUp: boolean;
  reviving: boolean;
  /** 확정 전 드롭 획득 작업이 있다(자산 잠금). */
  pickupPending: boolean;
  pickupNotFound: boolean;
  lastAttack: AttackReply | undefined;
  lastPickup: PickupReply | undefined;
  rewardIds: string[];
}

/** 공격·드롭 획득·부활 대기와 성장·드롭 snapshot을 담당한다. DOM을 다루지 않는다. */
export class CombatStore extends StoreBase<CombatState> {
  private readonly projection: CombatProjection;
  private readonly pickups = new PendingOperations<PickupIntent, PickupReply>();
  private baseline: MapBaseline | undefined;
  private actors: ActorProjection[] = [];
  private characterId = "";
  private generation = 0n;
  private snapshot: CombatSnapshot | undefined;
  private loading = true;
  private suspended = false;
  private attackSequence = 0n;
  private attackId: string | undefined;
  private pickupId: string | undefined;
  private reviveId: string | undefined;
  private readonly pendingTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly rewardIds = new Set<string>();
  private lastAttack: AttackReply | undefined;
  private lastPickup: PickupReply | undefined;
  private resultTick = -1n;
  private policy: CombatPolicy | undefined;
  private readonly rulesLoading: Promise<void>;
  private inventoryBusy = true;
  private weaponId = 0;
  private inventorySnapshot: InventorySnapshot | undefined;
  private presentationPending = false;

  constructor(content: ContentStore, private readonly send: CombatSender, private readonly hooks: CombatHooks) {
    super(emptyState());
    this.projection = new CombatProjection((value, loading) => {
      this.snapshot = value; this.loading = loading;
      if (value && !loading) {
        if (value.reason === "kill" && !/^0{8}-/.test(value.operationId)) this.rewardIds.add(value.operationId);
        this.hooks.alive(value.stats.hp > 0);
        if (value.reason === "revive" && value.operationId === this.reviveId) { this.finish(this.reviveId); this.reviveId = undefined; this.notify({ key: "revived" }); }
      }
      this.refresh();
    }, () => this.hooks.recover(), () => this.hooks.recoverInventory?.(), value => this.hooks.committed?.(value), () => this.hooks.recoverAbility?.());
    this.rulesLoading = content.rules<{ testPolicy?: CombatPolicy }>("combat").then(rules => {
      const policy = rules.testPolicy;
      if (![policy?.meleeRangePixels, policy?.rangedRangePixels, policy?.verticalRangePixels].every(value => Number.isInteger(value) && value! > 0)) throw new Error("전투 범위 계약이 없다.");
      this.policy = policy; this.refresh();
    }).catch(() => this.notify({ key: "rulesFailed" }));
  }

  session(generation: bigint, characterId: string): void {
    this.clear(); this.generation = generation; this.characterId = characterId; this.attackSequence = 0n;
    const pending = this.pickups.restore(characterId, false); this.pickupId = pending?.operationId;
    this.projection.session(generation, characterId);
  }
  project(baseline: MapBaseline | undefined, actors: ActorProjection[], loading: boolean): void {
    const changed = this.baseline?.baselineId !== baseline?.baselineId || this.baseline?.ownerEpoch !== baseline?.ownerEpoch;
    this.baseline = baseline; this.actors = actors;
    if (changed) { this.finish(this.attackId); this.attackId = undefined; this.resultTick = -1n; }
    this.projection.project(baseline, loading); this.refresh();
  }
  full(value: CombatPart): void { this.projection.full(value); }
  whenRulesLoaded(): Promise<void> { return this.rulesLoading; }
  get ready(): boolean { return Boolean(this.snapshot) && !this.loading; }
  // 같은 맵의 새 CombatFull 조립 중에도 마지막 확정 목록을 보존한다.
  // 빈 중간 목록은 실제 드롭 선택을 지워 리액터 입력을 불가능하게 만든다.
  get groundDrops(): WorldDrop[] { return this.suspended ? [] : this.snapshot?.drops ?? []; }
  busyKinds(): Set<AssetLock> { return this.pickups.current ? new Set<AssetLock>(["pickup"]) : new Set(); }
  pause(): void { this.suspended = true; this.refresh(); }
  resume(): void { this.suspended = false; this.refresh(); if (this.pickups.current) this.queryPickup(); }
  inventory(value: InventorySnapshot | undefined, busy: boolean): void {
    this.inventorySnapshot = value; this.inventoryBusy = busy;
    this.weaponId = value?.items.find(item => item.slot === -11)?.itemId ?? 0;
    if (value) { this.projection.inventory(value.revision, value.skillRevision, value.effectRevision); this.projection.applyStats(value.stats, value.operationId, value.serverTick); }
    this.finishPickupIfConfirmed(); this.refresh();
    const pending = this.pickups.current;
    if (value && pending && pending.queries === 0 && !pending.result) this.queryPickup();
  }
  npcPresentation(value: boolean): void { if (this.presentationPending !== value) { this.presentationPending = value; this.refresh(); } }
  attackResult(value: AttackReply): void {
    if (!this.projection.matches(value) || value.serverTick < 0n) return;
    const ownsPending = value.attackId === this.attackId;
    if (value.serverTick < this.resultTick && !ownsPending) return;
    if (value.serverTick >= this.resultTick) this.resultTick = value.serverTick;
    // 피해 숫자 등 연출 이벤트는 state/eventsFromPackets.ts(PresentationEvents)가 AttackResult·S2를 함께 보고 한 번만 낸다(CL12).
    if (value.sourceSlot === this.baseline?.selfSlot && value.sourceGeneration === this.baseline.selfGeneration) {
      this.lastAttack = value;
      if (value.attackId === this.attackId) { this.finish(this.attackId); this.attackId = undefined; }
      this.notify(value.accepted ? value.killed ? { key: "killed" } : { key: "damage", value: value.damage } : { key: "rejected", code: value.code });
    }
    this.refresh();
  }
  pickupResult(value: PickupReply): void {
    const pending = this.pickups.current;
    if (!this.projection.matches(value) || value.operationId !== pending?.operationId || value.dropId !== pending.intent.dropId) return;
    if (!["Pending", "Committed", "Rejected", "NotFound"].includes(value.status) || value.accepted !== (value.status === "Committed")) throw new Error("획득 결과 계약이 잘못되었다.");
    this.lastPickup = value; this.pickups.record(value); this.finish(this.pickupId);
    if (value.status === "Pending") { this.notify({ key: "pickupPending" }); this.wait(this.pickupId!); }
    else if (value.status === "NotFound") this.notify({ key: "pickupNotFound" });
    else { this.notify(value.accepted ? { key: "pickedUp" } : { key: "rejected", code: value.code }); this.finishPickupIfConfirmed(); if (this.pickups.current) this.hooks.recover(); }
    this.refresh();
  }
  reviveResult(value: ReviveReply, leaving = false): ReviveHandling {
    if (!this.projection.matches(value) || value.intentId !== this.reviveId || value.serverTick < 0n) return { handled: false, accepted: false };
    if (!value.accepted) { this.finish(this.reviveId); this.reviveId = undefined; this.notify({ key: "rejected", code: value.code }); }
    else this.notify({ key: "reviveChecking" });
    if (!leaving) this.hooks.settleRevive?.();
    this.refresh();
    return { handled: true, accepted: value.accepted };
  }
  clear(): void {
    for (const timer of this.pendingTimers.values()) clearTimeout(timer);
    this.pendingTimers.clear(); this.baseline = undefined; this.actors = []; this.snapshot = undefined;
    this.attackId = undefined; this.pickupId = undefined; this.reviveId = undefined; this.lastAttack = undefined; this.lastPickup = undefined;
    this.pickups.detach(); this.inventorySnapshot = undefined; this.inventoryBusy = true; this.weaponId = 0;
    this.rewardIds.clear(); this.resultTick = -1n; this.suspended = false; this.projection?.clear(); this.refresh();
  }

  /** 버튼 잠금과 같은 규칙이다. 대상 선택 여부는 호출자가 따로 확인한다. */
  attackBlocked(kind: number): boolean {
    const stats = this.state.stats;
    // 원거리(kind 1)는 서버처럼 활(145)·석궁(146)만 허용한다(CombatSystem.Attack WeaponRequired).
    return this.actionBlocked(stats) || Boolean(this.attackId) || !this.policy || kind === 1 && ![145, 146].includes(Math.floor(this.weaponId / 10000));
  }
  pickupBlocked(): boolean { return this.actionBlocked(this.state.stats) || this.inventoryBusy || Boolean(this.pickupId); }
  reviveBlocked(): boolean { const stats = this.state.stats; return !stats || this.loading || this.suspended || stats.hp > 0 || Boolean(this.reviveId); }

  /** 공격(대상 slot 0/0이면 헛스윙, S4)을 보낸다. 보냈으면 AttackId, 막혔으면 undefined다. */
  attack(kind: number, target: { slot: number; generation: number }, direction: number): string | undefined {
    const binding = this.binding();
    if (!binding || this.attackBlocked(kind)) return undefined;
    const attackId = this.attackId = crypto.randomUUID(); this.wait(attackId);
    this.send.attack({ ...binding, attackId, attackSequence: ++this.attackSequence, targetSlot: target.slot, targetGeneration: target.generation, direction, kind });
    this.notify({ key: "attacking" }); this.refresh();
    return attackId;
  }
  pickup(dropId: string): void {
    const binding = this.binding();
    if (!binding || this.pickupBlocked() || !dropId) return;
    this.pickupId = crypto.randomUUID(); this.wait(this.pickupId);
    this.pickups.begin(this.characterId, this.pickupId, { operationId: this.pickupId, dropId });
    this.send.pickup({ ...binding, operationId: this.pickupId, dropId }); this.pickups.markSent(); this.notify({ key: "pickingUp" }); this.refresh();
  }
  revive(): void {
    const binding = this.binding();
    if (!binding || this.reviveBlocked()) return;
    this.reviveId = crypto.randomUUID(); this.wait(this.reviveId); this.hooks.pauseMovement();
    this.send.revive({ ...binding, intentId: this.reviveId }); this.notify({ key: "reviving" }); this.refresh();
  }
  queryPickup(): void {
    const key = this.binding(), pending = this.pickups.current;
    if (!key || !pending || this.suspended || this.loading || pending.characterId !== this.characterId) return;
    this.pickups.queried(); this.send.pickupQuery({ ...key, operationId: pending.operationId, dropId: pending.intent.dropId });
    this.finish(pending.operationId); this.wait(pending.operationId); this.notify({ key: "pickupQuerying" }); this.refresh();
  }
  retryPickup(): void {
    const key = this.binding(), pending = this.pickups.current;
    if (!key || !pending || this.suspended || this.loading || pending.result?.status !== "NotFound") return;
    pending.result = undefined; pending.queries = 0; this.send.pickup({ ...key, operationId: pending.operationId, dropId: pending.intent.dropId });
    this.finish(pending.operationId); this.wait(pending.operationId); this.notify({ key: "pickupResent" }); this.refresh();
  }
  /** 화면만 다시 그릴 때 쓴다(소유권 보호 남은 시간 갱신 등). */
  touch(): void { this.refresh(); }

  private actionBlocked(stats: GrowthStats | undefined): boolean { return !stats || this.loading || this.suspended || stats.hp === 0 || Boolean(this.reviveId); }
  private binding(): CombatBinding | undefined {
    if (!this.baseline) return;
    return { mapId: this.baseline.mapId, baselineId: this.baseline.baselineId, ownerEpoch: this.baseline.ownerEpoch, sessionGeneration: this.generation };
  }
  private finishPickupIfConfirmed(): void {
    const pending = this.pickups.current, result = pending?.result, snapshot = this.inventorySnapshot;
    if (!pending || !result || !["Committed", "Rejected"].includes(result.status) || !snapshot || snapshot.serverTick < result.serverTick) return;
    this.finish(pending.operationId); this.pickups.settle(); this.pickupId = undefined;
  }
  private wait(id: string): void {
    this.pendingTimers.set(id, setTimeout(() => {
      if (this.attackId === id) this.attackId = undefined;
      if (this.pickupId === id) {
        this.finish(id);
        if ((this.pickups.current?.queries ?? 0) < 3) this.queryPickup();
        else { this.notify({ key: "pickupStalled" }); this.refresh(); }
        return;
      }
      if (this.reviveId === id) this.reviveId = undefined;
      this.finish(id); this.notify({ key: "stalled" }); this.hooks.recover(); this.refresh();
    }, 5000));
  }
  private finish(id?: string): void { if (id) { clearTimeout(this.pendingTimers.get(id)); this.pendingTimers.delete(id); } }
  private refresh(): void {
    const authoritativeStats = this.snapshot?.stats, displayed = this.inventorySnapshot;
    const stats = this.presentationPending && displayed && (this.snapshot?.inventoryRevision !== displayed.revision || authoritativeStats?.statsRevision !== displayed.stats.statsRevision) ? displayed.stats : authoritativeStats;
    const pending = this.pickups.current;
    this.publish({
      stats, snapshot: this.snapshot, drops: this.snapshot?.drops ?? [], actors: this.actors, characterId: this.characterId, loading: this.loading, suspended: this.suspended,
      policy: this.policy, weaponId: this.weaponId, inventoryBusy: this.inventoryBusy, attacking: Boolean(this.attackId), pickingUp: Boolean(this.pickupId), reviving: Boolean(this.reviveId),
      pickupPending: Boolean(pending), pickupNotFound: pending?.result?.status === "NotFound", lastAttack: this.lastAttack, lastPickup: this.lastPickup, rewardIds: [...this.rewardIds]
    });
  }
}

const emptyState = (): CombatState => ({ stats: undefined, snapshot: undefined, drops: [], actors: [], characterId: "", loading: true, suspended: false, policy: undefined, weaponId: 0, inventoryBusy: true,
  attacking: false, pickingUp: false, reviving: false, pickupPending: false, pickupNotFound: false, lastAttack: undefined, lastPickup: undefined, rewardIds: [] });
