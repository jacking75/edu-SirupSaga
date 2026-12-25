// actor view들이 함께 쓰는 그리기 문맥·이름표·작은 계산이다(CL10).
import type { AtlasFrame } from "../Atlas";
import { LayerGroup, sortKey } from "../Layers";
import type { RigRenderer } from "../Rig";
import type { SpriteBatch, SpriteInstance } from "../SpriteBatch";
import type { BitmapText, TextStyle } from "../text/BitmapText";

export interface ActorDrawContext {
  batch: SpriteBatch;
  rigs: RigRenderer;
  text: BitmapText;
  /** 시계 시각(ms). 클립·연출 시간 기준 */
  nowMs: number;
  /** 같은 객체를 고쳐 가며 push한다(SpriteBatch가 값을 복사한다) */
  sprite: SpriteInstance;
}

/** 이름표·HP 바 층의 정렬 키. 모든 이름표가 같은 키·같은 글자 atlas라 draw call 하나로 묶인다. */
export const NAME_TAG_Z = sortKey(LayerGroup.WORLD_UI, 0);
/** 이름표 위 끝을 발 기준점에서 이만큼 아래에 둔다(px, 4.4절: 발 아래) */
export const NAME_TAG_OFFSET = 2;

/** 서버 anchor(발) 아래 고정 위치에 이름표를 그린다. 그림 크기와 무관하다. */
export function drawNameTag(ctx: ActorDrawContext, text: string, style: TextStyle, x: number, y: number, alpha = 1): void {
  if (!text || alpha <= 0) return;
  const frame = ctx.text.get(text, style);
  if (!frame) return;
  pushSprite(ctx, frame, x, y + NAME_TAG_OFFSET, NAME_TAG_Z, { alpha });
}

export interface SpriteOptions {
  flipX?: boolean;
  alpha?: number;
  scaleX?: number;
  scaleY?: number;
  rotation?: number;
  tint?: number;
  flash?: number;
  blend?: "normal" | "additive";
  pivot?: readonly [number, number];
}

/** 문맥의 scratch SpriteInstance에 값을 채워 push한다. 지정하지 않은 값은 기본값으로 되돌린다. */
export function pushSprite(ctx: ActorDrawContext, frame: AtlasFrame, x: number, y: number, z: number, options: SpriteOptions = {}): void {
  const s = ctx.sprite;
  s.frame = frame;
  s.x = x;
  s.y = y;
  s.z = z;
  s.flipX = options.flipX ?? false;
  s.alpha = options.alpha ?? 1;
  s.scaleX = options.scaleX ?? 1;
  s.scaleY = options.scaleY ?? 1;
  s.rotation = options.rotation ?? 0;
  s.tint = options.tint;
  s.flash = options.flash ?? 0;
  s.blend = options.blend ?? "normal";
  s.pivot = options.pivot;
  s.matrix = undefined;
  ctx.batch.push(s);
}

/** 문자열 → 0 이상 1 미만 값. actor마다 숨쉬기·깜박임 위상을 다르게 해 모두가 같이 움직이지 않게 한다. */
export function phaseOf(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i += 1) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10007) / 10007;
}

/**
 * 바라보는 방향: S1 Facing(-1/1)을 쓴다. 값이 없거나 0인 이전 데이터만 보간 속도의 부호로 정하고, 멈추면 직전 방향을 유지한다.
 * sprite는 왼쪽을 보도록 그리므로 1(오른쪽)이면 flipX다(4.4절).
 */
export function resolveFacing(serverFacing: number | undefined, vx: number, previous: -1 | 1): -1 | 1 {
  if (serverFacing === -1 || serverFacing === 1) return serverFacing;
  if (vx > 0.05) return 1;
  if (vx < -0.05) return -1;
  return previous;
}

export const clamp01 = (value: number): number => value < 0 ? 0 : value > 1 ? 1 : value;
