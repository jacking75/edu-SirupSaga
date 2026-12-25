// 원격 actor·펫 위치 보간이다(계획 CL10 2번).
//
// - 위치 snapshot을 서버 tick과 함께 key(actor는 `slot:generation`)별 buffer에 쌓는다.
// - 그리는 시점은 renderTick = 최신 서버 tick − INTERPOLATION_DELAY_TICKS(2 tick = 100ms)이고 앞뒤 snapshot을 선형 보간한다.
// - buffer의 마지막 snapshot을 지나면 마지막 두 snapshot의 속도로 최대 1 tick만 외삽한다. 새 snapshot이 계속 없으면
//   (멈춘 actor는 delta를 보내지 않는다) 다음 2 tick 동안 마지막 권위 위치로 되돌아가 그 자리에 선다. 외삽한 위치에
//   영구히 멈추면 실제 위치보다 1 tick 앞에 서 있게 되기 때문이다(자체 결정).
// - 순간 이동(포탈, 직전 snapshot과 거리 > TELEPORT_DISTANCE)은 보간하지 않는다. 그 snapshot의 tick이 되면 바로 옮긴다.
// - 멈춰 있던 actor가 다시 움직이면 첫 snapshot이 오래된 snapshot 뒤에 붙는다. 둘을 그대로 이으면 오래 쉰 시간 동안
//   천천히 미끄러지므로, 간격이 HOLD_GAP_TICKS를 넘으면 새 snapshot 1 tick 앞에 직전 위치를 한 번 더 넣는다.
// - 방향(Facing)도 snapshot에 함께 넣어 위치와 같은 시점의 값을 쓴다. 최신 방향을 바로 쓰면 되돌아설 때 그림이
//   100ms 먼저 돌아서서 뒷걸음질하는 것처럼 보이기 때문이다.
//
// 서버 tick: ActorDelta에는 서버 tick이 없다. pushReceived()는 수신 시각을 tick 단위 시계(nowTick)로 바꿔 쓴다.
// 같은 actor의 snapshot이 한 프레임에 몰려 오면 연속 tick을 매겨 순서를 지킨다. 서버 tick이 있는 입력은
// push()에 그 값을 그대로 쓰고 renderTick을 같은 기준으로 계산하면 된다.
// DOM·three.js·store를 import하지 않는다(순수 계산).

/** 서버 tick 길이(ms) */
export const SERVER_TICK_MS = 50;
/** 그리는 시점 지연(tick). 100ms */
export const INTERPOLATION_DELAY_TICKS = 2;
/** buffer 끝을 지난 뒤 외삽하는 최대 tick */
export const MAX_EXTRAPOLATION_TICKS = 1;
/** 외삽 뒤 마지막 권위 위치로 돌아가는 데 쓰는 tick */
export const SETTLE_TICKS = 2;
/** 이보다 멀리 한 번에 옮기면 순간 이동으로 보고 보간하지 않는다(px) */
export const TELEPORT_DISTANCE = 200;
/** snapshot 간격이 이 tick을 넘으면 그 사이에 멈춰 있었다고 본다 */
export const HOLD_GAP_TICKS = 2;
/** key별 최대 snapshot 수 */
const BUFFER_LIMIT = 16;
/** 수신 시각으로 tick을 매길 때 현재보다 이만큼 앞선 tick까지 허용한다 */
const MAX_LEAD_TICKS = 2;

export interface InterpolatedSample {
  x: number;
  y: number;
  /** 보간 구간의 속도(px/tick). 정지·순간 이동이면 0 */
  vx: number;
  vy: number;
  /** renderTick이 buffer 마지막 snapshot 이후다(외삽 또는 정지 유지) */
  past: boolean;
  /** renderTick 시점 snapshot의 방향(-1/1). 넣지 않았으면 0 */
  facing: number;
}

export interface SnapshotOptions {
  /** 포탈 등 순간 이동 */
  teleport?: boolean;
  /** S1 Facing(-1/1). 없거나 0이면 직전 snapshot의 방향을 잇는다 */
  facing?: number;
}

interface Snapshot { tick: number; x: number; y: number; teleport: boolean; facing: number }

export class Interpolator {
  private readonly buffers = new Map<string, Snapshot[]>();

  get size(): number { return this.buffers.size; }
  has(key: string): boolean { return this.buffers.has(key); }
  delete(key: string): void { this.buffers.delete(key); }
  clear(): void { this.buffers.clear(); }

  /** 마지막 snapshot의 tick. 없으면 undefined */
  latestTick(key: string): number | undefined {
    const buffer = this.buffers.get(key);
    return buffer ? buffer[buffer.length - 1].tick : undefined;
  }

