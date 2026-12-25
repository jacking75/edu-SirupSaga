// 리액터의 표현이다(계획 CL10 8번). 입력은 `EventFull.Reactors`(EventReactorView)이며 EventStore(CL21)가 넘긴다.
// - 상태(State)별 그림: `<리액터 set>/<State>` frame이 있으면 그것을, 없으면 기본 그림을 쓴다. 상태별 그림이 아직
//   없으므로 기본 그림에 상태별 색을 곱해 상태가 바뀐 것을 구분한다(임시).
// - 상태가 바뀌면 hit 애니메이션을 한 번 재생한다: 0.4초 좌우 흔들림 + 찌그러짐 + 흰 깜박임.
// - Retired(소비됨)면 0.5초 흐려진 뒤 사라진다.
import type { AtlasFrame } from "../Atlas";
import { clamp01, pushSprite, type ActorDrawContext } from "./viewCommon";

/** EventReactorView에서 표현에 쓰는 값 */
export interface ReactorInput {
  slot: number;
  actorGeneration: number;
  templateId: number;
  state: number;
  x: number;
  y: number;
  retired: boolean;
}

const HIT_MS = 400;
const RETIRE_MS = 500;
/** 상태별 그림이 없을 때 상태 구분용 곱하기 색(임시) */
const STATE_TINTS = [0xffffff, 0xffe6a8, 0xffbcbc, 0xc4dcff, 0xc8f0c0];

export class ReactorView {
  readonly kind = "reactor";
  state: number;
  x: number;
  y: number;
  private hitAt = -Infinity;
  private retiredAt: number | undefined;
  private removedFor = 0;

  constructor(readonly key: string, readonly templateId: number, input: ReactorInput, private readonly frameFor: (state: number) => { frame: AtlasFrame; perState: boolean } | undefined) {
    this.state = input.state;
    this.x = input.x;
    this.y = input.y;
  }

  get done(): boolean { return this.retiredAt !== undefined && this.removedFor >= RETIRE_MS; }

  update(input: ReactorInput, nowMs: number): void {
    if (input.state !== this.state) this.hitAt = nowMs;
    this.state = input.state;
    this.x = input.x;
    this.y = input.y;
    if (input.retired) this.retiredAt ??= nowMs;
  }

  /** 목록에서 빠졌다(맵 초기화 등): 바로 흐려진다 */
  remove(nowMs: number): void { this.retiredAt ??= nowMs; }

  draw(ctx: ActorDrawContext, z: number): void {
    const now = ctx.nowMs;
    const resolved = this.frameFor(this.state);
    if (!resolved) return;
    if (this.retiredAt !== undefined) this.removedFor = now - this.retiredAt;
    const alpha = this.retiredAt === undefined ? 1 : 1 - clamp01(this.removedFor / RETIRE_MS);
    const u = (now - this.hitAt) / HIT_MS;
    let dx = 0;
    let sx = 1;
    let sy = 1;
    let flash = 0;
    if (u >= 0 && u < 1) {
      const k = 1 - u;
      dx = Math.sin(u * Math.PI * 6) * 3 * k;
      sx = 1 + 0.1 * k;
      sy = 1 - 0.1 * k;
      flash = 0.6 * k * k;
    }
    const tint = resolved.perState ? undefined : STATE_TINTS[((this.state % STATE_TINTS.length) + STATE_TINTS.length) % STATE_TINTS.length];
    pushSprite(ctx, resolved.frame, this.x + dx, this.y, z, { alpha, scaleX: sx, scaleY: sy, flash, tint });
  }
}
