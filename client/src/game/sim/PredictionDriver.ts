// 자기 캐릭터 예측 이동의 정식 클라이언트 구동부다(CL11 3번).
//
// tick·sequence·서버 시계 오프셋·건너뜀 처리·보류 규칙은 CL02에서 DOM 없이 옮긴 MovementStore가 그대로 맡는다.
// 이 클래스는 입력 원천을 InputMapper로 바꾸고 다음을 더한다.
// - RenderLoop의 50ms tick에서 MovementStore.tick()을 부른다(개발 도구의 setInterval 대신).
// - 그리는 위치: 직전 tick 표시 위치와 현재 표시 위치를 alpha(= 누적기/50ms)로 보간한다(5.1절 3).
//   MovementStore.frame()은 서버 보정 혼합(100ms)을 이미 적용한 값이다.
// - 바라보는 방향: 마지막 수평 입력. 서버도 마지막 수평 입력(사다리 중 제외)과 공격 방향으로 Facing을 정한다(CL03 S1).
// - 사다리·로프: 물리 action "climb"을 사다리 종류에 따라 "ladder"/"rope"로 바꿔 자세(CL09)가 고를 수 있게 한다.
import type { ContentPreview } from "../../content";
import { fromFixed } from "../../features/world/physics";
import type { MovementStore } from "../state/stores/MovementStore";
import type { InputMapper } from "./InputMapper";

export interface SelfPose {
  x: number;
  y: number;
  /** 서버 물리 action. 사다리·로프는 ladder/rope */
  action: string;
  facing: -1 | 1;
  /** 발판 위에 서 있는지 */
  grounded: boolean;
}

export class PredictionDriver {
  private previous: { x: number; y: number } | undefined;
  private current: { x: number; y: number } | undefined;
  private facingValue: -1 | 1 = -1;

  /** store는 InputMapper를 입력 원천으로 만든 MovementStore다(GameState가 만든다). */
  constructor(readonly store: MovementStore, private readonly input: InputMapper, private readonly content: () => ContentPreview | undefined) {}

  get facing(): -1 | 1 { return this.facingValue; }
  /** 공격 방향을 바라보게 한다(서버도 수락된 공격 방향으로 Facing을 바꾼다). */
  face(direction: -1 | 1): void { this.facingValue = direction; }

  /** 방향키를 새로 눌렀다. 사다리·로프 위가 아니면 그 방향을 바라본다. */
  turn(direction: -1 | 1): void {
    const climbing = this.store.predictedState?.climbingId !== null && this.store.predictedState?.climbingId !== undefined;
    if (!climbing) this.facingValue = direction;
  }

  /** 점프 키를 새로 눌렀다. tick 사이의 짧은 누름도 다음 입력에 한 번 반영한다(↓와 함께면 아래 점프). */
  jumpPressed(): void { this.store.jump(this.input.read().down); }

  /** 50ms 시뮬레이션 tick */
  tick(): void {
    const climbing = this.store.predictedState?.climbingId !== null && this.store.predictedState?.climbingId !== undefined;
    const horizontal = this.input.focused() ? this.input.horizontal() : 0;
    if (horizontal !== 0 && !climbing) this.facingValue = horizontal > 0 ? 1 : -1;
    const before = this.store.frame();
    this.store.tick();
    const after = this.store.frame();
    this.previous = before ? { x: before.x, y: before.y } : after && { x: after.x, y: after.y };
    this.current = after && { x: after.x, y: after.y };
  }

  /** 렌더 프레임의 자기 캐릭터. 그릴 수 없으면(로딩·정지·보류) undefined */
  pose(alpha: number): SelfPose | undefined {
    const frame = this.store.frame();
    const state = this.store.predictedState;
    if (!frame || !state) return undefined;
    // tick 사이에 보정(ACK)이 와서 현재 위치가 바뀌었으면 보간 기준을 새 위치로 옮긴다.
    if (!this.current || Math.abs(this.current.x - frame.x) > 0.01 || Math.abs(this.current.y - frame.y) > 0.01) {
      this.previous = this.previous && this.current ? { x: this.previous.x + frame.x - this.current.x, y: this.previous.y + frame.y - this.current.y } : { x: frame.x, y: frame.y };
      this.current = { x: frame.x, y: frame.y };
    }
    const a = Math.max(0, Math.min(1, alpha));
    const from = this.previous ?? this.current;
    let action = frame.action;
    if (action === "climb") action = this.ladderKind(state.climbingId) === "rope" ? "rope" : "ladder";
    // 입력 반응(CL27): 위치는 다음 50ms tick부터 움직이지만, 지면에서 방향키를 누른 render frame부터 걷기 자세를 그린다(표시 전용).
    const grounded = state.footholdId !== 0;
    if (action === "idle" && grounded && this.input.horizontal() !== 0) action = "walk";
    return {
      x: from.x + (this.current.x - from.x) * a,
      y: from.y + (this.current.y - from.y) * a,
      action, facing: this.facingValue, grounded
    };
  }

  /** 서버 권위에 가장 가까운 현재 위치(대상 선택·줍기 범위 계산용, 보간·보정 혼합 없음) */
  get position(): { x: number; y: number } | undefined {
    const state = this.store.predictedState;
    return state ? { x: fromFixed(state.x), y: fromFixed(state.y) } : undefined;
  }

  private ladderKind(id: string | null): string | undefined {
    const mapId = this.store.binding?.mapId;
    if (!id || mapId === undefined) return undefined;
    return this.content()?.maps.find(map => map.mapId === mapId)?.ladders.find(ladder => ladder.id === id)?.kind;
  }
}
