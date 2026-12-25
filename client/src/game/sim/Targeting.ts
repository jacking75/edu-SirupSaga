// 공격·스킬 대상과 줍기 드롭 선택이다(CL11 4·5·8번). DOM·three.js·저장소를 import하지 않는 순수 계산이다.
//
// 판정 기준은 서버 검사와 같게 둔다. 서버가 거절할 대상을 고르면 같은 거절이 반복되는 실제 결함이 생긴다.
//   기본 공격(CombatSystem.Attack): |dx| ≤ 근접/원거리 사거리, |dy| ≤ 세로 범위, (몹.x − 나.x)·방향 ≥ −12
//   스킬(FrameAbility.DirectRange): |dx| ≤ rangeX, |dy| ≤ rangeY, (몹.x − 나.x)·방향 ≥ 0
//   줍기(CombatRepository): |dx| ≤ 48, |dy| ≤ 72 → 클라이언트는 그 안의 ±40/±30(자체 결정, 4.3절)
// 좌표는 그림이 아니라 서버 권위 위치(WorldStore actor x·y = 서버 anchor)다. 계획 CL11의 "hitbox와 겹치는 몹"은
// 서버가 hitbox가 아니라 anchor 거리로 판정하므로 서버 규칙을 따랐다(CL11.md).
// 같은 slot이 여러 generation으로 들어오면(사망 연출 중인 이전 view 등) 가장 큰 generation만 후보다.

export interface ActorRefLike { slot: number; generation: number }
export interface TargetCandidate extends ActorRefLike {
  kind: number;
  x: number;
  y: number;
  hp?: number;
}

export interface AttackRange {
  /** 정면 사거리(px) */
  horizontal: number;
  /** 위아래 허용(px) */
  vertical: number;
  /** 등 뒤 허용(px). 기본 공격 12, 스킬 0 */
  behind: number;
}

/** 서버 기본 공격의 등 뒤 허용 거리(CombatSystem.cs) */
export const BASIC_ATTACK_BEHIND = 12;
/** 클라이언트 줍기 범위(자체 결정, 서버 48×72 안) */
export const PICKUP_RANGE = { x: 40, y: 30 } as const;
const MOB_KIND = 3;

/** 살아 있는 몹 후보만 남긴다. slot마다 가장 큰 generation 하나다. */
export function liveMobs(candidates: readonly TargetCandidate[]): TargetCandidate[] {
  const latest = new Map<number, TargetCandidate>();
  for (const actor of candidates) {
    if (actor.kind !== MOB_KIND) continue;
    const current = latest.get(actor.slot);
    if (!current || actor.generation > current.generation) latest.set(actor.slot, actor);
  }
  return [...latest.values()].filter(actor => actor.hp === undefined || actor.hp > 0);
}

export function inRange(self: { x: number; y: number }, direction: -1 | 1, target: { x: number; y: number }, range: AttackRange): boolean {
  const dx = target.x - self.x;
  return Math.abs(dx) <= range.horizontal && Math.abs(target.y - self.y) <= range.vertical && dx * direction >= -range.behind;
}

/** 범위 안에서 가까운 순(가로 거리 → 세로 거리 → slot) */
export function targetsInRange(self: { x: number; y: number }, direction: -1 | 1, candidates: readonly TargetCandidate[], range: AttackRange): TargetCandidate[] {
  return liveMobs(candidates)
    .filter(actor => inRange(self, direction, actor, range))
    .sort((a, b) => Math.abs(a.x - self.x) - Math.abs(b.x - self.x) || Math.abs(a.y - self.y) - Math.abs(b.y - self.y) || a.slot - b.slot);
}

/** 기본 공격 대상. 없으면 undefined(헛스윙, S4). */
export function pickAttackTarget(self: { x: number; y: number }, direction: -1 | 1, candidates: readonly TargetCandidate[], range: AttackRange): ActorRefLike | undefined {
  const target = targetsInRange(self, direction, candidates, range)[0];
  return target && { slot: target.slot, generation: target.generation };
}

/** 스킬 대상(가까운 순으로 최대 maximumTargets) */
export function pickSkillTargets(self: { x: number; y: number }, direction: -1 | 1, candidates: readonly TargetCandidate[], rangeX: number, rangeY: number, maximumTargets: number): ActorRefLike[] {
  return targetsInRange(self, direction, candidates, { horizontal: rangeX, vertical: rangeY, behind: 0 })
    .slice(0, Math.max(0, maximumTargets))
    .map(target => ({ slot: target.slot, generation: target.generation }));
}

export interface DropCandidate {
  dropId: string;
  ownerCharacterId: string;
  x: number;
  y: number;
  /** 서버 epoch ms. 0이면 보호 없음 */
  ownerUntil: bigint;
  /** 서버 epoch ms. 0이면 만료 없음 */
  expiresAt: bigint;
}

const EMPTY_GUID = "00000000-0000-0000-0000-000000000000";
const guid = (value: string) => value.replaceAll("-", "").toLowerCase();

/** 지금 이 캐릭터가 주울 수 있는지(소유 보호·만료) */
export function canPickUp(drop: DropCandidate, characterId: string, nowMs: number): boolean {
  if (drop.expiresAt > 0n && Number(drop.expiresAt) <= nowMs) return false;
  if (drop.ownerCharacterId === EMPTY_GUID || guid(drop.ownerCharacterId) === guid(characterId)) return true;
  return Number(drop.ownerUntil) <= nowMs;
}

/** 발 위치 주변에서 주울 수 있는 가장 가까운 드롭 */
export function pickDrop<T extends DropCandidate>(self: { x: number; y: number }, drops: readonly T[], characterId: string, nowMs: number, range: { x: number; y: number } = PICKUP_RANGE): T | undefined {
  let best: T | undefined;
  let bestScore = Infinity;
  for (const drop of drops) {
    const dx = Math.abs(drop.x - self.x), dy = Math.abs(drop.y - self.y);
    if (dx > range.x || dy > range.y || !canPickUp(drop, characterId, nowMs)) continue;
    const score = dx + dy * 2;
    if (score < bestScore) { best = drop; bestScore = score; }
  }
  return best;
}