  /**
   * 서버 tick을 아는 snapshot을 넣는다. 마지막보다 이른 tick은 버리고, 같은 tick이면 마지막 값을 바꾼다.
   * teleport(포탈 등)이거나 직전 위치와 거리가 TELEPORT_DISTANCE를 넘으면 보간하지 않는다.
   */
  push(key: string, tick: number, x: number, y: number, options: SnapshotOptions = {}): void {
    const facing = options.facing === -1 || options.facing === 1 ? options.facing : 0;
    const buffer = this.buffers.get(key);
    if (!buffer) {
      this.buffers.set(key, [{ tick, x, y, teleport: false, facing }]);
      return;
    }
    const last = buffer[buffer.length - 1];
    if (tick < last.tick) return;
    const previous = tick === last.tick ? buffer[buffer.length - 2] : last;
    const jump = options.teleport === true || (previous !== undefined && Math.hypot(x - previous.x, y - previous.y) > TELEPORT_DISTANCE);
    if (tick === last.tick) {
      last.x = x;
      last.y = y;
      last.teleport = last.teleport || jump;
      last.facing = facing || last.facing;
      return;
    }
    if (!jump && tick - last.tick > HOLD_GAP_TICKS) buffer.push({ tick: tick - 1, x: last.x, y: last.y, teleport: false, facing: last.facing });
    buffer.push({ tick, x, y, teleport: jump, facing: facing || last.facing });
    if (buffer.length > BUFFER_LIMIT) buffer.splice(0, buffer.length - BUFFER_LIMIT);
  }

  /**
   * 서버 tick 없이 받은 snapshot을 수신 시각(nowTick = 시계 ms / SERVER_TICK_MS)으로 넣는다.
   * 같은 key의 snapshot이 한 프레임에 몰리면 직전 tick + 1을 매기되 현재보다 MAX_LEAD_TICKS 넘게 앞서지는 않는다.
   * 돌려주는 값은 매긴 tick이다.
   */
  pushReceived(key: string, nowTick: number, x: number, y: number, options: SnapshotOptions = {}): number {
    let tick = Math.round(nowTick);
    const latest = this.latestTick(key);
    if (latest !== undefined && tick <= latest) tick = Math.min(latest + 1, Math.round(nowTick) + MAX_LEAD_TICKS);
    if (latest !== undefined && tick < latest) tick = latest;
    this.push(key, tick, x, y, options);
    return tick;
  }

  /** renderTick 시점 위치. key가 없으면 undefined. out을 주면 그 객체에 써서 돌려준다. */
  sample(key: string, renderTick: number, out?: InterpolatedSample): InterpolatedSample | undefined {
    const buffer = this.buffers.get(key);
    if (!buffer) return undefined;
    const result = out ?? { x: 0, y: 0, vx: 0, vy: 0, past: false, facing: 0 };
    const first = buffer[0];
    if (renderTick <= first.tick) return write(result, first, first.x, first.y, 0, 0, false);
    let i = buffer.length - 1;
    while (buffer[i].tick > renderTick) i -= 1;
    // renderTick은 단조 증가하므로 i−1보다 앞의 snapshot은 다시 쓰지 않는다.
    if (i > 1) {
      buffer.splice(0, i - 1);
      i = 1;
    }
    const a = buffer[i];
    const b = buffer[i + 1];
    if (b) {
      if (b.teleport) return write(result, a, a.x, a.y, 0, 0, false);
      const span = b.tick - a.tick;
      const u = (renderTick - a.tick) / span;
      return write(result, a, a.x + (b.x - a.x) * u, a.y + (b.y - a.y) * u, (b.x - a.x) / span, (b.y - a.y) / span, false);
    }
    // buffer 끝을 지났다: 최대 1 tick 외삽 → SETTLE_TICKS 동안 마지막 위치로 복귀 → 정지
    const previous = buffer[i - 1];
    if (!previous || a.teleport || a.tick - previous.tick > HOLD_GAP_TICKS) return write(result, a, a.x, a.y, 0, 0, true);
    const span = a.tick - previous.tick;
    const vx = (a.x - previous.x) / span;
    const vy = (a.y - previous.y) / span;
    const over = renderTick - a.tick;
    let lead: number;
    if (over <= MAX_EXTRAPOLATION_TICKS) lead = over;
    else if (over < MAX_EXTRAPOLATION_TICKS + SETTLE_TICKS) lead = MAX_EXTRAPOLATION_TICKS * (1 - (over - MAX_EXTRAPOLATION_TICKS) / SETTLE_TICKS);
    else lead = 0;
    const moving = lead > 0 && over <= MAX_EXTRAPOLATION_TICKS;
    return write(result, a, a.x + vx * lead, a.y + vy * lead, moving ? vx : 0, moving ? vy : 0, true);
  }
}

function write(out: InterpolatedSample, at: Snapshot, x: number, y: number, vx: number, vy: number, past: boolean): InterpolatedSample {
  out.x = x;
  out.y = y;
  out.vx = vx;
  out.vy = vy;
  out.past = past;
  out.facing = at.facing;
  return out;
}
