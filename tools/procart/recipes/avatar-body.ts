// 사람(캐릭터·NPC) 마네킹 공통 치수와 몸 부위 도형. humanoid.ts(몸·얼굴·헤어·합성)와 equip.ts(장비)가 함께 쓴다.
//
// 좌표: 부위마다 pivot(humanoid-parts-v1 칸의 부모 부착점)이 원점이고 y는 위가 +, 1 단위 = 1x px(리그 단위 1).
// 뼈 위치는 계획 6.5 humanoid-v1(템플릿 bones)과 같다. 머리 높이 약 37 : 목 아래 몸 46(1:1.2 치비), 키 약 84px.
import type { Object3D } from "three";
import { capsule, cylinder, sphere } from "../core/shapes.ts";
import { boneWorld, HUMANOID } from "../core/templates.ts";
import { OUTLINE_WIDTH, flatMesh, group, place, ramp, toonMesh, type RampName } from "../core/toon.ts";

export type Gender = "male" | "female";
export type BodyPart = "torso" | "pelvis" | "armFront" | "armBack" | "handFront" | "handBack" | "legFront" | "legBack";
export const BODY_PARTS: BodyPart[] = ["torso", "pelvis", "armFront", "armBack", "handFront", "handBack", "legFront", "legBack"];

/** 뼈 위치(리그 단위, root 기준, y 아래) */
export const BONES = boneWorld(HUMANOID);

/** 다리 길이(골반 뼈 → 발바닥) */
export const LEG_LENGTH = 20;
/** 발바닥 높이: 외곽선까지 포함한 그림 아래 끝이 발 기준점에 닿게 한다 */
export const SOLE = -LEG_LENGTH + OUTLINE_WIDTH;

export interface BodyShape {
  torsoRx: number;
  torsoRy: number;
  pelvisRx: number;
  armR: number;
  legR: number;
}

export function bodyShape(gender: Gender): BodyShape {
  return gender === "male"
    ? { torsoRx: 7.6, torsoRy: 8.2, pelvisRx: 7.4, armR: 2.75, legR: 3.25 }
    : { torsoRx: 6.6, torsoRy: 8.0, pelvisRx: 7.8, armR: 2.5, legR: 3.05 };
}

// ---------- 몸 부위(pivot 기준) ----------

export function torso(skin: RampName, shape: BodyShape): Object3D {
  return group(
    place(toonMesh(cylinder(2.5, 2.8, 6, 14), skin), 0, 13, -1),
    place(toonMesh(sphere(1, 28), skin), 0, 6.2, 0, { scale: [shape.torsoRx, shape.torsoRy, 5.4] })
  );
}

export function pelvis(skin: RampName, shape: BodyShape): Object3D {
  return place(toonMesh(sphere(1, 26), skin), 0, 3.8, 0, { scale: [shape.pelvisRx, 6.2, 5.4] });
}

/** 팔: pivot 어깨, 손 joint는 12 아래 */
export function arm(skin: RampName, shape: BodyShape): Object3D {
  return place(toonMesh(capsule(shape.armR, 11.5 - shape.armR, 14), skin), 0, -6, 0);
}

/** 손: pivot 손목. 주먹 쥔 모양 */
export function hand(skin: RampName): Object3D {
  return group(
    place(toonMesh(sphere(1, 18), skin), -0.4, -2.8, 0, { scale: [3.2, 3.3, 3.0] }),
    place(toonMesh(sphere(1, 12), skin), -2.7, -2.0, 1.2, { scale: [1.3, 1.6, 1.2] })
  );
}

/** 다리: pivot 엉덩이, 발바닥 SOLE. 발끝은 왼쪽(앞)이다 */
export function leg(skin: RampName, shape: BodyShape): Object3D {
  return group(
    place(toonMesh(capsule(shape.legR, 14 - shape.legR, 14), skin), 0, -8.2, 0),
    place(toonMesh(sphere(1, 18), skin), -1.6, SOLE + 2.3, 0.5, { scale: [4.4, 2.3, 3.3] })
  );
}

/** 머리: pivot 목 아래. 머리뼈 가운데 (0, 19), 반지름 약 17 */
export const HEAD_CENTER: [number, number] = [0, 19.5];
export const HEAD_R = 17;

/** 머리는 두 layer다: 목·머리뼈, 그 위에 귀(외곽선이 머리 위에 그려지게). */
export function head(skin: RampName): Object3D[] {
  const [cx, cy] = HEAD_CENTER;
  return [
    group(
      place(toonMesh(cylinder(2.6, 2.6, 6, 14), skin), 0.8, 2.4, -1),
      place(toonMesh(sphere(1, 40), skin), cx, cy, 0, { scale: [HEAD_R, HEAD_R * 0.95, HEAD_R * 0.92] })
    ),
    group(
      place(toonMesh(sphere(1, 18), skin), cx + 10.8, cy - 3.2, 0, { scale: [2.8, 3.8, 2] }),
      place(flatMesh(sphere(1, 12), ramp(skin)[2]), cx + 10.6, cy - 3.2, 2.2, { scale: [1.2, 2.1, 0.2] })
    )
  ];
}

/** 얼굴 부품 위치(머리 pivot 기준) */
export const FACE = {
  eyes: [-6.5, 16.5] as [number, number],
  eyeGap: 8.8,
  mouth: [-11, 7.8] as [number, number],
  z: 30
};

/** 피부 묶음 이름 */
export const SKINS: RampName[] = ["skin1", "skin2", "skin3", "skin4"];
