// 작은 입자(반짝임·별·잎)를 움직여 그린다(CL12). 피격·레벨업·스킬·아이템 사용 연출이 함께 쓴다.
// 입자는 생성 시각과 수명만 가지고 매 프레임 위치를 계산한다(상태 누적 없음 → 프레임 간격이 흔들려도 같은 궤적).
import type { AtlasFrame } from "../Atlas";
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import { clamp01 } from "./effectCommon";

export interface ParticleSpec {
  frame: AtlasFrame;
  x: number;
  y: number;
  /** px/s */
  vx: number;
  vy: number;
  /** 중력(px/s², 양수는 아래) */
  gravity?: number;
  lifeMs: number;
  delayMs?: number;
  scale0?: number;
  scale1?: number;
  alpha0?: number;
  /** 회전 속도(rad/s) */
  spin?: number;
  tint?: number;
  additive?: boolean;
}

interface Particle extends ParticleSpec { bornAt: number }

/** 동시에 살아 있는 입자 상한. 넘으면 오래된 것부터 버린다(대량 전투에서 frame time 보호). */
const MAX_PARTICLES = 1500;

export class ParticleSystem {
  private particles: Particle[] = [];

  get count(): number { return this.particles.length; }

  emit(spec: ParticleSpec, nowMs: number): void {
    this.particles.push({ ...spec, bornAt: nowMs + (spec.delayMs ?? 0) });
    if (this.particles.length > MAX_PARTICLES) this.particles.splice(0, this.particles.length - MAX_PARTICLES);
  }

  /** 원 둘레로 퍼지는 입자 묶음 */
  burst(frame: AtlasFrame, x: number, y: number, count: number, nowMs: number, options: { speed?: number; lifeMs?: number; gravity?: number; tint?: number; additive?: boolean; scale?: number; random?: () => number } = {}): void {
    const random = options.random ?? Math.random;
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * (i + random() * 0.6)) / count;
      const speed = (options.speed ?? 120) * (0.6 + random() * 0.6);
      this.emit({
        frame, x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed - 40, gravity: options.gravity ?? 260,
        lifeMs: (options.lifeMs ?? 500) * (0.7 + random() * 0.5), scale0: options.scale ?? 1, scale1: 0.2, spin: (random() - 0.5) * 8,
        tint: options.tint, additive: options.additive ?? true
      }, nowMs);
    }
  }

  draw(ctx: ActorDrawContext, z: number, glowZ: number): void {
    const now = ctx.nowMs;
    let write = 0;
    for (const p of this.particles) {
      const age = now - p.bornAt;
      if (age > p.lifeMs) continue;
      this.particles[write++] = p;
      if (age < 0) continue;
      const t = age / 1000;
      const u = clamp01(age / p.lifeMs);
      const x = p.x + p.vx * t;
      const y = p.y + p.vy * t + 0.5 * (p.gravity ?? 0) * t * t;
      const scale = (p.scale0 ?? 1) + ((p.scale1 ?? p.scale0 ?? 1) - (p.scale0 ?? 1)) * u;
      const alpha = (p.alpha0 ?? 1) * (u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3);
      pushSprite(ctx, p.frame, x, y, p.additive ? glowZ : z, { alpha, scaleX: scale, scaleY: scale, rotation: (p.spin ?? 0) * t, tint: p.tint, blend: p.additive ? "additive" : "normal" });
    }
    this.particles.length = write;
  }

  clear(): void { this.particles = []; }
}
