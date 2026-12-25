// 2D 직교 카메라다(CL06, 4.4절).
// - 콘텐츠 좌표(x 오른쪽, y 아래, 정수 px)를 그대로 쓴다. three.js 카메라만 y를 뒤집은 공간에 둔다.
// - (x, y)는 화면 가운데의 세계 좌표다. 추적 목표는 캐릭터 (x, y − H×0.12)다.
// - 부드러운 추적: cam += (target − cam) × (1 − exp(−dt/0.12s)).
// - 맵 카메라 한계(없으면 맵 bounds)로 clamp하고 맵이 화면보다 작으면 가운데에 둔다.
// - 그릴 때 화면 왼쪽 위를 1/(k·DPR) 세계 px 단위로 반올림한다. 세계 px와 물리 px의 어긋남이 프레임마다 바뀌어
//   sprite가 떨리는 것을 막는다. 내부 위치는 반올림하지 않아 추적이 멈칫거리지 않는다.
// - snap(): 포탈 이동·새 baseline처럼 보간 없이 즉시 옮길 때 쓴다.
import { OrthographicCamera } from "three";

export interface CameraBounds {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** 캐릭터 발보다 화면 높이의 12% 위를 화면 가운데에 둔다. */
export const CAMERA_TARGET_LIFT = 0.12;
/** 추적 시간 상수(초) */
export const CAMERA_FOLLOW_TAU = 0.12;

export class Camera {
  readonly three: OrthographicCamera;
  /** 화면 가운데 세계 좌표(반올림 전) */
  x = 0;
  y = 0;
  private width: number;
  private height: number;
  private bounds: CameraBounds | null = null;
  private snapScale = 1;
  private left = 0;
  private top = 0;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.three = new OrthographicCamera(0, width, 0, -height, -1000, 1000);
    this.three.position.set(0, 0, 10);
    this.three.matrixAutoUpdate = true;
    this.apply();
  }

  get viewWidth(): number { return this.width; }
  get viewHeight(): number { return this.height; }
  /** 그려지는 화면 왼쪽 위 세계 좌표(반올림 후) */
  get viewLeft(): number { return this.left; }
  get viewTop(): number { return this.top; }

  /** 논리 해상도가 바뀌면 부른다. */
  setViewSize(width: number, height: number): void {
    this.width = width;
    this.height = height;
    this.three.right = width;
    this.three.bottom = -height;
    this.three.updateProjectionMatrix();
    this.clampInPlace();
    this.apply();
  }

  /** 세계 px → 물리 px 배율(k·DPR). 위치 반올림 단위가 1/scale이 된다. */
  setPixelScale(scale: number): void {
    this.snapScale = scale > 0 && Number.isFinite(scale) ? scale : 1;
    this.apply();
  }

  get pixelScale(): number { return this.snapScale; }

  /** 맵 visual의 카메라 한계 또는 맵 bounds. null이면 제한하지 않는다. */
  setBounds(bounds: CameraBounds | null): void {
    this.bounds = bounds;
    this.clampInPlace();
    this.apply();
  }

  /** 캐릭터 발 위치(actorX, actorY)를 향해 dtMs만큼 따라간다. */
  follow(actorX: number, actorY: number, dtMs: number): void {
    const [tx, ty] = this.clamp(actorX, actorY - this.height * CAMERA_TARGET_LIFT);
    const t = 1 - Math.exp(-Math.max(0, dtMs) / 1000 / CAMERA_FOLLOW_TAU);
    this.x += (tx - this.x) * t;
    this.y += (ty - this.y) * t;
    this.apply();
  }

  /** 보간 없이 캐릭터 발 위치 기준 목표로 옮긴다(포탈 이동·새 baseline). */
  snap(actorX: number, actorY: number): void {
    [this.x, this.y] = this.clamp(actorX, actorY - this.height * CAMERA_TARGET_LIFT);
    this.apply();
  }

  /** 화면 가운데를 세계 좌표로 직접 정한다(개발 장면·편집기). */
  lookAt(centerX: number, centerY: number): void {
    [this.x, this.y] = this.clamp(centerX, centerY);
    this.apply();
  }

  /** 논리 화면 px → 세계 좌표 */
  screenToWorld(screenX: number, screenY: number): { x: number; y: number } {
    return { x: this.left + screenX, y: this.top + screenY };
  }

  /** 세계 좌표 → 논리 화면 px */
  worldToScreen(worldX: number, worldY: number): { x: number; y: number } {
    return { x: worldX - this.left, y: worldY - this.top };
  }

  private clamp(x: number, y: number): [number, number] {
    const b = this.bounds;
    if (!b) return [x, y];
    return [clampAxis(x, b.left, b.right, this.width), clampAxis(y, b.top, b.bottom, this.height)];
  }

  private clampInPlace(): void {
    [this.x, this.y] = this.clamp(this.x, this.y);
  }

  /** 화면 흔들림 오프셋(px, CL25 옵션). 카메라 목표·한계 계산에는 넣지 않고 그릴 때만 더한다. */
  setShake(dx: number, dy: number): void {
    if (dx === this.shakeX && dy === this.shakeY) return;
    this.shakeX = dx; this.shakeY = dy;
    this.apply();
  }
  private shakeX = 0;
  private shakeY = 0;

  private apply(): void {
    const s = this.snapScale;
    this.left = Math.round((this.x + this.shakeX - this.width / 2) * s) / s;
    this.top = Math.round((this.y + this.shakeY - this.height / 2) * s) / s;
    this.three.position.x = this.left;
    this.three.position.y = -this.top;
  }
}

function clampAxis(center: number, min: number, max: number, view: number): number {
  if (max - min <= view) return (min + max) / 2;
  return Math.min(max - view / 2, Math.max(min + view / 2, center));
}
