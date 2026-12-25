// 소환수 actor(서버 kind 4, content `ability:summon`)의 표현이다(계획 CL10 6번).
// 스킬별 소환수 그림이 아직 없어 visual index의 그림(지금은 40×48 대체 sprite)을 떠 있는 자세로 그린다.
// - stand: 발 기준점 위 2~6px에서 1.4초 주기로 오르내린다.
// - 출처가 이 소환수인 공격 효과(S2)를 받으면 0.3초 동안 앞으로 찌르듯 나갔다가 돌아온다.
// - 나타날 때 0.25초 커지며 투명도가 올라가고, 사라질 때(reason 2) 0.3초 흐려진다.
import type { AtlasFrame } from "../Atlas";
import { clamp01, phaseOf, pushSprite, type ActorDrawContext } from "./viewCommon";

const APPEAR_MS = 250;
const VANISH_MS = 300;
const LUNGE_MS = 300;

export class SummonView {
  readonly kind = 4;
  facing: -1 | 1 = -1;
  private readonly createdAt: number;
  private readonly phase: number;
  private attackAt = -Infinity;
  private removingAt: number | undefined;
  private removedFor = 0;

  constructor(readonly key: string, readonly slot: number, readonly generation: number, private readonly frame: () => AtlasFrame | undefined, nowMs: number) {
    this.createdAt = nowMs;
    this.phase = phaseOf(key);
  }

  get done(): boolean { return this.removingAt !== undefined && this.removedFor >= VANISH_MS; }

  attacked(nowMs: number): void { this.attackAt = nowMs; }
  remove(nowMs: number): void { this.removingAt ??= nowMs; }

  draw(ctx: ActorDrawContext, x: number, y: number, z: number): void {
    const now = ctx.nowMs;
    const frame = this.frame();
    if (!frame) return;
    if (this.removingAt !== undefined) this.removedFor = now - this.removingAt;
    const appear = clamp01((now - this.createdAt) / APPEAR_MS);
    const alpha = appear * (this.removingAt === undefined ? 1 : 1 - clamp01(this.removedFor / VANISH_MS));
    const hover = -4 - 2 * Math.sin(2 * Math.PI * ((now - this.createdAt) / 1400 + this.phase));
    const lungeU = (now - this.attackAt) / LUNGE_MS;
    const lunge = lungeU >= 0 && lungeU < 1 ? Math.sin(Math.PI * lungeU) * 10 : 0;
    const scale = 0.6 + 0.4 * appear;
    pushSprite(ctx, frame, x + lunge * this.facing, y + hover, z, { flipX: this.facing === 1, alpha, scaleX: scale, scaleY: scale });
  }
}
