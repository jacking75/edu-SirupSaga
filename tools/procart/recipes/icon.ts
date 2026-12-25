// 아이템 아이콘 레시피(계획 6.7): 분류별 형태(물약 병·동전·광석·두루마리·무기·방어구·기타)와 분류·등급 색.
// 32×32(1x)·64×64(2x), origin은 가운데다. 대상은 26px 상자 안에 맞춘다.
// CL26: 방패·망토·한벌옷·장신구·기타(의자·음식·주머니·알·표·표창·보석·책·상자) 종류와 스킬 아이콘(icon.skill)을 더했다.
import { Group, Mesh, type Object3D } from "three";
import { boundsOf } from "../core/frame.ts";
import type { Rng } from "../core/rng.ts";
import { capsule, cone, cylinder, extrude, roundedRect, sphere, torus, type Pt } from "../core/shapes.ts";
import { flatMesh, glowMaterial, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";
import { param, type Job, type Recipe, type Shot } from "../core/types.ts";
import { HEAD_CENTER } from "./avatar-body.ts";
import {
  cap, coatSleeve, coatTorso, glove, pantsLeg, pantsPelvis, shoe, weapon,
  type CapLook, type CoatLook, type PantsLook, type WeaponType
} from "./equip.ts";

const SIZE = 32;
const FIT = 25;

/** layer 묶음 전체 경계를 FIT px 정사각형에 맞추고 가운데로 옮긴다(layer마다 같은 배율·이동) */
function fitLayers(layers: Object3D[], fill = FIT): Object3D[] {
  const b = boundsOf(layers);
  const w = b.maxX - b.minX, h = b.maxY - b.minY;
  const s = fill / Math.max(w, h);
  return layers.map(layer => {
    const outer = new Group();
    const inner = new Group();
    inner.add(layer);
    inner.position.set(-(b.minX + b.maxX) / 2, -(b.minY + b.maxY) / 2, 0);
    outer.add(inner);
    outer.scale.setScalar(s);
    return outer;
  });
}

function potion(color: RampName, big: boolean): Object3D[] {
  const body = big
    ? place(toonMesh(sphere(1, 24), color), 0, -2, 0, { scale: [8.5, 8.5, 7] })
    : place(toonMesh(roundedRect(13, 14, 4, 8, 2), color), 0, -3, 0);
  return [
    group(
      place(toonMesh(cylinder(2.6, 3.2, 6, 14), "glass"), 0, 6.5, -1),
      place(toonMesh(cylinder(3.0, 2.8, 4, 14), "cork"), 0, 10.5, 0)
    ),
    group(body, place(flatMesh(sphere(1, 12), "#FFFFFF"), -3.6, 1, 9, { scale: [1.4, 2.6, 0.2], rotZ: 0.3 }))
  ];
}

function coin(tier: number): Object3D[] {
  const one = (x: number, y: number, z: number, rampName: RampName) => group(
    place(toonMesh(cylinder(6, 6, 2.2, 28), rampName), x, y, z, { rotX: Math.PI / 2 }),
    place(flatMesh(torus(3.8, 0.55), ramp(rampName)[2]), x, y, z + 1.3),
    place(flatMesh(roundedRect(1.4, 4.6, 0.6, 0.2, 0), ramp(rampName)[2]), x, y, z + 1.3)
  );
  switch (tier) {
    case 1: return [one(0, 0, 0, "copper")];
    case 2: return [one(0, 0, 0, "gold")];
    case 3: return [group(one(-3, -3, -2, "gold"), one(3, -2, 0, "gold")), one(0, 3, 2, "gold")];
    default: {
      const bag = group(
        place(toonMesh(sphere(1, 26), "clothTan"), 0, -2, 0, { scale: [9.5, 8.5, 8] }),
        place(toonMesh(cone(4, 5, 14), "clothTan"), 0, 7.5, 0, { rotZ: Math.PI }),
        place(toonMesh(torus(3, 0.9), "leather", { outline: 0.5 }), 0, 5, 1, { rotX: Math.PI / 2 - 0.2 })
      );
      return [bag, one(-7, -7, 6, "gold"), one(6, -8, 8, "gold")];
    }
  }
}

function ore(color: RampName, rng: Rng): Object3D[] {
  const chunks: Object3D[] = [];
  for (let i = 0; i < 4; i += 1) {
    const x = (i - 1.5) * 4 + rng.range(-1, 1), y = rng.range(-2, 3);
    chunks.push(place(toonMesh(sphere(1, 6), i === 3 ? "rock" : color), x, y, i, { scale: [rng.range(3.6, 5), rng.range(3.4, 4.6), 3.5], rotZ: rng.range(0, 3) }));
  }
  return [group(...chunks)];
}

function scroll(color: RampName): Object3D[] {
  return [
    group(
      place(toonMesh(roundedRect(16, 14, 1, 1.5, 0.5), "paper"), 0, 0, 0, { rotZ: 0.4 }),
      ...[-2.5, 0, 2.5].map(y => place(flatMesh(roundedRect(10, 0.9, 0.4, 0.2, 0), ramp("paper")[2]), 0, y, 1.6, { rotZ: 0.4 }))
    ),
    group(
      place(toonMesh(cylinder(2.2, 2.2, 19, 14), color), -2.9, 6.8, 2, { rotZ: Math.PI / 2 + 0.4 }),
      place(toonMesh(cylinder(2.2, 2.2, 19, 14), color), 2.9, -6.8, 2, { rotZ: Math.PI / 2 + 0.4 })
    )
  ];
}

function etc(kind: string, rng: Rng): Object3D[] {
  switch (kind) {
    case "acorn":
      return [group(
        place(toonMesh(sphere(1, 22), "furAcorn"), 0, -2, 0, { scale: [6.5, 8, 6.5] }),
        place(toonMesh(sphere(1, 22), "acornCap"), 0, 4, 1, { scale: [7.5, 4.5, 7] }),
        place(toonMesh(capsule(1.1, 3, 8), "wood"), 0.5, 9, 1, { rotZ: -0.3 })
      )];
    case "petal":
      return [group(
        place(toonMesh(extrude([[0, -9], [6, -2], [5, 6], [1, 9], [0, 7], [-1, 9], [-5, 6], [-6, -2]], 1.5, 0.7), "petal"), 0, 0, 0, { rotZ: -0.4 }),
        place(flatMesh(roundedRect(0.8, 10, 0.4, 0.2, 0), ramp("petal")[2]), 0, -1, 1.2, { rotZ: -0.4 })
      )];
    case "moss-pebble":
    default:
      return [
        place(toonMesh(sphere(1, 20), "pebble"), 0, -1, 0, { scale: [10, 8, 7] }),
        group(...[-4, 0, 4].map((x, i) => place(toonMesh(sphere(1, 14), "moss"), x, 6 - Math.abs(x) * 0.4, 4 + i, { scale: [3.6 + rng.range(0, 0.6), 3, 3] })))
      ];
  }
}

function arrows(kind: "arrow" | "bolt"): Object3D[] {
  const one = (dy: number) => group(
    place(toonMesh(cylinder(0.7, 0.7, 22, 8), "wood", { outline: 0.6 }), 0, 0, 0),
    place(toonMesh(cone(2.2, 4.5, 4), kind === "bolt" ? "metalDark" : "metal", { outline: 0.6 }), 0, 12.5, 0),
    place(toonMesh(extrude([[0, 0], [3, -2], [3, -6], [0, -4]], 0.6, 0.2), kind === "bolt" ? "clothNavy" : "clothRed", { outline: 0.5 }), 0.5, -7, 0),
    place(toonMesh(extrude([[0, 0], [-3, -2], [-3, -6], [0, -4]], 0.6, 0.2), kind === "bolt" ? "clothNavy" : "clothRed", { outline: 0.5 }), -0.5, -7, 0)
  );
  return [place(group(place(one(0), -3, 0, 0), place(one(0), 3, -2, 1)), 0, 0, 0, { rotZ: -Math.PI / 4 })];
}

function armor(slot: string, main: RampName, trim: RampName): Object3D[] {
  switch (slot) {
    case "coat": {
      const look: CoatLook = { main, trim, sleeves: "short", hem: 3, belt: true, collar: true };
      return [place(coatSleeve(look)!, -8, 13, -2, { rotZ: -0.5 }), place(coatSleeve(look)!, 8, 13, -2, { rotZ: 0.5 }), ...coatTorso(look)];
    }
    case "pants": {
      const look: PantsLook = { main, length: "long", trim };
      return [place(pantsLeg(look), -4.4, 0, 0, { rotZ: -0.08 }), place(pantsLeg(look), 4.4, 0, 0, { rotZ: 0.08 }), place(pantsPelvis(look), 0, -1, 0, { scale: [1.05, 0.62, 1] })];
    }
    case "shoes":
      return [place(shoe({ main, height: 6, sole: "wood" }), 4, 0, -2), place(shoe({ main, height: 6, sole: "wood" }), -3, -2, 0)];
    case "gloves":
      return [place(glove({ main, cuff: trim }), 3, 1, -2, { rotZ: 0.3 }), place(glove({ main, cuff: trim }), -3, 0, 0, { rotZ: -0.2 })];
    case "cap":
    default: {
      const look: CapLook = { main, trim, style: slot === "cap" ? "beret" : "hat" };
      return cap(look).map(o => place(o, -HEAD_CENTER[0], -HEAD_CENTER[1], 0));
    }
  }
}


// ---------- 전 지역 적용(CL26) 추가 종류 ----------

function shield(main: RampName, trim: RampName): Object3D[] {
  const pts: Pt[] = [[-9, 9], [9, 9], [9, -1], [0, -11], [-9, -1]];
  return [group(
    place(toonMesh(extrude(pts, 2.4, 0.8), main), 0, 0, 0),
    place(toonMesh(extrude([[-5, 5], [5, 5], [5, -1], [0, -6.5], [-5, -1]], 0.8, 0.3), trim, { outline: 0.5 }), 0, 0, 2.4)
  )];
}

function capeIcon(main: RampName, trim: RampName): Object3D[] {
  return [group(
    place(toonMesh(extrude([[-6, 10], [6, 10], [10, -10], [-10, -10]], 1.6, 0.6), main), 0, 0, 0),
    place(toonMesh(roundedRect(14, 3, 1, 3, 0.6), trim, { outline: 0.5 }), 0, 10, 1.6)
  )];
}

function longcoat(main: RampName, trim: RampName): Object3D[] {
  const look: CoatLook = { main, trim, sleeves: "long", hem: 12, belt: true, collar: true };
  return [place(coatSleeve(look)!, -8, 13, -2, { rotZ: -0.4 }), place(coatSleeve(look)!, 8, 13, -2, { rotZ: 0.4 }), ...coatTorso(look)];
}

function accessory(kind: string, main: RampName): Object3D[] {
  switch (kind) {
    case "earring":
      return [group(
        place(toonMesh(torus(4, 1.2), "gold", { outline: 0.5 }), 0, 6, 0),
        place(toonMesh(sphere(1, 14), main), 0, -3, 1, { scale: [4.5, 5.5, 4] })
      )];
    case "glasses":
      return [group(
        place(toonMesh(torus(5, 1.2), main, { outline: 0.5 }), -6.5, 0, 0),
        place(toonMesh(torus(5, 1.2), main, { outline: 0.5 }), 6.5, 0, 0),
        place(toonMesh(roundedRect(4, 1.4, 0.5, 1.4, 0.3), main, { outline: 0.5 }), 0, 1, 0)
      )];
    case "mask":
    default:
      return [group(
        place(toonMesh(sphere(1, 24), main), 0, 0, 0, { scale: [11, 8, 3] }),
        place(flatMesh(sphere(1, 12), "#3B2418"), -4.5, 1, 3.2, { scale: [2, 1.4, 0.2] }),
        place(flatMesh(sphere(1, 12), "#3B2418"), 4.5, 1, 3.2, { scale: [2, 1.4, 0.2] })
      )];
  }
}

function misc(kind: string, color: RampName, rng: Rng): Object3D[] {
  switch (kind) {
    case "chair":
      return [group(
        place(toonMesh(roundedRect(16, 3, 1, 12, 0.6), color), 0, 0, 0),
        place(toonMesh(roundedRect(16, 12, 1.5, 3, 0.6), color), 0, 7, -5),
        ...[-6, 6].map(x => place(toonMesh(cylinder(1.2, 1.2, 9, 8), "wood", { outline: 0.5 }), x, -5, 2))
      )];
    case "food":
      return [group(
        place(toonMesh(cylinder(9, 7, 4, 20), "accentWhite"), 0, -5, 0),
        place(toonMesh(sphere(1, 20), color), 0, 1, 0, { scale: [7.5, 5.5, 6] }),
        place(toonMesh(sphere(1, 10), "leaf", { outline: 0.5 }), 2, 6.5, 2, { scale: [2.6, 1.4, 1.4] })
      )];
    case "bag":
      return [group(
        place(toonMesh(sphere(1, 22), color), 0, -2, 0, { scale: [9, 8.5, 7.5] }),
        place(toonMesh(cone(4, 5, 12), color), 0, 7.5, 0, { rotZ: Math.PI }),
        place(toonMesh(torus(3, 0.9), "leather", { outline: 0.5 }), 0, 5, 1, { rotX: Math.PI / 2 - 0.2 })
      )];
    case "egg":
      return [group(
        place(toonMesh(sphere(1, 24), "accentWhite"), 0, 0, 0, { scale: [8, 10, 8] }),
        ...[-3, 3].map((x, i) => place(flatMesh(sphere(1, 10), ramp(color)[1]), x, 2 - i * 5, 8, { scale: [2.2, 1.8, 0.2] }))
      )];
    case "ticket":
      return [group(
        place(toonMesh(roundedRect(20, 12, 2, 1.5, 0.6), color), 0, 0, 0, { rotZ: 0.25 }),
        place(flatMesh(roundedRect(1, 9, 0.4, 0.2, 0), ramp(color)[2]), 5, 0.8, 1.6, { rotZ: 0.25 }),
        place(flatMesh(roundedRect(9, 1.2, 0.4, 0.2, 0), ramp("paper")[0]), -3, 1, 1.6, { rotZ: 0.25 })
      )];
    case "star":
      return [group(
        ...[0, 1, 2, 3].map(i => place(toonMesh(cone(2.6, 12, 4), color, { outline: 0.5 }), Math.cos(i * Math.PI / 2) * 5, Math.sin(i * Math.PI / 2) * 5, 0, { rotZ: i * Math.PI / 2 - Math.PI / 2 })),
        place(toonMesh(cylinder(2.6, 2.6, 2, 12), "metalDark", { outline: 0.5 }), 0, 0, 1, { rotX: Math.PI / 2 })
      )];
    case "gem":
      return [place(toonMesh(cone(8, 14, 6), color), 0, 0, 0, { rotZ: Math.PI }), place(toonMesh(cone(8, 5, 6), color), 0, 9.5, 0)];
    case "book":
      return [group(
        place(toonMesh(roundedRect(16, 20, 1.5, 4, 0.6), color), 0, 0, 0, { rotZ: -0.15 }),
        place(toonMesh(roundedRect(14, 18, 1, 2, 0.4), "paper", { outline: 0.5 }), 1.5, 0, -1.8, { rotZ: -0.15 }),
        place(flatMesh(roundedRect(8, 2, 0.5, 0.2, 0), ramp("gold")[1]), 0, 3, 2.1, { rotZ: -0.15 })
      )];
    case "box":
    default:
      return [group(
        place(toonMesh(roundedRect(18, 15, 1.5, 16, 0.8), color), 0, -2, 0),
        place(toonMesh(roundedRect(20, 4, 1, 17, 0.6), color), 0, 7, 0.5),
        place(toonMesh(roundedRect(3, 20, 0.6, 17.2, 0.3), "gold", { outline: 0.5 }), 0, 0, 1),
        place(toonMesh(torus(2.4, 0.8), "gold", { outline: 0.5 }), rng.range(-0.5, 0.5), 10, 1)
      )];
  }
}

// ---------- 스킬 아이콘(CL26) ----------
// 직업 계열 색 둥근 판 + 효과 종류 문양. 문양 각도는 seed(스킬 ID)로 달라진다.

function skillGlyph(effect: string, color: RampName, rng: Rng): Object3D[] {
  const tilt = rng.range(-0.4, 0.4);
  switch (effect) {
    case "melee":
      return [place(group(
        place(toonMesh(roundedRect(3.4, 20, 1, 2, 0.5), "metal", { outline: 0.5 }), 0, 3, 0),
        place(toonMesh(roundedRect(10, 2.6, 1, 2.4, 0.5), "gold", { outline: 0.5 }), 0, -7, 1),
        place(toonMesh(cone(1.7, 4, 4), "metal", { outline: 0.5 }), 0, 14.5, 0)
      ), 0, 0, 0, { rotZ: -Math.PI / 4 + tilt })];
    case "ranged":
      return [place(group(
        place(toonMesh(cylinder(0.8, 0.8, 22, 8), "wood", { outline: 0.5 }), 0, 0, 0),
        place(toonMesh(cone(2.6, 5, 4), color, { outline: 0.5 }), 0, 13, 0),
        place(toonMesh(extrude([[0, 0], [3.4, -2], [3.4, -6], [0, -4]], 0.6, 0.2), color, { outline: 0.5 }), 0.5, -7, 0),
        place(toonMesh(extrude([[0, 0], [-3.4, -2], [-3.4, -6], [0, -4]], 0.6, 0.2), color, { outline: 0.5 }), -0.5, -7, 0)
      ), 0, 0, 0, { rotZ: -Math.PI / 4 + tilt })];
    case "magic":
      return [group(
        place(toonMesh(sphere(1, 22), color), 0, 0, 0, { scale: [7, 7, 7] }),
        ...[0, 1, 2].map(i => place(toonMesh(torus(10, 0.9), color, { outline: 0.4 }), 0, 0, 0, { rotX: Math.PI / 2 + i * 0.6 + tilt, rotY: i * 1.1 }))
      )];
    case "heal":
      return [group(
        place(toonMesh(roundedRect(6, 18, 1.6, 4, 0.8), "accentWhite"), 0, 0, 0),
        place(toonMesh(roundedRect(18, 6, 1.6, 4, 0.8), "accentWhite"), 0, 0, 0.4),
        place(toonMesh(sphere(1, 12), color, { outline: 0.4 }), 9, 9, 2, { scale: [2.4, 2.4, 2] })
      )];
    case "summon":
      return [group(
        place(toonMesh(sphere(1, 22), color), 0, -1, 0, { scale: [8, 7, 7] }),
        place(toonMesh(cone(3, 6, 8), color), -5, 7, 0, { rotZ: 0.4 }),
        place(toonMesh(cone(3, 6, 8), color), 5, 7, 0, { rotZ: -0.4 }),
        place(flatMesh(sphere(1, 10), "#3B2418"), -3, 0, 7, { scale: [1.4, 1.8, 0.2] }),
        place(flatMesh(sphere(1, 10), "#3B2418"), 3, 0, 7, { scale: [1.4, 1.8, 0.2] })
      )];
    case "mist":
      return [group(...[-6, 0, 6].map((x, i) => place(toonMesh(sphere(1, 18), color), x, (i % 2) * 3 - 2, i, { scale: [6, 5, 4] })))];
    case "passive":
      return [group(
        place(toonMesh(torus(8, 1.8), color), 0, 0, 0),
        place(toonMesh(cone(3, 8, 4), color, { outline: 0.5 }), 0, 0, 1, { rotZ: tilt })
      )];
    case "buff":
    default:
      return [group(
        place(toonMesh(cone(6, 8, 4), color, { outline: 0.5 }), 0, 6, 0),
        place(toonMesh(roundedRect(5, 12, 1.4, 4, 0.6), color, { outline: 0.5 }), 0, -4, 0),
        place(toonMesh(sphere(1, 10), "accentYellow", { outline: 0.4 }), 8, -6, 1, { scale: [2, 2, 2] })
      )];
  }
}

function skillPlate(color: RampName): Object3D {
  return group(
    place(toonMesh(roundedRect(28, 28, 6, 2, 1.2), color), 0, 0, -6),
    place(flatMesh(roundedRect(22, 22, 4.5, 0.2, 0), ramp(color)[0]), 0, 1, -3.4)
  );
}

function iconShot(name: string, layers: Object3D[], meta: Record<string, unknown>, glow?: string): Shot {
  const fitted = fitLayers(layers);
  if (glow) {
    const halo = new Mesh(sphere(1, 24), glowMaterial(glow, 0.28));
    halo.scale.set(14, 14, 0.1);
    halo.position.z = -50;
    fitted.unshift(halo);
  }
  return { name, size: [SIZE, SIZE], origin: [SIZE / 2, SIZE / 2], layers: () => fitted, meta };
}

export const iconRecipes: Recipe[] = [{
  id: "icon.item", version: 1, category: "icon",
  plan: (job: Job, { rng }) => {
    const kind = param<string>(job, "kind", "potion");
    const color = param<RampName>(job, "color", "potionRed");
    const meta = { part: "icon", kind, grade: param(job, "grade", 0) };
    let layers: Object3D[];
    switch (kind) {
      case "potion": layers = potion(color, param(job, "big", false)); break;
      case "coin": layers = coin(param(job, "tier", 1)); break;
      case "ore": layers = ore(color, rng); break;
      case "scroll": layers = scroll(color); break;
      case "etc": layers = etc(param(job, "item", "moss-pebble"), rng); break;
      case "arrow": layers = arrows(param(job, "item", "arrow")); break;
      case "weapon": {
        const w = weapon(param<WeaponType>(job, "type", "oneHandedSword"), { metal: param(job, "metal", "metal"), grip: "leather", accent: param(job, "accent", "gold") });
        layers = [place(w.object, 0, 0, 0, { rotZ: param<string>(job, "type", "") === "bow" ? -0.5 : -Math.PI / 4 })];
        break;
      }
      case "armor": layers = armor(param(job, "slot", "coat"), color, param(job, "trim", "clothCream")); break;
      case "shield": layers = shield(color, param(job, "trim", "gold")); break;
      case "cape": layers = capeIcon(color, param(job, "trim", "gold")); break;
      case "longcoat": layers = longcoat(color, param(job, "trim", "clothCream")); break;
      case "accessory": layers = accessory(param(job, "item", "earring"), color); break;
      case "misc": layers = misc(param(job, "item", "box"), color, rng); break;
      default: throw new Error(`${job.name}: 아이콘 종류 ${kind}`);
    }
    const grade = param(job, "grade", 0);
    const glow = grade >= 2 ? (grade >= 3 ? "#D7B4FF" : "#9FD8FF") : undefined;
    return [iconShot(job.name, layers, meta, glow)];
  }
}, {
  id: "icon.skill", version: 1, category: "icon",
  plan: (job: Job, { rng }) => {
    const effect = param<string>(job, "effect", "buff");
    const color = param<RampName>(job, "color", "accentYellow");
    const plate = skillPlate(param<RampName>(job, "plate", "accentWhite"));
    // 판은 크기를 맞추지 않고 문양만 판 안(19px)에 맞춘다.
    const glyph = fitLayers(skillGlyph(effect, color, rng), 19);
    return [{ name: job.name, size: [SIZE, SIZE], origin: [SIZE / 2, SIZE / 2], layers: () => [plate, ...glyph], meta: { part: "icon", kind: "skill", effect } }];
  }
}];
