// 몹 체형 계열 레시피(계획 6.7): 둥근 젤리(blob)·껍데기 연체(shell)·갓 균류(fungus)·네발 짐승(beast)·
// 날개 비행체(winged)·인형(doll). 크기·색·눈·장식이 변수다.
//
// 출력
// - 부위: mob-parts-v1 칸(body·head·eyes·mouth·decorTop·decorBack)의 pivot을 origin으로 쓴다. 그림이 칸보다 크면
//   pivot은 그대로 두고 여백만 늘린다. 템플릿에 없는 부위(다리·앞 날개)와 깜박임 눈은 확장 부위다.
// - 전신(full): 같은 부위를 bones 위치에 놓고 그린 발 기준점 frame. visual index의 actor 기본 그림이다.
// - 리그 단위 1당 1x px = unitScale(몹마다 다름). bones·joints는 리그 단위(y 아래)로 catalog에 기록한다.
//
// 원작 모사 금지: 체형 계열과 역할만 쓴다. 특정 원작 몹의 색·무늬·표정 조합을 재현하지 않는다.
import { Group, type Object3D } from "three";
import { blush, eyePair, mouth, type EyeStyle, type MouthStyle } from "../core/face.ts";
import { fitShot, footShot, partShot } from "../core/frame.ts";
import type { Rng } from "../core/rng.ts";
import { capsule, cone, cylinder, extrude, ribbon, sphere, sphereCap, torus, type Pt } from "../core/shapes.ts";
import { MOB, partFrame } from "../core/templates.ts";
import { OUTLINE_WIDTH, flatMesh, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";
import { param, type Job, type Recipe, type Shot } from "../core/types.ts";

type PartName = "body" | "head" | "eyes" | "eyesBlink" | "mouth" | "decorTop" | "decorBack"
  | "legFrontNear" | "legFrontFar" | "legHindNear" | "legHindFar" | "wingFront";

const TEMPLATE_CELL: Partial<Record<PartName, string>> = {
  body: "body", head: "head", eyes: "eyes", eyesBlink: "eyes", mouth: "mouth", decorTop: "decorTop", decorBack: "decorBack"
};

/** 전신 합성 순서(뒤 → 앞) */
const ORDER: PartName[] = ["decorBack", "legFrontFar", "legHindFar", "body", "legFrontNear", "legHindNear", "head", "eyes", "mouth", "decorTop", "wingFront"];

interface Design {
  /** 부위 pivot 위치(리그 단위, root 기준, y 아래) */
  bones: Partial<Record<PartName, [number, number]>>;
  /** 부위 그림(pivot 기준, 리그 단위, y 위) */
  parts: Partial<Record<PartName, () => Object3D>>;
  unitScale: number;
}

interface Look {
  main: RampName;
  accent: RampName;
  eyeStyle: EyeStyle;
  eyeSize: number;
  mouthStyle: MouthStyle;
  ornament: boolean;
  size: number;
}

function lookOf(job: Job, rng: Rng, defaults: Partial<Look>): Look {
  return {
    main: param(job, "main", defaults.main ?? "pebble"),
    accent: param(job, "accent", defaults.accent ?? "moss"),
    eyeStyle: param(job, "eyeStyle", defaults.eyeStyle ?? rng.pick<EyeStyle>(["round", "tall", "sparkle"])),
    eyeSize: param(job, "eyeSize", defaults.eyeSize ?? rng.range(0.95, 1.15)),
    mouthStyle: param(job, "mouthStyle", defaults.mouthStyle ?? rng.pick<MouthStyle>(["smile", "open", "cat"])),
    ornament: param(job, "ornament", defaults.ornament ?? true),
    size: param(job, "size", defaults.size ?? 1)
  };
}

/** 몸 아래 끝 높이(리그 단위). 외곽선까지 포함한 그림 아래 끝이 발 기준점에 닿게 한다. */
const groundOf = (unitScale: number) => OUTLINE_WIDTH / unitScale;

function stub(x: number, ground: number, r: number, h: number, rampName: RampName, z: number): Object3D {
  // 짧은 발: 아래가 ground에 닿는 타원체
  return place(toonMesh(sphere(1, 18), rampName), x, ground + h, z, { scale: [r, h, r * 0.9] });
}

function sprout(rng: Rng, x: number, y: number, z: number, tilt: number): Object3D {
  const stem = place(toonMesh(cylinder(0.7, 0.9, 7, 8), "leafDark"), 0, 3.5, 0);
  const leaves: Object3D[] = [];
  for (let i = 0; i < 3; i += 1) {
    const a = -0.9 + i * 0.9 + rng.range(-0.1, 0.1);
    leaves.push(place(toonMesh(sphere(1, 14), "moss"), Math.sin(a) * 2.6, 7.2 + Math.cos(a) * 2.2, 0.3 * i, { scale: [2.3, 1.7, 0.9], rotZ: -a }));
  }
  return place(group(stem, ...leaves), x, y, z, { rotZ: tilt });
}

// ---------- 계열별 설계 ----------

function blob(job: Job, rng: Rng): Design {
  const look = lookOf(job, rng, { main: "pebble", accent: "moss" });
  const unitScale = 0.78 * look.size;
  const g = groundOf(unitScale);
  const rx = rng.range(23, 26);
  const ry = rng.range(22, 25);
  const cy = g + 3 + ry;
  const top = cy + ry;
  const mossBumps = Array.from({ length: 9 }, (_, i) => {
    const a = Math.PI * (0.18 + 0.64 * (i / 8)) + rng.range(-0.05, 0.05);
    return { a, r: rng.range(5.5, 8.5), lift: rng.range(-1, 2) };
  });
  return {
    unitScale,
    bones: { body: [0, 0], head: [0, -28], eyes: [-11, -Math.round(cy + 4)], eyesBlink: [-11, -Math.round(cy + 4)], mouth: [-15, -Math.round(cy - 5)], decorTop: [0, -Math.round(top - 8)], decorBack: [16, -Math.round(cy + 6)] },
    parts: {
      body: () => group(
        stub(-10, g, 6.5, 4.5, look.main, 6),
        stub(9, g, 6.5, 4.5, look.main, -6),
        place(toonMesh(sphere(1, 36), look.main), 0, cy, 0, { scale: [rx, ry, rx * 0.8] }),
        place(flatMesh(sphere(1, 16), ramp(look.main)[0]), -rx * 0.55, cy + ry * 0.35, rx * 0.62, { scale: [3.2, 2.0, 0.3], rotZ: 0.5 })
      ),
      eyes: () => eyePair(9.5, { size: look.eyeSize * 1.15, style: look.eyeStyle }),
      eyesBlink: () => eyePair(9.5, { size: look.eyeSize * 1.15, style: look.eyeStyle }, true),
      mouth: () => mouth(look.mouthStyle, 1.1),
      decorTop: () => {
        // 몸 윗면을 따라 붙은 이끼 방석 + 새싹. pivot은 이끼 아래 가운데다.
        const base = top - 8;
        const bumps = mossBumps.map(({ a, r, lift }, i) =>
          place(toonMesh(sphere(1, 20), look.accent), Math.cos(a) * (rx - 3), cy + Math.sin(a) * (ry - 3) - base + lift, 4 + (i % 3) * 2, { scale: [r, r * 0.8, r * 0.9] }));
        const extras = look.ornament ? [sprout(rng.fork("s1"), -10, 10, 8, 0.3), sprout(rng.fork("s2"), 11, 9, 6, -0.35)] : [];
        return group(...bumps, ...extras);
      },
      decorBack: look.ornament ? () => place(toonMesh(sphere(1, 16), look.accent), 0, 0, -6, { scale: [5, 4, 4] }) : undefined
    }
  };
}

function beast(job: Job, rng: Rng): Design {
  const look = lookOf(job, rng, { main: "furAcorn", accent: "acornCap", eyeStyle: "round", mouthStyle: "smile" });
  const unitScale = 0.74 * look.size;
  const g = groundOf(unitScale);
  const hip = g + 11;
  const leg = (near: boolean) => () => group(
    place(toonMesh(capsule(3.6, Math.max(0.5, hip - g - 6.5), 12), near ? look.main : look.main), 0, -(hip - g) / 2 + 0.5, 0),
    place(toonMesh(sphere(1, 14), near ? look.main : look.main), -1.2, -(hip - g) + 2.4, 0.5, { scale: [4.4, 2.4, 3.6] })
  );
  const tailCurl: [number, number, number][] = [[0, 0, 6.5], [3, 7, 8], [5, 15, 9], [3, 23, 9], [-2, 28, 7.5], [-7, 26, 6], [-8, 20.5, 4.6]];
  return {
    unitScale,
    bones: {
      body: [0, 0], head: [-14, -26], eyes: [-21, -37], eyesBlink: [-21, -37], mouth: [-30, -29], decorTop: [-16, -42], decorBack: [21, -24],
      legFrontNear: [-9, -Math.round(hip)], legFrontFar: [-5, -Math.round(hip)], legHindNear: [14, -Math.round(hip)], legHindFar: [18, -Math.round(hip)]
    },
    parts: {
      body: () => group(
        place(toonMesh(sphere(1, 32), look.main), 4, hip + 8, 0, { scale: [19, 12.5, 12] }),
        place(toonMesh(sphere(1, 20), "cream"), -8, hip + 5, 6, { scale: [8.5, 8, 7] })
      ),
      legFrontNear: leg(true), legFrontFar: leg(false), legHindNear: leg(true), legHindFar: leg(false),
      head: () => group(
        place(toonMesh(sphere(1, 18), look.main), 9, 23, -4, { scale: [4, 6, 3] }),
        place(toonMesh(sphere(1, 32), look.main), 0, 13, 0, { scale: [14, 13.5, 12.5] }),
        place(toonMesh(sphere(1, 22), "cream"), -10, 7.5, 6, { scale: [8.5, 6.5, 6.5] }),
        place(toonMesh(sphere(1, 12), "eye"), -17.5, 9, 9, { scale: [2.6, 2.1, 2] })
      ),
      eyes: () => eyePair(7.5, { size: look.eyeSize * 1.05, style: look.eyeStyle }),
      eyesBlink: () => eyePair(7.5, { size: look.eyeSize * 1.05, style: look.eyeStyle }, true),
      mouth: () => mouth(look.mouthStyle, 0.85),
      decorTop: () => {
        // 도토리 투구: 머리 위 둥근 덮개 + 테 + 꼭지
        const capR = 15.5;
        const cap = place(toonMesh(sphereCap(16, 1.45, 32), look.accent, { doubleSide: true }), 0, 0, 0, { scale: [1, 0.85, 1] });
        const rim = place(toonMesh(torus(15.6, 1.7), "wood"), 0, 0.6, 0, { rotX: Math.PI / 2 });
        const stem: Pt[] = [[0, 0], [0.5, 3], [2.5, 6.5], [5.5, 8]];
        const stalk = place(toonMesh(ribbon(stem, [3.2, 3, 2.6, 2.2], 2.6, 0.6), "wood"), -1, 12.5, 0);
        return place(group(cap, rim, stalk), 3, 0, 0, { rotZ: -0.25 });
      },
      decorBack: () => group(...tailCurl.map(([x, y, r], i) =>
        place(toonMesh(sphere(1, 20), i < 2 ? "cream" : look.main), x, y, -2 - i * 0.6, { scale: [r, r, r * 0.8] })))
    }
  };
}

function petalGeometry(length: number, width: number) {
  const pts: Pt[] = [];
  const n = 20;
  for (let i = 0; i <= n; i += 1) {
    const t = i / n;
    const y = t * length;
    const w = Math.sin(Math.PI * Math.pow(t, 0.8)) * width * (t > 0.85 ? 1 - (t - 0.85) * 1.6 : 1);
    pts.push([w / 2, y]);
  }
  pts.push([0, length * 0.9]); // 끝 홈
  for (let i = n; i >= 0; i -= 1) {
    const t = i / n;
    const y = t * length;
    const w = Math.sin(Math.PI * Math.pow(t, 0.8)) * width * (t > 0.85 ? 1 - (t - 0.85) * 1.6 : 1);
    pts.push([-w / 2, y]);
  }
  return extrude(pts, 1.6, 0.7);
}

function winged(job: Job, rng: Rng): Design {
  const look = lookOf(job, rng, { main: "petalBody", accent: "petal", mouthStyle: "smile", eyeStyle: "sparkle" });
  const unitScale = 0.76 * look.size;
  const g = groundOf(unitScale);
  const cy = g + 4 + 20;
  const petal = (length: number, width: number, angle: number, z: number, x = 0, y = 0) =>
    place(toonMesh(petalGeometry(length, width), look.accent), x, y, z, { rotZ: angle });
  return {
    unitScale,
    bones: { body: [0, 0], head: [0, -28], eyes: [-9, -Math.round(cy + 3)], eyesBlink: [-9, -Math.round(cy + 3)], mouth: [-12, -Math.round(cy - 4)], decorTop: [-3, -Math.round(cy + 18)], decorBack: [9, -Math.round(cy + 10)], wingFront: [12, -Math.round(cy + 2)] },
    parts: {
      body: () => group(
        place(toonMesh(capsule(1.9, 3.5, 10), "wood"), -6, g + 3.6, 5),
        place(toonMesh(capsule(1.9, 3.5, 10), "wood"), 4, g + 3.6, -5),
        place(toonMesh(sphere(1, 36), look.main), 0, cy, 0, { scale: [19, 20, 16] }),
        place(blush(3.2, 2.1), -16.5, cy - 4, 9),
        place(blush(3.2, 2.1), -4, cy - 5.5, 15.5)
      ),
      eyes: () => eyePair(9.5, { size: look.eyeSize * 1.1, style: look.eyeStyle }),
      eyesBlink: () => eyePair(9.5, { size: look.eyeSize * 1.1, style: look.eyeStyle }, true),
      mouth: () => mouth(look.mouthStyle, 0.8),
      decorTop: () => {
        const antenna = (x: number, lean: number, z: number) => group(
          place(toonMesh(ribbon([[0, 0], [lean * 0.4, 5], [lean, 10]], [1.1, 1.0, 0.9], 1, 0.3), "wood"), x, 0, z),
          place(toonMesh(sphere(1, 14), "accentYellow"), x + lean, 10.5, z, { scale: [2.2, 1.8, 1.8] })
        );
        return group(antenna(-3, -4, 2), antenna(5, 1.5, -2));
      },
      decorBack: () => group(petal(17, 12, -0.55, -3, 0, 0), petal(14, 10, -1.2, -4, 2, -3)),
      wingFront: look.ornament ? () => petal(11, 8, -1.9, 2, 0, 0) : undefined
    }
  };
}

function shell(job: Job, rng: Rng): Design {
  const look = lookOf(job, rng, { main: "slug", accent: "shellSpiral", eyeStyle: "round", mouthStyle: "smile" });
  const unitScale = 0.72 * look.size;
  const g = groundOf(unitScale);
  return {
    unitScale,
    bones: { body: [0, 0], head: [-16, -12], eyes: [-21, -27], eyesBlink: [-21, -27], mouth: [-25, -17], decorBack: [6, -14] },
    parts: {
      body: () => place(toonMesh(capsule(6.5, 32, 16), look.main), 2, g + 6.5, 0, { rotZ: Math.PI / 2 }),
      head: () => group(
        place(toonMesh(capsule(1.2, 7, 8), look.main), -2, 13, 2, { rotZ: 0.3 }),
        place(toonMesh(sphere(1, 12), look.main), -4, 17.5, 2, { scale: [2.2, 2.2, 2.2] }),
        place(toonMesh(sphere(1, 26), look.main), 0, 4, 0, { scale: [9, 9.5, 8.5] })
      ),
      eyes: () => eyePair(6, { size: look.eyeSize * 0.9, style: look.eyeStyle }),
      eyesBlink: () => eyePair(6, { size: look.eyeSize * 0.9, style: look.eyeStyle }, true),
      mouth: () => mouth(look.mouthStyle, 0.8),
      decorBack: () => {
        const turns: Object3D[] = [place(toonMesh(sphere(1, 32), look.accent), 0, 0, 0, { scale: [16, 16, 11] })];
        const spiral: Pt[] = [];
        for (let i = 0; i <= 40; i += 1) {
          const t = i / 40;
          const a = t * Math.PI * 3.2;
          const r = 13 * (1 - t * 0.85);
          spiral.push([Math.cos(a) * r, Math.sin(a) * r]);
        }
        turns.push(place(flatMesh(ribbon(spiral, spiral.map((_, i) => 1.5 - i * 0.02), 0.4, 0), ramp(look.accent)[2]), 0, 0, 11.2));
        if (look.ornament) turns.push(sprout(rng.fork("shell"), 2, 13, 2, -0.2));
        return place(group(...turns), 0, 2, 0);
      }
    }
  };
}

function fungus(job: Job, rng: Rng): Design {
  const look = lookOf(job, rng, { main: "fungusStem", accent: "fungusCap", eyeStyle: "tall", mouthStyle: "open" });
  const unitScale = 0.74 * look.size;
  const g = groundOf(unitScale);
  const spots = Array.from({ length: 5 }, (_, i) => ({ x: -16 + i * 8 + rng.range(-2, 2), y: rng.range(5, 12), r: rng.range(2.2, 3.6) }));
  return {
    unitScale,
    bones: { body: [0, 0], head: [0, -28], eyes: [-8, -19], eyesBlink: [-8, -19], mouth: [-11, -11], decorTop: [2, -52] },
    parts: {
      body: () => group(
        stub(-8, g, 5.5, 3.6, look.main, 5),
        stub(7, g, 5.5, 3.6, look.main, -5),
        place(toonMesh(cylinder(11, 13.5, 24, 28), look.main), 0, g + 3 + 12, 0)
      ),
      head: () => group(
        place(toonMesh(sphereCap(25, 1.7, 36), look.accent, { doubleSide: true }), 0, -2, 0, { scale: [1, 0.78, 0.9] }),
        ...spots.map(s => place(flatMesh(sphere(1, 14), ramp("accentWhite")[1]), s.x, s.y, 21 - Math.abs(s.x) * 0.25, { scale: [s.r, s.r * 0.8, 0.3] }))
      ),
      eyes: () => eyePair(8.5, { size: look.eyeSize, style: look.eyeStyle }),
      eyesBlink: () => eyePair(8.5, { size: look.eyeSize, style: look.eyeStyle }, true),
      mouth: () => mouth(look.mouthStyle, 0.9),
      decorTop: look.ornament ? () => sprout(rng.fork("cap"), 0, 0, 0, 0.15) : undefined
    }
  };
}

function doll(job: Job, rng: Rng): Design {
  const look = lookOf(job, rng, { main: "dollCloth", accent: "hairAuburn", eyeStyle: "button", mouthStyle: "flat" });
  const unitScale = 0.74 * look.size;
  const g = groundOf(unitScale);
  return {
    unitScale,
    bones: { body: [0, 0], head: [0, -26], eyes: [-6, -42], eyesBlink: [-6, -42], mouth: [-9, -35], decorTop: [3, -56], decorBack: [10, -38] },
    parts: {
      body: () => group(
        place(toonMesh(cylinder(1.8, 2.2, 6, 10), "clothCream"), -5, g + 3, 3),
        place(toonMesh(cylinder(1.8, 2.2, 6, 10), "clothCream"), 4, g + 3, -3),
        place(toonMesh(cone(14, 22, 28), look.main), 0, g + 5 + 11, 0),
        place(toonMesh(capsule(2.6, 7, 10), look.main), -9, g + 17, 4, { rotZ: -0.5 })
      ),
      head: () => group(
        place(toonMesh(sphere(1, 32), "skin1"), 0, 14, 0, { scale: [15, 14, 13] }),
        ...[-12, -6, 0, 6, 12].map((x, i) => place(toonMesh(sphere(1, 16), look.accent), x, 25 - Math.abs(x) * 0.35, -2 - (i % 2), { scale: [5.2, 4.6, 5] })),
        place(toonMesh(capsule(3.4, 12, 10), look.accent), 13, 10, -4, { rotZ: 0.2 })
      ),
      eyes: () => eyePair(9, { size: look.eyeSize, style: look.eyeStyle }),
      eyesBlink: () => eyePair(9, { size: look.eyeSize, style: look.eyeStyle }, true),
      mouth: () => mouth(look.mouthStyle, 0.9),
      decorTop: look.ornament ? () => group(
        place(toonMesh(sphere(1, 16), "accentPink"), -4, 0, 0, { scale: [4.5, 3, 2.5], rotZ: 0.4 }),
        place(toonMesh(sphere(1, 16), "accentPink"), 4, 0, 0, { scale: [4.5, 3, 2.5], rotZ: -0.4 }),
        place(toonMesh(sphere(1, 12), "accentPink"), 0, 0, 1.5, { scale: [1.8, 1.8, 1.8] })
      ) : undefined,
      decorBack: () => place(toonMesh(capsule(3, 10, 10), look.accent), 0, -6, -3, { rotZ: -0.25 })
    }
  };
}

const FAMILIES = { blob, beast, winged, shell, fungus, doll } as const;
export type MobFamily = keyof typeof FAMILIES;

function planMob(family: MobFamily) {
  return (job: Job, ctx: { rng: Rng }): Shot[] => {
    const design = FAMILIES[family](job, ctx.rng);
    const s = design.unitScale;
    const shots: Shot[] = [];
    const names = Object.keys(design.parts).filter(name => design.parts[name as PartName]) as PartName[];
    const scaled = (object: Object3D) => { const g = new Group(); g.scale.setScalar(s); g.add(object); return g; };
    const bonesOut: Record<string, [number, number]> = {};
    for (const name of names) {
      const bone = design.bones[name];
      if (!bone) throw new Error(`${job.name}: ${name} 뼈 위치가 없다`);
      bonesOut[name] = bone;
    }
    for (const name of names) {
      const object = scaled(design.parts[name]!());
      const cell = TEMPLATE_CELL[name];
      const meta = { part: name, unitScale: s, bone: design.bones[name] };
      if (cell) {
        shots.push(partShot(`${job.name}/${name}`, partFrame(MOB, cell, s), [object], meta));
      } else {
        // 확장 부위: pivot(뼈 위치)이 origin이다. 템플릿 칸이 없으므로 그림 경계로 크기를 정한다.
        shots.push(fitShot(`${job.name}/${name}`, [object], meta));
      }
    }
    // 전신: 부위를 뼈 위치에 놓고 뒤 → 앞 순서로 layer를 나눠 그린다.
    const layers: Object3D[] = [];
    for (const name of ORDER) {
      if (name === "eyesBlink" || !design.parts[name]) continue;
      const [bx, by] = design.bones[name]!;
      layers.push(scaled(place(design.parts[name]!(), bx, -by, 0)));
    }
    shots.push(footShot(`${job.name}/full`, layers, { part: "full", unitScale: s, bones: bonesOut, order: ORDER.filter(n => design.parts[n]) }));
    return shots;
  };
}

export const mobRecipes: Recipe[] = (Object.keys(FAMILIES) as MobFamily[]).map(family => ({
  id: `mob.${family}`,
  version: 1,
  category: "mob" as const,
  plan: planMob(family)
}));
