// 캐릭터 cutout 리그 아바타(CL09)다. CL10(원격 actor)·CL11(내 캐릭터)·CL12(전투 연출)가 이 클래스로 캐릭터를 만든다.
//
// 사용
//   const assets = await loadAvatarRig(meta);                        // 리그·클립(visual index rigs.humanoid-v1)
//   const parts = new AvatarPartResolver(index, frameCache);         // 부위 frame 조회(atlas는 미리 acquire)
//   const view = new AvatarView(assets, parts, { seed: slot });      // 표정 깜박임 seed
//   view.setLook({ gender, skin, face, hair, equips: [아이템 ID…] }); // 외형·장비(ActorView.Equipment의 ItemId)
//   view.setAction(actor.action, nowMs); view.setFacing(actor.facing); // 서버 Action·Facing(S1)
//   view.attack({ stance: effect.stance, attackId: effect.attackId }, nowMs); // S2 Kind1·2(자기 공격도 같음)
//   view.hit(nowMs); view.emote(effect.value, nowMs);                // 피격(alert + hit 표정), S2 Kind5 표정
//   view.draw(renderer, x, y, z, nowMs); view.drawNameTag(renderer, name, x, y); // x,y = 서버 anchor(발)
// 그림 크기·자세와 무관하게 이름표는 발 아래 NAME_TAG_OFFSET_Y에 둔다. 판정(공격·클릭)은 content bounds를 쓴다.
import type { AssetMeta } from "../../assets/AssetManifest";
import { resolveAssetUrl } from "../../assets/AssetManifest";
import { LayerGroup, sortKey } from "../Layers";
import type { Renderer } from "../Renderer";
import { bindClip, parseRig, type BoundClip, type Rig, type RigAttachments, type RigRenderer } from "../Rig";
import type { SpriteBatch } from "../SpriteBatch";
import { NAME_TAG_STYLE } from "../text/BitmapText";
import { allFrameNames, resolveEquips, slotFrameNames, weaponOf, type AvatarLook, type AvatarPartResolver, type AvatarRigRules, type ResolvedEquip } from "./AvatarParts";
import { FaceController } from "./FaceController";
import { WEAPONLESS_STANCES, chooseAttackStance, resolveStance, type AttackInput, type WeaponType } from "./Stances";

export const AVATAR_RIG_NAME = "humanoid-v1";
/** 이름표 위쪽 끝의 발 기준 아래 오프셋(세계 px). 그림과 무관한 고정값(4.4절 "발 아래") */
export const NAME_TAG_OFFSET_Y = 2;

export interface AvatarRigAssets {
  rig: Rig;
  rules: AvatarRigRules;
  clips: ReadonlyMap<string, BoundClip>;
}

/** rig JSON과 클립 JSON들로 아바타 리그를 만든다(편집기·검사도 같은 경로). */
export function avatarRigFromJson(rigJson: unknown, clipJsons: Readonly<Record<string, unknown>>, source = AVATAR_RIG_NAME): AvatarRigAssets {
  const rig = parseRig(rigJson, source);
  const def = rigJson as { equipSlots?: Record<string, Record<string, string>>; hairRules?: { default?: string[]; sets?: Record<string, string[]> } };
  const equipSlots = Object.fromEntries(Object.entries(def.equipSlots ?? {}).filter(([kind]) => kind !== "comment"));
  const rules: AvatarRigRules = { equipSlots, hairRules: { default: def.hairRules?.default ?? [], sets: def.hairRules?.sets ?? {} } };
  const clips = new Map<string, BoundClip>();
  for (const [name, json] of Object.entries(clipJsons)) clips.set(name, bindClip(rig, json, `${source}/${name}`));
  return { rig, rules, clips };
}

/** visual index rigs 항목에서 리그·클립을 받아 묶는다. */
export async function loadAvatarRig(meta: AssetMeta, name = AVATAR_RIG_NAME, fetchImpl: (url: string) => Promise<Response> = url => fetch(url)): Promise<AvatarRigAssets> {
  const entry = meta.index.rigs?.[name];
  if (!entry) throw new Error(`visual index에 리그 '${name}'가 없다. tools/assets build-visual-index를 다시 실행한다`);
  const get = async (path: string) => {
    const response = await fetchImpl(resolveAssetUrl(meta.baseUrl, path));
    if (!response.ok) throw new Error(`리그 자산을 받지 못했다: ${path} (${response.status})`);
    return await response.json() as unknown;
  };
  const [rigJson, ...clipJsons] = await Promise.all([get(entry.rig), ...Object.values(entry.clips).map(get)]);
  return avatarRigFromJson(rigJson, Object.fromEntries(Object.keys(entry.clips).map((clip, i) => [clip, clipJsons[i]])), name);
}

export interface AvatarDrawOptions { alpha?: number; flash?: number; tint?: number }

/** 캐릭터 하나의 표현 상태. 서버 상태를 바꾸지 않고 연출만 한다. */
export class AvatarView {
  private look: AvatarLook = { gender: "male", skin: "1", face: "1", hair: "1" };
  private lookKey = "";
  private equips: ResolvedEquip[] = [];
  private weapon: WeaponType | null = null;
  private action: string | null = "idle";
  private facing: -1 | 1 = -1;
  private lastHitMs: number | null = null;
  private attackState: { stance: string; startedMs: number; durationMs: number } | null = null;
  private stanceName = "stand1";
  private stanceStartedMs = 0;
  private readonly face: FaceController;
  private attachmentsKey = "";
  private attachments: RigAttachments = {};

