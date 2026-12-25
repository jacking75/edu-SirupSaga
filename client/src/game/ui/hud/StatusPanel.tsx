// 상태 패널(CL15 1번, 4.1절 하단 중앙 약 300×52): 레벨, 직업·이름, HP/MP 게이지와 현재/최대. HP 20% 이하이면 깜박인다.
// 값은 서버 확정 성장 상태(CombatStore.stats: NPC 효과 확정 전에는 인벤토리 확정 값)다.
import type { GrowthStats } from "../../../features/world/combatProjection";
import { Gauge } from "../core/Gauge";
import { jobName } from "../jobNames";

export const LOW_HP_RATIO = 0.2;

export function StatusPanel({ stats, name }: { stats: GrowthStats | undefined; name: string }) {
  if (!stats) return null;
  const lowHp = stats.maxHp > 0 && stats.hp > 0 && stats.hp / stats.maxHp <= LOW_HP_RATIO;
  return (
    <div class="hud-status" data-testid="hud-status">
      <div class="hud-level" aria-label={`레벨 ${stats.level}`}><span class="lv">LV.</span><span class="num">{stats.level}</span></div>
      <div class="hud-status-body">
        <div class="hud-name"><span class="job">{jobName(stats.job)}</span><span class="name">{name}</span></div>
        <Gauge kind="hp" value={stats.hp} max={stats.maxHp} label={`HP ${stats.hp} / ${stats.maxHp}`} blink={lowHp} height={14} testId="hud-hp" />
        <Gauge kind="mp" value={stats.mp} max={stats.maxMp} label={`MP ${stats.mp} / ${stats.maxMp}`} height={14} testId="hud-mp" />
      </div>
    </div>
  );
}
