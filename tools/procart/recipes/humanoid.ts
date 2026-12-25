// 사람 레시피(계획 6.7): 마네킹 몸 부위(humanoid-parts-v1)·얼굴(눈·깜박임·입)·헤어(앞/뒤)·표정과,
// 부위를 뼈 위치에 놓아 그린 전신 합성(NPC·미리보기).
//
// - 몸 부위·얼굴·헤어·모자는 모두 템플릿 칸 pivot이 origin이다. 얼굴·헤어는 머리 칸(머리 pivot)을 쓰고
//   그림이 칸보다 크면 여백만 늘린다. 그래서 리그(CL09)는 head 뼈에 얼굴·헤어를 그대로 붙인다.
// - 원작 모사 금지: 헤어·얼굴은 기본 도형 조합의 독자 형태다.
import type { Object3D } from "three";
import { eyePair, mouth, arcLine, type EyeStyle, type MouthStyle } from "../core/face.ts";
import { footShot, partShot } from "../core/frame.ts";
import type { Rng } from "../core/rng.ts";
import { capsule, cone, sphere, sphereCap } from "../core/shapes.ts";
import { HUMANOID, partFrame } from "../core/templates.ts";
import { INNER_LINE_COLOR, group, place, toonMesh, type RampName } from "../core/toon.ts";
import { param, type Job, type Recipe, type Shot } from "../core/types.ts";
import { BONES, BODY_PARTS, FACE, HEAD_CENTER, HEAD_R, arm, bodyShape, hand, head, leg, pelvis, torso, type BodyPart, type Gender } from "./avatar-body.ts";
import {
  cap, capLook, cape, capeLook, coatLook, coatSleeve, coatTorso, glove, glovesLook, pantsLeg, pantsLook, pantsPelvis, shoe, shoesLook,
  weapon, weaponLook, type WeaponType
} from "./equip.ts";

const headFrame = () => partFrame(HUMANOID, "head", 1);

function bodyPart(part: BodyPart, skin: RampName, gender: Gender): Object3D {
  const shape = bodyShape(gender);
  switch (part) {
    case "torso": return torso(skin, shape);
    case "pelvis": return pelvis(skin, shape);
    case "armFront": case "armBack": return arm(skin, shape);
    case "handFront": case "handBack": return hand(skin);
    case "legFront": case "legBack": return leg(skin, shape);
  }
}

// ---------- 얼굴 ----------

export interface FaceLook { eyeStyle: EyeStyle; iris: RampName; eyeSize: number; mouth: MouthStyle; brow: number }

function faceEyes(look: FaceLook, closed: boolean): Object3D {
  const [ex, ey] = FACE.eyes;
  const brows = look.brow === 0 ? [] : [
    place(arcLine(4.6, 0.5, 0.8, INNER_LINE_COLOR), ex - 0.3, ey + 6.2 * look.eyeSize, 2, { rotZ: look.brow * 0.18 }),
    place(arcLine(3.6, 0.5, 0.8, INNER_LINE_COLOR), ex - FACE.eyeGap - 0.2, ey + 6.4 * look.eyeSize, 2, { rotZ: look.brow * 0.18 })
  ];
  return place(group(place(eyePair(FACE.eyeGap, { size: 1.22 * look.eyeSize, style: look.eyeStyle, iris: look.iris }, closed), ex, ey, 0), ...brows), 0, 0, FACE.z);
}

function faceMouth(style: MouthStyle): Object3D {
  return place(mouth(style, 1.0), FACE.mouth[0], FACE.mouth[1], FACE.z);
}

// ---------- 헤어 ----------

export interface HairStyle {
  /** 앞머리 덮개가 얼굴 쪽으로 내려오는 정도(0~1) */
  fringe: number;
  /** 앞머리 가닥 수와 길이 */
  bangs: number;
  bangLength: number;
  /** 정수리 뾰족 가닥 */
  spikes: number;
  /** 뒷머리 길이(머리 pivot 아래로 내려오는 px) */
  backLength: number;
  tail: "none" | "pony" | "twin" | "bun";
  volume: number;
  wave: number;
}

