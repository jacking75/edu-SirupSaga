// `/play/?scene=physics`: 서버 없이 공유 물리(sirupsaga-fixed-5)와 시험 지형만으로 걷기·점프·낙하·경사·사다리를 조작한다(CL29).
// 서버와 같은 stepTick을 50ms tick마다 실행하고, 화면은 직전·현재 tick 상태를 RenderLoop alpha로 보간해 그린다.
//
// 조작: ←/→ 이동, ↑/↓ 사다리·엎드리기, Alt 또는 Space 점프, ↓+점프 아래 점프, R 처음 위치, H 하스트(140%/123%) 토글
// query: demo=steps|gaps  오른쪽으로 달리며 앞 발판 직전에 점프하는 자동 입력을 준비 단계에서 모두 실행해 궤적과 측정값을 남기고 멈춘다.
//        steps는 오르막 60·70·80px 계단, gaps는 간격 40·60·80px 섬이다(헤드리스 스크린샷은 rAF가 드물어 실시간 재생이 진행되지 않는다).
import { DataTexture, LinearFilter, RGBAFormat, SRGBColorSpace } from "three";
import {
  AIR_ACCEL_PER_SUBSTEP, FALL_SPEED, GRAVITY, GROUND_ACCEL_PER_SUBSTEP, GROUND_DECEL_PER_SUBSTEP, JUMP_SPEED, PHYSICS_VERSION,
  UNITS_PER_PIXEL, WALK_SPEED, createState, stepTick, validateWorld, type PhysicsInput, type PhysicsState, type PhysicsWorld
} from "../../../features/world/physics";
import { frameFromRect, type AtlasFrame } from "../../render/Atlas";
import { LayerGroup, mapZ, sortKey, ZKind } from "../../render/Layers";
import type { SpriteInstance } from "../../render/SpriteBatch";
import { NAME_TAG_STYLE } from "../../render/text/BitmapText";
import type { DevSceneModule } from "../devScenes";

type Foothold = PhysicsWorld["footholds"][number];
const fh = (id: number, x1: number, y1: number, x2: number, y2: number, previous = 0, next = 0, oneWay = true): Foothold =>
  ({ id, x1, y1, x2, y2, previous, next, oneWay });

/** 시험 지형: 왼쪽부터 고체 천장 발판, 경사 언덕, 오르막 60·70·80px 계단(80px는 점프로 닿지 않아야 한다), 바닥 60px 위 간격 40·60·80px 섬, 사다리·로프 */
const WORLD: PhysicsWorld = {
  bounds: { x: -200, y: -300, width: 2600, height: 760 },
  footholds: [
    fh(1, -180, 400, 300, 400, 0, 2), fh(2, 300, 400, 450, 330, 1, 3), fh(3, 450, 330, 600, 330, 2, 4), fh(4, 600, 330, 750, 400, 3, 5), fh(5, 750, 400, 2380, 400, 4, 0),
    fh(10, 860, 340, 960, 340), fh(11, 1000, 270, 1100, 270), fh(12, 1140, 190, 1240, 190),
    fh(20, 1350, 340, 1430, 340), fh(21, 1470, 340, 1550, 340), fh(22, 1610, 340, 1690, 340), fh(23, 1770, 340, 1850, 340),
    fh(30, 1950, 250, 2250, 250), fh(31, 1950, 130, 2250, 130), fh(32, -120, 330, 120, 330, 0, 0, false)
  ],
  ladders: [{ id: "ladder", x: 2000, y1: 250, y2: 400, kind: "ladder" }, { id: "rope", x: 2200, y1: 130, y2: 250, kind: "rope" }],
  swim: false, jumpAllowed: true, halfWidth: 11, height: 46, speedPercent: 100, jumpPercent: 100
};
const START = { x: 0, y: 400 };

