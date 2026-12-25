// 맵 오브젝트 레시피(계획 6.7): 나무·덤불·꽃·바위·표지판·집·울타리 등을 기본 도형으로 조합한 낱개 그림.
// origin은 아래 가운데(땅에 닿는 점)다. 그림 아래 끝(외곽선 포함)이 origin.y에 닿는다.
// 지역 세트(CL26)는 같은 레시피에 params.remap(지역 팔레트)을 준다. 지역 전용 종류(수정·산호·장난감 블록 등)도 여기 있다.
import type { Object3D } from "three";
import { footShot } from "../core/frame.ts";
import type { Rng } from "../core/rng.ts";
import { capsule, cone, cylinder, extrude, ribbon, roundedRect, sphere, torus, type Pt } from "../core/shapes.ts";
import { OUTLINE_WIDTH, flatMesh, glowMaterial, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";
import { Mesh } from "three";
import { param, type Job, type Recipe } from "../core/types.ts";

const G = OUTLINE_WIDTH; // 땅(외곽선 두께만큼 띄운다)

function canopy(rng: Rng, cx: number, cy: number, r: number, leaf: RampName, blobs: number): Object3D[] {
  const out: Object3D[] = [];
  for (let i = 0; i < blobs; i += 1) {
    const a = (i / blobs) * Math.PI * 2 + rng.range(-0.3, 0.3);
    const d = r * rng.range(0.35, 0.55);
    const rr = r * rng.range(0.45, 0.62);
    out.push(place(toonMesh(sphere(1, 28), leaf), cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.7, i * 0.5, { scale: [rr, rr * 0.88, rr * 0.8] }));
  }
  out.push(place(toonMesh(sphere(1, 28), leaf), cx - r * 0.1, cy + r * 0.1, blobs, { scale: [r * 0.62, r * 0.55, r * 0.6] }));
  return out;
}

function tree(rng: Rng, height: number, r: number, leaf: RampName): Object3D[] {
  const trunkH = height - r * 1.1;
  const trunk = group(
    place(toonMesh(cylinder(r * 0.16, r * 0.24, trunkH, 14), "wood"), 0, G + trunkH / 2, 0),
    place(toonMesh(cone(r * 0.12, r * 0.5, 8), "wood"), -r * 0.2, G + r * 0.15, 1, { rotZ: 1.1 }),
    place(toonMesh(cone(r * 0.12, r * 0.45, 8), "wood"), r * 0.22, G + r * 0.12, 1, { rotZ: -1.15 }),
    place(toonMesh(ribbon([[0, 0], [r * 0.3, r * 0.25], [r * 0.5, r * 0.3]], [r * 0.12, r * 0.09, r * 0.06], 2, 0.5), "wood"), r * 0.05, G + trunkH * 0.75, 2)
  );
  return [trunk, group(...canopy(rng, 0, G + trunkH + r * 0.35, r, leaf, 6))];
}

function pine(rng: Rng, height: number): Object3D[] {
  const tiers: Object3D[] = [];
  const n = 4;
  for (let i = 0; i < n; i += 1) {
    const w = (n - i) * 9 + 8;
    tiers.push(place(toonMesh(cone(w, 24, 18), "leafDark"), rng.range(-1, 1), G + 18 + i * (height - 40) / n + 12, i, { scale: [1, 1, 0.6] }));
  }
  return [place(toonMesh(cylinder(3, 4, 20, 10), "wood"), 0, G + 10, -2), group(...tiers)];
}

function bush(rng: Rng, w: number, leaf: RampName, flowers?: RampName): Object3D[] {
  const blobs: Object3D[] = [];
  const n = Math.max(3, Math.round(w / 10));
  for (let i = 0; i < n; i += 1) {
    const x = (i - (n - 1) / 2) * (w / n);
    const r = w / n * rng.range(0.85, 1.15);
    blobs.push(place(toonMesh(sphere(1, 22), leaf), x, G + r * 0.85 + (i % 2) * 3, (i % 2) * 2, { scale: [r, r * 0.9, r * 0.8] }));
  }
  const dots: Object3D[] = [];
  if (flowers) {
    for (let i = 0; i < n + 2; i += 1) {
      dots.push(place(toonMesh(sphere(1, 10), flowers, { outline: 0.5 }), rng.range(-w * 0.4, w * 0.4), G + rng.range(4, w * 0.45), 12, { scale: [1.8, 1.8, 0.8] }));
    }
  }
  return dots.length ? [group(...blobs), group(...dots)] : [group(...blobs)];
}

function flowerClump(rng: Rng, color: RampName): Object3D[] {
  const stems: Object3D[] = [];
  const heads: Object3D[] = [];
  for (let i = 0; i < 4; i += 1) {
    const x = (i - 1.5) * 3.5 + rng.range(-0.8, 0.8);
    const h = rng.range(7, 12);
    stems.push(place(toonMesh(cylinder(0.5, 0.6, h, 6), "leafDark", { outline: 0.5 }), x, G + h / 2, 0, { rotZ: (x) * -0.03 }));
    stems.push(place(toonMesh(sphere(1, 10), "leaf", { outline: 0.5 }), x + 1.6, G + h * 0.45, 0.5, { scale: [2, 1, 0.6], rotZ: -0.4 }));
    const petals: Object3D[] = [];
    for (let k = 0; k < 5; k += 1) {
      const a = (k / 5) * Math.PI * 2;
      petals.push(place(toonMesh(sphere(1, 10), color, { outline: 0.5 }), Math.cos(a) * 1.7, Math.sin(a) * 1.7, 0, { scale: [1.3, 1.3, 0.5] }));
    }
    heads.push(place(group(...petals, place(toonMesh(sphere(1, 8), "accentYellow", { outline: false }), 0, 0, 0.8, { scale: [0.9, 0.9, 0.4] })), x, G + h, 1));
  }
  return [group(...stems), group(...heads)];
}

function rock(rng: Rng, w: number, mossy: boolean): Object3D[] {
  const parts: Object3D[] = [
    place(toonMesh(sphere(1, 18), "rock"), 0, G + w * 0.32, 0, { scale: [w * 0.5, w * 0.36, w * 0.4] }),
    place(toonMesh(sphere(1, 14), "rock"), w * 0.32, G + w * 0.18, 4, { scale: [w * 0.24, w * 0.19, w * 0.2] })
  ];
  const moss = mossy ? [place(toonMesh(sphere(1, 18), "moss"), -w * 0.08, G + w * 0.6, 2, { scale: [w * 0.34, w * 0.12, w * 0.3], rotZ: 0.15 })] : [];
  void rng;
  return moss.length ? [group(...parts), group(...moss)] : [group(...parts)];
}

function signpost(arrow: boolean): Object3D[] {
  const post = place(toonMesh(cylinder(1.8, 2.1, 30, 10), "wood"), 0, G + 15, 0);
  const boardPts: Pt[] = arrow ? [[-16, -5], [10, -5], [16, 0], [10, 5], [-16, 5]] : [[-14, -7], [14, -7], [14, 7], [-14, 7]];
  const board = place(toonMesh(extrude(boardPts, 2.2, 0.8), "plank"), 0, G + 24, 2.5);
  const lines = [-2.5, 2].map(y => place(flatMesh(roundedRect(16, 1.1, 0.5, 0.2, 0), ramp("wood")[2]), -2, G + 24 + y, 4.2));
  return [post, group(board, ...lines)];
}

function house(): Object3D[] {
  const wallW = 78, wallH = 52;
  const walls = place(toonMesh(roundedRect(wallW, wallH, 3, 10, 1.5), "wall"), 0, G + wallH / 2, 0);
  const beams = group(
    ...[-wallW / 2 + 3, wallW / 2 - 3].map(x => place(toonMesh(roundedRect(4.5, wallH, 1, 11, 0.6), "wood", { outline: 0.6 }), x, G + wallH / 2, 0.5)),
    place(toonMesh(roundedRect(wallW, 4.5, 1, 11, 0.6), "wood", { outline: 0.6 }), 0, G + wallH - 2, 0.5),
    place(toonMesh(roundedRect(wallW + 2, 5, 1, 11, 0.6), "stone", { outline: 0.6 }), 0, G + 2.5, 0.5)
  );
  const door = group(
    place(toonMesh(extrude([[-8, 0], [8, 0], [8, 18], [6, 23], [0, 25], [-6, 23], [-8, 18]], 2, 0.6), "wood"), -16, G + 4, 6),
    place(flatMesh(sphere(1, 8), ramp("gold")[1]), -11, G + 15, 8.2, { scale: [1.2, 1.2, 0.2] })
  );
  const windows = [8, 26].map(x => group(
    place(toonMesh(roundedRect(13, 13, 3, 2, 0.5), "wood", { outline: 0.6 }), x, G + 30, 6),
    place(flatMesh(roundedRect(10, 10, 2.5, 0.3, 0), ramp("accentYellow")[0]), x, G + 30, 7.4),
    place(flatMesh(roundedRect(1.2, 10, 0.5, 0.3, 0), ramp("wood")[1]), x, G + 30, 7.8),
    place(flatMesh(roundedRect(10, 1.2, 0.5, 0.3, 0), ramp("wood")[1]), x, G + 30, 7.8)
  ));
  const roofPts: Pt[] = [[-wallW / 2 - 9, 0], [wallW / 2 + 9, 0], [wallW / 2 - 2, 14], [6, 42], [-6, 42], [-wallW / 2 + 2, 14]];
  const roof = place(toonMesh(extrude(roofPts, 14, 2.5), "roof"), 0, G + wallH - 3, 2);
  const shingles = [10, 20, 30].map(y => place(flatMesh(roundedRect(wallW + 10 - y * 1.6, 1, 0.5, 0.2, 0), ramp("roof")[2]), 0, G + wallH - 3 + y, 11.2));
  const chimney = place(toonMesh(roundedRect(8, 16, 1.5, 6, 0.8), "stone"), 22, G + wallH + 24, -2);
  return [chimney, walls, beams, group(door, ...windows), group(roof, ...shingles)];
}

function fence(): Object3D[] {
  const posts = [-14, 14].map(x => group(
    place(toonMesh(roundedRect(5, 22, 1.2, 3, 0.7), "wood"), x, G + 11, 0),
    place(toonMesh(cone(2.5, 3, 4), "wood"), x, G + 23.5, 0, { rotY: Math.PI / 4 })
  ));
  const rails = [8, 16].map(y => place(toonMesh(roundedRect(36, 3.2, 1, 2.4, 0.6), "plank", { outline: 0.7 }), 0, G + y, 2));
  return [group(...posts), group(...rails)];
}

function lantern(): Object3D[] {
  const post = place(toonMesh(cylinder(1.6, 2.2, 40, 10), "wood"), 0, G + 20, 0);
  const arm = place(toonMesh(roundedRect(12, 2.4, 1, 2.4, 0.6), "wood", { outline: 0.7 }), -5, G + 38, 1);
  const glow = new Mesh(sphere(1, 18), glowMaterial(ramp("accentYellow")[0], 0.35));
  place(glow, -9, G + 30, 6, { scale: [8, 8, 1] });
  const box = group(
    place(toonMesh(roundedRect(6.5, 8, 1.2, 5, 0.6), "accentYellow"), -9, G + 30, 2),
    place(toonMesh(cone(4.8, 3.5, 4), "metalDark", { outline: 0.6 }), -9, G + 35.6, 2, { rotY: Math.PI / 4 }),
    place(toonMesh(roundedRect(7.5, 1.4, 0.4, 5.6, 0.3), "metalDark", { outline: 0.6 }), -9, G + 25.8, 2),
    place(toonMesh(capsule(0.5, 2.5, 6), "metalDark", { outline: 0.5 }), -9, G + 37.5, 2)
  );
  return [post, arm, box, glow];
}

function log(): Object3D[] {
  return [group(
    place(toonMesh(cylinder(7, 7, 34, 18), "wood"), 0, G + 7, 0, { rotZ: Math.PI / 2 }),
    place(toonMesh(cylinder(6.6, 6.6, 0.6, 18), "plank", { outline: 0.6 }), -17.2, G + 7, 0, { rotZ: Math.PI / 2 }),
    place(flatMesh(torus(3.4, 0.4), ramp("wood")[1]), -17.6, G + 7, 0, { rotY: Math.PI / 2 }),
    place(toonMesh(sphere(1, 12), "moss"), 6, G + 13, 3, { scale: [7, 2.4, 4] })
  )];
}

function stump(): Object3D[] {
  return [group(
    place(toonMesh(cylinder(9, 11, 14, 18), "wood"), 0, G + 7, 0),
    place(toonMesh(cylinder(8.8, 8.8, 1, 18), "plank", { outline: 0.6 }), 0, G + 14, 0, { rotX: 0.35 }),
    place(toonMesh(cone(3, 6, 8), "wood"), -10, G + 2, 2, { rotZ: 1.2 }),
    place(toonMesh(cone(3, 6, 8), "wood"), 10, G + 2, 2, { rotZ: -1.2 })
  )];
}

function crate(): Object3D[] {
  return [group(
    place(toonMesh(roundedRect(22, 20, 1.5, 8, 1), "plank"), 0, G + 10, 0),
    place(toonMesh(roundedRect(22, 3, 0.8, 9, 0.5), "wood", { outline: 0.6 }), 0, G + 17.5, 0.5),
    place(toonMesh(roundedRect(22, 3, 0.8, 9, 0.5), "wood", { outline: 0.6 }), 0, G + 2.5, 0.5),
    place(toonMesh(roundedRect(28, 2.6, 0.8, 9, 0.5), "wood", { outline: 0.6 }), 0, G + 10, 1, { rotZ: 0.72 })
  )];
}

function barrel(): Object3D[] {
  return [group(
    place(toonMesh(sphere(1, 24), "plank"), 0, G + 13, 0, { scale: [10.5, 13, 9] }),
    place(toonMesh(cylinder(9.6, 9.6, 1, 20), "plank", { outline: 0.6 }), 0, G + 25.2, 0),
    ...[5, 21].map(y => place(toonMesh(cylinder(10.1, 10.1, 1.8, 24), "metalDark", { outline: 0.5 }), 0, G + y, 0, { scale: [1, 1, 0.9] }))
  )];
}

function mushrooms(rng: Rng): Object3D[] {
  const items: Object3D[] = [];
  for (let i = 0; i < 3; i += 1) {
    const x = (i - 1) * 7 + rng.range(-1, 1);
    const h = 6 + (i === 1 ? 4 : 0);
    items.push(group(
      place(toonMesh(cylinder(1.6, 2, h, 10), "fungusStem", { outline: 0.6 }), x, G + h / 2, i),
      place(toonMesh(sphere(1, 16), "fungusCap", { outline: 0.6 }), x, G + h, i + 0.5, { scale: [4.5 + (i === 1 ? 1.5 : 0), 3, 4] })
    ));
  }
  return [group(...items)];
}

function well(): Object3D[] {
  return [
    group(
      place(toonMesh(cylinder(1.6, 1.6, 34, 8), "wood"), -14, G + 17, -4),
      place(toonMesh(cylinder(1.6, 1.6, 34, 8), "wood"), 14, G + 17, -4)
    ),
    place(toonMesh(cylinder(15, 16, 14, 24), "stone"), 0, G + 7, 0),
    place(toonMesh(extrude([[-20, 0], [20, 0], [0, 12]], 10, 1.5), "roof"), 0, G + 34, 0)
  ];
}

function grassTuft(rng: Rng): Object3D[] {
  const blades: Object3D[] = [];
  for (let i = 0; i < 6; i += 1) {
    const h = rng.range(7, 13);
    blades.push(place(toonMesh(cone(1.8, h, 8), i % 2 ? "leafDark" : "leaf", { outline: 0.55 }), (i - 2.5) * 2.4, G + h / 2, i * 0.2, { rotZ: (i - 2.5) * 0.18, scale: [1, 1, 0.5] }));
  }
  return [group(...blades)];
}


// ---------- 지역 오브젝트(CL26) ----------

function crystalCluster(rng: Rng): Object3D[] {
  const shards: Object3D[] = [];
  for (let i = 0; i < 5; i += 1) {
    const h = rng.range(14, 30) * (i === 2 ? 1.3 : 1);
    const a = (i - 2) * 0.32 + rng.range(-0.08, 0.08);
    shards.push(place(toonMesh(cone(rng.range(4, 6.5), h, 6), "crystal", { outline: 0.6 }), Math.sin(a) * h * 0.5 + (i - 2) * 3, G + Math.cos(a) * h * 0.5, i % 2, { rotZ: -a }));
  }
  const glow = new Mesh(sphere(1, 18), glowMaterial(ramp("crystal")[0], 0.25));
  place(glow, 0, G + 16, 6, { scale: [22, 16, 1] });
  return [place(toonMesh(sphere(1, 12), "rock"), 0, G + 3, -2, { scale: [16, 5, 6] }), group(...shards), glow];
}

function coral(rng: Rng): Object3D[] {
  const branches: Object3D[] = [];
  const grow = (x: number, y: number, a: number, len: number, depth: number) => {
    const ex = x + Math.sin(a) * len, ey = y + Math.cos(a) * len;
    branches.push(place(toonMesh(capsule(2.6 - depth * 0.6, len, 10), "coral", { outline: 0.6 }), (x + ex) / 2, (y + ey) / 2, depth, { rotZ: -a }));
    if (depth < 2) for (const d of [-0.5, 0.45]) grow(ex, ey, a + d + rng.range(-0.15, 0.15), len * 0.7, depth + 1);
  };
  grow(0, G + 2, rng.range(-0.15, 0.15), 16, 0);
  return [group(...branches)];
}

function toyBlock(rng: Rng): Object3D[] {
  const colors: RampName[] = ["toyPink", "toyYellow", "toyBlue", "toyGreen"];
  const pieces: Object3D[] = [];
  let y = G;
  const start = rng.int(0, 3);
  for (let i = 0; i < 3; i += 1) {
    const s = 22 - i * 4;
    pieces.push(place(toonMesh(roundedRect(s, s, 3.5, s, 1.2), colors[(start + i) % 4]), rng.range(-2, 2), y + s / 2, i));
    pieces.push(place(toonMesh(cylinder(2.6, 2.6, 2, 12), colors[(start + i) % 4], { outline: 0.5 }), -s / 4, y + s + 1, i + 0.5));
    y += s + 1;
  }
  return [group(...pieces)];
}

function pillar(): Object3D[] {
  return [group(
    place(toonMesh(roundedRect(22, 6, 1.5, 22, 0.8), "wall"), 0, G + 3, 0),
    place(toonMesh(cylinder(7, 8, 52, 16), "wall"), 0, G + 32, 0),
    ...[-4, 0, 4].map(x => place(flatMesh(roundedRect(1, 46, 0.4, 0.2, 0), ramp("wall")[2]), x, G + 32, 8.2)),
    place(toonMesh(roundedRect(24, 6, 1.5, 24, 0.8), "wall"), 0, G + 61, 0),
    place(toonMesh(sphere(1, 16), "roof"), 0, G + 68, 0, { scale: [7, 5, 7] })
  )];
}

function streetLamp(): Object3D[] {
  const glow = new Mesh(sphere(1, 18), glowMaterial(ramp("accentYellow")[0], 0.35));
  place(glow, 0, G + 58, 6, { scale: [10, 10, 1] });
  return [
    group(
      place(toonMesh(cylinder(4, 5, 5, 12), "metalDark"), 0, G + 2.5, 0),
      place(toonMesh(cylinder(1.6, 1.8, 52, 10), "metalDark"), 0, G + 28, 0),
      place(toonMesh(sphere(1, 16), "accentYellow"), 0, G + 58, 1, { scale: [5, 6, 5] }),
      place(toonMesh(cone(6, 4, 12), "metalDark", { outline: 0.6 }), 0, G + 65, 1)
    ),
    glow
  ];
}

function cactus(rng: Rng): Object3D[] {
  const h = rng.range(26, 38);
  return [group(
    place(toonMesh(capsule(5, h - 10, 12), "leafDark"), 0, G + h / 2, 0),
    place(toonMesh(capsule(3, 8, 10), "leafDark"), -8, G + h * 0.55, 1, { rotZ: 0.2 }),
    place(toonMesh(capsule(3, 6, 10), "leafDark"), 8, G + h * 0.45, -1, { rotZ: -0.2 }),
    place(toonMesh(sphere(1, 10), "accentPink", { outline: 0.5 }), 1, G + h, 3, { scale: [2.2, 1.6, 2] })
  )];
}

function stall(): Object3D[] {
  const awning: Pt[] = [[-30, 0], [30, 0], [34, -10], [-34, -10]];
  const stripes = [-24, -8, 8, 24].map(x => place(flatMesh(roundedRect(7, 10, 0.5, 0.2, 0), ramp("accentWhite")[1]), x, G + 50, 7.3));
  return [
    group(...[-26, 26].map(x => place(toonMesh(cylinder(1.6, 1.6, 50, 8), "wood"), x, G + 25, -2))),
    place(toonMesh(roundedRect(56, 18, 1.5, 12, 1), "plank"), 0, G + 9, 2),
    group(place(toonMesh(extrude(awning, 6, 1), "awning"), 0, G + 55, 1), ...stripes),
    group(...[-14, 0, 14].map((x, i) => place(toonMesh(sphere(1, 12), (["accentPink", "accentYellow", "accentBlue"] as RampName[])[i], { outline: 0.5 }), x, G + 21, 6, { scale: [4, 3.4, 3] })))
  ];
}

function palm(rng: Rng): Object3D[] {
  const segs: Object3D[] = [];
  let x = 0;
  for (let i = 0; i < 6; i += 1) {
    segs.push(place(toonMesh(cylinder(3.6 - i * 0.25, 4 - i * 0.25, 13, 10), "wood"), x, G + 6.5 + i * 12, 0, { rotZ: -0.08 }));
    x += 1.1;
  }
  const fronds: Object3D[] = [];
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    const len = rng.range(26, 34);
    fronds.push(place(toonMesh(capsule(3.2, len, 10), "leaf"), x + Math.cos(a) * len * 0.45, G + 76 + Math.sin(a) * 6 - Math.abs(Math.cos(a)) * 8, Math.sin(a) * 4, { rotZ: Math.PI / 2 - Math.cos(a) * 1.2, scale: [1, 1, 0.5] }));
  }
  return [group(...segs), group(...fronds)];
}

