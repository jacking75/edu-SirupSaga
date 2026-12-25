// 레벨업·전직 연출(4.4절, CL12 7번): 캐릭터 발 아래에서 솟는 빛 기둥(fx/levelup 6장 반복, 더하기 합성) +
// 위로 떠오르는 글자 + 반짝임 입자. 자기 것은 성장 차이, 다른 사람 것은 S2 효과로 들어온다(PresentationEvents).
// 효과음은 CL24다. 위치는 매 프레임 대상 표시 위치를 따라간다(움직이는 캐릭터에 붙는다).
import type { AtlasFrame } from "../Atlas";
import { pushSprite, type ActorDrawContext } from "../actors/viewCommon";
import type { TextStyle } from "../text/BitmapText";
import { clamp01, DAMAGE_Z, EFFECT_GLOW_Z, easeOutCubic } from "./effectCommon";
import type { ParticleSystem } from "./Particles";

export const LEVEL_UP_MS = 2200;
const PILLAR_FRAME_MS = 70;

const LEVEL_TEXT: TextStyle = { size: 26, weight: "bold", color: "#fff27a", gradient: ["#ffb81e", "#fffbd0"], outline: { color: "#5a2a00", width: 3 } };
const JOB_TEXT: TextStyle = { size: 24, weight: "bold", color: "#c8f0ff", gradient: ["#3aa8ff", "#e8fbff"], outline: { color: "#0a2a55", width: 3 } };

interface Playing { key: string; kind: "levelUp" | "jobChange"; startAt: number; value?: number; nextSparkAt: number }

export class LevelUpEffects {
  private playing: Playing[] = [];

  constructor(private readonly frames: { named(name: string): AtlasFrame | undefined }, private readonly particles: ParticleSystem) {}

  get active(): number { return this.playing.length; }

  /** key는 actor 키(slot:generation)다. 같은 actor의 새 연출은 이전 것을 바꾼다. */
  play(key: string, kind: "levelUp" | "jobChange", nowMs: number, value?: number): void {
    this.playing = this.playing.filter(item => item.key !== key);
    this.playing.push({ key, kind, startAt: nowMs, value, nextSparkAt: nowMs });
  }

  draw(ctx: ActorDrawContext, positionOf: (key: string) => { x: number; y: number } | undefined): void {
    const now = ctx.nowMs;
    this.playing = this.playing.filter(item => now - item.startAt < LEVEL_UP_MS);
    for (const item of this.playing) {
      const at = positionOf(item.key);
      if (!at) continue;
      const age = now - item.startAt;
      const u = age / LEVEL_UP_MS;
      const frame = this.frames.named(`fx/levelup/${Math.floor(age / PILLAR_FRAME_MS) % 6}`);
      const pillarAlpha = u < 0.1 ? u / 0.1 : u > 0.7 ? 1 - (u - 0.7) / 0.3 : 1;
      if (frame) {
        const tint = item.kind === "jobChange" ? 0x9ad8ff : undefined;
        pushSprite(ctx, frame, at.x, at.y + 4, EFFECT_GLOW_Z, { blend: "additive", alpha: pillarAlpha, scaleX: 1 + 0.08 * Math.sin(age / 90), scaleY: 0.9 + 0.2 * easeOutCubic(clamp01(age / 400)), tint });
      }
      const sparkle = this.frames.named("fx/particle/star");
      if (sparkle && now >= item.nextSparkAt && u < 0.6) {
        item.nextSparkAt = now + 120;
        this.particles.emit({ frame: sparkle, x: at.x + (Math.random() - 0.5) * 50, y: at.y - 10, vx: (Math.random() - 0.5) * 30, vy: -120 - Math.random() * 60, gravity: 30, lifeMs: 900, scale0: 1.1, scale1: 0.3, tint: item.kind === "jobChange" ? 0xa0e0ff : 0xfff090, additive: true }, now);
      }
      const text = item.kind === "levelUp" ? "LEVEL UP" : "전직";
      const label = ctx.text.get(text, item.kind === "levelUp" ? LEVEL_TEXT : JOB_TEXT);
      if (label) {
        const rise = 40 * easeOutCubic(clamp01(age / 600));
        const textAlpha = u > 0.75 ? 1 - (u - 0.75) / 0.25 : 1;
        const pop = 1 + 0.25 * (1 - clamp01(age / 200));
        pushSprite(ctx, label, at.x, at.y - 96 - rise, DAMAGE_Z + 50, { alpha: textAlpha, scaleX: pop, scaleY: pop });
      }
    }
  }

  clear(): void { this.playing = []; }
}