  constructor(private readonly assets: AvatarRigAssets, private readonly parts: AvatarPartResolver,
    private readonly items: Readonly<Record<string, { equip?: string; weaponType?: string }>>, options: { seed?: number; nowMs?: number } = {}) {
    this.face = new FaceController(options.seed ?? 1, options.nowMs ?? 0);
    this.stanceStartedMs = options.nowMs ?? 0;
  }

  get stance(): string { return this.stanceName; }
  get weaponType(): WeaponType | null { return this.weapon; }

  setLook(look: AvatarLook): void {
    this.look = look;
    this.equips = resolveEquips(look.equips, this.items);
    this.weapon = weaponOf(this.equips);
    this.lookKey = `${look.gender}|${look.skin}|${look.face}|${look.hair}|${this.equips.map(e => e.set).join(",")}`;
  }

  /** 외형이 쓰는 모든 frame 이름(atlas 미리 읽기용) */
  frameNames(): string[] {
    return allFrameNames(this.look, this.equips, this.assets.rules);
  }

  /** 서버 Action. 자세가 바뀌면 그 시각부터 클립을 재생한다. */
  setAction(action: string | null | undefined, nowMs: number): void {
    this.action = action ?? "idle";
    this.updateStance(nowMs);
  }

  /** 서버 Facing: −1 왼쪽, 1 오른쪽. 그림은 왼쪽을 보고 그렸으므로 오른쪽이면 반전한다. */
  setFacing(facing: number): void {
    this.facing = facing > 0 ? 1 : -1;
  }

  /** 공격 연출을 시작하고 고른 자세를 돌려준다. */
  attack(input: AttackInput, nowMs: number): string {
    const stance = chooseAttackStance(this.weapon, input);
    const clip = this.assets.clips.get(stance);
    this.attackState = { stance, startedMs: nowMs, durationMs: clip?.duration ?? 600 };
    this.updateStance(nowMs);
    return stance;
  }

  hit(nowMs: number): void {
    this.lastHitMs = nowMs;
    this.face.hit(nowMs);
    this.updateStance(nowMs);
  }

  emote(emotion: number, nowMs: number): void {
    this.face.emote(emotion, nowMs);
  }

  /** 자세를 다시 정한다. 자세가 바뀌면 클립을 처음부터 재생한다. */
  private updateStance(nowMs: number): void {
    const stance = resolveStance({ action: this.action, weapon: this.weapon, nowMs, lastHitMs: this.lastHitMs, attack: this.attackState });
    if (this.attackState && stance !== this.attackState.stance && nowMs - this.attackState.startedMs >= this.attackState.durationMs) this.attackState = null;
    if (stance !== this.stanceName) {
      this.stanceName = stance;
      this.stanceStartedMs = this.attackState?.stance === stance ? this.attackState.startedMs : nowMs;
    }
  }

  /** 이 시각의 slot → frame 이름(검사·편집기용) */
  frameNamesAt(nowMs: number): Map<string, string> {
    this.updateStance(nowMs);
    return slotFrameNames(this.look, this.equips, this.face.update(nowMs), this.assets.rules, { hideWeapon: WEAPONLESS_STANCES.has(this.stanceName) });
  }

  /** 리그를 그린다. x, y는 서버 anchor(발 기준점), z는 actor의 바닥 정렬 키(rig.zSpan만큼 비워 둔다). */
  draw(renderer: Renderer, x: number, y: number, z: number, nowMs: number, options: AvatarDrawOptions = {}): void {
    this.drawWith(renderer.sprites, renderer.rigs, x, y, z, nowMs, options);
  }

  /** draw와 같고 batch·리그 렌더러를 직접 받는다(CL10 ActorRenderer의 HumanoidBodyDrawer 경로). */
  drawWith(batch: SpriteBatch, rigs: RigRenderer, x: number, y: number, z: number, nowMs: number, options: AvatarDrawOptions = {}): void {
    if (this.action === "gm-hide") return;
    this.updateStance(nowMs);
    const face = this.face.update(nowMs);
    const hideWeapon = WEAPONLESS_STANCES.has(this.stanceName);
    const key = `${this.lookKey}|${face.eyes}|${face.mouth}|${hideWeapon ? 1 : 0}`;
    if (key !== this.attachmentsKey) {
      this.attachmentsKey = key;
      this.attachments = this.parts.attachments(slotFrameNames(this.look, this.equips, face, this.assets.rules, { hideWeapon }));
    }
    const clip = this.assets.clips.get(this.stanceName) ?? this.assets.clips.get("stand1") ?? null;
    rigs.draw(batch, {
      rig: this.assets.rig, clip, timeMs: nowMs - this.stanceStartedMs,
      attachments: this.attachments, attachmentsKey: key,
      x, y, z, flipX: this.facing > 0, alpha: options.alpha, flash: options.flash, tint: options.tint
    });
  }

  /** 이름표: 발 기준점 아래 고정 오프셋, 월드 UI 층 */
  drawNameTag(renderer: Renderer, name: string, x: number, y: number): void {
    const frame = renderer.text.get(name, NAME_TAG_STYLE);
    if (!frame) return;
    renderer.sprites.push({ frame, x, y: y + NAME_TAG_OFFSET_Y, z: sortKey(LayerGroup.WORLD_UI, 0) });
  }
}
