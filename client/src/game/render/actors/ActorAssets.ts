// actor 표현이 쓰는 자산 조회다(CL10): set → frame, 몹 리그 계열(rig + 클립) 읽기, 몹별 부위 배치로 만든 리그 인스턴스.
//
// 몹 리그: 계열 리그(`mob-blob`·`mob-legged`·`mob-flyer`·`mob-boss`)는 뼈 계층·slot·클립을 정하고, 몹마다 visual index
// `mobRigs[<부위 접두어>]`의 부위 위치(px, 루트 기준 절대 좌표)로 뼈 위치만 바꾼 리그를 만든다. 같은 접두어의 몹은 같은
// Rig 객체를 공유하므로 RigRenderer가 자세 계산을 재사용한다. 부위 그림은 이미 unitScale로 그려져 있어 리그는 크기를 바꾸지 않는다.
// 판정(공격 대상·클릭·줍기)은 여기서 읽지 않는다. content hitbox를 쓴다(5.1절 5).
import { resolveAssetUrl, type AssetMeta, type FetchLike, type MobRigLayout, type VisualSet } from "../../assets/AssetManifest";
import type { VisualIndex } from "../../assets/VisualIndex";
import type { FrameCache, AtlasFrame } from "../Atlas";
import { bindClip, parseRig, type BoundClip, type ClipDef, type Rig, type RigAttachments, type RigBoneDef, type RigDef } from "../Rig";

/** 필드가 늘 쓰는 actor·이펙트 atlas(대체 sprite·공용 아이콘·이펙트·스킬 이펙트·리액터). */
// pc-*는 procart 임시 그림, poe-*는 같은 그림의 정식 atlas(2026-10-10 Codex)다. 둘 중 index에 있는 것만 읽는다.
export const ACTOR_ATLASES = ["fallback-actor", "fallback-icon", "pc-icon", "pc-fx", "pc-fx-skill", "pc-reactor",
  "poe-icon", "poe-icon-skill", "poe-fx", "poe-fx-skill", "poe-reactor"] as const;

/**
 * 필드 공통 묶음으로 미리 읽는 actor atlas. 몹·NPC 그림(전 지역 적용 CL26 이후 수십 atlas)은 여기 넣지 않는다.
 * 맵의 spawn 몹·NPC는 맵 묶음(MapVisual.create, mapActorAtlases)이 읽고, 그 밖에 나타나는 actor는 FrameCache가 처음 그릴 때 읽는다.
 */
export function actorAtlases(index: VisualIndex): string[] {
  return ACTOR_ATLASES.filter(name => index.data.atlases[name] !== undefined);
}

/** 맵 spawn의 몹·NPC 그림이 든 atlas(맵 묶음에 넣어 맵과 함께 읽고 놓는다). 판정은 content hitbox다. */
export function mapActorAtlases(index: VisualIndex, contentIds: Iterable<string>): string[] {
  const atlases = new Set<string>();
  for (const contentId of contentIds) {
    if (contentId.startsWith("character:")) continue;
    const entry = contentId.startsWith("npc:") ? index.data.npcs[contentId] : index.data.actors[contentId];
    const set = entry ? index.data.sets[entry.set] : undefined;
    if (set) atlases.add(set.atlas);
  }
  return [...atlases].sort();
}

/** 리그 JSON의 자산용 추가 필드: 서버 action → 클립 이름 */
export interface RigFamilyDef extends RigDef {
  actionAlias?: Record<string, string>;
}

export interface RigFamily {
  name: string;
  def: RigFamilyDef;
  /** 클립 이름 → 원본 정의. 몹별 리그마다 bindClip으로 묶는다. */
  clips: ReadonlyMap<string, ClipDef>;
}

/** 몹 부위 접두어 하나의 리그 인스턴스 */
export interface MobRig {
  prefix: string;
  family: string;
  rig: Rig;
  clips: ReadonlyMap<string, BoundClip>;
  /** 서버 action(소문자) → 클립 이름 */
  actionAlias: Readonly<Record<string, string>>;
  attachments: RigAttachments;
  /** 눈 감은 부위 조합. eyesBlink가 없으면 attachments와 같다 */
  blinkAttachments: RigAttachments;
  attachmentsKey: string;
  blinkKey: string;
  /** setup 자세 그림 위 끝(루트 기준 y, 음수). 머리 위 연출 위치에 쓴다 */
  top: number;
}

/** 서버 action → 클립 별칭의 기본값(리그 JSON에 actionAlias가 없을 때) */
export const DEFAULT_ACTION_ALIAS: Readonly<Record<string, string>> = {
  idle: "stand", stand: "stand", walk: "move", move: "move", jump: "move", fall: "move", hit: "hit1", dead: "die1", die: "die1", attack: "attack1"
};

