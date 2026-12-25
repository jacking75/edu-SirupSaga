// 지형 재료 레시피(계획 6.7, CL08 입력): 섬 지형 렌더러가 발판 모양대로 조립하는 재료만 만든다.
// 지역 세트(CL26)는 같은 레시피에 params.remap(지역 팔레트)·top("grass"|"flat")·flowers를 주어 만든다.
//
// | set | 크기(1x) | origin | 반복 |
// | grass-top | 128×32 | (0, 14) = 발판 선 | 가로 128 |
// | dirt | 128×128 | (0, 0) | 가로·세로 128 |
// | edge-left / edge-right | 32×80 | 발판 끝점(발판 선 위) | 없음 |
// | underside | 128×40 | (0, 0) = 흙 몸통 아래 끝 | 가로 128 |
// | roots-1, roots-2 | 낱개 | 위 가운데 | 없음 |
// | plank | 64×20 | (0, 5) = 발판 선 | 가로 64 |
// | plank-end-left / right | 낱개 | 발판 끝점 | 없음 |
// | ladder | 32×32 | (16, 0) | 세로 32 |
// | rope | 16×32 | (8, 0) | 세로 32 |
//
// 반복 재료는 주기 함수와 주기 복제(±W, ±H)로 그려 이음매가 없다. 카메라가 정확히 한 주기를 자른다.
import type { Object3D } from "three";
import { fitShot } from "../core/frame.ts";
import type { Rng } from "../core/rng.ts";
import { capsule, cone, cylinder, extrude, quad, ribbon, roundedRect, sphere, type Pt } from "../core/shapes.ts";
import { flatMesh, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";
import { param, type Job, type Recipe, type Shot } from "../core/types.ts";

/** 지역 변형(CL26). flat이면 풀잎·꽃 없이 매끈한 윗면(포장·눈·구름·장난감 블록)이다. */
interface TopStyle { flat: boolean; flowers: boolean }

const TAU = Math.PI * 2;

/** 주기 W에서 x를 이어 붙이는 복제 */
function wrapX(make: () => Object3D, x: number, y: number, period: number, z = 0): Object3D[] {
  return [-period, 0, period].map(dx => place(make(), x + dx, y, z));
}

function wrapXY(make: () => Object3D, x: number, y: number, w: number, h: number, z = 0): Object3D[] {
  const out: Object3D[] = [];
  for (const dy of [-h, 0, h]) for (const dx of [-w, 0, w]) out.push(place(make(), x + dx, y + dy, z));
  return out;
}

/** 주기 W의 물결 함수(정수 배 주파수만 써서 x와 x+W가 같다) */
function periodicWave(rng: Rng, period: number, amp: number, harmonics: number[]): (x: number) => number {
  const terms = harmonics.map(k => ({ k, a: amp * rng.range(0.5, 1) / Math.sqrt(k), p: rng.range(0, TAU) }));
  return x => terms.reduce((sum, t) => sum + t.a * Math.sin(TAU * t.k * x / period + t.p), 0);
}

/** 위 가장자리 top(x), 아래 가장자리 bottom(x)를 따라 x0~x1 띠 다각형 */
function band(x0: number, x1: number, step: number, top: (x: number) => number, bottom: (x: number) => number): Pt[] {
  const pts: Pt[] = [];
  for (let x = x0; x <= x1 + 1e-6; x += step) pts.push([x, top(x)]);
  for (let x = x1; x >= x0 - 1e-6; x -= step) pts.push([x, bottom(x)]);
  return pts;
}

function bladeTuft(rng: Rng, height: number, leafRamp: RampName): Object3D {
  const blades: Object3D[] = [];
  const n = rng.int(2, 3);
  for (let i = 0; i < n; i += 1) {
    const h = height * rng.range(0.6, 1);
    const lean = (i - (n - 1) / 2) * 0.35 + rng.range(-0.15, 0.15);
    blades.push(place(toonMesh(cone(1.9, h, 8), leafRamp, { outline: 0.6 }), (i - (n - 1) / 2) * 2.2, h / 2 - 0.5, -i * 0.3, { rotZ: lean, scale: [1, 1, 0.5] }));
  }
  return group(...blades);
}

function tinyFlower(color: RampName): Object3D {
  const petals: Object3D[] = [];
  for (let i = 0; i < 5; i += 1) {
    const a = (i / 5) * TAU;
    petals.push(place(toonMesh(sphere(1, 10), color, { outline: 0.45 }), Math.cos(a) * 1.5, Math.sin(a) * 1.5, 0, { scale: [1.15, 1.15, 0.5] }));
  }
  return group(
    place(toonMesh(cylinder(0.35, 0.35, 5, 6), "leafDark", { outline: false }), 0, -2.5, -1),
    ...petals,
    place(toonMesh(sphere(1, 8), "accentYellow", { outline: false }), 0, 0, 0.8, { scale: [0.8, 0.8, 0.4] })
  );
}

// ---------- 재료 ----------

function grassTop(rng: Rng, style: TopStyle): Shot {
  const W = 128;
  const topEdge = periodicWave(rng.fork("top"), W, 0.8, [4, 8]);
  const drip = periodicWave(rng.fork("drip"), W, 2.4, [4, 6, 10]);
  const lip = toonMesh(extrude(band(-W, 2 * W, 2, x => 2 + topEdge(x), x => -7.5 + drip(x)), 4, 1.2), "leaf");
  const shine = flatMesh(extrude(band(-W, 2 * W, 4, x => 1.2 + topEdge(x) * 0.6, x => -0.6 + topEdge(x) * 0.6 + drip(x) * 0.15), 0.2, 0), ramp("leaf")[0]);
  shine.position.z = 2.8;
  const tufts: Object3D[] = [];
  const count = 18;
  const tuftRng = rng.fork("tufts");
  for (let i = 0; i < (style.flat ? 0 : count); i += 1) {
    const x = (i + tuftRng.range(-0.3, 0.3)) * (W / count);
    const h = tuftRng.range(5, 10);
    const leafRamp: RampName = tuftRng.chance(0.3) ? "leafDark" : "leaf";
    const r = tuftRng.fork(`t${i}`);
    tufts.push(...wrapX(() => bladeTuft(r.fork("b"), h, leafRamp), x, 1.5 + topEdge(x), W, -1));
  }
  const flowers: Object3D[] = [];
  for (const [i, color] of (style.flowers && !style.flat ? ["accentYellow", "accentBlue", "accentPink"] as RampName[] : []).entries()) {
    const x = 20 + i * 41 + rng.range(-5, 5);
    flowers.push(...wrapX(() => tinyFlower(color), x, 6 + topEdge(x), W, -0.5));
  }
  return {
    name: "", size: [W, 32], origin: [0, 14],
    layers: () => [group(...tufts, ...flowers), group(lip, shine)],
    meta: { tile: "x", period: W, surfaceY: 14, note: "발판 선(origin.y) 위로 풀잎, 아래로 풀 테두리가 내려온다. 흙 몸통 위에 겹쳐 그린다" }
  };
}

function dirt(rng: Rng, patchLight: string): Shot {
  const W = 128, H = 128;
  const base = flatMesh(quad(-10, -H - 10, W + 10, 10), ramp("soil")[1]);
  base.position.z = -20;
  const patches: Object3D[] = [];
  const patchRng = rng.fork("patch");
  for (let i = 0; i < 14; i += 1) {
    const x = patchRng.range(0, W), y = -patchRng.range(0, H);
    const dark = i % 3 !== 0;
    const color = dark ? ramp("soil")[2] : patchLight;
    const rx = patchRng.range(8, 18), ry = patchRng.range(3, 6);
    patches.push(...wrapXY(() => place(flatMesh(sphere(1, 18), color), 0, 0, 0, { scale: [rx, ry, 0.2] }), x, y, W, H, -10 + i * 0.1));
  }
  const stones: Object3D[] = [];
  const stoneRng = rng.fork("stone");
  for (let i = 0; i < 6; i += 1) {
    const x = stoneRng.range(0, W), y = -stoneRng.range(8, H - 8);
    const s = stoneRng.range(2.5, 5);
    const rot = stoneRng.range(0, TAU);
    stones.push(...wrapXY(() => place(toonMesh(sphere(1, 12), "stone", { outline: 0.6 }), 0, 0, 0, { scale: [s * 1.3, s, s * 0.6], rotZ: rot }), x, y, W, H));
  }
  const roots: Object3D[] = [];
  const rootRng = rng.fork("root");
  for (let i = 0; i < 4; i += 1) {
    const x = rootRng.range(0, W), y = -rootRng.range(0, H);
    const pts: Pt[] = [[0, 0]];
    let a = -Math.PI / 2 + rootRng.range(-0.6, 0.6);
    for (let k = 1; k < 6; k += 1) {
      a += rootRng.range(-0.5, 0.5);
      pts.push([pts[k - 1][0] + Math.cos(a) * 5, pts[k - 1][1] + Math.sin(a) * 5]);
    }
    roots.push(...wrapXY(() => toonMesh(ribbon(pts, pts.map((_, k) => 2.2 - k * 0.3), 0.8, 0.3), "wood", { outline: 0.5 }), x, y, W, H, -5));
  }
  return {
    name: "", size: [W, H], origin: [0, 0],
    layers: () => [group(base, ...patches), group(...roots), group(...stones)],
    meta: { tile: "xy", period: [W, H], note: "섬 흙 몸통. 불투명이며 가로·세로로 반복한다" }
  };
}

function edgeCap(rng: Rng, side: "left" | "right", style: TopStyle): Shot {
  // 왼쪽 끝 기준으로 만들고 오른쪽은 좌우 반전한다. 발판 끝점이 origin이다.
  const s = side === "left" ? 1 : -1;
  const depth = 64;
  const wall: Pt[] = [[14, 1], [-3, 1], [-6, -10], [-7, -30], [-4, -50], [4, -depth + 2], [14, -depth]];
  const dirtBody = toonMesh(extrude(wall, 4, 1), "soil");
  const shade = flatMesh(extrude([[-4, -20], [0, -18], [3, -40], [2, -52], [-3, -46]], 0.2, 0), ramp("soil")[2]);
  shade.position.z = 3.2;
  const pebble = place(toonMesh(sphere(1, 12), "stone", { outline: 0.6 }), 2, -30, 3, { scale: [3.6, 2.6, 1.6] });
  const lipPts = band(-11, 16, 1, x => 2 + (x < -6 ? -Math.pow((-6 - x) / 5, 2) * 3 : 0), x => -7 + Math.sin(x * 0.5) * 1.3 + (x < -6 ? Math.pow((-6 - x) / 5, 2) * 3 : 0));
  const lip = toonMesh(extrude(lipPts, 4, 1.2), "leaf");
  const tufts = (style.flat ? [] : [-8, -3, 3, 9]).map((x, i) => place(bladeTuft(rng.fork(`e${i}`), 6 + (i % 2) * 3, i % 2 ? "leafDark" : "leaf"), x, 2.5, -1));
  const root = place(group(toonMesh(ribbon([[0, 0], [-2, -6], [0, -12], [-3, -18]], [2.6, 2.2, 1.6, 1], 1, 0.3), "wood", { outline: 0.6 })), 6, -depth + 2, 2);
  const make = () => [group(dirtBody, shade, pebble, root), group(...tufts), lip];
  const objects = make();
  for (const o of objects) o.scale.x *= s;
  const shot = fitShot("", objects, { part: `edge-${side}`, surfaceY: "origin", depth, note: "발판 끝점에 놓는 섬 끝 장식. 안쪽(16px)은 풀 띠·흙 몸통과 겹친다" });
  return shot;
}

function underside(rng: Rng): Shot {
  const W = 128;
  const edge = periodicWave(rng.fork("u"), W, 4, [3, 5, 8]);
  const body = toonMesh(extrude(band(-W, 2 * W, 2, () => 6, x => -12 + edge(x)), 4, 1), "soil");
  const stones: Object3D[] = [];
  for (let i = 0; i < 4; i += 1) {
    const x = (i + 0.4) * (W / 4) + rng.range(-6, 6);
    const s = rng.range(2.5, 4);
    stones.push(...wrapX(() => place(toonMesh(sphere(1, 12), "stone", { outline: 0.6 }), 0, 0, 0, { scale: [s * 1.3, s, s * 0.6] }), x, -9 + edge(x) + 2, W, 3));
  }
  const roots: Object3D[] = [];
  for (let i = 0; i < 3; i += 1) {
    const x = (i + 0.7) * (W / 3) + rng.range(-8, 8);
    const len = rng.range(10, 20);
    const pts: Pt[] = [[0, 0], [rng.range(-2, 2), -len * 0.5], [rng.range(-3, 3), -len]];
    roots.push(...wrapX(() => toonMesh(ribbon(pts, [2.6, 1.8, 0.8], 1, 0.3), "wood", { outline: 0.6 }), x, -10 + edge(x) + 3, W, -2));
  }
  return {
    name: "", size: [W, 40], origin: [0, 0],
    layers: () => [group(...roots), body, group(...stones)],
    meta: { tile: "x", period: W, note: "흙 몸통 아래 끝(origin.y)에 붙는 울퉁불퉁한 밑면과 짧은 뿌리" }
  };
}

function hangingRoot(rng: Rng, length: number): Shot {
  const strands: Object3D[] = [];
  for (let i = 0; i < 3; i += 1) {
    const pts: Pt[] = [[0, 0]];
    let x = (i - 1) * 3;
    for (let k = 1; k <= 6; k += 1) {
      x += rng.range(-1.6, 1.6);
      pts.push([x, -(length * (0.6 + i * 0.15)) * (k / 6)]);
    }
    pts[0] = [(i - 1) * 3, 2];
    strands.push(toonMesh(ribbon(pts, pts.map((_, k) => 2.8 - k * 0.38), 1, 0.3), i === 1 ? "wood" : "acornCap", { outline: 0.6 }));
  }
  if (rng.chance(0.7)) {
    for (let k = 0; k < 3; k += 1) {
      strands.push(place(toonMesh(sphere(1, 10), "leaf", { outline: 0.5 }), rng.range(-4, 4), -length * rng.range(0.3, 0.7), 1, { scale: [2.2, 1.4, 0.8], rotZ: rng.range(-1, 1) }));
    }
  }
  return fitShot("", [group(...strands)], { part: "hanging-root", anchor: "top" });
}

function plank(rng: Rng): Shot {
  const W = 64;
  const boards: Object3D[] = [];
  for (let i = 0; i < 4; i += 1) {
    const h = 5.2 + rng.range(-0.4, 0.4);
    const x = i * 16 + 8;
    const make = () => group(
      place(toonMesh(roundedRect(15.2, h, 1.2, 3, 0.8), "plank", { outline: 0.7 }), 0, 0, 0),
      place(flatMesh(sphere(1, 6), ramp("metalDark")[1]), -5.5, 0, 2.2, { scale: [0.7, 0.7, 0.2] }),
      place(flatMesh(sphere(1, 6), ramp("metalDark")[1]), 5.5, 0, 2.2, { scale: [0.7, 0.7, 0.2] })
    );
    boards.push(...wrapX(make, x, -h / 2 + 0.8, W, 1));
  }
  const beam = toonMesh(extrude(band(-W, 2 * W, 8, () => -4.5, () => -9.5), 2.4, 0.8), "wood");
  const ropes: Object3D[] = [];
  for (const x of [16, 48]) {
    ropes.push(...wrapX(() => toonMesh(ribbon([[0, -1], [0.5, -6], [0, -11]], [1.4, 1.4, 1.4], 1, 0.3), "rope", { outline: 0.5 }), x, 0, W, 2));
  }
  return {
    name: "", size: [W, 20], origin: [0, 5],
    layers: () => [beam, group(...boards), group(...ropes)],
    meta: { tile: "x", period: W, surfaceY: 5, note: "한 방향 나무 발판. origin.y가 발판 선이다" }
  };
}

function plankEnd(side: "left" | "right"): Shot {
  const s = side === "left" ? 1 : -1;
  const post = group(
    place(toonMesh(cylinder(2.4, 2.6, 22, 12), "wood"), 0, -6, 0),
    place(toonMesh(sphere(1, 12), "wood"), 0, 5, 0, { scale: [2.8, 1.6, 2.8] }),
    place(toonMesh(capsule(0.9, 5, 8), "rope", { outline: 0.5 }), 0, -1, 2.6, { rotZ: Math.PI / 2 })
  );
  post.scale.x = s;
  return fitShot("", [post], { part: `plank-end-${side}`, note: "나무 발판 끝 기둥. origin은 발판 끝점(발판 선)이다" });
}

function ladder(): Shot {
  const H = 32;
  const rails = [-9, 9].map(x => place(toonMesh(cylinder(1.8, 1.8, H * 3, 10), "wood"), x, -H / 2, 0));
  const rungs: Object3D[] = [];
  for (const y of [-8, -24]) {
    for (const dy of [-H, 0, H]) rungs.push(place(toonMesh(roundedRect(22, 3.4, 1.2, 2.4, 0.6), "plank", { outline: 0.7 }), 0, y + dy, 1.8));
  }
  return {
    name: "", size: [32, H], origin: [16, 0],
    layers: () => [group(...rails), group(...rungs)],
    meta: { tile: "y", period: H, note: "사다리 한 칸. origin은 위 가운데이고 세로로 반복한다(가로대 16px 간격)" }
  };
}

function rope(): Shot {
  const H = 32;
  const twists: Object3D[] = [];
  for (let i = -6; i < 10; i += 1) {
    twists.push(place(toonMesh(sphere(1, 12), "rope", { outline: 0.6 }), 0, -i * 4 - 2, (i % 2) * 0.2, { scale: [2.6, 3.0, 2.2], rotZ: 0.6 }));
  }
  return {
    name: "", size: [16, H], origin: [8, 0],
    layers: () => [group(...twists)],
    meta: { tile: "y", period: H, note: "로프 한 칸. origin은 위 가운데이고 세로로 반복한다" }
  };
}

export const terrainRecipes: Recipe[] = [{
  id: "terrain.forest", version: 1, category: "terrain",
  plan: (job: Job, { rng }) => {
    const named = (suffix: string, shot: Shot): Shot => ({ ...shot, name: `${job.name}/${suffix}` });
    // 지역 변형(CL26): 숲 기본값은 CL31 그대로다. 지역 팔레트(remap)가 있으면 흙 밝은 얼룩도 지역 흙 밝은 색을 쓴다.
    const style: TopStyle = { flat: param<string>(job, "top", "grass") === "flat", flowers: param(job, "flowers", true) };
    const patchLight = job.params.remap === undefined ? "#9A6440" : ramp("soil")[0];
    return [
      named("grass-top", grassTop(rng.fork("grass"), style)),
      named("dirt", dirt(rng.fork("dirt"), patchLight)),
      named("edge-left", edgeCap(rng.fork("edge"), "left", style)),
      named("edge-right", edgeCap(rng.fork("edge"), "right", style)),
      named("underside", underside(rng.fork("under"))),
      named("roots-1", hangingRoot(rng.fork("r1"), 34)),
      named("roots-2", hangingRoot(rng.fork("r2"), 24)),
      named("plank", plank(rng.fork("plank"))),
      named("plank-end-left", plankEnd("left")),
      named("plank-end-right", plankEnd("right")),
      named("ladder", ladder()),
      named("rope", rope())
    ];
  }
}];