function seashell(rng: Rng): Object3D[] {
  const ribs: Object3D[] = [];
  for (let i = 0; i < 5; i += 1) {
    const a = (i - 2) * 0.32;
    ribs.push(place(toonMesh(capsule(2.2, 9, 8), i % 2 ? "accentPink" : "accentWhite", { outline: 0.5 }), Math.sin(a) * 6, G + 5 + Math.cos(a) * 4, i * 0.3, { rotZ: -a }));
  }
  // 바닥 받침: 그림 아래 끝을 땅(G)에 붙인다(리액터 발 접지 검사).
  ribs.push(place(toonMesh(sphere(1, 12), "accentWhite", { outline: 0.5 }), 0, G + 1.5, -1, { scale: [8, 1.5, 3] }));
  return [place(group(...ribs), rng.range(-1, 1), 0, 0)];
}

const KINDS = {
  "tree-large": (r: Rng) => tree(r, 150, 52, "leaf"),
  "tree-medium": (r: Rng) => tree(r, 110, 40, "leaf"),
  "tree-dark": (r: Rng) => tree(r, 120, 42, "leafDark"),
  "tree-pine": (r: Rng) => pine(r, 110),
  "bush-small": (r: Rng) => bush(r, 30, "leaf"),
  "bush-large": (r: Rng) => bush(r, 52, "leafDark"),
  "bush-flower-pink": (r: Rng) => bush(r, 40, "leaf", "accentPink"),
  "bush-flower-yellow": (r: Rng) => bush(r, 38, "leafDark", "accentYellow"),
  "flower-yellow": (r: Rng) => flowerClump(r, "accentYellow"),
  "flower-pink": (r: Rng) => flowerClump(r, "accentPink"),
  "flower-blue": (r: Rng) => flowerClump(r, "accentBlue"),
  "flower-white": (r: Rng) => flowerClump(r, "accentWhite"),
  "rock-large": (r: Rng) => rock(r, 40, false),
  "rock-small": (r: Rng) => rock(r, 20, false),
  "rock-mossy": (r: Rng) => rock(r, 32, true),
  "sign-board": () => signpost(false),
  "sign-arrow": () => signpost(true),
  "house-small": () => house(),
  "fence": () => fence(),
  "lantern-post": () => lantern(),
  "log": () => log(),
  "stump": () => stump(),
  "crate": () => crate(),
  "barrel": () => barrel(),
  "mushroom-cluster": (r: Rng) => mushrooms(r),
  "well": () => well(),
  "grass-tuft": (r: Rng) => grassTuft(r),
  "crystal-cluster": (r: Rng) => crystalCluster(r),
  "coral": (r: Rng) => coral(r),
  "toy-block": (r: Rng) => toyBlock(r),
  "pillar": () => pillar(),
  "street-lamp": () => streetLamp(),
  "cactus": (r: Rng) => cactus(r),
  "stall": () => stall(),
  "palm": (r: Rng) => palm(r),
  "seashell": (r: Rng) => seashell(r)
} satisfies Record<string, (rng: Rng) => Object3D[]>;

export const OBJECT_KINDS = Object.keys(KINDS) as (keyof typeof KINDS)[];

export const objectRecipes: Recipe[] = [{
  id: "object.forest", version: 1, category: "object",
  plan: (job: Job, { rng }) => {
    const kind = param<keyof typeof KINDS>(job, "kind", "bush-small");
    const make = KINDS[kind];
    if (!make) throw new Error(`${job.name}: 오브젝트 종류 ${kind}`);
    return [footShot(job.name, make(rng), { part: "object", kind, anchor: "bottom" })];
  }
}];
