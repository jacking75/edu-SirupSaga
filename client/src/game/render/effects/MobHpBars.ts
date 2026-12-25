// 맞은 몹 머리 위 작은 HP 바(4.4절, CL12 4번).
// - 피해를 받은 몹마다 3초 동안 표시한다. 폭은 몹 visual 폭(content visualBounds, 최소 36px), 높이 6px.
// - 값은 서버 권위 ActorDelta.Hp/MaxHp(WorldStore)다. 피해 숫자보다 먼저 줄어들 수 있다(서버 상태 우선).
// - 보스(combat rule pack isBoss)는 상단 보스 바(CL21)를 쓰므로 그리지 않는다.
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import { HP_BAR_Z, whitePixel } from "./effectCommon";

export const HP_BAR_SHOW_MS = 3000;
const HEIGHT = 6;
const MIN_WIDTH = 36;

export interface HpBarSource {
  /** 표시 위치·머리 위 y·HP(없으면 undefined: 사라진 몹) */
  sample(key: string): { x: number; top: number; hp: number; maxHp: number; width: number; boss: boolean } | undefined;
}

export class MobHpBars {
  private readonly shown = new Map<string, number>();

  constructor(private readonly source: HpBarSource) {}

  get active(): number { return this.shown.size; }

  /** 몹이 맞았다(피해 이벤트 대상 키) */
  hit(key: string, nowMs: number): void { this.shown.set(key, nowMs + HP_BAR_SHOW_MS); }

  draw(ctx: ActorDrawContext): void {
    const pixel = whitePixel();
    for (const [key, until] of this.shown) {
      const sample = this.source.sample(key);
      if (!sample || ctx.nowMs > until || sample.maxHp <= 0) { this.shown.delete(key); continue; }
      if (sample.boss) continue;
      const width = Math.max(MIN_WIDTH, Math.round(sample.width));
      const left = Math.round(sample.x - width / 2);
      const top = Math.round(sample.top - 10);
      const fade = until - ctx.nowMs < 300 ? (until - ctx.nowMs) / 300 : 1;
      const ratio = Math.max(0, Math.min(1, sample.hp / sample.maxHp));
      pushSprite(ctx, pixel, left - 1, top - 1, HP_BAR_Z, { scaleX: width + 2, scaleY: HEIGHT + 2, tint: 0x1a1010, alpha: 0.85 * fade, pivot: [0, 0] });
      pushSprite(ctx, pixel, left, top, HP_BAR_Z + 1, { scaleX: width, scaleY: HEIGHT, tint: 0x4a2a2a, alpha: fade, pivot: [0, 0] });
      if (ratio > 0) {
        const color = ratio > 0.5 ? 0xff4a4a : ratio > 0.2 ? 0xff7a2a : 0xd01818;
        pushSprite(ctx, pixel, left, top, HP_BAR_Z + 2, { scaleX: Math.max(1, width * ratio), scaleY: HEIGHT, tint: color, alpha: fade, pivot: [0, 0] });
        pushSprite(ctx, pixel, left, top, HP_BAR_Z + 3, { scaleX: Math.max(1, width * ratio), scaleY: 2, tint: 0xffc0b0, alpha: 0.7 * fade, pivot: [0, 0] });
      }
    }
  }

  clear(): void { this.shown.clear(); }
}