/** 12가지 형태. 0~5는 짧은 머리, 6~11은 긴 머리 계열이다. */
export const HAIR_STYLES: HairStyle[] = [
  { fringe: 0.45, bangs: 4, bangLength: 6, spikes: 0, backLength: -6, tail: "none", volume: 1.0, wave: 0 },
  { fringe: 0.3, bangs: 3, bangLength: 5, spikes: 5, backLength: -8, tail: "none", volume: 1.05, wave: 0 },
  { fringe: 0.6, bangs: 5, bangLength: 8, spikes: 2, backLength: -4, tail: "none", volume: 1.08, wave: 0.6 },
  { fringe: 0.5, bangs: 2, bangLength: 9, spikes: 0, backLength: -6, tail: "none", volume: 1.0, wave: 0.2 },
  { fringe: 0.15, bangs: 0, bangLength: 0, spikes: 0, backLength: -10, tail: "none", volume: 0.92, wave: 0 },
  { fringe: 0.55, bangs: 4, bangLength: 7, spikes: 0, backLength: 2, tail: "none", volume: 1.12, wave: 1 },
  { fringe: 0.55, bangs: 5, bangLength: 7, spikes: 0, backLength: 26, tail: "none", volume: 1.05, wave: 0 },
  { fringe: 0.45, bangs: 4, bangLength: 6, spikes: 0, backLength: -4, tail: "pony", volume: 1.0, wave: 0 },
  { fringe: 0.5, bangs: 5, bangLength: 7, spikes: 0, backLength: -2, tail: "twin", volume: 1.02, wave: 0 },
  { fringe: 0.62, bangs: 6, bangLength: 8, spikes: 0, backLength: 6, tail: "none", volume: 1.1, wave: 0 },
  { fringe: 0.4, bangs: 3, bangLength: 6, spikes: 0, backLength: -6, tail: "bun", volume: 1.0, wave: 0 },
  { fringe: 0.5, bangs: 4, bangLength: 8, spikes: 0, backLength: 22, tail: "none", volume: 1.12, wave: 1 }
];

export const HAIR_COLORS: RampName[] = ["hairBrown", "hairDark", "hairBlonde", "hairAuburn", "hairChestnut", "hairAsh"];

function hairFront(style: HairStyle, color: RampName, rng: Rng): Object3D {
  const [cx, cy] = HEAD_CENTER;
  const r = HEAD_R + 1.3 * style.volume;
  const parts: Object3D[] = [];
  // 덮개: 꼭대기에서 thetaLength만큼 덮고 뒤(+x)로 기울여 얼굴(왼쪽)을 드러낸다
  const theta = 1.05 + style.fringe * 0.45;
  parts.push(place(toonMesh(sphereCap(r, theta, 36), color, { doubleSide: true }), cx + 0.6, cy + 0.4, 0, { rotZ: -0.55 + style.fringe * 0.2, scale: [1, 0.98, 0.96] }));
  // 앞머리 가닥: 이마 위에서 아래·왼쪽으로 늘어진다
  for (let i = 0; i < style.bangs; i += 1) {
    // 이마 둘레(머리뼈 표면 바로 안쪽)에 뿌리를 두고 아래로 늘어뜨린다. 뿌리가 머리 윤곽 밖으로 나오지 않게 한다.
    const t = style.bangs === 1 ? 0.5 : i / (style.bangs - 1);
    const dx = -14 + t * 12 + rng.range(-0.5, 0.5);
    const rootY = cy + Math.sqrt(Math.max(0, HEAD_R * HEAD_R - dx * dx)) * 0.92 - 3;
    const len = style.bangLength * (0.75 + rng.range(0, 0.35)) * (1 - t * 0.2);
    const tilt = 0.18 + (1 - t) * 0.25 + style.wave * rng.range(-0.12, 0.12);
    parts.push(place(toonMesh(cone(3.1, len + 2, 12), color), cx + dx - Math.sin(tilt) * len * 0.5, rootY - len / 2, 11 + t * 2, { rotZ: Math.PI - tilt, scale: [1, 1, 0.6] }));
  }
  for (let i = 0; i < style.spikes; i += 1) {
    const a = 0.25 + (i / Math.max(1, style.spikes - 1)) * 1.6;
    const x = cx + Math.cos(Math.PI - a) * (r - 2);
    const y = cy + Math.sin(Math.PI - a) * (r - 2);
    parts.push(place(toonMesh(cone(3.4, 9 + rng.range(-1, 2), 12), color), x, y, -1, { rotZ: -(Math.PI / 2 - (Math.PI - a)) - 0.2, scale: [1, 1, 0.7] }));
  }
  return group(...parts);
}

