// 게이지(CL13): HP(빨강)·MP(파랑)·EXP(노랑). 값은 서버 확정 상태다. blink면 깜박인다(HP 20% 이하, CL15).
export function Gauge({ kind, value, max, label, blink, width, height, testId }: {
  kind: "hp" | "mp" | "exp"; value: number | bigint; max: number | bigint; label?: string; blink?: boolean; width?: number; height?: number; testId?: string;
}) {
  const ratio = gaugeRatio(value, max);
  return (
    <div class={`gauge ${kind}${blink ? " blink" : ""}`} style={{ width: width !== undefined ? `${width}px` : undefined, height: height !== undefined ? `${height}px` : undefined }}
      role="meter" aria-valuemin={0} aria-valuemax={Number(max)} aria-valuenow={Number(value)} data-testid={testId}>
      <div class="fill" style={{ width: `${(ratio * 100).toFixed(2)}%` }} />
      {label && <div class="label">{label}</div>}
    </div>
  );
}

/** 0~1. bigint(경험치)도 받는다. */
export function gaugeRatio(value: number | bigint, max: number | bigint): number {
  if (typeof value === "bigint" || typeof max === "bigint") {
    const v = BigInt(value), m = BigInt(max);
    if (m <= 0n) return 0;
    return Math.max(0, Math.min(1, Number((v * 1_000_000n) / m) / 1_000_000));
  }
  return max > 0 ? Math.max(0, Math.min(1, value / max)) : 0;
}
