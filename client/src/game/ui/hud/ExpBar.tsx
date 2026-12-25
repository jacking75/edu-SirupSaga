// EXP 바(CL15 2번): 맨 아래 전체 폭, 높이 8. 수치·퍼센트(소수 둘째 자리, 내림)는 마우스를 올리면 보인다.
import { useState } from "preact/hooks";
import type { GrowthStats } from "../../../features/world/combatProjection";
import { Gauge } from "../core/Gauge";

/** 경험치 퍼센트 문자열(소수 둘째 자리, 내림). bigint로 계산해 큰 값에서도 반올림으로 100.00%가 되지 않게 한다. */
export function expPercent(exp: bigint, expToNext: bigint): string {
  if (expToNext <= 0n) return "0.00";
  const basis = (exp * 10000n) / expToNext;
  const clamped = basis < 0n ? 0n : basis > 10000n ? 10000n : basis;
  return `${clamped / 100n}.${String(clamped % 100n).padStart(2, "0")}`;
}

export function ExpBar({ stats }: { stats: GrowthStats | undefined }) {
  const [hover, setHover] = useState(false);
  if (!stats) return null;
  const label = hover ? `EXP ${stats.exp} / ${stats.expToNext} (${expPercent(stats.exp, stats.expToNext)}%)` : undefined;
  return (
    <div class="hud-exp" onPointerEnter={() => setHover(true)} onPointerLeave={() => setHover(false)} data-testid="hud-exp">
      <Gauge kind="exp" value={stats.exp} max={stats.expToNext} label={label} />
    </div>
  );
}
