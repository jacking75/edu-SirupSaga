// frame 애니메이션(`*.anim.json`, 6.2절)의 형식과 재생 시각 → frame 계산이다(CL06). DOM·three.js에 의존하지 않는다.
//
// { "set": "fx/slash-blue", "atlas": "atlas/fx-0", "actions": {
//     "play": { "loop": false, "hitFrame": 2, "frames": [ { "frame": "slash-blue/0", "delay": 60, "origin": [40, 30] } ] } } }
//
// 재생 방식: mode가 있으면 그 값, 없으면 loop(true → "loop", false/없음 → "once")다.
// - loop: 처음으로 돌아간다. once: 마지막 frame에 머문다(done = true). pingpong: 0..n−1..1을 반복한다.

export type AnimPlayMode = "loop" | "once" | "pingpong";

export interface AnimFrameDef {
  /** atlas frame 이름 */
  frame: string;
  /** 표시 시간(ms, 1 이상) */
  delay: number;
  /** 이 frame의 발 기준점(1x px). 없으면 atlas frame origin */
  origin?: [number, number];
}

export interface AnimActionDef {
  loop?: boolean;
  mode?: AnimPlayMode;
  /** 타격 판정 연출을 맞출 frame 번호(연출용, 판정은 서버) */
  hitFrame?: number;
  frames: AnimFrameDef[];
}

export interface AnimDef {
  set: string;
  atlas: string;
  actions: Record<string, AnimActionDef>;
}

export interface FrameSample {
  index: number;
  frame: AnimFrameDef;
  /** once가 끝까지 재생되었는지 */
  done: boolean;
}

export function playModeOf(action: AnimActionDef): AnimPlayMode {
  return action.mode ?? (action.loop ? "loop" : "once");
}

/** 한 주기의 길이(ms). pingpong은 왕복이다. */
export function cycleDuration(action: AnimActionDef): number {
  const frames = action.frames;
  const forward = frames.reduce((sum, frame) => sum + frame.delay, 0);
  // 왕복은 양 끝 frame을 한 번씩만 보여 준다: 0,1,…,n−1,n−2,…,1. frame이 둘 이하면 한 방향과 같다.
  if (playModeOf(action) !== "pingpong" || frames.length < 3) return forward;
  return forward + frames.slice(1, -1).reduce((sum, frame) => sum + frame.delay, 0);
}

/** 재생 시작 후 elapsedMs에 보여 줄 frame. 음수 시각은 0으로 본다. */
export function frameAt(action: AnimActionDef, elapsedMs: number): FrameSample {
  const frames = action.frames;
  if (frames.length === 0) throw new Error("frame이 없는 애니메이션이다");
  const mode = playModeOf(action);
  const total = cycleDuration(action);
  let t = Math.max(0, elapsedMs);
  if (mode === "once") {
    if (t >= total) return { index: frames.length - 1, frame: frames[frames.length - 1], done: true };
  } else {
    t %= total;
  }
  const sequenceLength = mode === "pingpong" && frames.length > 2 ? frames.length * 2 - 2 : frames.length;
  for (let step = 0; step < sequenceLength; step += 1) {
    const index = step < frames.length ? step : frames.length * 2 - 2 - step;
    const delay = frames[index].delay;
    if (t < delay) return { index, frame: frames[index], done: false };
    t -= delay;
  }
  // 부동소수 오차로 끝에 닿은 경우
  const last = mode === "pingpong" && frames.length > 2 ? 1 : frames.length - 1;
  return { index: last, frame: frames[last], done: false };
}

/** JSON을 검사해 AnimDef로 돌려준다. 잘못된 형식은 위치를 담은 오류다. */
export function parseAnim(json: unknown, source = "anim"): AnimDef {
  const value = json as Partial<AnimDef> | null;
  if (!value || typeof value.set !== "string" || typeof value.atlas !== "string" || !value.actions || typeof value.actions !== "object") {
    throw new Error(`${source}: set·atlas·actions가 필요하다`);
  }
  for (const [name, action] of Object.entries(value.actions)) {
    if (!Array.isArray(action?.frames) || action.frames.length === 0) throw new Error(`${source}: action '${name}'에 frames가 없다`);
    if (action.mode !== undefined && !["loop", "once", "pingpong"].includes(action.mode)) throw new Error(`${source}: action '${name}'의 mode가 잘못되었다`);
    action.frames.forEach((frame, index) => {
      if (typeof frame.frame !== "string" || !(Number.isFinite(frame.delay) && frame.delay >= 1)) {
        throw new Error(`${source}: action '${name}' frame ${index}의 frame·delay(1 이상)가 잘못되었다`);
      }
    });
    if (action.hitFrame !== undefined && !(action.hitFrame >= 0 && action.hitFrame < action.frames.length)) {
      throw new Error(`${source}: action '${name}'의 hitFrame이 범위 밖이다`);
    }
  }
  return value as AnimDef;
}