function hairBack(style: HairStyle, color: RampName, rng: Rng): Object3D {
  const [cx, cy] = HEAD_CENTER;
  const r = HEAD_R + 1.6 * style.volume;
  const parts: Object3D[] = [place(toonMesh(sphere(1, 36), color), cx + 2.2, cy + 0.6, -3, { scale: [r, r * 0.97, r * 0.9] })];
  if (style.backLength > 0) {
    // 뒤로 내려오는 긴 머리: 머리 뒤쪽에서 아래로 넓게
    const n = 4;
    for (let i = 0; i < n; i += 1) {
      const x = cx + 4 + i * 3.6;
      const len = style.backLength + 14 - i * 2 + rng.range(-1, 1);
      parts.push(place(toonMesh(capsule(4.6, len, 12), color), x, cy - len / 2 + 2, -6 - i, { rotZ: 0.06 + style.wave * 0.06 * (i % 2 ? 1 : -1) }));
    }
  } else {
    // 짧은 뒷머리 끝단
    parts.push(place(toonMesh(sphere(1, 20), color), cx + 7, cy - 9 - style.backLength * 0.3, -4, { scale: [8, 6, 7] }));
  }
  if (style.tail === "pony") {
    parts.push(place(toonMesh(sphere(1, 14), color), cx + 16, cy + 4, -4, { scale: [3, 3, 3] }));
    parts.push(place(toonMesh(capsule(3.4, 15, 12), color), cx + 20, cy - 5, -6, { rotZ: 0.35 }));
  } else if (style.tail === "twin") {
    for (const [dz, dx] of [[-6, 0], [-9, 4]]) {
      parts.push(place(toonMesh(capsule(3.1, 16, 12), color), cx + 14 + dx, cy - 6, dz, { rotZ: 0.2 }));
    }
  } else if (style.tail === "bun") {
    parts.push(place(toonMesh(sphere(1, 20), color), cx + 13, cy + 13, -4, { scale: [5.5, 5.5, 5.5] }));
  }
  return group(...parts);
}

// ---------- 전신 합성 ----------

interface Outfit {
  coat?: Record<string, unknown>;
  pants?: Record<string, unknown>;
  shoes?: Record<string, unknown>;
  gloves?: Record<string, unknown>;
  cap?: Record<string, unknown>;
  cape?: Record<string, unknown>;
  weapon?: { type: WeaponType } & Record<string, unknown>;
}

const fakeJob = (params: Record<string, unknown> | undefined): Job => ({ name: "", recipe: "", seed: "", params: params ?? {} });

/** 뼈 위치(리그 단위, y 아래)에 부위를 놓는다 */
function atBone(bone: string, object: Object3D): Object3D {
  const [x, y] = BONES[bone];
  return place(group(object), x, -y, 0);
}

