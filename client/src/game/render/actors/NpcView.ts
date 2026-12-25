// NPC와 다른 캐릭터(사람 모양 actor)의 표현이다(계획 CL10 5번).
//
// - 지금은 procart 전신 그림(`npc/<id>/full`, 없으면 대체 sprite)에 절차적 숨쉬기(발 기준 세로 크기 ±1.2%)를 준다.
//   눈 깜박임은 같은 자세의 눈 감은 전신 그림(`npc/<id>/blink`)이 있으면 3~6초마다 130ms 바꿔 끼운다.
// - 이름표는 노란 글자(NPC_NAME_TAG_STYLE), 다른 캐릭터는 흰 글자다. 위치는 서버 anchor(발) 아래 고정이다.
// - 클릭 판정은 그림이 아니라 content hitbox로 ActorRenderer.hitTest가 한다.
//
// CL09 연결 고리(HumanoidBodyDrawer): CL09의 humanoid 아바타 리그가 병합되면 ActorRenderer.setHumanoidDrawer()로
// 그리기 함수를 넘긴다. draw()가 true를 돌려주면 전신 sprite를 그리지 않는다. NPC는 서버 ActorView.appearance
// (피부·얼굴·헤어·성별)와 equipment가 있으므로 같은 리그·부위로 그릴 수 있다. 이름표·판정·보간은 그대로 이 view가 한다.
import type { ActorProjection } from "../../../features/world/projection";
import type { AtlasFrame } from "../Atlas";
import type { RigRenderer } from "../Rig";
import type { SpriteBatch } from "../SpriteBatch";
import { NAME_TAG_STYLE, NPC_NAME_TAG_STYLE } from "../text/BitmapText";
import { clamp01, drawNameTag, phaseOf, pushSprite, type ActorDrawContext } from "./viewCommon";

/** 사람 모양 actor를 아바타 리그로 그리는 함수(CL09가 제공) */
export interface HumanoidBodyDrawer {
  /** 그렸으면 true. false면 ActorRenderer가 전신 sprite로 그린다. */
  draw(batch: SpriteBatch, rigs: RigRenderer, params: HumanoidDrawParams): boolean;
  /** 공격 자세(S2, CL12). 고른 자세를 돌려준다. stance는 CL03 Stance 숫자이거나 클립 이름이다. */
  attack?(actor: { slot: number; generation: number }, input: { stance?: number | string; attackId?: string; skillId?: number }): string | undefined;
  /** 표정(S2 Kind5, CL12) */
  emote?(actor: { slot: number; generation: number }, emotion: number): void;
}

export interface HumanoidDrawParams {
  actor: Readonly<ActorProjection>;
  /** 보간한 서버 anchor(발) 위치 */
  x: number;
  y: number;
  /** 이 actor에 쓸 수 있는 바닥 정렬 키. HUMANOID_Z_SPAN 칸을 쓸 수 있다 */
  z: number;
  flipX: boolean;
  /** view 생성 후 경과 ms(숨쉬기·클립 위상) */
  timeMs: number;
  /** 눈 감기 구간인지(이 view의 깜박임 시계) */
  blink: boolean;
  alpha: number;
}

/** 아바타 리그 하나가 쓸 수 있는 세부 z 폭(humanoid-v1 slot 수보다 넉넉히) */
export const HUMANOID_Z_SPAN = 32;
const FADE_OUT_MS = 300;
const BLINK_MS = 130;

export interface HumanoidViewInit {
  key: string;
  slot: number;
  generation: number;
  /** 2: NPC, 1: 다른 캐릭터 */
  kind: 1 | 2;
  actor: ActorProjection;
  body: () => AtlasFrame | undefined;
  blink?: () => AtlasFrame | undefined;
  /** 전신 sprite 배율. procart·정식 사람 전신은 아바타 리그 root 크기(CL09, 0.75)와 맞춘다. 대체 sprite는 서버 bounds 크기라 1이다. */
  bodyScale?: number;
}

/** CL09 humanoid-v1 리그 root 크기와 같은 값이다. 아바타 drawer를 쓰지 않는 사람 전신 sprite도 같은 크기로 그린다. */
export const HUMANOID_FULL_SPRITE_SCALE = 0.75;

export class NpcView {
  readonly key: string;
  readonly slot: number;
  readonly generation: number;
  readonly kind: 1 | 2;
  actor: ActorProjection;
  facing: -1 | 1 = -1;
  private readonly createdAt: number;
  private readonly phase: number;
  private readonly body: () => AtlasFrame | undefined;
  private readonly blinkFrame: (() => AtlasFrame | undefined) | undefined;
  private readonly bodyScale: number;
  private nextBlink: number;
  private blinkUntil = 0;
  private removingAt: number | undefined;
  private removedFor = 0;

  constructor(init: HumanoidViewInit, nowMs: number) {
    this.key = init.key;
    this.slot = init.slot;
    this.generation = init.generation;
    this.kind = init.kind;
    this.actor = init.actor;
    this.body = init.body;
    this.blinkFrame = init.blink;
    this.bodyScale = init.bodyScale ?? 1;
    this.createdAt = nowMs;
    this.phase = phaseOf(init.key);
    this.nextBlink = nowMs + 1000 + this.phase * 4000;
  }

  get done(): boolean { return this.removingAt !== undefined && this.removedFor >= FADE_OUT_MS; }

  update(actor: ActorProjection): void { this.actor = actor; }

  /** reason 2 despawn: 짧게 사라진다 */
  remove(nowMs: number): void { this.removingAt ??= nowMs; }

  draw(ctx: ActorDrawContext, x: number, y: number, z: number, humanoid: HumanoidBodyDrawer | undefined): void {
    const now = ctx.nowMs;
    if (this.removingAt !== undefined) this.removedFor = now - this.removingAt;
    const alpha = this.removingAt === undefined ? 1 : 1 - clamp01(this.removedFor / FADE_OUT_MS);
    if (now >= this.nextBlink) {
      this.blinkUntil = now + BLINK_MS;
      this.nextBlink = now + 3000 + ((this.phase * 104729 + now) % 3000);
    }
    const blink = now < this.blinkUntil;
    const flipX = this.facing === 1;
    const timeMs = now - this.createdAt;
    const drawn = humanoid?.draw(ctx.batch, ctx.rigs, { actor: this.actor, x, y, z, flipX, timeMs, blink, alpha }) ?? false;
    if (!drawn) {
      const frame = (blink ? this.blinkFrame?.() : undefined) ?? this.body();
      if (frame) {
        // 숨쉬기: 발 기준점을 고정한 채 세로로 아주 조금 늘었다 줄어든다(2.6초 주기).
        const s = Math.sin(2 * Math.PI * (timeMs / 2600 + this.phase));
        pushSprite(ctx, frame, x, y, z, { flipX, alpha, scaleX: this.bodyScale * (1 - 0.005 * s), scaleY: this.bodyScale * (1 + 0.012 * s) });
      }
    }
    if (this.showName) drawNameTag(ctx, this.actor.name, this.kind === 2 ? NPC_NAME_TAG_STYLE : NAME_TAG_STYLE, x, y, alpha);
  }

  /** 이름표 표시(CL25 옵션: 다른 플레이어 이름표). NPC는 항상 보인다. */
  showName = true;
}
