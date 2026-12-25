// 배경 parallax 층 레시피(계획 6.7): 하늘 채움·먼 산·언덕·나무 줄·구름. 모두 가로로 반복한다.
//
// | set | 크기(1x) | origin | 비고 |
// | sky | 16×512 | (0, 0) | 불투명 세로 그라데이션(위 → 아래), 가로로 늘려 쓴다 |
// | mountains | 960×240 | (0, 240) 아래 왼쪽 | 가장 먼 층, 외곽선 없음 |
// | hills | 960×200 | (0, 200) | 아래 끝까지 불투명 |
// | treeline | 960×220 | (0, 220) | 아래 끝까지 불투명 |
// | clouds | 960×160 | (0, 160) | 투명 바탕 |
//
// 배경은 actor보다 채도·대비가 낮고 외곽선이 가늘거나 없다(스타일 기준서 1·3절).
//
// 지역 세트(CL26): params.remap(지역 팔레트)과 params.skyline(가까운 층 모양)으로 같은 레시피를 다시 쓴다.
// skyline: trees(기본, 숲) · buildings(도시·시장) · spires(동굴 종유석·수정) · mesas(협곡 바위 탑) · blocks(장난감 블록) ·
//          coral(산호) · pillars(구름 위 기둥). 이름(set)은 모양과 관계없이 `<지역>/treeline`이다.
import { Color, ShaderMaterial, Mesh, type Object3D } from "three";
import type { Rng } from "../core/rng.ts";
import { capsule, cone, cylinder, quad, roundedRect, sphere } from "../core/shapes.ts";
import { BACKGROUND_OUTLINE_WIDTH, flatMesh, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";
import { param, type Job, type Recipe, type Shot } from "../core/types.ts";

const W = 960;

function wrap(make: () => Object3D, x: number, y: number, z = 0): Object3D[] {
  return [-W, 0, W].map(dx => place(make(), x + dx, y, z));
}

/** 세로 3색 그라데이션(sRGB 숫자로 섞어 캔버스에 그대로 쓴다) */
function verticalGradient(top: string, mid: string, bottom: string, y0: number, y1: number): Mesh {
  const toVec = (hex: string) => { const c = new Color(); c.setHex(Number.parseInt(hex.slice(1), 16), "srgb-linear"); return c; };
  const material = new ShaderMaterial({
    uniforms: { cTop: { value: toVec(top) }, cMid: { value: toVec(mid) }, cBottom: { value: toVec(bottom) }, y0: { value: y0 }, y1: { value: y1 } },
    vertexShader: "varying float vY;\nvoid main() { vY = position.y; gl_Position = projectionMatrix * modelViewMatrix * vec4( position, 1.0 ); }",
    fragmentShader: [
      "uniform vec3 cTop; uniform vec3 cMid; uniform vec3 cBottom; uniform float y0; uniform float y1; varying float vY;",
      "void main() {",
      "  float t = clamp( ( y1 - vY ) / ( y1 - y0 ), 0.0, 1.0 );",
      "  vec3 c = t < 0.5 ? mix( cTop, cMid, t * 2.0 ) : mix( cMid, cBottom, t * 2.0 - 1.0 );",
      "  gl_FragColor = vec4( c, 1.0 );",
      "}"
    ].join("\n")
  });
  return new Mesh(quad(-4, y0, 20, y1), material);
}

function sky(): Shot {
  const [light, base, shadow] = ramp("sky");
  return {
    name: "", size: [16, 512], origin: [0, 0],
    layers: () => [verticalGradient(light, base, shadow, -512, 0)],
    meta: { layer: "sky", tile: "x", parallax: 0, note: "불투명. 위 → 아래 하늘 3색(스타일 기준서 5절)" }
  };
}

function mountains(rng: Rng): Shot {
  const H = 240;
  const peaks: Object3D[] = [];
  const n = 7;
  for (let i = 0; i < n; i += 1) {
    const x = (i + rng.range(-0.25, 0.25)) * (W / n);
    const h = rng.range(120, 190);
    const r = rng.range(80, 120);
    const far = i % 2 === 0;
    const rampName: RampName = far ? "hillFar" : "hill";
    // 끝이 둥근 산: 세로로 긴 타원체의 위쪽 절반
    peaks.push(...wrap(() => place(toonMesh(sphere(1, 40), rampName, { outline: false }), 0, 0, 0, { scale: [r, h, 40] }), x, 20, far ? -60 : -10));
  }
  const base = flatMesh(quad(-W, 0, 2 * W, 40), ramp("hillFar")[2]);
  return {
    name: "", size: [W, H], origin: [0, H],
    layers: () => [group(...peaks), base],
    meta: { layer: "mountains", tile: "x", period: W, parallax: 0.15 }
  };
}

function hills(rng: Rng): Shot {
  const H = 200;
  const humps: Object3D[] = [];
  const n = 6;
  for (let i = 0; i < n; i += 1) {
    const x = (i + rng.range(-0.2, 0.2)) * (W / n);
    const rx = rng.range(110, 160), ry = rng.range(70, 110);
    humps.push(...wrap(() => place(toonMesh(sphere(1, 40), "hill", { outline: BACKGROUND_OUTLINE_WIDTH, outlineColor: "#4F8274" }), 0, 0, 0, { scale: [rx, ry, 30] }), x, 40, -i * 2));
  }
  const base = flatMesh(quad(-W, -1, 2 * W, 60), ramp("hill")[1]);
  base.position.z = 40;
  return {
    name: "", size: [W, H], origin: [0, H],
    layers: () => [group(...humps), base],
    meta: { layer: "hills", tile: "x", period: W, parallax: 0.35 }
  };
}

function treeline(rng: Rng): Shot {
  const H = 220;
  const trees: Object3D[] = [];
  const n = 16;
  for (let i = 0; i < n; i += 1) {
    const x = (i + rng.range(-0.3, 0.3)) * (W / n);
    const h = rng.range(90, 150);
    const r = rng.range(32, 48);
    const crown = rng.int(3, 4);
    const rr = rng.fork(`tree${i}`);
    const make = () => {
      const parts: Object3D[] = [place(toonMesh(cylinder(5, 7, h, 10), "wood", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h / 2, -6)];
      for (let k = 0; k < crown; k += 1) {
        const a = (k / crown) * Math.PI * 2;
        parts.push(place(toonMesh(sphere(1, 24), "leafDark", { outline: BACKGROUND_OUTLINE_WIDTH }), Math.cos(a) * r * 0.45, h + Math.sin(a) * r * 0.25, k, { scale: [r * rr.range(0.65, 0.8), r * 0.62, r * 0.6] }));
      }
      parts.push(place(toonMesh(sphere(1, 24), "leafDark", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h + r * 0.35, 6, { scale: [r * 0.7, r * 0.6, r * 0.6] }));
      return group(...parts);
    };
    trees.push(...wrap(make, x, 0, (i % 3) * 20));
  }
  const ground = flatMesh(quad(-W, -1, 2 * W, 70), ramp("leafDark")[2]);
  ground.position.z = 200;
  const undergrowth: Object3D[] = [];
  for (let i = 0; i < 14; i += 1) {
    const x = rng.range(0, W);
    const s = rng.range(12, 20);
    undergrowth.push(...wrap(() => place(toonMesh(sphere(1, 20), "leafDark", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, 0, 0, { scale: [s * 1.5, s, 10] }), x, 70, 150));
  }
  return {
    name: "", size: [W, H], origin: [0, H],
    layers: () => [group(...trees), group(...undergrowth), ground],
    meta: { layer: "treeline", tile: "x", period: W, parallax: 0.6 }
  };
}

function clouds(rng: Rng): Shot {
  const H = 160;
  const puffs: Object3D[] = [];
  for (let i = 0; i < 5; i += 1) {
    const x = (i + rng.range(-0.2, 0.2)) * (W / 5);
    const y = rng.range(30, 70);
    const size = rng.range(1.5, 2.3);
    const rr = rng.fork(`c${i}`);
    const make = () => {
      const parts: Object3D[] = [];
      const n = rr.int(4, 6);
      for (let k = 0; k < n; k += 1) {
        const px = (k - (n - 1) / 2) * 16 * size;
        const r = (14 + rr.range(0, 10)) * size * (1 - Math.abs(k - (n - 1) / 2) / n);
        parts.push(place(toonMesh(sphere(1, 24), "cloud", { outline: BACKGROUND_OUTLINE_WIDTH, outlineColor: "#9FC3DD" }), px, r * 0.4, k % 2, { scale: [r, r * 0.85, 12] }));
      }
      parts.push(place(toonMesh(cylinder(1, 1, 1, 32), "cloud", { outline: BACKGROUND_OUTLINE_WIDTH, outlineColor: "#9FC3DD" }), 0, 2, 4, { scale: [n * 6 * size, 7 * size, 8] }));
      return group(...parts);
    };
    puffs.push(...wrap(make, x, y));
  }
  return {
    name: "", size: [W, H], origin: [0, H],
    layers: () => [group(...puffs)],
    meta: { layer: "clouds", tile: "x", period: W, parallax: 0.08 }
  };
}


/** 가까운 층의 지역 변형. 모두 960×220, 아래 끝까지 불투명(땅 띠)이다. */
function skylineShot(parts: Object3D[], groundRamp: RampName): Shot {
  const H = 220;
  const ground = flatMesh(quad(-W, -1, 2 * W, 22), ramp(groundRamp)[2]);
  ground.position.z = 200;
  return {
    name: "", size: [W, H], origin: [0, H],
    layers: () => [group(...parts), ground],
    meta: { layer: "treeline", tile: "x", period: W, parallax: 0.6 }
  };
}

function buildings(rng: Rng): Shot {
  const parts: Object3D[] = [];
  const n = 11;
  for (let i = 0; i < n; i += 1) {
    const x = (i + rng.range(-0.2, 0.2)) * (W / n);
    const w = rng.range(56, 86), h = rng.range(80, 170);
    const rr = rng.fork(`b${i}`);
    const rows = Math.floor((h - 20) / 22);
    const make = () => {
      const body = place(toonMesh(roundedRect(w, h, 2, 20, 1), i % 2 ? "wall" : "rock", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h / 2, 0);
      const roof = place(toonMesh(roundedRect(w + 6, 8, 2, 22, 1), "roof", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h + 3, 2);
      const windows: Object3D[] = [];
      for (let r = 0; r < rows; r += 1) {
        for (let c = -1; c <= 1; c += 1) {
          if (rr.chance(0.25)) continue;
          windows.push(place(flatMesh(roundedRect(9, 11, 1.5, 0.2, 0), ramp("accentYellow")[r % 3 === 0 ? 0 : 1]), c * (w / 3.4), 18 + r * 22, 12));
        }
      }
      return group(body, roof, ...windows);
    };
    parts.push(...wrap(make, x, 0, (i % 3) * 20));
  }
  return skylineShot(parts, "rock");
}

function spires(rng: Rng): Shot {
  const parts: Object3D[] = [];
  for (let i = 0; i < 18; i += 1) {
    const x = (i + rng.range(-0.3, 0.3)) * (W / 18);
    const h = rng.range(90, 200), r = rng.range(22, 40);
    const crystal = i % 4 === 1;
    parts.push(...wrap(() => place(toonMesh(cone(r, h, crystal ? 6 : 12), crystal ? "crystal" : "hill", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h / 2, 0, { scale: [2.4, 1, 0.5] }), x, 0, (i % 3) * 20));
  }
  return skylineShot(parts, "hill");
}

function mesas(rng: Rng): Shot {
  const parts: Object3D[] = [];
  for (let i = 0; i < 9; i += 1) {
    const x = (i + rng.range(-0.25, 0.25)) * (W / 9);
    const w = rng.range(60, 120), h = rng.range(70, 160);
    parts.push(...wrap(() => group(
      place(toonMesh(cylinder(w * 0.42, w * 0.55, h, 10), "rock", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h / 2, 0, { scale: [1, 1, 0.5] }),
      place(toonMesh(cylinder(w * 0.46, w * 0.42, 8, 10), "hill", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h + 2, 6, { scale: [1, 1, 0.5] })
    ), x, 0, (i % 3) * 20));
  }
  return skylineShot(parts, "rock");
}

function blocks(rng: Rng): Shot {
  const colors: RampName[] = ["toyPink", "toyYellow", "toyBlue", "toyGreen"];
  const parts: Object3D[] = [];
  for (let i = 0; i < 12; i += 1) {
    const x = (i + rng.range(-0.2, 0.2)) * (W / 12);
    const stack = rng.int(2, 5);
    const rr = rng.fork(`k${i}`);
    const make = () => {
      const pieces: Object3D[] = [];
      let y = 0;
      for (let k = 0; k < stack; k += 1) {
        const s = rr.range(26, 40);
        pieces.push(place(toonMesh(roundedRect(s, s, 5, 16, 2), colors[(i + k) % colors.length], { outline: BACKGROUND_OUTLINE_WIDTH }), rr.range(-6, 6), y + s / 2, k));
        y += s;
      }
      return group(...pieces);
    };
    parts.push(...wrap(make, x, 0, (i % 3) * 20));
  }
  return skylineShot(parts, "hill");
}

function coralReef(rng: Rng): Shot {
  const parts: Object3D[] = [];
  for (let i = 0; i < 14; i += 1) {
    const x = (i + rng.range(-0.3, 0.3)) * (W / 14);
    const rr = rng.fork(`c${i}`);
    const rampName: RampName = i % 3 === 0 ? "coral" : "leafDark";
    const make = () => {
      const branches: Object3D[] = [];
      const n = rr.int(3, 5);
      for (let k = 0; k < n; k += 1) {
        const len = rr.range(60, 140);
        const a = (k - (n - 1) / 2) * 0.35 + rr.range(-0.1, 0.1);
        branches.push(place(toonMesh(capsule(rr.range(5, 8), len, 10), rampName, { outline: BACKGROUND_OUTLINE_WIDTH }), Math.sin(a) * len * 0.5, Math.cos(a) * len * 0.5, k, { rotZ: -a }));
      }
      return group(...branches);
    };
    parts.push(...wrap(make, x, 0, (i % 3) * 20));
  }
  return skylineShot(parts, "hill");
}

function pillars(rng: Rng): Shot {
  const parts: Object3D[] = [];
  for (let i = 0; i < 10; i += 1) {
    const x = (i + rng.range(-0.2, 0.2)) * (W / 10);
    const h = rng.range(90, 180);
    parts.push(...wrap(() => group(
      place(toonMesh(cylinder(11, 13, h, 16), "wall", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h / 2, 0),
      place(toonMesh(roundedRect(34, 9, 2, 26, 1), "wall", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h + 3, 4),
      place(toonMesh(sphere(1, 20), "roof", { outline: BACKGROUND_OUTLINE_WIDTH }), 0, h + 14, 2, { scale: [15, 12, 12] })
    ), x, 0, (i % 3) * 20));
    for (let k = 0; k < 2; k += 1) {
      const cx = x + rng.range(-40, 40), r = rng.range(18, 30);
      parts.push(...wrap(() => place(toonMesh(sphere(1, 20), "cloud", { outline: BACKGROUND_OUTLINE_WIDTH, outlineColor: "#9FC3DD" }), 0, 0, 0, { scale: [r * 1.6, r, 10] }), cx, rng.range(0, 30), 150));
    }
  }
  return skylineShot(parts, "hill");
}

const SKYLINES = { trees: treeline, buildings, spires, mesas, blocks, coral: coralReef, pillars } as const;

export const backgroundRecipes: Recipe[] = [{
  id: "background.forest", version: 1, category: "background",
  plan: (job: Job, { rng }) => {
    const named = (suffix: string, shot: Shot): Shot => ({ ...shot, name: `${job.name}/${suffix}` });
    return [
      named("sky", sky()),
      named("mountains", mountains(rng.fork("m"))),
      named("hills", hills(rng.fork("h"))),
      named("treeline", (SKYLINES[param<keyof typeof SKYLINES>(job, "skyline", "trees")] ?? treeline)(rng.fork("t"))),
      named("clouds", clouds(rng.fork("c")))
    ];
  }
}];
