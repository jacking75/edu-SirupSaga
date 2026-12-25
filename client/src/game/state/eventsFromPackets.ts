// 서버 packet → 일회성 연출 이벤트(GameEventBus) 변환이다(CL12 1번). DOM·three.js를 import하지 않는다.
//
// - 대상: AttackResult(자기 공격·접촉 피해), S2 ActorEffectBatch(AOI 공격·스킬·레벨업·전직·표정·아이템 사용·피해 합계),
//   S5 DropEventBatch, 성장 상태 변화(경험치·레벨업·전직), PickupResult(아이템·메소 획득), AbilityEvent(스킬 효과).
// - 같은 연출을 두 번 내지 않는다(중복 연출은 사용자가 보상 중복으로 오해하는 결함이다).
//   · 자기 기본 공격은 AttackResult와 S2 Kind1이 같은 AttackId로 둘 다 온다 → 대상별 피해 숫자는 먼저 온 것 하나만.
//   · 스킬 피해(S2 Kind2)는 같은 OperationId로 tick마다 올 수 있어 tick까지 키에 넣는다.
//   · 성장은 statsRevision이 커질 때만 본다. 같은 revision의 Full이 다시 설치돼도(맵 이동·재요청) 메시지를 다시 내지 않는다.
//   · 줍기 결과는 같은 OperationId 조회 응답이 다시 와도 한 번만 획득 메시지를 낸다.
// - 자기 레벨업·전직은 성장 차이로, 다른 사람 것은 S2로 낸다(계획 CL12 7번). 자기 S2 레벨업은 버린다.
// - 현재 baseline(월드·채널·맵·instance·baseline·owner epoch)과 다른 packet은 버린다. 연출 전용이라 놓쳐도 상태는 store로 수렴한다.
import type { GrowthStats } from "../../features/world/combatProjection";
import type { MapBaseline, MapKey } from "../../features/world/projection";
import type { ActorRef, DamageLine, GameEventBus } from "./GameEventBus";

/** S2 효과 종류(CL03.md "효과 종류") */
export const EffectKind = { BASIC: 1, SKILL: 2, LEVEL_UP: 3, JOB_CHANGE: 4, EMOTION: 5, ITEM_USE: 6, DAMAGE_SUM: 7 } as const;
/** S5 드롭 사건 단계 */
export const DropPhase = { SPAWN: 1, PICKED_UP: 2, EXPIRED: 3 } as const;

export interface AttackResultPart extends MapKey {
  attackId: string; accepted: boolean; kind: number; serverTick: bigint;
  sourceSlot: number; sourceGeneration: number; targetSlot: number; targetGeneration: number;
  damage: number; critical?: boolean; miss?: boolean;
}
export interface EffectTargetPart { slot: number; generation: number; damages: number[]; criticalMask: number; miss: boolean }
export interface EffectPart {
  attackId: string; sourceSlot: number; sourceGeneration: number; kind: number; stance: number; direction: number;
  skillId: number; value: number; targets: EffectTargetPart[]; serverTick: bigint;
}
export interface EffectBatchPart extends MapKey { serverTick: bigint; effects: EffectPart[] }
export interface DropEventPart { dropId: string; phase: number; fromX: number; fromY: number; x: number; y: number; pickerSlot: number; pickerGeneration: number }
export interface DropBatchPart extends MapKey { serverTick: bigint; events: DropEventPart[] }
export interface PickupResultPart extends MapKey { operationId: string; accepted: boolean; status: string; isMesos: boolean; itemId: number; quantity: bigint }
export interface AbilityEventLike extends MapKey {
  operationId: string; effectInstanceId: string; skillId: number; skillLevel: number; effect: number; direction: number;
  sourceSlot: number; sourceGeneration: number; targets: { slot: number; generation: number }[];
}

const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";
/** 자기 공격 자세를 이미 재생한 스킬은 이 시간 안의 S2 공격 자세를 다시 재생하지 않는다(ms) */
const LOCAL_SKILL_WINDOW_MS = 1500;

/** 크기 제한이 있는 집합(오래된 것부터 버린다) */
class Recent {
  private readonly set = new Set<string>();
  constructor(private readonly limit: number) {}
  /** 처음 보면 true를 돌려주고 기억한다. */
  first(key: string): boolean {
    if (this.set.has(key)) return false;
    this.set.add(key);
    if (this.set.size > this.limit) this.set.delete(this.set.values().next().value!);
    return true;
  }
  has(key: string): boolean { return this.set.has(key); }
  clear(): void { this.set.clear(); }
}

export class PresentationEvents {
  private readonly shown = new Recent(4096);
  private readonly localAttacks = new Recent(256);
  private readonly localSkills = new Map<string, number>();
  private lastStats: GrowthStats | undefined;

