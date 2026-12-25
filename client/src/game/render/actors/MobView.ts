// 몹 하나의 표현이다(계획 CL10 4번).
//
// - 리그가 있는 몹(visual index mobRigs에 부위 배치가 있는 몹)은 계열 리그 클립으로, 없는 몹은 CL04 대체 sprite에
//   같은 이름의 절차적 변형(숨쉬기·튕김·찌그러짐·납작해짐)으로 그린다.
// - 클립 선택: 서버 Action을 먼저 쓴다(actionAlias: idle→stand, walk→move, hit→hit1, dead→die1, attack→attack1).
//   hp 0도 die1이다. 한 번 재생 클립(hit1·attack1)은 끝난 뒤 서버 action의 반복 클립으로 돌아간다. die1은 되돌리지 않는다.
// - GameEventBus 피해 이벤트는 흰 깜박임과 hit1(반복 클립 중일 때)을 한 번 재생한다. 서버 action이 늦게 와도 즉시 반응한다.
// - despawn reason 2(제거·사망)면 die1을 끝까지 재생하고 사라진다. reason 1(시야 이탈)은 ActorRenderer가 즉시 지운다.
// - 이름표: 옵션(기본 켬), `Lv.<레벨> <이름>`, 서버 anchor(발) 아래 고정 위치.
import { NAME_TAG_STYLE } from "../text/BitmapText";
import type { AtlasFrame } from "../Atlas";
import type { MobRig } from "./ActorAssets";
import { clamp01, drawNameTag, phaseOf, pushSprite, type ActorDrawContext } from "./viewCommon";

export type MobClipName = "stand" | "move" | "hit1" | "die1" | "attack1";

/** 리그가 없는 몹의 절차 변형 길이(ms). 둥근 몸 리그 클립과 같은 값이다. */
const FALLBACK_DURATION: Record<MobClipName, number> = { stand: 1600, move: 640, hit1: 450, die1: 900, attack1: 600 };
const ONE_SHOT = new Set<string>(["hit1", "die1", "attack1"]);
const FLASH_MS = 140;
const BLINK_MS = 130;

export interface MobViewInit {
  key: string;
  slot: number;
  generation: number;
  contentId: string;
  name: string;
  level?: number;
  rig?: MobRig;
  /** 리그가 없을 때 그릴 그림(visual index actor set 또는 대체 set) */
  fallback?: () => AtlasFrame | undefined;
}

export class MobView {
  readonly kind = 3;
  readonly key: string;
  readonly slot: number;
  readonly generation: number;
  readonly contentId: string;
  readonly rig: MobRig | undefined;
  name: string;
  level: number | undefined;
  action = "idle";
  hp: number | undefined;
  maxHp: number | undefined;
  facing: -1 | 1 = -1;
  private clip: MobClipName = "stand";
  private clipStart: number;
  private desired: MobClipName = "stand";
  private dying = false;
  private finished = false;
  private initial = true;
  private flashUntil = 0;
  private nextBlink: number;
  private blinkUntil = 0;
  private readonly phase: number;
  private readonly fallback: (() => AtlasFrame | undefined) | undefined;
  private tagText = "";

  constructor(init: MobViewInit, nowMs: number) {
    this.key = init.key;
    this.slot = init.slot;
    this.generation = init.generation;
    this.contentId = init.contentId;
    this.name = init.name;
    this.level = init.level;
    this.rig = init.rig;
    this.fallback = init.fallback;
    this.phase = phaseOf(init.key);
    // 같은 종류 몹이 동시에 숨쉬지 않도록 반복 클립 시작 시각을 actor마다 다르게 둔다.
    this.clipStart = nowMs - this.phase * 2400;
    this.nextBlink = nowMs + 1500 + this.phase * 3000;
    this.refreshTag();
  }

  /** 지금 재생 중인 클립 이름(개발 overlay·검증용) */
  get currentClip(): MobClipName { return this.clip; }
  /** die1이 끝나 지워도 된다 */
  get done(): boolean { return this.finished; }
  get isDying(): boolean { return this.dying; }

  /** store의 actor 상태가 바뀌었다. */
  update(state: { name: string; action?: string; hp?: number; maxHp?: number; level?: number }, nowMs: number): void {
    const action = (state.action ?? "idle").toLowerCase();
    const changed = action !== this.action || this.initial;
    this.initial = false;
    this.action = action;
    this.hp = state.hp;
    this.maxHp = state.maxHp;
    if (state.name !== this.name || state.level !== this.level) {
      this.name = state.name;
      this.level = state.level;
      this.refreshTag();
    }
    this.desired = this.hp === 0 ? "die1" : this.alias(action);
    if (this.desired === "die1") {
      this.die(nowMs);
      return;
    }
    // 같은 action이 여러 tick 이어져도 한 번 재생 클립은 action이 바뀔 때 한 번만 시작한다.
    if (!changed) return;
    if (ONE_SHOT.has(this.desired)) this.play(this.desired, nowMs);
    else if (!ONE_SHOT.has(this.clip) && this.clip !== this.desired) this.play(this.desired, nowMs);
    // 한 번 재생 클립 중이면 끝난 뒤 draw()가 desired 반복 클립으로 바꾼다.
  }

  /** 피해 이벤트(GameEventBus). 살아 있고 반복 클립 중이면 hit1을 한 번 재생한다. */
  damaged(nowMs: number): void {
    this.flashUntil = nowMs + FLASH_MS;
    if (!this.dying && !ONE_SHOT.has(this.clip)) this.play("hit1", nowMs);
  }