function composite(job: Job, rng: Rng, blink = false): Object3D[] {
  const skin = param<RampName>(job, "skin", "skin1");
  const gender = param<Gender>(job, "gender", "male");
  const hair = HAIR_STYLES[param(job, "hairStyle", 0)];
  const hairColor = param<RampName>(job, "hairColor", "hairBrown");
  const face: FaceLook = { ...FACES[param(job, "face", 0)] };
  const outfit = param<Outfit>(job, "outfit", {});
  const coat = outfit.coat ? coatLook(fakeJob(outfit.coat)) : undefined;
  const pants = outfit.pants ? pantsLook(fakeJob(outfit.pants)) : undefined;
  const shoes = outfit.shoes ? shoesLook(fakeJob(outfit.shoes)) : undefined;
  const gloves = outfit.gloves ? glovesLook(fakeJob(outfit.gloves)) : undefined;
  const capL = outfit.cap ? capLook(fakeJob(outfit.cap)) : undefined;
  const capeL = outfit.cape ? capeLook(fakeJob(outfit.cape)) : undefined;
  const hairRng = () => rng.fork("hair");
  const layers: Object3D[] = [];
  const push = (bone: string, object: Object3D | Object3D[] | undefined) => {
    if (!object) return;
    for (const o of Array.isArray(object) ? object : [object]) layers.push(atBone(bone, o));
  };
  // 6.5 슬롯 순서(뒤 → 앞)
  if (capeL) push("torso", cape(capeL)[0]);
  if (!capL || capL.style !== "hood") push("head", hairBack(hair, hairColor, hairRng()));
  push("armBack", bodyPart("armBack", skin, gender));
  if (coat) push("armBack", coatSleeve(coat));
  push("handBack", gloves ? glove(gloves) : bodyPart("handBack", skin, gender));
  for (const side of ["Back", "Front"] as const) {
    push(`leg${side}`, bodyPart(`leg${side}`, skin, gender));
    if (pants) push(`leg${side}`, pantsLeg(pants));
    if (shoes) push(`leg${side}`, shoe(shoes));
  }
  push("pelvis", bodyPart("pelvis", skin, gender));
  if (pants) push("pelvis", pantsPelvis(pants));
  push("torso", bodyPart("torso", skin, gender));
  if (coat) push("torso", coatTorso(coat));
  if (capeL) push("torso", cape(capeL)[1]);
  push("head", head(skin));
  push("head", faceEyes(face, blink));
  push("head", faceMouth(face.mouth));
  if (!capL || capL.style !== "hood") push("head", hairFront(hair, hairColor, hairRng()));
  if (capL) push("head", cap(capL));
  if (outfit.weapon) {
    const w = weapon(outfit.weapon.type, weaponLook(fakeJob(outfit.weapon)));
    // 서기 자세: 손에 쥔 무기 끝이 앞(왼쪽) 아래를 향한다
    push("handFront", place(w.object, -0.5, -2.8, 0, { rotZ: 2.3 }));
  }
  push("armFront", bodyPart("armFront", skin, gender));
  if (coat) push("armFront", coatSleeve(coat));
  push("handFront", gloves ? glove(gloves) : bodyPart("handFront", skin, gender));
  return layers;
}

// ---------- 얼굴 목록 ----------

/** 11가지 얼굴. 눈 형태·색·크기·입·눈썹 조합 */
export const FACES: FaceLook[] = [
  { eyeStyle: "round", iris: "eye", eyeSize: 1, mouth: "smile", brow: 0.5 },
  { eyeStyle: "tall", iris: "eye", eyeSize: 1.02, mouth: "flat", brow: 0 },
  { eyeStyle: "sparkle", iris: "eye", eyeSize: 1.05, mouth: "smile", brow: 0.3 },
  { eyeStyle: "sleepy", iris: "eye", eyeSize: 1, mouth: "flat", brow: 0.2 },
  { eyeStyle: "sharp", iris: "eye", eyeSize: 0.98, mouth: "flat", brow: -0.8 },
  { eyeStyle: "round", iris: "hairBlonde", eyeSize: 1.04, mouth: "open", brow: 0.5 },
  { eyeStyle: "tall", iris: "accentBlue", eyeSize: 1, mouth: "smile", brow: 0.4 },
  { eyeStyle: "sparkle", iris: "accentPink", eyeSize: 1.06, mouth: "cat", brow: 0.3 },
  { eyeStyle: "round", iris: "leafDark", eyeSize: 0.94, mouth: "smile", brow: -0.3 },
  { eyeStyle: "sharp", iris: "accentBlue", eyeSize: 1, mouth: "frown", brow: -1 },
  { eyeStyle: "sleepy", iris: "hairAuburn", eyeSize: 1.02, mouth: "smile", brow: 0.6 }
];

