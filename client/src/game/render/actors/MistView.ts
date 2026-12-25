// mist actor(서버 kind 5, content `ability:mist`)의 표현이다(계획 CL10 6번).
// 반투명 additive 영역 애니메이션: content hitbox(발 기준 영역) 안에 부드러운 입자(`fx/particle/soft`)를 여러 개 띄워
// 천천히 맴돌게 하고 밝기를 숨쉬듯 바꾼다. 영역 그림이 정식·procart로 생기면 그것을 바닥에 함께 깐다.
// 대체 sprite(글자 실루엣)는 영역 표시로 어색해서 그리지 않는다. 판정 영역은 그림과 무관하게 hitbox다.
import type { AtlasFrame } from "../Atlas";
import { clamp01, phaseOf, pushSprite, type ActorDrawContext } from "./viewCommon";

const APPEAR_MS = 400;
const VANISH_MS = 500;

export interface MistArea { x: number; y: number; width: number; height: number }

interface Puff { u: number; v: number; radius: number; period: number; phase: number; scale: number }

export class MistView {
  readonly kind = 5;
  facing: -1 | 1 = -1;
  private readonly createdAt: number;
  private readonly puffs: Puff[] = [];
  private removingAt: number | undefined;
  private removedFor = 0;

  constructor(
    readonly key: string, readonly slot: number, readonly generation: number,
    private readonly area: MistArea,
    private readonly particle: () => AtlasFrame | undefined,
    private readonly ground: () => AtlasFrame | undefined,
    private readonly tint: number,
    nowMs: number
  ) {
    this.createdAt = nowMs;
    const count = Math.max(6, Math.min(24, Math.round(area.width * area.height / 700)));
    let seed = Math.floor(phaseOf(key) * 1e9) >>> 0;
    const random = () => {
      seed = (seed + 0x6d2b79f5) >>> 0;
      let t = seed;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < count; i += 1) {
      this.puffs.push({
        u: 0.15 + random() * 0.7, v: 0.3 + random() * 0.6, radius: 4 + random() * 8,
        period: 2600 + random() * 2400, phase: random(), scale: 2.2 + random() * 1.8
      });
    }
  }

  get done(): boolean { return this.removingAt !== undefined && this.removedFor >= VANISH_MS; }
  remove(nowMs: number): void { this.removingAt ??= nowMs; }

  draw(ctx: ActorDrawContext, x: number, y: number, z: number): void {
    const now = ctx.nowMs;
    if (this.removingAt !== undefined) this.removedFor = now - this.removingAt;
    const fade = clamp01((now - this.createdAt) / APPEAR_MS) * (this.removingAt === undefined ? 1 : 1 - clamp01(this.removedFor / VANISH_MS));
    if (fade <= 0) return;
    const ground = this.ground();
    if (ground) pushSprite(ctx, ground, x, y, z, { alpha: 0.45 * fade, blend: "additive" });
    const frame = this.particle();
    if (!frame) return;
    const t = now - this.createdAt;
    const left = x + this.area.x;
    const top = y + this.area.y;
    for (const puff of this.puffs) {
      const a = 2 * Math.PI * (t / puff.period + puff.phase);
      const px = left + puff.u * this.area.width + Math.cos(a) * puff.radius;
      const py = top + puff.v * this.area.height + Math.sin(a * 0.7) * puff.radius * 0.5;
      const breathe = 0.5 + 0.5 * Math.sin(a * 1.3);
      const scale = puff.scale * (0.85 + 0.3 * breathe);
      pushSprite(ctx, frame, px, py, z + 1, { alpha: (0.22 + 0.2 * breathe) * fade, scaleX: scale, scaleY: scale, blend: "additive", tint: this.tint });
    }
  }
}
