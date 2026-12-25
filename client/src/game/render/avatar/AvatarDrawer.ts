// CL10 ActorRenderer의 HumanoidBodyDrawer 구현(CL09): 다른 캐릭터·외형이 있는 NPC를 아바타 리그로 그린다.
// 사용: actors.setHumanoidDrawer(new AvatarHumanoidDrawer(assets, parts, index.data.items)); atlas는 avatarAtlases(index)를 미리 acquire.
//
// - 캐릭터(kind 1): 서버가 외형(피부·얼굴·헤어)을 보내지 않으므로(계획 2.3) 기본 외형 + ActorView.Equipment 아이템으로 그린다.
// - NPC(kind 2): ActorView.appearance가 있으면 그 값을 생성 옵션 번호로 접어(아래 lookFromAppearance, 임시 규칙) 그리고,
//   없으면 false를 돌려 CL10 전신 sprite로 그린다.
// - 자세는 서버 action, 방향은 flipX, 클립 위상은 view 경과 시간이다. 이름표·판정·보간은 CL10 view가 그대로 한다.
import type { ActorProjection } from "../../../features/world/projection";
import type { VisualIndex } from "../../assets/VisualIndex";
import type { HumanoidBodyDrawer, HumanoidDrawParams } from "../actors/NpcView";
import type { RigRenderer } from "../Rig";
import type { SpriteBatch } from "../SpriteBatch";
import type { AvatarLook, AvatarPartResolver } from "./AvatarParts";
import { AvatarView, type AvatarRigAssets } from "./AvatarRig";

/**
 * 미리 읽는 아바타 atlas(visual index sets의 avatar/·equip/·weapon/ frame: 피부·얼굴·헤어·미리보기·장비·무기).
 * 정식 그림(2026-10-10)은 몸(poe-avatar-body)과 장비·무기(poe-avatar-equip) 두 atlas다. procart 때는 모두 pc-avatar 하나라
 * 장비도 함께 미리 읽혔으므로 같은 동작(옷이 늦게 뜨지 않음)을 유지하려고 장비 atlas도 미리 읽는다.
 */
export function avatarAtlases(index: VisualIndex): string[] {
  const atlases = new Set<string>();
  for (const [name, set] of Object.entries(index.data.sets)) {
    if (name.startsWith("avatar/") || name.startsWith("equip/") || name.startsWith("weapon/")) atlases.add(set.atlas);
  }
  return [...atlases].sort();
}

/**
 * NPC 외형 번호 → 생성 옵션(임시 규칙). 원본 외형 ID 대역과 생성 옵션의 대응 근거가 없어 나머지 연산으로 접는다.
 * 같은 NPC는 항상 같은 모습이다. 정식 대응표는 콘텐츠 작업(CL26)에서 정한다.
 */
export function lookFromAppearance(appearance: NonNullable<ActorProjection["appearance"]>, equipment: readonly { itemId: number }[] | undefined): AvatarLook {
  const pos = (v: number, n: number) => ((Math.trunc(v) % n) + n) % n;
  return {
    gender: appearance.gender === 1 ? "female" : "male",
    skin: String(pos(appearance.skin, 4) + 1),
    face: String(pos(appearance.face, 11) + 1),
    hair: String(pos(Math.trunc(appearance.hair / 10), 24) + 1),
    equips: equipment?.map(e => e.itemId) ?? []
  };
}

export const DEFAULT_CHARACTER_LOOK: AvatarLook = { gender: "male", skin: "1", face: "1", hair: "1" };

export class AvatarHumanoidDrawer implements HumanoidBodyDrawer {
  private readonly views = new Map<string, { view: AvatarView; lookKey: string; actor: Readonly<ActorProjection>; lastSeen: number; lastTimeMs: number }>();
  private frame = 0;

  constructor(private readonly assets: AvatarRigAssets, private readonly parts: AvatarPartResolver,
    private readonly items: Readonly<Record<string, { equip?: string; weaponType?: string }>>) {}

  draw(batch: SpriteBatch, rigs: RigRenderer, p: HumanoidDrawParams): boolean {
    const actor = p.actor;
    let look: AvatarLook;
    if (actor.kind === 2) {
      if (!actor.appearance) return false;
      look = lookFromAppearance(actor.appearance, actor.equipment);
    } else if (actor.kind === 1) {
      look = { ...DEFAULT_CHARACTER_LOOK, equips: actor.equipment?.map(e => e.itemId) ?? [] };
    } else return false;
    const key = `${actor.slot}:${actor.generation}`;
    const lookKey = JSON.stringify(look);
    let entry = this.views.get(key);
    if (!entry || entry.lookKey !== lookKey) {
      const view = entry?.view ?? new AvatarView(this.assets, this.parts, this.items, { seed: actor.slot * 7919 + actor.generation, nowMs: p.timeMs });
      view.setLook(look);
      entry = { view, lookKey, actor, lastSeen: 0, lastTimeMs: p.timeMs };
      this.views.set(key, entry);
    }
    entry.lastSeen = ++this.frame;
    entry.lastTimeMs = p.timeMs;
    entry.view.setAction(actor.action, p.timeMs);
    entry.view.setFacing(p.flipX ? 1 : -1);
    entry.view.drawWith(batch, rigs, p.x, p.y, p.z, p.timeMs, { alpha: p.alpha });
    // 오래 안 그린 view는 버린다(slot 재사용·AOI 이탈)
    if (this.views.size > 512) for (const [k, v] of this.views) if (this.frame - v.lastSeen > 600) this.views.delete(k);
    return true;
  }

  /** 다른 캐릭터 공격 자세(S2). view 시계는 지난 그리기 시각이다(1프레임 안 오차). */
  attack(actor: { slot: number; generation: number }, input: { stance?: number | string; attackId?: string; skillId?: number }): string | undefined {
    const entry = this.views.get(`${actor.slot}:${actor.generation}`);
    return entry?.view.attack({ stance: input.stance, attackId: input.attackId, skillId: input.skillId }, entry.lastTimeMs);
  }

  emote(actor: { slot: number; generation: number }, emotion: number): void {
    const entry = this.views.get(`${actor.slot}:${actor.generation}`);
    entry?.view.emote(emotion, entry.lastTimeMs);
  }
}
