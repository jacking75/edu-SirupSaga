import type { InventoryIdentity, ItemStats } from "../inventory/projection";
import type { GrowthStats } from "../world/combatProjection";

export enum AbilityAction { AllocateAp, AllocateSp, Cast, CancelBuff }
export enum AbilityEffect { Passive, Melee, Ranged, Magic, Buff, Heal, Dispel, Summon, Mist, Teleport }
export interface AbilityTarget { slot: number; generation: number }
export interface AbilityIntent {
  operationId: string; action: AbilityAction; stat: number; skillId: number; amount: number; castSequence: bigint;
  direction: number; targets: AbilityTarget[]; buffInstanceId: string; expectedStatsRevision: bigint;
  expectedInventoryRevision: bigint; expectedSkillRevision: bigint; expectedEffectRevision: bigint;
}
export interface AbilityBaseStats { level: number; job: number; exp: bigint; maxHp: number; maxMp: number; ap: number; sp: number; strength: number; dexterity: number; intelligence: number; luck: number }
export interface LearnedAbility { skillId: number; level: number }
export interface AbilityCooldown { skillId: number; readyAt: bigint; operationId: string }
export interface AbilityAilment { instanceId: string; mobSkillId: number; level: number; kind: number; amount: number; startedAt: bigint; expiresAt: bigint; operationId: string }
export interface AbilityBuff { instanceId: string; sourceCharacterId: string; skillId: number; level: number; stackGroup: string; startedAt: bigint; expiresAt: bigint; operationId: string; rulesVersion: string;
  bonuses?: ItemStats | null; maxHpPercent?: number; maxMpPercent?: number; magicGuardPercent?: number; invinciblePercent?: number; powerGuardPercent?: number; darkSight?: boolean; soulArrow?: boolean; booster?: number; mesoGuardPercent?: number; mesosPerAbsorbedHp?: number; holySymbolPercent?: number; recoveryHp?: number; recoveryPeriodMs?: number; nextRecoveryAt?: bigint; lastRecoveryTick?: bigint; shadowDamagePercent?: number; shadowExtraHits?: number; comboCount?: number }
export interface AbilityFullPart extends InventoryIdentity {
  operationId: string; serverNow: bigint; rulesVersion: string; snapshotId: string; chunkIndex: number; chunkCount: number;
  totalSkills: number; totalCooldowns: number; totalBuffs: number; statsRevision: bigint; inventoryRevision: bigint;
  skillRevision: bigint; effectRevision: bigint; lastCastSequence: bigint; baseStats: AbilityBaseStats; effectiveStats: GrowthStats;
  skills: LearnedAbility[]; cooldowns: AbilityCooldown[]; buffs: AbilityBuff[]; ailments: AbilityAilment[];
}
export interface AbilitySnapshot extends Omit<AbilityFullPart, "chunkIndex" | "chunkCount"> {}
export interface AbilityReply extends InventoryIdentity { operationId: string; action: number; accepted: boolean; code: string; status: string; inventoryRevision: bigint; statsRevision: bigint; skillRevision: bigint; effectRevision: bigint }
export interface AbilityEventPart extends Omit<InventoryIdentity, "characterId"> { operationId: string; castSequence: bigint; skillId: number; skillLevel: number; effect: number; direction: number; effectInstanceId: string; sourceSlot: number; sourceGeneration: number; targets: AbilityTarget[] }
export interface AbilityLevel {
  level: number; hpCost: number; mpCost: number; mesosCost: number | string; itemCosts: { itemId: number; quantity: number }[];
  bulletCount: number; bulletConsume: number; cooldownMs: number; durationMs: number; rangeX: number; rangeY: number;
  maximumTargets: number; attackCount: number; damagePercent: number; fixedDamage: number; probability: number; bonuses: ItemStats;
}
export interface AbilityDefinition { skillId: number; name: string; jobId: number; maximumLevel: number; effect: number; scope: number; stackGroup: string; prerequisites: { skillId: number; level: number }[]; levels: AbilityLevel[]; evidenceStatus: string; runtimeSupported?: boolean; missing: string[]; sourcePath: string; sourceSha: string }
export interface AbilityRulePack { ruleVersion: string; jobLineage: Record<string, number[]>; skills: AbilityDefinition[] }
export const emptyGuid = "00000000-0000-0000-0000-000000000000";
export const remainingSeconds = (readyAt: bigint, now: bigint): bigint => readyAt > now ? (readyAt - now + 999n) / 1000n : 0n;
export const executable = (skill: AbilityDefinition): boolean => skill.runtimeSupported !== false && skill.evidenceStatus !== "missing" && skill.maximumLevel > 0 && skill.levels.length === skill.maximumLevel;
