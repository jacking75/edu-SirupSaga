// 렌더 루프와 50ms 시뮬레이션 tick 누적기를 분리한다(5.1절 3, CL06).
// - rAF마다 dt를 구해 onFrame으로 화면만 그린다.
// - tick은 주입한 시계 기준 누적기로 50ms마다 onTick을 부른다. 서버 tick 정렬은 CL11에서 시계를 바꿔 붙인다.
// - 자기 캐릭터는 직전·현재 tick 상태를 alpha = acc/50으로 보간해 그린다.
// - 탭이 숨겨지면 rAF와 tick을 멈춘다. 돌아오면 밀린 tick을 따라잡지 않고 onResume을 부른다(baseline 재요청은 CL11/CL23).
export const SIM_TICK_MS = 50;

export interface LoopClock {
  /** 단조 증가 ms */
  now(): number;
}

export interface FrameInfo {
  /** 직전 프레임 이후 경과(ms, maxFrameDtMs로 자른 값) */
  dtMs: number;
  /** 시계 시각(ms) */
  nowMs: number;
  /** 0 이상 1 미만. 직전 tick 상태 → 현재 tick 상태 보간 비율 */
  alpha: number;
  /** 지금까지 실행한 tick 수 */
  tick: number;
  /** 프레임 번호 */
  frame: number;
}

export interface RenderLoopOptions {
  onFrame(info: FrameInfo): void;
  onTick?(tick: number): void;
  /** 숨김에서 돌아왔을 때. hiddenMs는 숨겨진 시간이다. */
  onResume?(hiddenMs: number): void;
  clock?: LoopClock;
  tickMs?: number;
  /** 한 프레임에 실행할 최대 tick 수. 넘는 시간은 버린다(멈춤 뒤 폭주 방지). */
  maxTicksPerFrame?: number;
  /** 한 프레임 dt 상한(ms) */
  maxFrameDtMs?: number;
  requestFrame?: (callback: () => void) => number;
  cancelFrame?: (handle: number) => void;
  document?: Pick<Document, "hidden" | "addEventListener" | "removeEventListener">;
}

export class RenderLoop {
  readonly tickMs: number;
  private readonly options: RenderLoopOptions;
  private readonly clock: LoopClock;
  private readonly requestFrame: (callback: () => void) => number;
  private readonly cancelFrame: (handle: number) => void;
  private readonly doc?: RenderLoopOptions["document"];
  private handle: number | null = null;
  private running = false;
  private suspendedAt: number | null = null;
  private lastTime = 0;
  private acc = 0;
  private ticks = 0;
  private frames = 0;
  /** 잘려 버린 시뮬레이션 시간(ms). 개발 overlay가 보여 준다. */
  droppedMs = 0;

  constructor(options: RenderLoopOptions) {
    this.options = options;
    this.tickMs = options.tickMs ?? SIM_TICK_MS;
    this.clock = options.clock ?? { now: () => performance.now() };
    this.requestFrame = options.requestFrame ?? (callback => requestAnimationFrame(callback));
    this.cancelFrame = options.cancelFrame ?? (handle => cancelAnimationFrame(handle));
    this.doc = options.document ?? (typeof document !== "undefined" ? document : undefined);
  }

  get tickCount(): number { return this.ticks; }
  get alpha(): number { return this.acc / this.tickMs; }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.doc?.addEventListener("visibilitychange", this.onVisibility);
    this.lastTime = this.clock.now();
    this.acc = 0;
    if (this.doc?.hidden) this.suspendedAt = this.lastTime;
    else this.schedule();
  }

  stop(): void {
    this.running = false;
    this.doc?.removeEventListener("visibilitychange", this.onVisibility);
    if (this.handle !== null) this.cancelFrame(this.handle);
    this.handle = null;
  }

  /** rAF 한 번 분량을 실행한다. rAF 콜백과 시험이 함께 쓴다. */
  step(): void {
    const now = this.clock.now();
    const maxDt = this.options.maxFrameDtMs ?? 250;
    const raw = Math.max(0, now - this.lastTime);
    const dt = Math.min(raw, maxDt);
    this.droppedMs += raw - dt;
    this.lastTime = now;
    this.acc += dt;
    const maxTicks = this.options.maxTicksPerFrame ?? 5;
    let ran = 0;
    while (this.acc >= this.tickMs) {
      if (ran === maxTicks) {
        const dropped = this.acc - (this.acc % this.tickMs);
        this.droppedMs += dropped;
        this.acc -= dropped;
        break;
      }
      this.acc -= this.tickMs;
      this.ticks += 1;
      ran += 1;
      this.options.onTick?.(this.ticks);
    }
    this.frames += 1;
    this.options.onFrame({ dtMs: dt, nowMs: now, alpha: this.acc / this.tickMs, tick: this.ticks, frame: this.frames });
  }

  /** 최대 FPS(CL25 옵션). 0이면 제한 없음. 제한하면 그 간격보다 이른 rAF는 건너뛴다(시뮬레이션 tick은 다음 프레임에 몰아 실행). */
  maxFps = 0;
  private lastStepAt = -Infinity;

  private schedule(): void {
    if (!this.running || this.handle !== null) return;
    this.handle = this.requestFrame(() => {
      this.handle = null;
      if (!this.running || this.suspendedAt !== null) return;
      const now = this.clock.now();
      // 주사율 오차를 흡수하도록 간격의 90%가 지나면 그린다
      if (this.maxFps > 0 && now - this.lastStepAt < 900 / this.maxFps) { this.schedule(); return; }
      this.lastStepAt = now;
      this.step();
      this.schedule();
    });
  }

  private readonly onVisibility = () => {
    if (!this.running) return;
    if (this.doc?.hidden) {
      if (this.suspendedAt === null) this.suspendedAt = this.clock.now();
      if (this.handle !== null) this.cancelFrame(this.handle);
      this.handle = null;
      return;
    }
    if (this.suspendedAt === null) return;
    const hiddenMs = this.clock.now() - this.suspendedAt;
    this.suspendedAt = null;
    // 숨겨진 동안의 시간은 시뮬레이션하지 않는다. 서버 상태는 onResume에서 baseline으로 다시 맞춘다.
    this.lastTime = this.clock.now();
    this.acc = 0;
    this.options.onResume?.(hiddenMs);
    this.schedule();
  };
}