  /** 공격 효과(S2)의 출처가 이 몹이다. */
  attacked(nowMs: number): void {
    if (!this.dying && this.clip !== "hit1") this.play("attack1", nowMs);
  }

  /** despawn reason 2: die1을 재생하고 끝나면 done이 된다. */
  die(nowMs: number): void {
    if (this.dying) return;
    this.dying = true;
    this.play("die1", nowMs);
  }

  /**
   * (x, y)는 보간한 서버 anchor(발) 위치다. z는 이 몹의 바닥 정렬 키이며 리그면 rig.zSpan만큼 쓴다.
   * 돌려주는 값은 그림 위 끝 y(머리 위 연출용)다.
   */
  draw(ctx: ActorDrawContext, x: number, y: number, z: number, showName: boolean): number {
    const now = ctx.nowMs;
    let t = now - this.clipStart;
    const duration = this.duration(this.clip);
    if (ONE_SHOT.has(this.clip) && t >= duration) {
      if (this.clip === "die1") {
        this.finished = true;
        return y;
      }
      this.play(ONE_SHOT.has(this.desired) ? "stand" : this.desired, now);
      t = 0;
    }
    if (now >= this.nextBlink) {
      this.blinkUntil = now + BLINK_MS;
      this.nextBlink = now + 2200 + ((this.phase * 7919 + now) % 2600);
    }
    const flipX = this.facing === 1;
    const alpha = this.clip === "die1" ? 1 - clamp01((t - duration * 0.35) / (duration * 0.65)) : 1;
    const flash = now < this.flashUntil ? 0.65 * (this.flashUntil - now) / FLASH_MS : 0;
    let top: number;
    if (this.rig) {
      const clip = this.rig.clips.get(this.clip) ?? this.rig.clips.get("stand") ?? null;
      const wince = this.clip === "hit1" && t < 260;
      const closed = wince || this.clip === "die1" || now < this.blinkUntil;
      ctx.rigs.draw(ctx.batch, {
        rig: this.rig.rig, clip, timeMs: t,
        attachments: closed ? this.rig.blinkAttachments : this.rig.attachments,
        attachmentsKey: closed ? this.rig.blinkKey : this.rig.attachmentsKey,
        x, y, z, flipX, alpha, flash
      });
      top = y + this.rig.top;
    } else {
      const frame = this.fallback?.();
      if (!frame) return y;
      const pose = fallbackPose(this.clip, t, duration);
      pushSprite(ctx, frame, x + pose.dx * (flipX ? -1 : 1), y + pose.dy, z, { flipX, alpha, flash, scaleX: pose.sx, scaleY: pose.sy });
      top = y - frame.origin[1] * pose.sy;
    }
    if (showName) drawNameTag(ctx, this.tagText, NAME_TAG_STYLE, x, y, alpha);
    return top;
  }

  private alias(action: string): MobClipName {
    const name = this.rig ? this.rig.actionAlias[action] : FALLBACK_ALIAS[action];
    return isClipName(name) && (!this.rig || this.rig.clips.has(name)) ? name : "stand";
  }

  private duration(clip: MobClipName): number {
    return this.rig?.clips.get(clip)?.duration ?? FALLBACK_DURATION[clip];
  }

  private play(clip: MobClipName, nowMs: number): void {
    if (this.dying && clip !== "die1") return;
    this.clip = clip;
    this.clipStart = nowMs;
  }

  private refreshTag(): void {
    this.tagText = this.level !== undefined ? `Lv.${this.level} ${this.name}` : this.name;
  }
}

const FALLBACK_ALIAS: Record<string, MobClipName> = {
  idle: "stand", stand: "stand", walk: "move", move: "move", jump: "move", fall: "move", hit: "hit1", dead: "die1", die: "die1", attack: "attack1"
};

function isClipName(value: unknown): value is MobClipName {
  return value === "stand" || value === "move" || value === "hit1" || value === "die1" || value === "attack1";
}

/** 리그 없는 몹의 절차 변형. dx는 바라보는 방향 기준 뒤쪽이 양수다. */
export function fallbackPose(clip: MobClipName, t: number, duration: number): { dx: number; dy: number; sx: number; sy: number } {
  const u = clamp01(t / duration);
  switch (clip) {
    case "stand": {
      const s = Math.sin(2 * Math.PI * u);
      return { dx: 0, dy: 0, sx: 1 + 0.02 * s, sy: 1 - 0.03 * s };
    }
    case "move": {
      const hop = Math.sin(Math.PI * u);
      const land = 1 - Math.min(1, hop * 4);
      return { dx: 0, dy: -6 * hop, sx: 1 + 0.1 * land - 0.04 * hop, sy: 1 - 0.1 * land + 0.05 * hop };
    }
    case "hit1": {
      const k = 1 - u;
      return { dx: 6 * Math.sin(Math.PI * Math.min(1, u * 3)) * k, dy: 0, sx: 1 + 0.18 * k * k, sy: 1 - 0.2 * k * k };
    }
    case "die1":
      return { dx: 0, dy: 0, sx: 1 + 0.4 * u, sy: 1 - 0.85 * u };
    case "attack1": {
      const lunge = Math.sin(Math.PI * u);
      return { dx: -10 * lunge, dy: 0, sx: 1 + 0.12 * lunge, sy: 1 - 0.08 * lunge };
    }
  }
}