// ---------- 레시피 ----------

export const humanoidRecipes: Recipe[] = [
  {
    // avatar/skin/<n>: 머리 + 남녀 몸 부위 8종
    id: "humanoid.body", version: 1, category: "humanoid",
    plan: job => {
      const skin = param<RampName>(job, "skin", "skin1");
      const shots: Shot[] = [partShot(`${job.name}/head`, headFrame(), head(skin), { part: "head" })];
      for (const gender of ["male", "female"] as Gender[]) {
        for (const part of BODY_PARTS) {
          shots.push(partShot(`${job.name}/${gender}/${part}`, partFrame(HUMANOID, part, 1), [bodyPart(part, skin, gender)], { part, gender }));
        }
      }
      return shots;
    }
  },
  {
    // avatar/face/<n>: 눈·감은 눈·입(머리 칸)
    id: "humanoid.face", version: 1, category: "humanoid",
    plan: job => {
      const look = FACES[param(job, "face", 0)];
      return [
        partShot(`${job.name}/eyes`, headFrame(), [faceEyes(look, false)], { part: "eyes" }),
        partShot(`${job.name}/eyesBlink`, headFrame(), [faceEyes(look, true)], { part: "eyesBlink" }),
        partShot(`${job.name}/mouth`, headFrame(), [faceMouth(look.mouth)], { part: "mouth" })
      ];
    }
  },
  {
    // avatar/expression: 표정용 공용 입·눈(머리 칸)
    id: "humanoid.expression", version: 1, category: "humanoid",
    plan: job => {
      const base = FACES[0];
      const mouths: MouthStyle[] = ["smile", "open", "frown", "o", "cat"];
      return [
        ...mouths.map(m => partShot(`${job.name}/mouth-${m}`, headFrame(), [faceMouth(m)], { part: "mouth" })),
        partShot(`${job.name}/eyes-happy`, headFrame(), [faceEyes({ ...base, eyeStyle: "happy" }, false)], { part: "eyes" }),
        partShot(`${job.name}/eyes-angry`, headFrame(), [faceEyes({ ...base, eyeStyle: "sharp", brow: -1.2 }, false)], { part: "eyes" })
      ];
    }
  },
  {
    // avatar/hair/<n>: 앞(얼굴 위)·뒤(머리 뒤) 두 layer
    id: "humanoid.hair", version: 1, category: "humanoid",
    plan: (job, { rng }) => {
      const style = HAIR_STYLES[param(job, "style", 0)];
      const color = param<RampName>(job, "color", "hairBrown");
      return [
        partShot(`${job.name}/front`, headFrame(), [hairFront(style, color, rng.fork("hair"))], { part: "hairFront", style: param(job, "style", 0), color }),
        partShot(`${job.name}/back`, headFrame(), [hairBack(style, color, rng.fork("hair"))], { part: "hairBack", style: param(job, "style", 0), color })
      ];
    }
  },
  {
    // npc/<id>, avatar/preview/<n>: 부위를 서기 자세 뼈 위치에 놓은 전신(발 기준점)
    // <이름>/blink: 눈만 감은 같은 전신(CL10 NPC 눈 깜박임). 크기·origin을 full과 같게 둬 그대로 바꿔 끼운다.
    id: "humanoid.composite", version: 1, category: "humanoid",
    plan: (job, { rng }) => {
      const full = footShot(`${job.name}/full`, composite(job, rng), { part: "full", loadout: job.params });
      const closed = composite(job, rng, true);
      return [full, { ...full, name: `${job.name}/blink`, layers: () => closed, meta: { part: "blink" } }];
    }
  }
];
