// 피해 숫자(4.4절, CL12 2번).
//
// - 글자: build-digit-font.mjs가 그린 숫자 sprite(`digit/<style>/<0-9|miss>`, atlas fx-digits). 글자 간격 −3px로 겹친다.
//   atlas가 없으면 BitmapText 그라데이션 글자로 대신 그린다.
// - 색: 내가 준 피해 dealt(주황), 내 치명타 critical(빨강 + 치명 표시), 내가 받은 피해 received(보라), 다른 캐릭터가 준 피해 other.
// - 한 공격의 여러 줄은 대상 머리 위에서 줄마다 28px씩 위로 쌓는다. 줄 간격 100ms로 나타나고 줄마다 600ms 보이며
//   마지막 200ms에 투명해진다. 떠오름(40px)은 묶음 전체가 함께 한다(줄마다 따로 떠오르면 먼저 나온 아래 줄이 위 줄을 따라잡아
//   글자가 겹친다). 치명타는 나타날 때 1.3배에서 1.0배로 줄어든다.
// - 같은 대상에 앞 묶음이 아직 떠 있으면 새 묶음을 그 위에 쌓는다(겹쳐 읽을 수 없게 되는 것을 막는다).
// - 표시 시작은 notBefore(공격 자세의 타격 시점)보다 앞서지 않는다. 결과가 늦으면 받자마자 표시한다.
// 시간 값은 원작 관찰 전 자체 결정값이다(4.4절, CL16에서 조정).
import type { AtlasFrame } from "../Atlas";
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import { DAMAGE_TEXT_STYLE, type TextStyle } from "../text/BitmapText";
import type { DamageLine } from "../../state/GameEventBus";
import { clamp01, DAMAGE_Z } from "./effectCommon";

export type DamageStyle = "dealt" | "critical" | "received" | "other";

export const DAMAGE_LINE_SPACING = 28;
export const DAMAGE_LINE_INTERVAL_MS = 100;
export const DAMAGE_LIFE_MS = 600;
export const DAMAGE_RISE = 40;
export const DAMAGE_FADE_MS = 200;
const GLYPH_OVERLAP = 3;
const CRIT_POP_MS = 120;

export interface DamageGroup {
  key: string;
  lines: DamageLine[];
  style: DamageStyle;
  /** 첫 줄 아래 끝(기준선)의 세계 좌표 */
  x: number;
  y: number;
  startAt: number;
}

export interface DigitFrames {
  /** `digit/<style>/<글자>` frame. 없으면 undefined */
  glyph(style: DamageStyle, glyph: string): AtlasFrame | undefined;
  critMark(): AtlasFrame | undefined;
}

const FALLBACK_STYLES: Record<DamageStyle, TextStyle> = {
  dealt: DAMAGE_TEXT_STYLE,
  critical: { ...DAMAGE_TEXT_STYLE, gradient: ["#f2142e", "#ffd6c8"], outline: { color: "#3d0010", width: 3 } },
  received: { ...DAMAGE_TEXT_STYLE, gradient: ["#9b3fe0", "#f4d9ff"], outline: { color: "#2a0845", width: 3 } },
  other: { ...DAMAGE_TEXT_STYLE, gradient: ["#9cc3e6", "#ffffff"], outline: { color: "#1b2c40", width: 3 } }
};

export class DamageNumbers {
  private groups: DamageGroup[] = [];
  private readonly stacks = new Map<string, { top: number; until: number }>();
  /** 개발 overlay·검사용: 지금까지 띄운 줄 수 */
  shownLines = 0;

  constructor(private readonly digits: DigitFrames) {}

  get active(): number { return this.groups.length; }