  constructor(private readonly bus: GameEventBus, private readonly baseline: () => MapBaseline | undefined, private readonly clock: () => number = () => performance.now()) {}

  /** 새 캐릭터·세션. 성장 기준점과 중복 기록을 비운다. */
  reset(): void {
    this.shown.clear();
    this.localAttacks.clear();
    this.localSkills.clear();
    this.lastStats = undefined;
  }

  /** 키 입력으로 자기 공격 자세를 이미 재생했다(AttackId 또는 스킬 OperationId). */
  markLocalAttack(attackId: string, skillId?: number): void {
    this.localAttacks.first(attackId);
    if (skillId) this.localSkills.set(`${skillId}`, this.clock());
  }

  attackResult(value: AttackResultPart): void {
    const self = this.self();
    if (!self || !this.matches(value) || !value.accepted) return;
    const target = { slot: value.targetSlot, generation: value.targetGeneration };
    const line: DamageLine = { value: value.damage, critical: Boolean(value.critical) && !value.miss, miss: Boolean(value.miss) || value.damage <= 0 };
    if (value.kind === 2) {
      // 접촉 피해: 몹 → 나(AttackId 없음). 같은 tick·출처는 한 번만
      if (!same(target, self)) return;
      if (!this.shown.first(`contact:${value.serverTick}:${value.sourceSlot}:${value.sourceGeneration}`)) return;
      this.bus.emit({ kind: "damage", target, source: { slot: value.sourceSlot, generation: value.sourceGeneration }, lines: [line], byLocal: false, toLocal: true });
      return;
    }
    if (value.targetSlot === 0 || value.sourceSlot !== self.slot || value.sourceGeneration !== self.generation) return;
    if (!this.shown.first(`hit:${value.attackId}:${target.slot}:${target.generation}`)) return;
    this.bus.emit({ kind: "damage", target, source: self, lines: [line], byLocal: true, toLocal: false, attackId: value.attackId, attackKind: value.kind });
  }

  effects(batch: EffectBatchPart): void {
    const self = this.self();
    if (!self || !this.matches(batch)) return;
    for (const effect of batch.effects) {
      const source = { slot: effect.sourceSlot, generation: effect.sourceGeneration };
      const mine = same(source, self);
      switch (effect.kind) {
        case EffectKind.BASIC:
        case EffectKind.SKILL: {
          const direction = effect.direction >= 0 ? 1 : -1;
          const skillId = effect.kind === EffectKind.SKILL ? effect.skillId : undefined;
          // 공격 자세: 자기 공격은 키 입력 때 이미 재생했으면 다시 하지 않는다.
          const animated = mine && (this.localAttacks.has(effect.attackId) || skillId !== undefined && this.clock() - (this.localSkills.get(`${skillId}`) ?? -Infinity) < LOCAL_SKILL_WINDOW_MS);
          if (!animated && this.shown.first(`anim:${effect.attackId}:${effect.serverTick}:${source.slot}:${source.generation}`))
            this.bus.emit({ kind: "attack", source, stance: String(effect.stance), direction, skillId, attackId: effect.attackId === EMPTY_GUID ? undefined : effect.attackId });
          for (const target of effect.targets) {
            const ref = { slot: target.slot, generation: target.generation };
            const key = effect.kind === EffectKind.BASIC ? `hit:${effect.attackId}:${ref.slot}:${ref.generation}` : `skill:${effect.attackId}:${effect.serverTick}:${ref.slot}:${ref.generation}`;
            if (!this.shown.first(key)) continue;
            this.bus.emit({ kind: "damage", target: ref, source, lines: linesOf(target), byLocal: mine, toLocal: same(ref, self), attackId: effect.attackId, skillId });
          }
          break;
        }
        case EffectKind.LEVEL_UP:
        case EffectKind.JOB_CHANGE:
          if (mine) break; // 자기 것은 성장 차이로 낸다
          if (this.shown.first(`grow:${effect.kind}:${source.slot}:${source.generation}:${effect.value}`))
            this.bus.emit({ kind: "effect", source, effect: effect.kind === EffectKind.LEVEL_UP ? "levelUp" : "jobChange", value: effect.value });
          break;
        case EffectKind.EMOTION:
          if (this.shown.first(`emotion:${effect.serverTick}:${source.slot}:${source.generation}:${effect.value}`))
            this.bus.emit({ kind: "effect", source, effect: "emotion", value: effect.value });
          break;
        case EffectKind.ITEM_USE:
          if (this.shown.first(`item:${effect.serverTick}:${source.slot}:${source.generation}:${effect.value}`))
            this.bus.emit({ kind: "effect", source, effect: "itemUse", value: effect.value });
          break;
        case EffectKind.DAMAGE_SUM:
          // 수신자별 상한을 넘은 피해 합계(출처는 수신자 자신). tick마다 대상별 한 줄.
          for (const target of effect.targets) {
            const ref = { slot: target.slot, generation: target.generation };
            if (this.shown.first(`sum:${effect.serverTick}:${ref.slot}:${ref.generation}`))
              this.bus.emit({ kind: "damage", target: ref, lines: linesOf(target), byLocal: false, toLocal: same(ref, self) });
          }
          break;
      }
    }
  }

