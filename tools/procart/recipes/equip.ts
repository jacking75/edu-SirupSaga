// 장비 레시피(계획 6.7): 슬롯별 형태(상의·하의·신발·장갑·모자·망토)와 무기 14종.
//
// - 의상 부위는 humanoid-parts-v1 칸 pivot을 origin으로 써서 몸 부위 위에 그대로 겹친다(같은 뼈·같은 pivot).
//   몸보다 조금 큰 껍질이라 남녀 몸 모두를 덮는다.
// - 무기는 낱개 그림이고 origin이 손잡이(손 뼈에 붙는 점)다. 날·머리는 위(-y, 이미지 위쪽)를 향한다.
//   meta.tip은 손잡이 기준 끝점(1x px, y 아래)이다.
import { Group, type Object3D } from "three";
import { fitShot, partShot } from "../core/frame.ts";
import { capsule, cone, cylinder, extrude, ribbon, roundedRect, sphere, sphereCap, torus, type Pt } from "../core/shapes.ts";
import { HUMANOID, partFrame } from "../core/templates.ts";
import { flatMesh, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";
import { param, type Job, type Recipe, type Shot } from "../core/types.ts";
import { HEAD_CENTER, HEAD_R, SOLE, bodyShape } from "./avatar-body.ts";

const FIT = { torsoRx: 7.8, pelvisRx: 8.0, armR: 2.75, legR: 3.25 };
void bodyShape;

// ---------- 의상 도형(pivot 기준) ----------

export interface CoatLook { main: RampName; trim: RampName; sleeves: "short" | "long" | "none"; hem: number; belt: boolean; apron?: RampName; collar: boolean }

export function coatTorso(look: CoatLook): Object3D[] {
  const shell = group(
    place(toonMesh(cylinder(FIT.torsoRx + 0.6, FIT.torsoRx + 1.8, 7 + look.hem, 24), look.main), 0, (1 - look.hem) / 2 + 0.5, 0, { scale: [1, 1, 0.76] }),
    place(toonMesh(sphere(1, 28), look.main), 0, 6.6, 0, { scale: [FIT.torsoRx + 1.1, 8.4, 6.4] })
  );
  const layers: Object3D[] = [shell];
  const details: Object3D[] = [];
  if (look.collar) {
    const v: Pt[] = [[-4.2, 0], [4.2, 0], [0, -4.6]];
    details.push(place(toonMesh(extrude(v, 0.6, 0.3), look.trim, { outline: 0.5 }), -1.2, 14.2, 6.2));
  }
  if (look.belt) {
    details.push(place(toonMesh(cylinder(FIT.torsoRx + 1.5, FIT.torsoRx + 1.6, 2.2, 24), "leather", { outline: 0.6 }), 0, 1.4, 0, { scale: [1, 1, 0.8] }));
    details.push(place(toonMesh(roundedRect(2.6, 2.6, 0.5, 0.8, 0.3), "gold", { outline: 0.5 }), -3.5, 1.4, 6.8));
  }
  if (look.apron) {
    const apron: Pt[] = [[-5.5, 9], [5.5, 9], [6.5, -look.hem - 2], [-6.5, -look.hem - 2]];
    details.push(place(toonMesh(extrude(apron, 0.8, 0.4), look.apron, { outline: 0.6 }), -1.5, 0, 7.2));
  }
  if (details.length > 0) layers.push(group(...details));
  return layers;
}

export function coatSleeve(look: CoatLook): Object3D | undefined {
  if (look.sleeves === "none") return undefined;
  const length = look.sleeves === "short" ? 5.5 : 10.5;
  const r = FIT.armR + 0.8;
  return group(
    place(toonMesh(capsule(r, Math.max(0.5, length - r), 14), look.main), 0, -length / 2 + 0.6, 0),
    place(toonMesh(torus(r - 0.2, 0.75), look.trim, { outline: 0.5 }), 0, -length + 0.8, 0, { rotX: Math.PI / 2 })
  );
}

export interface PantsLook { main: RampName; length: "shorts" | "long"; trim?: RampName }

export function pantsPelvis(look: PantsLook): Object3D {
  return group(
    place(toonMesh(sphere(1, 26), look.main), 0, 3.6, 0, { scale: [FIT.pelvisRx + 1, 7, 6.2] }),
    place(toonMesh(cylinder(FIT.pelvisRx + 0.6, FIT.pelvisRx + 0.6, 2, 24), look.trim ?? look.main, { outline: 0.5 }), 0, 9, 0, { scale: [1, 1, 0.78] })
  );
}

export function pantsLeg(look: PantsLook): Object3D {
  const length = look.length === "shorts" ? 8.5 : 15.5;
  const r = FIT.legR + 0.75;
  return place(toonMesh(capsule(r, Math.max(0.5, length - r), 14), look.main), 0, -length / 2 + 0.8, 0);
}

export interface ShoesLook { main: RampName; height: number; sole: RampName }

export function shoe(look: ShoesLook): Object3D {
  return group(
    place(toonMesh(cylinder(FIT.legR + 0.95, FIT.legR + 1.1, look.height, 16), look.main), 0, SOLE + 2 + look.height / 2, 0),
    place(toonMesh(sphere(1, 20), look.main), -1.8, SOLE + 2.6, 0.5, { scale: [5.2, 2.9, 3.9] }),
    place(toonMesh(cylinder(4.8, 4.8, 1.1, 18), look.sole, { outline: 0.5 }), -1.6, SOLE + 0.55, 0.5, { scale: [1.12, 1, 0.8] })
  );
}

export interface GlovesLook { main: RampName; cuff: RampName }

export function glove(look: GlovesLook): Object3D {
  return group(
    place(toonMesh(cylinder(2.9, 3.1, 2.6, 14), look.cuff), 0, -0.4, 0),
    place(toonMesh(sphere(1, 18), look.main), -0.4, -2.9, 0, { scale: [3.7, 3.8, 3.5] }),
    place(toonMesh(sphere(1, 12), look.main), -3.0, -2.0, 1.2, { scale: [1.6, 1.9, 1.4] })
  );
}

export interface CapLook { main: RampName; trim: RampName; style: "beret" | "hat" | "bandana" | "hood" }

/** 머리 pivot 기준. 앞머리를 일부 가린다(meta.hidesHair) */
export function cap(look: CapLook): Object3D[] {
  const [cx, cy] = HEAD_CENTER;
  const r = HEAD_R + 1.6;
  switch (look.style) {
    case "hat":
      return [
        place(toonMesh(cylinder(r + 7, r + 7, 1.6, 36), look.trim), cx + 1, cy + 6, 0, { rotZ: -0.12, scale: [1, 1, 0.6] }),
        group(
          place(toonMesh(sphereCap(r - 1.5, 1.35, 32), look.main, { doubleSide: true }), cx + 1, cy + 5, 0, { rotZ: -0.12, scale: [1, 1.1, 1] }),
          place(toonMesh(cylinder(r - 2.6, r - 2.4, 2.4, 32), look.trim, { outline: 0.5 }), cx + 1.2, cy + 7.6, 0, { rotZ: -0.12 })
        )
      ];
    case "bandana":
      return [group(
        place(toonMesh(sphereCap(r - 0.6, 1.2, 32), look.main, { doubleSide: true }), cx + 1, cy + 0.5, 0, { rotZ: -0.45 }),
        place(toonMesh(sphere(1, 14), look.main), cx + 16, cy - 2, -2, { scale: [3, 2.2, 2] }),
        place(toonMesh(capsule(1.6, 5, 10), look.main), cx + 18, cy - 6, -2, { rotZ: -0.5 })
      )];
    case "hood":
      return [place(toonMesh(sphereCap(r + 0.8, 1.85, 32), look.main, { doubleSide: true }), cx + 2.5, cy, 0, { rotZ: -0.75 })];
    case "beret":
    default:
      return [group(
        place(toonMesh(sphere(1, 30), look.main), cx + 2, cy + 11, 0, { rotZ: -0.25, scale: [r + 1, 7.5, r * 0.9] }),
        place(toonMesh(torus(r - 2, 1.4), look.trim, { outline: 0.5 }), cx + 1.5, cy + 7.5, 0, { rotX: Math.PI / 2 - 0.3 }),
        place(toonMesh(sphere(1, 10), look.trim), cx + 3, cy + 18.6, 0, { scale: [1.6, 1.6, 1.6] })
      )];
  }
}

export interface CapeLook { main: RampName; inner: RampName; length: number }

/** 몸통 pivot 기준, 몸 뒤에 걸치는 망토 */
export function cape(look: CapeLook): Object3D[] {
  const pts: Pt[] = [[-3, 14], [7, 14], [13, -look.length * 0.5], [12, -look.length], [2, -look.length - 2], [-4, -look.length * 0.6]];
  return [
    place(toonMesh(extrude(pts, 1.2, 0.6), look.inner), 1, 0, -7.5),
    place(toonMesh(extrude([[-4, 14.5], [8, 14.5], [6, 10], [-3, 10]], 1.4, 0.6), look.main), 0.5, 0, 6)
  ];
}

// ---------- 무기(손잡이 기준, 위가 날) ----------

export const WEAPON_TYPES = [
  "oneHandedSword", "oneHandedAxe", "oneHandedBlunt", "dagger", "wand", "staff", "twoHandedSword",
  "twoHandedAxe", "twoHandedBlunt", "spear", "polearm", "bow", "crossbow", "claw"
] as const;
export type WeaponType = typeof WEAPON_TYPES[number];

export interface WeaponLook { metal: RampName; grip: RampName; accent: RampName }

function handle(length: number, look: WeaponLook, r = 1.1): Object3D {
  return group(
    place(toonMesh(cylinder(r, r, length, 10), look.grip), 0, 0, 0),
    place(toonMesh(sphere(1, 10), look.accent), 0, -length / 2 - 0.8, 0, { scale: [r + 0.6, r + 0.6, r + 0.6] })
  );
}

function blade(length: number, width: number, look: WeaponLook, tipSharp = 0.7): Object3D {
  const pts: Pt[] = [[-width / 2, 0], [width / 2, 0], [width / 2, length - width * tipSharp], [0, length], [-width / 2, length - width * tipSharp]];
  return group(
    toonMesh(extrude(pts, 1.1, 0.45), look.metal),
    place(flatMesh(extrude([[-0.35, 1], [0.35, 1], [0.35, length - width], [-0.35, length - width]], 0.2, 0), ramp(look.metal)[0]), -width * 0.18, 0, 1.2)
  );
}

export function weapon(type: WeaponType, look: WeaponLook): { object: Object3D; tip: [number, number] } {
  const g = new Group();
  let tip: [number, number] = [0, 0];
  const add = (...objects: Object3D[]) => objects.forEach(o => g.add(o));
  switch (type) {
    case "oneHandedSword":
      add(handle(6, look), place(toonMesh(roundedRect(9, 2, 0.8, 2, 0.5), look.accent), 0, 3.6, 0), place(blade(22, 4.2, look), 0, 4.5, 0));
      tip = [0, -27]; break;
    case "twoHandedSword":
      add(handle(10, look), place(toonMesh(roundedRect(13, 2.4, 1, 2.2, 0.5), look.accent), 0, 5.8, 0), place(blade(32, 6, look), 0, 7, 0));
      tip = [0, -39]; break;
    case "dagger":
      add(handle(5, look), place(toonMesh(roundedRect(6, 1.6, 0.6, 1.8, 0.4), look.accent), 0, 3, 0), place(blade(12, 3.4, look, 1), 0, 3.8, 0));
      tip = [0, -16]; break;
    case "oneHandedAxe":
    case "twoHandedAxe": {
      const big = type === "twoHandedAxe";
      const shaft = big ? 34 : 22;
      add(place(toonMesh(cylinder(1.1, 1.2, shaft, 10), "wood"), 0, shaft / 2 - 4, 0));
      const headPts: Pt[] = big
        ? [[0, -6], [10, -10], [13, 0], [10, 10], [0, 6]]
        : [[0, -4], [7, -7], [9, 0], [7, 7], [0, 4]];
      add(place(toonMesh(extrude(headPts, 1.4, 0.5), look.metal), -1, shaft - 9, 0, { scale: [-1, 1, 1] }));
      if (big) add(place(toonMesh(extrude(headPts, 1.4, 0.5), look.metal), 1, shaft - 9, -0.5, { scale: [0.55, 0.7, 1] }));
      tip = [0, -(shaft - 2)]; break;
    }
    case "oneHandedBlunt":
    case "twoHandedBlunt": {
      const big = type === "twoHandedBlunt";
      const shaft = big ? 30 : 18;
      add(place(toonMesh(cylinder(1.1, 1.3, shaft, 10), "wood"), 0, shaft / 2 - 4, 0));
      if (big) {
        add(place(toonMesh(roundedRect(16, 9, 2.4, 8, 1), look.metal), 0, shaft - 2, 0));
        add(place(toonMesh(roundedRect(17, 2, 0.8, 8.6, 0.4), look.accent, { outline: 0.5 }), 0, shaft - 2, 0.2));
      } else {
        add(place(toonMesh(sphere(1, 22), look.metal), 0, shaft - 1, 0, { scale: [5, 5, 5] }));
        for (const [x, y] of [[-5, 0], [5, 0], [0, 5], [-3.5, 3.5], [3.5, 3.5]] as Pt[]) {
          add(place(toonMesh(cone(1.4, 3, 8), look.metal, { outline: 0.5 }), x * 1.05, shaft - 1 + y * 1.05, 2, { rotZ: Math.atan2(-x, y) }));
        }
      }
      tip = [0, -(shaft + 4)]; break;
    }
    case "wand":
      add(place(toonMesh(cylinder(0.9, 1.3, 18, 10), "wood"), 0, 5, 0));
      add(place(toonMesh(sphere(1, 20), look.accent), 0, 15.5, 0, { scale: [2.8, 3.4, 2.8] }));
      add(place(toonMesh(torus(2.8, 0.7), look.metal, { outline: 0.5 }), 0, 13.3, 0, { rotX: Math.PI / 2 }));
      tip = [0, -19]; break;
    case "staff":
      add(place(toonMesh(cylinder(1.2, 1.5, 40, 10), "wood"), 0, 8, 0));
      add(place(toonMesh(torus(4.6, 1.1, Math.PI * 1.5), "wood"), 0, 31, 0, { rotZ: -Math.PI * 0.25 }));
      add(place(toonMesh(sphere(1, 22), look.accent), 0, 31, 1, { scale: [3.4, 3.4, 3.4] }));
      tip = [0, -36]; break;
    case "spear":
    case "polearm": {
      const shaft = 42;
      add(place(toonMesh(cylinder(1.05, 1.15, shaft, 10), "wood"), 0, shaft / 2 - 12, 0));
      if (type === "spear") {
        add(place(blade(11, 4.6, look, 1.1), 0, shaft - 12, 0));
        add(place(toonMesh(torus(1.6, 0.7), look.accent, { outline: 0.5 }), 0, shaft - 12.5, 0, { rotX: Math.PI / 2 }));
        tip = [0, -(shaft - 1)];
      } else {
        const glaive: Pt[] = [[0, 0], [3, 0], [6, 7], [5, 15], [1, 18], [2, 9]];
        add(place(toonMesh(extrude(glaive, 1.2, 0.45), look.metal), -1.5, shaft - 13, 0, { scale: [-1, 1, 1] }));
        tip = [0, -(shaft + 5)];
      }
      break;
    }
    case "bow": {
      // 활대는 손잡이 기준 위아래로 휜다. 왼쪽(앞)으로 볼록하다.
      const pts: Pt[] = [];
      for (let i = 0; i <= 24; i += 1) {
        const t = i / 24 * 2 - 1;
        pts.push([-6 * (1 - t * t) + Math.abs(t) * -1, t * 17]);
      }
      add(toonMesh(ribbon(pts, pts.map((_, i) => 2.4 - Math.abs(i - 12) * 0.08), 1.6, 0.5), "wood"));
      add(place(flatMesh(cylinder(0.3, 0.3, 34.2, 6), ramp("rope")[0]), -1, 0, -0.6));
      add(place(toonMesh(roundedRect(2.6, 5, 1, 2.4, 0.4), look.grip), -6, 0, 0.3));
      tip = [0, -17]; break;
    }
    case "crossbow":
      add(place(toonMesh(roundedRect(3, 18, 1.2, 2.6, 0.6), "wood"), -1, 5, 0, { rotZ: 0.15 }));
      add(place(toonMesh(torus(9, 1.1, Math.PI * 0.9), look.metal), -2.5, 12, 0, { rotZ: Math.PI * 0.05 + Math.PI * 0.5 }));
      add(place(flatMesh(cylinder(0.3, 0.3, 17, 6), ramp("rope")[0]), -2.5, 12.4, -0.6, { rotZ: Math.PI / 2 }));
      add(handle(5, look));
      tip = [-1, -14]; break;
    case "claw":
      add(place(toonMesh(roundedRect(8, 6, 2, 4, 1), look.grip), 0, 0, 0));
      for (const [i, dx] of [-2.6, 0, 2.6].entries()) {
        add(place(blade(9 - Math.abs(i - 1) * 2, 2.2, look, 1.3), dx, 2.6, 0.6, { rotZ: (i - 1) * -0.12 }));
      }
      tip = [0, -11]; break;
  }
  return { object: g, tip };
}

// ---------- 레시피 ----------

function slotShots(job: Job, cell: string, objects: Object3D[] | Object3D | undefined, suffix = cell): Shot[] {
  if (!objects) return [];
  const layers = Array.isArray(objects) ? objects : [objects];
  return [partShot(`${job.name}/${suffix}`, partFrame(HUMANOID, cell, 1), layers, { part: suffix })];
}

export const coatLook = (job: Job): CoatLook => ({
  main: param(job, "main", "clothGreen"), trim: param(job, "trim", "clothCream"), sleeves: param(job, "sleeves", "short"),
  hem: param(job, "hem", 3), belt: param(job, "belt", true), apron: param(job, "apron", undefined), collar: param(job, "collar", true)
});
export const pantsLook = (job: Job): PantsLook => ({ main: param(job, "main", "clothTan"), length: param(job, "length", "shorts"), trim: param(job, "trim", undefined) });
export const shoesLook = (job: Job): ShoesLook => ({ main: param(job, "main", "leather"), height: param(job, "height", 5), sole: param(job, "sole", "wood") });
export const glovesLook = (job: Job): GlovesLook => ({ main: param(job, "main", "leather"), cuff: param(job, "cuff", "clothCream") });
export const capLook = (job: Job): CapLook => ({ main: param(job, "main", "clothRed"), trim: param(job, "trim", "clothCream"), style: param(job, "style", "beret") });
export const capeLook = (job: Job): CapeLook => ({ main: param(job, "main", "clothRed"), inner: param(job, "inner", "clothRed"), length: param(job, "length", 30) });
export const weaponLook = (job: Job): WeaponLook => ({ metal: param(job, "metal", "metal"), grip: param(job, "grip", "leather"), accent: param(job, "accent", "gold") });

export const equipRecipes: Recipe[] = [
  {
    id: "equip.coat", version: 1, category: "equip",
    plan: job => {
      const look = coatLook(job);
      return [...slotShots(job, "torso", coatTorso(look)), ...slotShots(job, "armFront", coatSleeve(look)), ...slotShots(job, "armBack", coatSleeve(look))];
    }
  },
  {
    // 한벌옷(CL26): 긴 상의 + 하의를 한 set에 담는다. 부위 이름은 상의(torso·armFront·armBack)와 하의(pelvis·legFront·legBack)와 같다.
    id: "equip.longcoat", version: 1, category: "equip",
    plan: job => {
      const look = coatLook(job);
      const legs: PantsLook = { main: param(job, "pantsMain", look.main), length: "long" };
      return [
        ...slotShots(job, "torso", coatTorso(look)), ...slotShots(job, "armFront", coatSleeve(look)), ...slotShots(job, "armBack", coatSleeve(look)),
        ...slotShots(job, "pelvis", pantsPelvis(legs)), ...slotShots(job, "legFront", pantsLeg(legs)), ...slotShots(job, "legBack", pantsLeg(legs))
      ];
    }
  },
  {
    id: "equip.pants", version: 1, category: "equip",
    plan: job => {
      const look = pantsLook(job);
      return [...slotShots(job, "pelvis", pantsPelvis(look)), ...slotShots(job, "legFront", pantsLeg(look)), ...slotShots(job, "legBack", pantsLeg(look))];
    }
  },
  {
    id: "equip.shoes", version: 1, category: "equip",
    plan: job => [...slotShots(job, "legFront", shoe(shoesLook(job))), ...slotShots(job, "legBack", shoe(shoesLook(job)))]
  },
  {
    id: "equip.gloves", version: 1, category: "equip",
    plan: job => [...slotShots(job, "handFront", glove(glovesLook(job))), ...slotShots(job, "handBack", glove(glovesLook(job)))]
  },
  {
    id: "equip.cap", version: 1, category: "equip",
    plan: job => [partShot(`${job.name}/front`, partFrame(HUMANOID, "head", 1), cap(capLook(job)), { part: "cap", hidesHair: capLook(job).style === "hood" ? "all" : "front-top" })]
  },
  {
    id: "equip.cape", version: 1, category: "equip",
    plan: job => [partShot(`${job.name}/back`, partFrame(HUMANOID, "torso", 1), cape(capeLook(job)), { part: "cape", layer: "back" })]
  },
  {
    id: "equip.weapon", version: 1, category: "equip",
    plan: job => {
      const type = param<WeaponType>(job, "type", "oneHandedSword");
      if (!WEAPON_TYPES.includes(type)) throw new Error(`${job.name}: 무기 종류 ${type}`);
      const { object, tip } = weapon(type, weaponLook(job));
      return [fitShot(job.name, [object], { part: "weapon", weaponType: type, grip: "origin", tip })];
    }
  }
];