const KEY_CODES = new Set(["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "AltLeft", "AltRight", "Space", "KeyR", "KeyH"]);

/** 1×1 흰색 premultiplied texture로 선·사각형을 그린다. */
function whiteFrame(): AtlasFrame {
  const texture = new DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1, RGBAFormat);
  texture.magFilter = LinearFilter;
  texture.minFilter = LinearFilter;
  texture.colorSpace = SRGBColorSpace;
  texture.premultiplyAlpha = false;
  texture.needsUpdate = true;
  return frameFromRect(texture, 1, 1, { x: 0, y: 0, w: 1, h: 1 }, 1, [0, 0]);
}

/** 이번 점프·걷기의 측정값(서버 tick 단위). 화면 overlay와 window hook으로 보인다. */
interface Measure {
  jumpStartY: number | null; jumpApex: number; lastJumpHeight: number; lastAirTicks: number; airTicks: number;
  runStartTick: number | null; lastRunUpTicks: number; stopStartTick: number | null; lastStopTicks: number; lastStopSlide: number; stopStartX: number;
}

const scene: DevSceneModule = {
  title: "physics",
  async setup({ renderer, overlay, params }) {
    validateWorld(WORLD);
    const pixel = whiteFrame();
    const held = new Set<string>();
    const demo = params.get("demo");
    let previous: PhysicsState = createState(WORLD, START.x, START.y);
    let current = previous;
    let tickCount = 0;
    const trail: { x: number; y: number; air: boolean }[] = [];
    const measure: Measure = { jumpStartY: null, jumpApex: 0, lastJumpHeight: 0, lastAirTicks: 0, airTicks: 0,
      runStartTick: null, lastRunUpTicks: 0, stopStartTick: null, lastStopTicks: 0, lastStopSlide: 0, stopStartX: 0 };

    const keydown = (event: KeyboardEvent) => {
      if (!KEY_CODES.has(event.code)) return;
      event.preventDefault();
      if (event.code === "KeyR" && !event.repeat) { current = previous = createState(WORLD, START.x, START.y); trail.length = 0; }
      if (event.code === "KeyH" && !event.repeat) {
        const haste = WORLD.speedPercent === 100;
        WORLD.speedPercent = haste ? 140 : 100;
        WORLD.jumpPercent = haste ? 123 : 100;
      }
      held.add(event.code);
    };
    const keyup = (event: KeyboardEvent) => { held.delete(event.code); };
    const blur = () => held.clear();
    window.addEventListener("keydown", keydown);
    window.addEventListener("keyup", keyup);
    window.addEventListener("blur", blur);

    // demo 자동 입력: 항상 오른쪽을 누르고, 지면에서 앞 15~45px에 더 높은 발판이 시작하거나 섬 끝 6px 안이면 점프한다.
    const demoFootholds = demo === "gaps" ? [20, 21, 22, 23] : [10, 11, 12];
    const demoStart = demo === "gaps" ? 1250 : 760;
    const demoEnd = demo === "gaps" ? 1950 : 1300;
    function demoInput(state: PhysicsState): PhysicsInput {
      const x = state.x / UNITS_PER_PIXEL, y = state.y / UNITS_PER_PIXEL;
      const grounded = state.footholdId !== 0 && state.climbingId === null;
      const ahead = WORLD.footholds.some(f => demoFootholds.includes(f.id) && f.y1 < y && f.x1 - x >= 15 && f.x1 - x <= 45);
      const onIsland = demoFootholds.includes(state.footholdId) && x >= WORLD.footholds.find(f => f.id === state.footholdId)!.x2 - 6;
      return { horizontal: 1, vertical: 0, jump: grounded && (ahead || onIsland), dropThrough: false };
    }
    function keyInput(): PhysicsInput {
      const horizontal = (held.has("ArrowRight") ? 1 : 0) - (held.has("ArrowLeft") ? 1 : 0);
      const vertical = (held.has("ArrowDown") ? 1 : 0) - (held.has("ArrowUp") ? 1 : 0);
      const jumpKey = held.has("AltLeft") || held.has("AltRight") || held.has("Space");
      return { horizontal, vertical, jump: jumpKey && vertical <= 0, dropThrough: jumpKey && vertical > 0 };
    }

    function record(before: PhysicsState, after: PhysicsState, input: PhysicsInput): void {
      const grounded = after.footholdId !== 0 && after.climbingId === null;
      const wasGrounded = before.footholdId !== 0 && before.climbingId === null;
      if (wasGrounded && !grounded && after.climbingId === null) { measure.jumpStartY = before.y; measure.jumpApex = after.y; measure.airTicks = 0; }
      if (!grounded && after.climbingId === null) { measure.airTicks += 1; measure.jumpApex = Math.min(measure.jumpApex, after.y); }
      if (!wasGrounded && grounded && measure.jumpStartY !== null) {
        measure.lastJumpHeight = (measure.jumpStartY - measure.jumpApex) / UNITS_PER_PIXEL;
        measure.lastAirTicks = measure.airTicks;
        measure.jumpStartY = null;
      }
      const max = Math.trunc(WALK_SPEED * (WORLD.speedPercent ?? 100) / 100);
      if (grounded && input.horizontal !== 0 && before.vx === 0) measure.runStartTick = tickCount;
      if (measure.runStartTick !== null && Math.abs(after.vx) >= max) { measure.lastRunUpTicks = tickCount - measure.runStartTick + 1; measure.runStartTick = null; }
      if (grounded && input.horizontal === 0 && before.vx !== 0 && measure.stopStartTick === null) { measure.stopStartTick = tickCount; measure.stopStartX = before.x; }
      if (measure.stopStartTick !== null && after.vx === 0) {
        measure.lastStopTicks = tickCount - measure.stopStartTick + 1;
        measure.lastStopSlide = Math.abs(after.x - measure.stopStartX) / UNITS_PER_PIXEL;
        measure.stopStartTick = null;
      }
    }

    function advance(input: PhysicsInput): void {
      previous = current;
      current = stepTick(WORLD, current, input);
      tickCount += 1;
      record(previous, current, input);
      trail.push({ x: current.x / UNITS_PER_PIXEL, y: current.y / UNITS_PER_PIXEL, air: current.footholdId === 0 && current.climbingId === null });
      if (trail.length > 600) trail.shift();
    }
    if (demo) {
      current = previous = createState(WORLD, demoStart, START.y);
      for (let tick = 0; tick < 400 && current.x / UNITS_PER_PIXEL < demoEnd; tick += 1) advance(demoInput(current));
      for (let tick = 0; tick < 4; tick += 1) advance({ horizontal: 0, vertical: 0, jump: false, dropThrough: false });
      previous = current;
    }

    const fmt = (value: number) => (value / UNITS_PER_PIXEL).toFixed(1);
    overlay.attach({
      extra: () => ({
        physics: `${PHYSICS_VERSION} · 걷기 ${WALK_SPEED / UNITS_PER_PIXEL} · 점프 ${JUMP_SPEED / UNITS_PER_PIXEL} · 중력 ${GRAVITY / UNITS_PER_PIXEL} · 낙하 ${FALL_SPEED / UNITS_PER_PIXEL}px/s` +
          ` · 가속 ${GROUND_ACCEL_PER_SUBSTEP * 100 / UNITS_PER_PIXEL}/감속 ${GROUND_DECEL_PER_SUBSTEP * 100 / UNITS_PER_PIXEL}/공중 ${AIR_ACCEL_PER_SUBSTEP * 100 / UNITS_PER_PIXEL}px/s²`,
        state: `x ${fmt(current.x)} y ${fmt(current.y)} vx ${fmt(current.vx)} vy ${fmt(current.vy)} · ${current.action} · 발판 ${current.footholdId}${current.climbingId ? ` · ${current.climbingId}` : ""}${WORLD.speedPercent !== 100 ? " · 하스트" : ""}`,
        measure: `최근 점프 높이 ${measure.lastJumpHeight.toFixed(1)}px · 체공 ${measure.lastAirTicks * 50}ms · 최고 속도 도달 ${measure.lastRunUpTicks * 50}ms · 정지 ${measure.lastStopTicks * 50}ms/${measure.lastStopSlide.toFixed(1)}px`,
        keys: "←/→ 이동 · ↑/↓ 사다리·엎드리기 · Alt/Space 점프 · ↓+점프 아래 점프 · R 처음 위치 · H 하스트"
      })
    });
    Object.assign(window, { __sirupPhysicsScene: { get state() { return current; }, measure, get tick() { return tickCount; } } });

    renderer.camera.setBounds({ left: WORLD.bounds.x, right: WORLD.bounds.x + WORLD.bounds.width, top: WORLD.bounds.y, bottom: WORLD.bounds.y + WORLD.bounds.height });
    renderer.camera.snap(demo ? (demoStart + demoEnd) / 2 : START.x, START.y);

    const s: SpriteInstance = { frame: pixel, x: 0, y: 0, z: 0, pivot: [0, 0] };
    function rect(x: number, y: number, w: number, h: number, tint: number, z: number, alpha = 1): void {
      s.x = x; s.y = y; s.scaleX = w; s.scaleY = h; s.rotation = 0; s.tint = tint; s.z = z; s.alpha = alpha; s.pivot = [0, 0];
      renderer.sprites.push(s);
    }
    function line(x1: number, y1: number, x2: number, y2: number, width: number, tint: number, z: number): void {
      const length = Math.hypot(x2 - x1, y2 - y1);
      s.x = x1; s.y = y1; s.scaleX = length; s.scaleY = width; s.rotation = Math.atan2(y2 - y1, x2 - x1);
      s.pivot = [0, 0.5]; s.tint = tint; s.z = z; s.alpha = 1;
      renderer.sprites.push(s);
    }
    function label(text: string, x: number, y: number): void {
      const frame = renderer.text.get(text, NAME_TAG_STYLE);
      if (!frame) return;
      renderer.sprites.push({ frame, x, y, z: sortKey(LayerGroup.WORLD_UI, 0) });
    }

    return {
      tick() {
        if (!demo) advance(keyInput());
      },
      frame(info) {
        const alpha = info.alpha;
        const x = (previous.x + (current.x - previous.x) * alpha) / UNITS_PER_PIXEL;
        const y = (previous.y + (current.y - previous.y) * alpha) / UNITS_PER_PIXEL;
        if (!demo) renderer.camera.follow(x, y, info.dtMs);
        const terrainZ = mapZ(0, ZKind.TERRAIN);
        for (const f of WORLD.footholds) {
          line(f.x1, f.y1, f.x2, f.y2, 4, f.oneWay ? 0x4a8a2a : 0x7a4a2a, terrainZ);
          // 직전 계단(첫 계단은 바닥)에서 잰 오르막. 80px는 최고 점프(약 74px)로 닿지 않아야 한다.
          if (f.id >= 10 && f.id <= 12) label(`오르막 ${(f.id === 10 ? 400 : WORLD.footholds.find(g => g.id === f.id - 1)!.y1) - f.y1}px`, (f.x1 + f.x2) / 2, f.y1 + 6);
        }
        for (const [a, b] of [[20, 21], [21, 22], [22, 23]] as const) {
          const left = WORLD.footholds.find(f => f.id === a)!, right = WORLD.footholds.find(f => f.id === b)!;
          label(`간격 ${right.x1 - left.x2}px`, (left.x2 + right.x1) / 2, 356);
        }
        // 최고 점프 높이 기준선(현재 하스트 반영 연속 계산값)
        const jump = JUMP_SPEED * (WORLD.jumpPercent ?? 100) / 100 / UNITS_PER_PIXEL;
        rect(WORLD.bounds.x, 400 - jump * jump / (2 * GRAVITY / UNITS_PER_PIXEL), WORLD.bounds.width, 1, 0xd04040, terrainZ, 0.5);
        for (const ladder of WORLD.ladders) {
          line(ladder.x, ladder.y1, ladder.x, ladder.y2, ladder.kind === "rope" ? 3 : 6, ladder.kind === "rope" ? 0xb07030 : 0x805a30, terrainZ + 1);
        }
        for (const point of trail) rect(point.x - 1.5, point.y - 1.5, 3, 3, point.air ? 0xe05080 : 0x3060c0, mapZ(0, ZKind.EFFECT), 0.7);
        // 충돌 상자(halfWidth 11 × height 46)와 바라보는 방향
        const facing = current.vx < 0 ? -1 : current.vx > 0 ? 1 : 0;
        const body = current.action === "prone" ? { w: 34, h: 20 } : { w: WORLD.halfWidth * 2, h: WORLD.height };
        rect(x - body.w / 2, y - body.h, body.w, body.h, current.climbingId ? 0x9060c0 : 0xf0b030, mapZ(0, ZKind.ME));
        if (facing !== 0) rect(x + facing * 8 - 2, y - body.h + 8, 4, 6, 0x202020, mapZ(0, ZKind.ME, 1));
        label(current.action, x, y + 6);
      },
      dispose() {
        window.removeEventListener("keydown", keydown);
        window.removeEventListener("keyup", keyup);
        window.removeEventListener("blur", blur);
      }
    };
  }
};

export default scene;