  dropEvents(batch: DropBatchPart): void {
    if (!this.matches(batch)) return;
    for (const event of batch.events) {
      if (!this.shown.first(`drop:${event.dropId}:${event.phase}`)) continue;
      if (event.phase === DropPhase.SPAWN) this.bus.emit({ kind: "drop", dropId: event.dropId, phase: "spawn", from: { x: event.fromX, y: event.fromY }, to: { x: event.x, y: event.y } });
      else if (event.phase === DropPhase.PICKED_UP) this.bus.emit({ kind: "drop", dropId: event.dropId, phase: "pickedUp", by: event.pickerSlot > 0 ? { slot: event.pickerSlot, generation: event.pickerGeneration } : undefined });
      else if (event.phase === DropPhase.EXPIRED) this.bus.emit({ kind: "drop", dropId: event.dropId, phase: "expired" });
    }
  }

  /** 확정 성장 상태(CombatStore stats). 처음 값은 기준점으로만 쓴다. */
  growth(stats: GrowthStats | undefined): void {
    if (!stats) return;
    const last = this.lastStats;
    if (!last || stats.statsRevision <= last.statsRevision) {
      if (!last) this.lastStats = { ...stats };
      return;
    }
    this.lastStats = { ...stats };
    let gained = 0n;
    if (stats.level === last.level) gained = stats.exp - last.exp;
    else if (stats.level === last.level + 1) gained = last.expToNext - last.exp + stats.exp;
    if (gained > 0n) this.bus.emit({ kind: "gain", what: "exp", amount: gained });
    const self = this.self();
    if (stats.level > last.level && self) this.bus.emit({ kind: "effect", source: self, effect: "levelUp", value: stats.level });
    if (stats.job !== last.job && self) this.bus.emit({ kind: "effect", source: self, effect: "jobChange", value: stats.job });
  }

  pickup(value: PickupResultPart): void {
    if (!this.matches(value) || !value.accepted || value.status !== "Committed") return;
    if (!this.shown.first(`pickup:${value.operationId}`)) return;
    if (value.isMesos) this.bus.emit({ kind: "gain", what: "mesos", amount: value.quantity });
    else this.bus.emit({ kind: "gain", what: "item", amount: value.quantity, itemId: value.itemId });
  }

  /** 능력 효과(AbilityStore가 순서·중복을 정리한 뒤). 스킬 시각 효과용이다. 피해 숫자는 S2가 낸다. */
  abilityEvent(value: AbilityEventLike): void {
    if (!this.matches(value)) return;
    if (!this.shown.first(`ability:${value.operationId}:${value.effectInstanceId}`)) return;
    this.bus.emit({ kind: "skill", source: { slot: value.sourceSlot, generation: value.sourceGeneration }, skillId: value.skillId, effect: value.effect,
      direction: value.direction >= 0 ? 1 : -1, targets: value.targets.map(target => ({ slot: target.slot, generation: target.generation })) });
  }

  private self(): ActorRef | undefined {
    const baseline = this.baseline();
    return baseline ? { slot: baseline.selfSlot, generation: baseline.selfGeneration } : undefined;
  }

  private matches(key: MapKey): boolean {
    const current = this.baseline();
    return Boolean(current && current.worldId === key.worldId && current.channelId === key.channelId && current.mapId === key.mapId &&
      current.instanceId === key.instanceId && current.baselineId === key.baselineId && current.ownerEpoch === key.ownerEpoch);
  }
}

function same(a: ActorRef, b: ActorRef): boolean {
  return a.slot === b.slot && a.generation === b.generation;
}

/** 대상 하나의 피해 줄. 빗나감이면 MISS 한 줄이다. criticalMask의 i번째 비트가 i번째 줄의 치명타다. */
export function linesOf(target: EffectTargetPart): DamageLine[] {
  if (target.miss && target.damages.every(value => value <= 0)) return [{ value: 0, critical: false, miss: true }];
  return target.damages.map((value, index) => ({ value, critical: index < 31 && (target.criticalMask & (1 << index)) !== 0, miss: value <= 0 }));
}
