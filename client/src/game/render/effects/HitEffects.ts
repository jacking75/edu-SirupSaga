// 타격·공격 궤적 이펙트(CL12 3번): 맞은 자리 빛 번짐(fx/hit 4장), 근접 공격 베기 궤적(fx/slash 5장), 원거리 화살(fx/arrow),
// 스킬 이펙트 frame 묶음(CL26 sequence).
// 그림은 CL31 procart 임시 이펙트 질감이다. 크기·회전·투명도 곡선과 입자로 움직인다.
// 위치는 대상 hitbox 가운데(없으면 머리 아래)다. 판정과 무관한 연출이다.
import type { AtlasFrame } from "../Atlas";
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import { clamp01, EFFECT_GLOW_Z, EFFECT_Z, frameIndexAt } from "./effectCommon";
import type { ParticleSystem } from "./Particles";

export interface HitFrames {
  named(name: string): AtlasFrame | undefined;
}

interface Playing {
  kind: "hit" | "slash" | "arrow" | "sequence";
  /** sequence: frame 이름 접두어(`<접두어>/<n>`)와 장수 */
  prefix?: string;
  count?: number;
  x: number;
  y: number;
  /** 화살 끝점 */
  toX?: number;
  toY?: number;
  direction: -1 | 1;
  startAt: number;
  rotation: number;
  tint?: number;
  scale: number;
}

const HIT_FRAME_MS = 55;
const SLASH_FRAME_MS = 45;
const ARROW_MS = 180;
const SEQUENCE_FRAME_MS = 70;

export class HitEffects {
  private playing: Playing[] = [];

  constructor(private readonly frames: HitFrames, private readonly particles: ParticleSystem) {}

  get active(): number { return this.playing.length; }

  /** 맞은 자리 빛 번짐 + 반짝임 입자. critical이면 더 크고 붉다. */
  hit(x: number, y: number, nowMs: number, options: { critical?: boolean; received?: boolean; random?: () => number } = {}): void {
    const random = options.random ?? Math.random;
    this.playing.push({ kind: "hit", x, y, direction: 1, startAt: nowMs, rotation: random() * Math.PI * 2, scale: options.critical ? 1.35 : 1, tint: options.received ? 0xd8a0ff : options.critical ? 0xff8a7a : undefined });
    const spark = this.frames.named("fx/particle/sparkle");
    if (spark) this.particles.burst(spark, x, y, options.critical ? 8 : 5, nowMs, { speed: 150, lifeMs: 380, gravity: 300, tint: options.received ? 0xe0b0ff : 0xfff0a0, random });
  }

  /** 근접 공격 베기 궤적(공격자 앞) */
  slash(x: number, y: number, direction: -1 | 1, nowMs: number, tint?: number): void {
    this.playing.push({ kind: "slash", x: x + direction * 34, y: y - 30, direction, startAt: nowMs, rotation: 0, scale: 1, tint });
  }

  /** 원거리 화살(공격자 → 대상) */
  arrow(fromX: number, fromY: number, toX: number, toY: number, nowMs: number): void {
    this.playing.push({ kind: "arrow", x: fromX, y: fromY, toX, toY, direction: toX >= fromX ? 1 : -1, startAt: nowMs, rotation: Math.atan2(toY - fromY, toX - fromX) + Math.PI, scale: 1 });
  }

  /** 스킬 이펙트(CL26 visual index skills[id].effect): `<prefix>/0..n` frame을 차례로 additive로 그린다. 그림이 없으면 아무것도 하지 않는다. */
  sequence(prefix: string, x: number, y: number, direction: -1 | 1, nowMs: number, tint?: number): boolean {
    let count = 0;
    while (count < 16 && this.frames.named(`${prefix}/${count}`)) count += 1;
    if (count === 0) return false;
    this.playing.push({ kind: "sequence", prefix, count, x, y, direction, startAt: nowMs, rotation: 0, scale: 1, tint });
    return true;
  }

  draw(ctx: ActorDrawContext): void {
    const now = ctx.nowMs;
    let write = 0;
    for (const effect of this.playing) {
      const age = now - effect.startAt;
      if (age < 0) { this.playing[write++] = effect; continue; }
      let alive = false;
      if (effect.kind === "hit") {
        const index = frameIndexAt(age, 4, HIT_FRAME_MS);
        const frame = index === undefined ? undefined : this.frames.named(`fx/hit/${index}`);
        if (frame) {
          alive = true;
          const grow = effect.scale * (0.8 + 0.35 * clamp01(age / (HIT_FRAME_MS * 4)));
          pushSprite(ctx, frame, effect.x, effect.y, EFFECT_GLOW_Z, { blend: "additive", rotation: effect.rotation, scaleX: grow, scaleY: grow, tint: effect.tint });
        } else alive = index !== undefined;
      } else if (effect.kind === "slash") {
        const index = frameIndexAt(age, 5, SLASH_FRAME_MS);
        const frame = index === undefined ? undefined : this.frames.named(`fx/slash/${index}`);
        if (frame) {
          alive = true;
          // 그림은 왼쪽을 향한 궤적이다. 오른쪽을 보면 반전한다(4.4절).
          pushSprite(ctx, frame, effect.x, effect.y, EFFECT_GLOW_Z, { blend: "additive", flipX: effect.direction === 1, alpha: 1 - clamp01((age - SLASH_FRAME_MS * 3) / (SLASH_FRAME_MS * 2)), tint: effect.tint });
        } else alive = index !== undefined;
      } else if (effect.kind === "sequence") {
        const index = frameIndexAt(age, effect.count!, SEQUENCE_FRAME_MS);
        const frame = index === undefined ? undefined : this.frames.named(`${effect.prefix}/${index}`);
        if (frame) {
          alive = true;
          pushSprite(ctx, frame, effect.x, effect.y, EFFECT_GLOW_Z, { blend: "additive", flipX: effect.direction === 1, tint: effect.tint });
        } else alive = index !== undefined;
      } else {
        const u = age / ARROW_MS;
        const frame = this.frames.named("fx/arrow");
        if (u < 1 && frame) {
          alive = true;
          const x = effect.x + (effect.toX! - effect.x) * u;
          const y = effect.y + (effect.toY! - effect.y) * u;
          // 화살 그림은 왼쪽을 향한다(procart effect.arrow). 진행 방향 각도 + π로 돌린다.
          pushSprite(ctx, frame, x, y, EFFECT_Z, { rotation: effect.rotation });
        }
      }
      if (alive) this.playing[write++] = effect;
    }
    this.playing.length = write;
  }

  clear(): void { this.playing = []; }
}