/** visual index `rigs`의 리그와 클립을 manifest 경로로 받아 검사한다. 리그 절이 없으면 빈 맵이다. */
export async function loadRigFamilies(meta: AssetMeta, fetchImpl: FetchLike = (input, init) => fetch(input, init)): Promise<Map<string, RigFamily>> {
  const families = new Map<string, RigFamily>();
  const read = async (path: string): Promise<unknown> => {
    if (!meta.manifest.files[path]) throw new Error(`asset manifest에 없는 리그 파일이다: ${path}`);
    const response = await fetchImpl(resolveAssetUrl(meta.baseUrl, path));
    if (!response.ok) throw new Error(`리그 파일을 받지 못했다: ${path} (${response.status})`);
    return await response.json();
  };
  await Promise.all(Object.entries(meta.index.rigs ?? {}).map(async ([name, entry]) => {
    const def = await read(entry.rig) as RigFamilyDef;
    const rig = parseRig(def, entry.rig);
    const clips = new Map<string, ClipDef>();
    await Promise.all(Object.entries(entry.clips).map(async ([clipName, path]) => {
      const clip = await read(path) as ClipDef;
      bindClip(rig, clip, path); // 형식 검사만 한다. 몹별 리그에 다시 묶는다.
      clips.set(clipName, clip);
    }));
    families.set(name, { name, def, clips });
  }));
  return families;
}

/** 계열 리그의 뼈 위치를 부위 배치(루트 기준 절대 px)로 바꾼 리그 정의 */
export function layoutRigDef(def: RigDef, layout: Pick<MobRigLayout, "bones">, name: string): RigDef {
  const byName = new Map(def.bones.map(bone => [bone.name, bone]));
  const absolute = new Map<string, [number, number]>();
  const resolve = (bone: RigBoneDef): [number, number] => {
    const known = absolute.get(bone.name);
    if (known) return known;
    const parent = bone.parent === undefined ? undefined : byName.get(bone.parent);
    const base = parent ? resolve(parent) : [0, 0] as [number, number];
    const placed = layout.bones[bone.name];
    const value: [number, number] = placed ? [placed[0], placed[1]] : [base[0] + (bone.x ?? 0), base[1] + (bone.y ?? 0)];
    absolute.set(bone.name, value);
    return value;
  };
  const bones = def.bones.map(bone => {
    const position = resolve(bone);
    const parent = bone.parent === undefined ? undefined : byName.get(bone.parent);
    const parentPosition = parent ? resolve(parent) : [0, 0];
    return { ...bone, x: position[0] - parentPosition[0], y: position[1] - parentPosition[1] };
  });
  return { name, bones, slots: def.slots };
}

export class ActorAssets {
  private readonly mobRigs = new Map<string, MobRig | null>();

  constructor(
    readonly index: VisualIndex,
    readonly frames: FrameCache,
    readonly families: ReadonlyMap<string, RigFamily> = new Map()
  ) {}

  /** set 이름의 기본 frame. atlas가 아직 없으면 undefined */
  setFrame(setName: string): AtlasFrame | undefined {
    const set = this.index.set(setName);
    return set ? this.frames.get(set.atlas, set.frame) : undefined;
  }

  /** 이름 그대로 등록된 frame(set 이름 = frame 이름) */
  namedFrame(name: string): AtlasFrame | undefined {
    return this.setFrame(name);
  }

  frameOf(set: VisualSet): AtlasFrame | undefined {
    return this.frames.get(set.atlas, set.frame);
  }

  /**
   * 부위 접두어(actors 항목의 set 이름)의 몹 리그. 배치·리그·부위 frame이 하나라도 없으면 undefined이며
   * 그 몹은 대체 sprite + 절차적 변형으로 그린다. 부위 atlas가 아직 읽히지 않았으면 다음 호출에서 다시 시도한다.
   */
  mobRig(prefix: string): MobRig | undefined {
    const cached = this.mobRigs.get(prefix);
    if (cached !== undefined) return cached ?? undefined;
    const layout = this.index.data.mobRigs?.[prefix];
    const family = layout ? this.families.get(layout.rig) : undefined;
    if (!layout || !family) {
      this.mobRigs.set(prefix, null);
      return undefined;
    }
    const attachments: Record<string, { frame: AtlasFrame }> = {};
    let blink: AtlasFrame | undefined;
    for (const part of layout.parts) {
      const frame = this.namedFrame(`${prefix}/${part}`);
      if (!frame) return undefined; // atlas 미로딩: 캐시하지 않는다
      if (part === "eyesBlink") blink = frame;
      else attachments[part] = { frame };
    }
    const rig = parseRig(layoutRigDef(family.def, layout, `${family.name}@${prefix}`), `${family.name}@${prefix}`);
    const clips = new Map<string, BoundClip>();
    for (const [name, clip] of family.clips) clips.set(name, bindClip(rig, clip, `${family.name}/${name}`));
    const blinkAttachments = blink && attachments.eyes ? { ...attachments, eyes: { frame: blink } } : attachments;
    let top = 0;
    const positions = setupPositions(rig);
    for (const slot of rig.slots) {
      const part = attachments[slot.name];
      if (part) top = Math.min(top, positions[slot.bone][1] - part.frame.origin[1]);
    }
    const value: MobRig = {
      prefix, family: family.name, rig, clips, actionAlias: { ...DEFAULT_ACTION_ALIAS, ...family.def.actionAlias },
      attachments, blinkAttachments, attachmentsKey: prefix, blinkKey: blink ? `${prefix}#blink` : prefix, top
    };
    this.mobRigs.set(prefix, value);
    return value;
  }
}

/** setup 자세 뼈 원점(루트 기준 px). 몹 리그는 setup 회전·크기가 없다고 보고 위치만 더한다. */
function setupPositions(rig: Rig): [number, number][] {
  const out: [number, number][] = [];
  for (const bone of rig.bones) {
    const parent = bone.parent < 0 ? [0, 0] : out[bone.parent];
    out[bone.index] = [parent[0] + bone.x, parent[1] + bone.y];
  }
  return out;
}
