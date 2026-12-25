// 외형(피부·성별·얼굴·헤어)·장비·표정 → 리그 slot별 부위 frame(CL09).
//
// frame 이름 규칙(CL31 procart·CL09 Poe 공통, frame 이름 = visual index set 이름)
//   피부  avatar/skin/<skin>/head, avatar/skin/<skin>/<gender>/<torso|pelvis|armFront|armBack|handFront|handBack|legFront|legBack>
//   얼굴  avatar/face/<face>/<eyes|eyesBlink|mouth>, 표정 공용 avatar/expression/<eyes-happy|eyes-angry|mouth-smile|…>
//   헤어  avatar/hair/<hair>/<front|back>
//   장비  equip/<slot>/<id>/<부위>(slot: coat·pants·shoes·gloves·cap·cape·shield·earrings·eyeAcc·faceAcc), 무기 weapon/<종류>/<id>
// 장비는 아이템 ID(visual index items[id].equip)나 set 이름(예: Poe 기술 검증 세트 "equip/coat/poe1")으로 받는다.
// 장비 slot 종류 → 리그 slot 연결과 모자 헤어 가림 규칙은 리그 JSON의 equipSlots·hairRules다(계획 6.5).
// slotFrameNames는 순수 계산이라 verify-rig-pose.mjs가 그대로 검사한다.
import type { FrameCache, AtlasFrame } from "../Atlas";
import type { RigAttachments } from "../Rig";
import type { VisualIndex } from "../../assets/VisualIndex";
import type { FaceState } from "./FaceController";
import { weaponTypeOfItem, type WeaponType } from "./Stances";

export type Gender = "male" | "female";

export interface AvatarLook {
  gender: Gender;
  /** "1"~"4"(procart), "poe1"(Poe 기술 검증) */
  skin: string;
  /** "1"~"11", "poe1"·"poe2" */
  face: string;
  /** "1"~"24", "poe1"·"poe2" */
  hair: string;
  /** 착용 장비: 아이템 ID 또는 장비 set 이름 */
  equips?: readonly (number | string)[];
}

/** 리그 JSON의 장비 연결 규칙 */
export interface AvatarRigRules {
  /** 장비 slot 종류(coat 등) → (부위 이름 → 리그 slot) */
  equipSlots: Readonly<Record<string, Readonly<Record<string, string>>>>;
  hairRules: { default: readonly string[]; sets: Readonly<Record<string, readonly string[]>> };
}

export interface ResolvedEquip {
  /** coat·pants·shoes·gloves·cap·cape·shield·earrings·eyeAcc·faceAcc·weapon */
  kind: string;
  /** 장비 set 이름(equip/coat/1040002, weapon/oneHandedSword/1302000) */
  set: string;
  weaponType: WeaponType | null;
}

const BODY_SLOTS: Readonly<Record<string, string>> = {
  body: "torso", pelvis: "pelvis", armFront: "armFront", armBack: "armBack",
  handFront: "handFront", handBack: "handBack", legFront: "legFront", legBack: "legBack"
};

/** 장비 set 이름 → 종류. equip/<slot>/…, weapon/<종류>/… */
export function equipKindOf(set: string): { kind: string; weaponType: WeaponType | null } | null {
  const [root, second] = set.split("/");
  if (root === "weapon") return { kind: "weapon", weaponType: (second as WeaponType) ?? null };
  if (root === "equip" && second) return { kind: second, weaponType: null };
  return null;
}

/** 장비 목록 → set. 아이템 ID는 visual index로 찾고, index에 없으면 무기만 ID 대역으로 종류를 남긴다(그림 없음). */
export function resolveEquips(equips: readonly (number | string)[] | undefined, items: Readonly<Record<string, { equip?: string; weaponType?: string }>>): ResolvedEquip[] {
  const out: ResolvedEquip[] = [];
  for (const equip of equips ?? []) {
    if (typeof equip === "string") {
      const kind = equipKindOf(equip);
      if (kind) out.push({ kind: kind.kind, set: equip, weaponType: kind.weaponType });
      continue;
    }
    const entry = items[String(equip)];
    const kind = entry?.equip ? equipKindOf(entry.equip) : null;
    if (entry?.equip && kind) {
      out.push({ kind: kind.kind, set: entry.equip, weaponType: (entry.weaponType as WeaponType | undefined) ?? kind.weaponType ?? weaponTypeOfItem(equip) });
    } else {
      const weaponType = weaponTypeOfItem(equip);
      if (weaponType) out.push({ kind: "weapon", set: "", weaponType });
    }
  }
  return out;
}