  /**
   * 피해 묶음을 띄운다. targetKey는 대상 actor 키(같은 대상 묶음 쌓기), (x, headY)는 대상 머리 위다.
   * notBefore가 미래면 그 시각에 나타난다.
   */
  add(targetKey: string, lines: readonly DamageLine[], style: DamageStyle, x: number, headY: number, nowMs: number, notBefore = nowMs): void {
    if (lines.length === 0) return;
    const startAt = Math.max(nowMs, notBefore);
    const stack = this.stacks.get(targetKey);
    // 앞 묶음이 아직 떠 있으면 그 위(마지막 줄 위)에서 시작한다.
    const baseY = stack && stack.until > startAt ? Math.min(headY, stack.top - DAMAGE_LINE_SPACING) : headY;
    const group: DamageGroup = { key: targetKey, lines: [...lines], style, x, y: baseY, startAt };
    this.groups.push(group);
    this.shownLines += lines.length;
    const lastStart = startAt + (lines.length - 1) * DAMAGE_LINE_INTERVAL_MS;
    this.stacks.set(targetKey, { top: baseY - (lines.length - 1) * DAMAGE_LINE_SPACING, until: lastStart + DAMAGE_LIFE_MS * 0.5 });
  }

  draw(ctx: ActorDrawContext): void {
    const now = ctx.nowMs;
    this.groups = this.groups.filter(group => now < group.startAt + (group.lines.length - 1) * DAMAGE_LINE_INTERVAL_MS + DAMAGE_LIFE_MS);
    for (const [key, stack] of this.stacks) if (stack.until < now) this.stacks.delete(key);
    for (const group of this.groups) {
      group.lines.forEach((line, index) => {
        const age = now - (group.startAt + index * DAMAGE_LINE_INTERVAL_MS);
        if (age < 0 || age >= DAMAGE_LIFE_MS) return;
        const groupAge = now - group.startAt;
        const groupLife = DAMAGE_LIFE_MS + (group.lines.length - 1) * DAMAGE_LINE_INTERVAL_MS;
        const g = Math.min(1, groupAge / groupLife);
        const rise = DAMAGE_RISE * (1 - (1 - g) * (1 - g));
        const alpha = age > DAMAGE_LIFE_MS - DAMAGE_FADE_MS ? 1 - (age - (DAMAGE_LIFE_MS - DAMAGE_FADE_MS)) / DAMAGE_FADE_MS : 1;
        const critical = line.critical && !line.miss;
        const style: DamageStyle = critical && group.style === "dealt" ? "critical" : group.style;
        const scale = critical ? 1 + 0.3 * (1 - clamp01(age / CRIT_POP_MS)) : 1;
        this.drawLine(ctx, line, style, critical, group.x, group.y - index * DAMAGE_LINE_SPACING - rise, alpha, scale);
      });
    }
  }

  clear(): void { this.groups = []; this.stacks.clear(); }

  private drawLine(ctx: ActorDrawContext, line: DamageLine, style: DamageStyle, critical: boolean, cx: number, baseline: number, alpha: number, scale: number): void {
    const glyphs = line.miss ? ["miss"] : [...String(Math.max(0, Math.floor(line.value)))];
    const frames = glyphs.map(glyph => this.digits.glyph(style, glyph));
    if (frames.some(frame => !frame)) {
      // 숫자 atlas가 없으면 글자 atlas로 대신한다.
      const text = line.miss ? "MISS" : String(line.value);
      const frame = ctx.text.get(text, FALLBACK_STYLES[style]);
      if (frame) pushSprite(ctx, frame, cx, baseline - frame.height * scale, DAMAGE_Z, { alpha, scaleX: scale, scaleY: scale });
      return;
    }
    const width = frames.reduce((sum, frame) => sum + frame!.width, 0) - GLYPH_OVERLAP * (frames.length - 1);
    let x = cx - (width * scale) / 2;
    // 뒤 글자가 앞 글자 위에 겹쳐 보이도록 오른쪽 글자를 더 큰 z로 둔다.
    frames.forEach((frame, index) => {
      pushSprite(ctx, frame!, x, baseline, DAMAGE_Z + index, { alpha, scaleX: scale, scaleY: scale });
      x += (frame!.width - GLYPH_OVERLAP) * scale;
    });
    if (critical) {
      const mark = this.digits.critMark();
      if (mark) pushSprite(ctx, mark, cx - (width * scale) / 2 - 6, baseline - 26 * scale, DAMAGE_Z + 20, { alpha, scaleX: scale, scaleY: scale });
    }
  }
}

/** 피해 숫자 색 고르기: 받은 피해 > 내가 준 피해 > 다른 사람 */
export function damageStyle(byLocal: boolean, toLocal: boolean): DamageStyle {
  if (toLocal) return "received";
  return byLocal ? "dealt" : "other";
}
