// 스킬 시각 효과(CL12 3번). 직업 계열 색으로 공통 효과(입자·베기)를 그리고, visual index skills[id].effect 그림(CL26 직업 계열 ×
// 효과 종류 procart frame 묶음)이 있으면 대상(버프는 시전자) 자리에 함께 재생한다.
// - 공격 스킬(근접·원거리·마법·디버프): 대상마다 계열 색 빛 번짐과 입자, 근접이면 시전자 앞 베기 궤적.
// - 버프·회복·소환 등: 시전자 주위로 올라가는 반짝임 고리.
// 시전자 위치·대상 위치는 호출자(CombatEffects)가 표시 위치로 넘긴다.
import type { AtlasFrame } from "../Atlas";
import type { HitEffects } from "./HitEffects";
import type { ParticleSystem } from "./Particles";

/** 직업 계열(스킬 ID 앞자리) → 색. 초보자 노랑·전사 주황·마법사 하늘·궁수 초록·도적 보라(자체 결정) */
export function skillTint(skillId: number): number {
  const family = Math.floor(skillId / 1000000);
  return [0xfff07a, 0xff9a4a, 0x7ad0ff, 0x8af07a, 0xc88aff][family] ?? 0xffffff;
}

const TARGETED = new Set([1, 2, 3, 10]);

export class SkillEffects {
  constructor(
    private readonly frames: { named(name: string): AtlasFrame | undefined },
    private readonly hits: HitEffects,
    private readonly particles: ParticleSystem,
    /** 스킬 ID → 이펙트 frame 접두어(visual index skills[id].effect). 없으면 공통 효과만 그린다. */
    private readonly effectOf: (skillId: number) => string | undefined = () => undefined
  ) {}

  /** source·targets는 표시 위치(발 기준)다. */
  play(skillId: number, effect: number, source: { x: number; y: number } | undefined, direction: -1 | 1, targets: readonly { x: number; y: number }[], nowMs: number): void {
    const tint = skillTint(skillId);
    const sequence = this.effectOf(skillId);
    if (TARGETED.has(effect)) {
      if (sequence) targets.forEach((target, index) => this.hits.sequence(sequence, target.x, target.y - 24, direction, nowMs + index * 40));
      if (source && effect === 1) this.hits.slash(source.x, source.y, direction, nowMs, tint);
      targets.forEach((target, index) => this.hits.hit(target.x, target.y - 24, nowMs + index * 40, { random: Math.random }));
      const star = this.frames.named("fx/particle/star");
      if (star) for (const target of targets) this.particles.burst(star, target.x, target.y - 24, 6, nowMs, { speed: 110, lifeMs: 520, gravity: 120, tint });
      return;
    }
    if (!source) return;
    if (sequence) this.hits.sequence(sequence, source.x, source.y - 28, direction, nowMs);
    const sparkle = this.frames.named("fx/particle/sparkle") ?? this.frames.named("fx/particle/soft");
    if (!sparkle) return;
    // 시전자 발 아래에서 몸을 감싸며 올라가는 고리
    for (let i = 0; i < 18; i += 1) {
      const angle = (Math.PI * 2 * i) / 18;
      this.particles.emit({
        frame: sparkle, x: source.x + Math.cos(angle) * 22, y: source.y - 4 + Math.sin(angle) * 6, vx: -Math.cos(angle) * 8, vy: -70 - (i % 3) * 18,
        gravity: 0, lifeMs: 700, delayMs: (i % 6) * 40, scale0: 1, scale1: 0.4, tint, additive: true
      }, nowMs);
    }
  }
}
