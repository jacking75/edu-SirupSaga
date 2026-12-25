// 스킬 창(K, CL17 4번). 직업 단계 탭(abilities rule pack jobLineage: 초보자 → 1차 → 2차 → 3차).
// - 줄마다 아이콘(끌어서 퀵슬롯·키 설정에 배치)·이름·레벨/최고 레벨·SP 투자(+) = AllocateSp(1)·설명(rule pack 레벨별 수치를 문장으로).
// - 스킬 이름은 rule pack의 원본 식별자(영문)를 띄어 쓴 임시 이름이다. 한글 이름표는 콘텐츠 이름 작업 범위다.
import { useState } from "preact/hooks";
import type { App } from "../../app/App";
import { AbilityAction, AbilityEffect, executable, type AbilityDefinition, type AbilityLevel } from "../../../features/ability/types";
import { useUi } from "../core/GameRoot";
import { IconSlot } from "../core/IconSlot";
import { Tabs } from "../core/Tabs";
import { jobName } from "../jobNames";
import { useStore } from "../useStore";

export const skillName = (def: AbilityDefinition | undefined, skillId?: number): string =>
  def ? def.name.replace(/([a-z])([A-Z])/g, "$1 $2") : `스킬 ${skillId ?? ""}`;

const EFFECT_LABEL: Record<number, string> = {
  [AbilityEffect.Passive]: "패시브", [AbilityEffect.Melee]: "근접 공격", [AbilityEffect.Ranged]: "원거리 공격", [AbilityEffect.Magic]: "마법 공격",
  [AbilityEffect.Buff]: "보조", [AbilityEffect.Heal]: "회복", [AbilityEffect.Dispel]: "해제", [AbilityEffect.Summon]: "소환", [AbilityEffect.Mist]: "장판", [AbilityEffect.Teleport]: "이동"
};

/** 레벨 수치를 짧은 문장으로 */
export function describeLevel(def: AbilityDefinition, level: AbilityLevel | undefined): string {
  if (!level) return "";
  const parts: string[] = [];
  if (level.mpCost) parts.push(`MP ${level.mpCost} 소모`);
  if (level.hpCost) parts.push(`HP ${level.hpCost} 소모`);
  if (level.damagePercent) parts.push(`피해 ${level.damagePercent}%${level.attackCount > 1 ? ` × ${level.attackCount}회` : ""}`);
  if (level.maximumTargets > 1) parts.push(`최대 ${level.maximumTargets}명`);
  if (level.durationMs) parts.push(`${Math.round(level.durationMs / 1000)}초 지속`);
  if (level.cooldownMs) parts.push(`재사용 ${Math.round(level.cooldownMs / 1000)}초`);
  const bonus = Object.entries(level.bonuses ?? {}).filter(([, v]) => v).map(([k, v]) => `${BONUS[k] ?? k} +${v}`);
  parts.push(...bonus);
  return `${EFFECT_LABEL[def.effect] ?? ""}${parts.length ? ` · ${parts.join(", ")}` : ""}`;
}
const BONUS: Record<string, string> = { weaponAttack: "공격력", magicAttack: "마력", physicalDefense: "물리 방어", magicDefense: "마법 방어", accuracy: "명중", avoidability: "회피", speed: "이동 속도", jump: "점프", maxHp: "최대 HP", maxMp: "최대 MP" };

export function SkillsWindow({ app }: { app: App }) {
  const ui = useUi();
  const ability = useStore(app.client.state.ability);
  const shown = ability.displayed ?? ability.snapshot;
  const rules = ability.rules;
  const job = shown?.baseStats.job ?? 0;
  const lineage = rules?.jobLineage[String(job)] ?? [0];
  const [tab, setTab] = useState(String(lineage[lineage.length - 1] ?? 0));
  const active = lineage.includes(Number(tab)) ? Number(tab) : lineage[lineage.length - 1];
  const learned = new Map((shown?.skills ?? []).map(skill => [skill.skillId, skill.level]));
  const sp = shown?.baseStats.sp ?? 0;
  const skills = (rules?.skills ?? []).filter(skill => skill.jobId === active);
  const invest = (skill: AbilityDefinition) => {
    if (!app.client.state.ability.submit(AbilityAction.AllocateSp, 0, skill.skillId, 1, 0, [])) app.ui.toasts.notice("busy");
  };
  return (
    <div class="skills-window">
      <Tabs tabs={lineage.map(id => ({ id: String(id), label: id === 0 ? "초보자" : jobName(id) }))} active={String(active)} onChange={setTab} label="직업 단계" />
      <div class="skill-head"><span>{active === 0 ? "초보자" : jobName(active)} 스킬</span><span class={sp > 0 ? "ap-left" : "dim"} data-testid="skills-sp">SP {sp}</span></div>
      <div class="skill-list">
        {skills.length === 0 && <p class="dim">배울 수 있는 스킬이 없습니다.</p>}
        {skills.map(skill => {
          const level = learned.get(skill.skillId) ?? 0;
          const ready = executable(skill);
          const prereq = skill.prerequisites.every(p => (learned.get(p.skillId) ?? 0) >= p.level);
          const canInvest = ready && sp > 0 && level < skill.maximumLevel && prereq && !ability.blocked;
          const passive = skill.effect === AbilityEffect.Passive;
          return (
            <div key={skill.skillId} class={`skill-row${level === 0 ? " unlearned" : ""}`} data-testid={`skill-${skill.skillId}`}>
              <IconSlot icon={ui.icons?.skillSet(skill.skillId)} size={32}
                drag={level > 0 && !passive ? { kind: "skill", data: { skillId: skill.skillId } } : undefined}
                tooltip={() => <div><div class="tooltip-title">{skillName(skill)}</div><div>{describeLevel(skill, skill.levels[Math.max(0, level - 1)])}</div>
                  {level > 0 && level < skill.maximumLevel && <div class="dim">다음 레벨: {describeLevel(skill, skill.levels[level])}</div>}
                  {!ready && <div class="bad">아직 사용할 수 없는 스킬입니다.</div>}</div>} />
              <div class="skill-text">
                <div class="skill-name">{skillName(skill)}</div>
                <div class="dim">Lv.{level} / {skill.maximumLevel}{passive ? " · 패시브" : ""}{!prereq ? " · 선행 스킬 필요" : ""}</div>
              </div>
              <button type="button" class="button small" disabled={!canInvest} aria-label={`${skillName(skill)} SP 올리기`} onClick={() => invest(skill)}>+</button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
