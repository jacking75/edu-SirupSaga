import type { MapBaseline } from "../world/projection";
import type { InventorySnapshot } from "../inventory/projection";
import type { AbilityFullPart, AbilitySnapshot } from "./types";

const same = (first: object, second: object) => Object.keys(first).every(key => (first as Record<string, unknown>)[key] === (second as Record<string, unknown>)[key]);
const sameAilments = (first: AbilityFullPart, second: AbilityFullPart) => first.ailments.length === second.ailments.length && first.ailments.every((ailment, index) => same(ailment, second.ailments[index]));
export class AbilityProjection {
  private baseline: MapBaseline | undefined;
  private generation = 0n;
  private characterId = "";
  private installed: AbilitySnapshot | undefined;
  private inventory: InventorySnapshot | undefined;
  private inventoryReady = false;
  private pending: { head: AbilityFullPart; chunks: Map<number, Pick<AbilityFullPart, "skills" | "cooldowns" | "buffs">>; startedAt: number } | undefined;
  private complete: AbilitySnapshot | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private lastRecovery = 0;
  constructor(private readonly changed: (snapshot: AbilitySnapshot | undefined, loading: boolean) => void, private readonly recover: () => void) {}
  session(generation: bigint, characterId: string): void { this.clear(); this.generation = generation; this.characterId = characterId; }
  project(baseline: MapBaseline | undefined, loading: boolean): void {
    if (!baseline || loading) { this.clear(); return; }
    if (!this.matches(baseline)) { this.clear(); this.baseline = baseline; this.arm(); }
  }
  matches(value: Partial<AbilityFullPart>): boolean {
    const key = this.baseline;
    return Boolean(key && key.worldId === value.worldId && key.channelId === value.channelId && key.mapId === value.mapId && key.instanceId === value.instanceId && key.baselineId === value.baselineId && key.ownerEpoch === value.ownerEpoch &&
      (value.sessionGeneration === undefined || value.sessionGeneration === this.generation) && (value.characterId === undefined || value.characterId === this.characterId) && (value.contentHash === undefined || value.contentHash === key.contentHash));
  }
  assets(inventory: InventorySnapshot | undefined, ready: boolean): void { this.inventory = inventory; this.inventoryReady = ready; this.install(); }
  full(value: AbilityFullPart): void {
    if (!this.matches(value) || value.snapshotId === this.installed?.snapshotId) return;
    const kinds = new Map([[120,5],[121,4],[122,2],[124,3],[125,1]]);
    if (!Array.isArray(value.ailments) || value.ailments.length > 5 || new Set(value.ailments.map(ailment => ailment.instanceId)).size !== value.ailments.length || new Set(value.ailments.map(ailment => ailment.kind)).size !== value.ailments.length || value.ailments.some(ailment => !ailment || kinds.get(ailment.mobSkillId) !== ailment.kind || !Number.isInteger(ailment.level) || ailment.level < 1 || ailment.level > 255 || !Number.isInteger(ailment.amount) || ailment.amount < 0 || ailment.amount > 100 || ailment.startedAt < 0n || ailment.expiresAt <= ailment.startedAt)) throw new Error("능력 질병의 ID·종류·수치·만료가 잘못되었다.");
    const latest = this.pending?.head ?? this.complete ?? this.installed;
    if (latest && (value.serverTick < latest.serverTick || value.skillRevision < latest.skillRevision || value.effectRevision < latest.effectRevision || value.statsRevision < latest.statsRevision || value.inventoryRevision < latest.inventoryRevision)) return;
    if (value.chunkCount < 1 || value.chunkCount > 64 || value.chunkIndex < 0 || value.chunkIndex >= value.chunkCount || value.totalSkills < 0 || value.totalSkills > 1024 || value.totalCooldowns < 0 || value.totalCooldowns > 1024 || value.totalBuffs < 0 || value.totalBuffs > 128 || value.skills.length > 128 || value.cooldowns.length > 128 || value.buffs.length > 128 || [value.serverNow, value.serverTick, value.skillRevision, value.effectRevision, value.statsRevision, value.inventoryRevision, value.lastCastSequence].some(revision => revision < 0n) || value.effectiveStats.statsRevision !== value.statsRevision) throw new Error("능력 Full의 상한·성장 revision이 잘못되었다.");
    if (!this.pending || this.pending.head.snapshotId !== value.snapshotId) {
      if (this.pending && value.serverTick === this.pending.head.serverTick && value.skillRevision === this.pending.head.skillRevision && value.effectRevision === this.pending.head.effectRevision) return;
      this.pending = { head: value, chunks: new Map(), startedAt: Date.now() }; this.changed(this.installed, true); this.arm();
    }
    const part = this.pending, head = part.head;
    if (head.operationId !== value.operationId || head.serverTick !== value.serverTick || head.serverNow !== value.serverNow || head.rulesVersion !== value.rulesVersion || head.inventoryRevision !== value.inventoryRevision || head.statsRevision !== value.statsRevision || head.skillRevision !== value.skillRevision || head.effectRevision !== value.effectRevision || head.lastCastSequence !== value.lastCastSequence || head.chunkCount !== value.chunkCount || head.totalSkills !== value.totalSkills || head.totalCooldowns !== value.totalCooldowns || head.totalBuffs !== value.totalBuffs || !same(head.baseStats, value.baseStats) || !same(head.effectiveStats, value.effectiveStats)) throw new Error("능력 chunk의 효과·자산 계약이 다르다.");
    if (!sameAilments(head,value)) throw new Error("능력 chunk의 질병 계약이 다르다.");
    if (part.chunks.has(value.chunkIndex)) return;
    part.chunks.set(value.chunkIndex, { skills: value.skills.map(skill => ({ ...skill })), cooldowns: value.cooldowns.map(cooldown => ({ ...cooldown })), buffs: value.buffs.map(buff => ({ ...buff, bonuses: buff.bonuses ? { ...buff.bonuses } : buff.bonuses })) });
    this.resetTimer(); this.arm();
    if (part.chunks.size !== head.chunkCount) return;
    const chunks = Array.from({ length: head.chunkCount }, (_, index) => part.chunks.get(index)!);
    const skills = chunks.flatMap(chunk => chunk.skills), cooldowns = chunks.flatMap(chunk => chunk.cooldowns), buffs = chunks.flatMap(chunk => chunk.buffs);
    if(buffs.some(buff=>!Number.isInteger(buff.comboCount??0)||(buff.comboCount??0)<0||(buff.comboCount??0)>9||buff.skillId!==1111002&&(buff.comboCount??0)!==0))throw new Error("콤보 카운터가 스킬·상한 계약과 다르다.");
    if (skills.length !== head.totalSkills || cooldowns.length !== head.totalCooldowns || buffs.length !== head.totalBuffs || new Set(skills.map(skill => skill.skillId)).size !== skills.length || new Set(cooldowns.map(cooldown => cooldown.skillId)).size !== cooldowns.length || new Set(buffs.map(buff => buff.instanceId)).size !== buffs.length || skills.some(skill => skill.skillId < 1 || skill.level < 1 || skill.level > 255) || cooldowns.some(cooldown => cooldown.skillId < 1 || cooldown.readyAt < 0n) || buffs.some(buff => buff.skillId < 1 || buff.level < 1 || buff.startedAt < 0n || buff.expiresAt < 0n)) throw new Error("능력 snapshot의 개수·ID·level이 잘못되었다.");
    this.complete = { ...head, ailments: head.ailments.map(ailment=>({...ailment})), baseStats: { ...head.baseStats }, effectiveStats: { ...head.effectiveStats }, skills, cooldowns, buffs }; this.pending = undefined; this.install();
  }
  request(): void { if (this.baseline && Date.now() - this.lastRecovery >= 1000) { this.lastRecovery = Date.now(); this.recover(); } this.arm(); }
  clear(): void { this.resetTimer(); this.baseline = undefined; this.installed = undefined; this.complete = undefined; this.pending = undefined; this.inventory = undefined; this.inventoryReady = false; this.changed(undefined, true); }
  private install(): void {
    const full = this.complete, inventory = this.inventory;
    if (!full || this.pending || !inventory || !this.inventoryReady || inventory.revision < full.inventoryRevision || inventory.stats.statsRevision < full.statsRevision || inventory.skillRevision !== full.skillRevision || inventory.effectRevision !== full.effectRevision) { this.changed(this.installed, true); if (this.baseline) this.arm(); return; }
    this.installed = full; this.resetTimer(); this.changed(this.installed, false);
  }
  private resetTimer(): void { if (this.timer) clearTimeout(this.timer); this.timer = undefined; }
  private arm(): void {
    if (this.timer || !this.baseline) return;
    const remaining = this.pending ? Math.max(1, 30000 - (Date.now() - this.pending.startedAt)) : 3000;
    this.timer = setTimeout(() => { this.timer = undefined; if (this.pending && Date.now() - this.pending.startedAt >= 30000) this.pending = undefined; this.request(); }, Math.min(3000, remaining));
  }
}
