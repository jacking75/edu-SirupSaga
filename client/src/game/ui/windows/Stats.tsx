// 능력치 창(S, CL17 3번). 이름·직업·레벨·EXP·HP/MP·STR/DEX/INT/LUK·AP.
// - AP(+) = AllocateAp(1포인트). 대기 작업이 끝날 때까지 다시 누르지 못한다(AbilityStore.blocked).
// - 기본치는 AbilityFull baseStats, 적용치는 effectiveStats(장비·스킬·버프 반영)다. 공격력 등은 착용 장비와 버프 보너스의 합이다.
import type { App } from "../../app/App";
import { AbilityAction } from "../../../features/ability/types";
import type { ItemStats } from "../../../features/inventory/projection";
import { jobName } from "../jobNames";
import { useStore } from "../useStore";
import { formatNumber } from "./common";

const AP_ROWS: { stat: number; key: "strength" | "dexterity" | "intelligence" | "luck"; label: string }[] = [
  { stat: 0, key: "strength", label: "STR" }, { stat: 1, key: "dexterity", label: "DEX" }, { stat: 2, key: "intelligence", label: "INT" }, { stat: 3, key: "luck", label: "LUK" }
];
const DERIVED: { key: keyof ItemStats; label: string }[] = [
  { key: "weaponAttack", label: "공격력" }, { key: "magicAttack", label: "마력" }, { key: "physicalDefense", label: "물리 방어력" }, { key: "magicDefense", label: "마법 방어력" },
  { key: "accuracy", label: "명중률" }, { key: "avoidability", label: "회피율" }, { key: "speed", label: "이동 속도" }, { key: "jump", label: "점프력" }
];

export function StatsWindow({ app }: { app: App }) {
  const ability = useStore(app.client.state.ability);
  const combat = useStore(app.client.state.combat);
  const inv = useStore(app.client.state.inventory);
  const shown = ability.displayed ?? ability.snapshot;
  const base = shown?.baseStats;
  const eff = shown?.effectiveStats;
  const stats = combat.stats ?? inv.displayed?.stats;
  const name = app.client.state.self()?.name ?? app.client.session.character?.name ?? "";
  const totals: Partial<Record<keyof ItemStats, number>> = {};
  for (const item of inv.displayed?.items ?? []) if (item.slot < 0) for (const { key } of DERIVED) totals[key] = (totals[key] ?? 0) + (item.stats[key] ?? 0);
  for (const buff of shown?.buffs ?? []) for (const { key } of DERIVED) totals[key] = (totals[key] ?? 0) + (buff.bonuses?.[key] ?? 0);
  const ap = base?.ap ?? stats?.ap ?? 0;
  const blocked = ability.blocked;
  const allocate = (stat: number) => {
    if (!app.client.state.ability.submit(AbilityAction.AllocateAp, stat, 0, 1, 0, [])) app.ui.toasts.notice("busy");
  };
  const exp = stats ? `${formatNumber(stats.exp)} / ${formatNumber(stats.expToNext)}` : "-";
  return (
    <div class="stats-window">
      <dl class="stat-list">
        <dt>이름</dt><dd data-testid="stats-name">{name}</dd>
        <dt>직업</dt><dd>{stats ? jobName(stats.job) : "-"}</dd>
        <dt>레벨</dt><dd>{stats?.level ?? "-"}</dd>
        <dt>경험치</dt><dd>{exp}</dd>
        <dt>HP</dt><dd>{stats ? `${formatNumber(stats.hp)} / ${formatNumber(eff?.maxHp ?? stats.maxHp)}` : "-"}</dd>
        <dt>MP</dt><dd>{stats ? `${formatNumber(stats.mp)} / ${formatNumber(eff?.maxMp ?? stats.maxMp)}` : "-"}</dd>
      </dl>
      <div class="ap-box">
        <div class="ap-head"><span>능력치</span><span class={ap > 0 ? "ap-left" : "dim"} data-testid="stats-ap">AP {ap}</span></div>
        {AP_ROWS.map(row => {
          const baseValue = base?.[row.key] ?? stats?.[row.key] ?? 0;
          const effValue = eff?.[row.key] ?? baseValue;
          return (
            <div key={row.key} class="ap-row">
              <span class="ap-label">{row.label}</span>
              <span class="ap-value">{effValue}{effValue !== baseValue ? <span class="dim"> ({baseValue}{effValue > baseValue ? "+" : ""}{effValue - baseValue})</span> : null}</span>
              <button type="button" class="button small ap-plus" disabled={ap <= 0 || blocked} aria-label={`${row.label} 올리기`} data-testid={`ap-${row.key}`} onClick={() => allocate(row.stat)}>+</button>
            </div>
          );
        })}
        <div class="ap-row">
          <span class="ap-label">최대 HP</span><span class="ap-value">{eff?.maxHp ?? stats?.maxHp ?? "-"}</span>
          <button type="button" class="button small ap-plus" disabled={ap <= 0 || blocked} aria-label="최대 HP 올리기" onClick={() => allocate(4)}>+</button>
        </div>
        <div class="ap-row">
          <span class="ap-label">최대 MP</span><span class="ap-value">{eff?.maxMp ?? stats?.maxMp ?? "-"}</span>
          <button type="button" class="button small ap-plus" disabled={ap <= 0 || blocked} aria-label="최대 MP 올리기" onClick={() => allocate(5)}>+</button>
        </div>
      </div>
      <dl class="stat-list derived">
        {DERIVED.map(row => <><dt key={`${row.key}-t`}>{row.label}</dt><dd key={`${row.key}-d`}>{totals[row.key] ?? 0}</dd></>)}
      </dl>
      {ability.ownPending && <div class="window-status">처리 중…</div>}
    </div>
  );
}