export function weaponOf(equips: readonly ResolvedEquip[]): WeaponType | null {
  return equips.find(e => e.kind === "weapon")?.weaponType ?? null;
}

/** 모자가 가리는 헤어 slot */
export function hiddenHairSlots(equips: readonly ResolvedEquip[], rules: AvatarRigRules): Set<string> {
  const hidden = new Set<string>();
  for (const equip of equips) {
    if (equip.kind !== "cap") continue;
    for (const slot of rules.hairRules.sets[equip.set] ?? rules.hairRules.default) hidden.add(slot);
  }
  return hidden;
}

/**
 * slot → frame 이름(그릴 부위). 순수 계산이다. 같은 slot에 여러 후보가 있으면 뒤의 것(장비)이 피부를 덮어쓴다.
 * options.hideWeapon: 사다리·로프 자세 등 무기를 그리지 않을 때.
 */
export function slotFrameNames(look: AvatarLook, equips: readonly ResolvedEquip[], face: FaceState, rules: AvatarRigRules,
  options: { hideWeapon?: boolean } = {}): Map<string, string> {
  const names = new Map<string, string>();
  const skin = `avatar/skin/${look.skin}`;
  names.set("head", `${skin}/head`);
  for (const [slot, part] of Object.entries(BODY_SLOTS)) names.set(slot, `${skin}/${look.gender}/${part}`);
  const faceSet = `avatar/face/${look.face}`;
  names.set("eyes", face.eyes === "open" ? `${faceSet}/eyes` : face.eyes === "blink" ? `${faceSet}/eyesBlink` : `avatar/expression/eyes-${face.eyes}`);
  names.set("mouth", face.mouth === "default" ? `${faceSet}/mouth` : `avatar/expression/mouth-${face.mouth}`);
  names.set("hairFront", `avatar/hair/${look.hair}/front`);
  names.set("hairBack", `avatar/hair/${look.hair}/back`);
  for (const equip of equips) {
    if (equip.kind === "weapon") {
      if (equip.set && !options.hideWeapon) names.set("weapon", equip.set);
      continue;
    }
    const slots = rules.equipSlots[equip.kind];
    if (!slots) continue;
    for (const [part, slot] of Object.entries(slots)) names.set(slot, `${equip.set}/${part}`);
  }
  for (const slot of hiddenHairSlots(equips, rules)) names.delete(slot);
  return names;
}

/** 부위 frame 조회기. visual index(set → atlas)와 FrameCache(atlas → frame)를 쓴다. 없는 frame은 그리지 않고 센다. */
export class AvatarPartResolver {
  /** 없는 frame 이름(개발 overlay·검증용) */
  readonly missing = new Set<string>();

  constructor(private readonly index: VisualIndex, private readonly frames: FrameCache) {}

  frame(name: string): AtlasFrame | undefined {
    let set = this.index.set(name);
    // 성별 부위가 없는 피부(Poe 기술 검증 피부는 남자만 만들었다)는 male 부위로 대신한다.
    if (!set && name.includes("/female/")) set = this.index.set(name.replace("/female/", "/male/"));
    const frame = set ? this.frames.get(set.atlas, set.frame) : undefined;
    if (!frame) this.missing.add(name);
    return frame;
  }

  attachments(names: ReadonlyMap<string, string>): RigAttachments {
    const out: Record<string, { frame: AtlasFrame }> = {};
    for (const [slot, name] of names) {
      const frame = this.frame(name);
      if (frame) out[slot] = { frame };
    }
    return out;
  }

  /** 외형 목록이 쓰는 atlas 이름(로딩 묶음용) */
  atlasesFor(names: Iterable<string>): string[] {
    const atlases = new Set<string>();
    for (const name of names) {
      const set = this.index.set(name) ?? (name.includes("/female/") ? this.index.set(name.replace("/female/", "/male/")) : undefined);
      if (set) atlases.add(set.atlas);
    }
    return [...atlases].sort();
  }
}

/** 외형이 쓸 수 있는 모든 frame 이름(표정 포함). atlas 미리 읽기용 */
export function allFrameNames(look: AvatarLook, equips: readonly ResolvedEquip[], rules: AvatarRigRules): string[] {
  const names = new Set<string>();
  const faces: FaceState[] = [
    { eyes: "open", mouth: "default" }, { eyes: "blink", mouth: "smile" }, { eyes: "happy", mouth: "open" },
    { eyes: "angry", mouth: "frown" }, { eyes: "open", mouth: "o" }, { eyes: "open", mouth: "cat" }
  ];
  for (const face of faces) for (const name of slotFrameNames(look, equips, face, rules).values()) names.add(name);
  return [...names];
}
