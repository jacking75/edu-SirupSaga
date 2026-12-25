// 렌더 시험용 마네킹 리그와 클립이다(CL06, 개발 전용). 정식 humanoid-v1 리그·클립은 CL09가 만든다.
// 뼈 오프셋은 6.5절 humanoid-v1과 같고, slot은 시험에 필요한 것만 둔다(legFront를 더했다).
// 부위 그림은 CL04 대체 아이콘 frame을 늘려 쓴다. 한 atlas만 쓰므로 리그 부위가 run 하나로 묶이는지 확인할 수 있다.
import type { AtlasFrame } from "../render/Atlas";
import type { ClipDef, RigAttachments, RigDef } from "../render/Rig";

export const TEST_RIG: RigDef = {
  name: "debug-mannequin",
  bones: [
    { name: "root" },
    { name: "pelvis", parent: "root", y: -20 },
    { name: "torso", parent: "pelvis", y: -12 },
    { name: "head", parent: "torso", y: -14 },
    { name: "armFront", parent: "torso", x: 4, y: -10 },
    { name: "handFront", parent: "armFront", y: 12 },
    { name: "armBack", parent: "torso", x: -4, y: -10 },
    { name: "legFront", parent: "pelvis", x: 3 },
    { name: "legBack", parent: "pelvis", x: -3 }
  ],
  slots: [
    { name: "armBack", bone: "armBack", z: 1 },
    { name: "legBack", bone: "legBack", z: 2 },
    { name: "body", bone: "torso", z: 3 },
    { name: "legFront", bone: "legFront", z: 4 },
    { name: "head", bone: "head", z: 6 },
    { name: "weapon", bone: "handFront", z: 10 },
    { name: "armFront", bone: "armFront", z: 11 }
  ]
};

/** 걷기: 다리·팔이 엇갈려 흔들리고 골반이 위아래로 움직인다. */
export const TEST_WALK_CLIP: ClipDef = {
  name: "walk", duration: 720, loop: true, interp: "easeInOut",
  bones: {
    legFront: { rotate: [{ t: 0, v: 28 }, { t: 360, v: -28 }, { t: 720, v: 28 }] },
    legBack: { rotate: [{ t: 0, v: -28 }, { t: 360, v: 28 }, { t: 720, v: -28 }] },
    armFront: { rotate: [{ t: 0, v: -30 }, { t: 360, v: 30 }, { t: 720, v: -30 }] },
    armBack: { rotate: [{ t: 0, v: 30 }, { t: 360, v: -30 }, { t: 720, v: 30 }] },
    pelvis: { translate: [{ t: 0, v: [0, 0] }, { t: 180, v: [0, -2] }, { t: 360, v: [0, 0] }, { t: 540, v: [0, -2] }, { t: 720, v: [0, 0] }] },
    head: { rotate: [{ t: 0, v: -4 }, { t: 360, v: 4 }, { t: 720, v: -4 }] }
  }
};

/** 휘두르기: 팔을 들었다 내려친다. hit 이벤트가 내려친 순간이다. */
export const TEST_SWING_CLIP: ClipDef = {
  name: "swing", duration: 600, loop: true,
  bones: {
    armFront: { rotate: [{ t: 0, v: 0 }, { t: 220, v: 150, interp: "easeInOut" }, { t: 320, v: -40 }, { t: 600, v: 0, interp: "step" }] },
    torso: { rotate: [{ t: 0, v: 0 }, { t: 220, v: 6 }, { t: 320, v: -8 }, { t: 600, v: 0 }] },
    head: { scale: [{ t: 0, v: [1, 1] }, { t: 320, v: [1.08, 0.94] }, { t: 450, v: [1, 1] }] }
  },
  events: [{ t: 320, name: "hit" }]
};

/** 한 atlas의 32×32 아이콘 frame들로 부위를 만든다. 부위 pivot은 frame px(늘리기 전) 기준이다. */
export function testAttachments(frames: { body: AtlasFrame; head: AtlasFrame; limb: AtlasFrame; weapon: AtlasFrame }): RigAttachments {
  const limb = (scaleY: number) => ({ frame: frames.limb, pivot: [16, 2] as const, scaleX: 0.22, scaleY });
  return {
    armBack: limb(0.42),
    legBack: limb(0.64),
    body: { frame: frames.body, pivot: [16, 32], y: 12, scaleX: 0.5, scaleY: 0.82 },
    legFront: limb(0.64),
    head: { frame: frames.head, pivot: [16, 30], scaleX: 0.62, scaleY: 0.62 },
    weapon: { frame: frames.weapon, pivot: [16, 28], rotation: -35, scaleX: 0.18, scaleY: 0.85 },
    armFront: limb(0.42)
  };
}
