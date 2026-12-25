// 공유 물리(features/world/physics.ts, 서버 PhysicsEngine과 같은 정수 계산)로 편집기 참고값을 잰다(CL07, 개발 전용).
// - measureJump(): 평지에서 실제 stepTick을 돌려 최고 점프 높이·체공 tick·달려 뛴 거리를 잰다.
//   상수를 다시 계산하지 않고 물리를 직접 실행하므로 물리 버전이 바뀌어도 편집기 표시가 따라간다.
// - TestCharacter: 편집 중인 지형에서 키보드로 걷기·점프·사다리를 시험하는 캐릭터.
import {
  createState, fromFixed, PHYSICS_VERSION, stepTick, TICK_MS, validateWorld,
  type PhysicsInput, type PhysicsState, type PhysicsWorld
} from "../../../features/world/physics";
import type { Geometry } from "./designModel";

/** 캐릭터 충돌 크기(worldFromMap과 같다) */
export const CHARACTER_HALF_WIDTH = 11;
export const CHARACTER_HEIGHT = 46;

export interface JumpProfile {
  version: string;
  /** 제자리 점프 최고 높이(px) */
  apex: number;
  /** 제자리 점프 체공 tick */
  airTicks: number;
  /** 최고 속도로 달려 뛰어 같은 높이에 착지할 때까지의 수평 거리(px) */
  runJumpDistance: number;
}

const NEUTRAL: PhysicsInput = { horizontal: 0, vertical: 0, jump: false, dropThrough: false };

function flatWorld(): PhysicsWorld {
  const world: PhysicsWorld = {
    bounds: { x: -4000, y: -1000, width: 8000, height: 2000 },
    footholds: [{ id: 1, x1: -3900, y1: 0, x2: 3900, y2: 0, previous: 0, next: 0, oneWay: false }],
    ladders: [], swim: false, jumpAllowed: true, halfWidth: CHARACTER_HALF_WIDTH, height: CHARACTER_HEIGHT, speedPercent: 100, jumpPercent: 100
  };
  validateWorld(world);
  return world;
}

/** 점프 입력 뒤 착지까지 실행한다. */
function jumpUntilLanded(world: PhysicsWorld, state: PhysicsState, horizontal: number): { state: PhysicsState; minY: number; ticks: number } {
  let minY = state.y;
  let ticks = 0;
  state = stepTick(world, state, { ...NEUTRAL, horizontal, jump: true });
  ticks += 1;
  while (state.footholdId === 0 && ticks < 200) {
    minY = Math.min(minY, state.y);
    state = stepTick(world, state, { ...NEUTRAL, horizontal, jump: true });
    ticks += 1;
  }
  return { state, minY: Math.min(minY, state.y), ticks };
}

export function measureJump(): JumpProfile {
  const world = flatWorld();
  const standing = jumpUntilLanded(world, createState(world, 0, 0), 0);
  let running = createState(world, -2000, 0);
  for (let i = 0; i < 10; i += 1) running = stepTick(world, running, { ...NEUTRAL, horizontal: 1 });
  const takeoff = running.x;
  const run = jumpUntilLanded(world, running, 1);
  return {
    version: PHYSICS_VERSION,
    apex: Math.round(-fromFixed(standing.minY) * 10) / 10,
    airTicks: standing.ticks,
    runJumpDistance: Math.round(fromFixed(run.state.x - takeoff))
  };
}

/** 편집 중인 지형의 물리 세계. 지형이 물리 계약에 맞지 않으면 예외(PhysicsError 코드). */
export function physicsWorldOf(g: Geometry, swim: boolean, jumpAllowed: boolean): PhysicsWorld {
  const world: PhysicsWorld = {
    bounds: { ...g.bounds }, footholds: g.footholds.map(f => ({ ...f })), ladders: g.ladders.map(l => ({ ...l })),
    swim, jumpAllowed, halfWidth: CHARACTER_HALF_WIDTH, height: CHARACTER_HEIGHT, speedPercent: 100, jumpPercent: 100
  };
  validateWorld(world);
  return world;
}

/** 편집기 시험 캐릭터. 50ms tick마다 stepTick을 실행하고 지나온 자리를 남긴다. */
export class TestCharacter {
  previous: PhysicsState;
  current: PhysicsState;
  /** 최근 3초 발 위치(px) */
  readonly trail: { x: number; y: number; air: boolean }[] = [];
  /** 이번 점프의 가장 높은 발 위치(px). 지면에 있으면 null */
  apexY: number | null = null;
  lastApex: { x: number; y: number; height: number } | null = null;
  private takeoffY: number | null = null;

  constructor(private world: PhysicsWorld, x: number, y: number) {
    this.current = createState(world, Math.round(x), Math.round(y));
    this.previous = this.current;
  }

  get x(): number { return fromFixed(this.current.x); }
  get y(): number { return fromFixed(this.current.y); }

  /** 지형이 바뀌면 새 세계로 바꾼다. 없어진 발판·사다리에 있던 상태는 공중으로 돌린다. */
  setWorld(world: PhysicsWorld): void {
    this.world = world;
    const s = this.current;
    const footholdId = world.footholds.some(f => f.id === s.footholdId) ? s.footholdId : 0;
    const climbingId = s.climbingId !== null && world.ladders.some(l => l.id === s.climbingId) ? s.climbingId : null;
    this.current = { ...s, footholdId, climbingId };
    this.previous = this.current;
  }

  tick(input: PhysicsInput): void {
    this.previous = this.current;
    const wasGrounded = this.current.footholdId !== 0 || this.current.climbingId !== null;
    this.current = stepTick(this.world, this.current, input);
    const grounded = this.current.footholdId !== 0 || this.current.climbingId !== null;
    const y = fromFixed(this.current.y);
    if (wasGrounded && !grounded) {
      this.takeoffY = fromFixed(this.previous.y);
      this.apexY = y;
    } else if (!grounded) {
      this.apexY = Math.min(this.apexY ?? y, y);
    } else if (!wasGrounded && this.apexY !== null && this.takeoffY !== null) {
      this.lastApex = { x: fromFixed(this.current.x), y: this.apexY, height: Math.round((this.takeoffY - this.apexY) * 10) / 10 };
      this.apexY = null;
      this.takeoffY = null;
    }
    this.trail.push({ x: fromFixed(this.current.x), y, air: !grounded });
    if (this.trail.length > 3000 / TICK_MS) this.trail.shift();
  }

  /** 렌더 보간 위치(px) */
  interpolated(alpha: number): { x: number; y: number } {
    const a = Math.max(0, Math.min(1, alpha));
    return {
      x: fromFixed(this.previous.x + (this.current.x - this.previous.x) * a),
      y: fromFixed(this.previous.y + (this.current.y - this.previous.y) * a)
    };
  }
}
