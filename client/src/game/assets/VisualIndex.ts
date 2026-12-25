// content ID → 자산 묶음(set) 조회다. index에 없는 ID는 분류별 대체 set을 돌려주고 누락 수를 센다(5.1절 4).
// 판정(공격 대상·줍기·클릭)은 여기 결과를 쓰지 않고 content의 hitbox·collisionBounds를 쓴다(5.1절 5).
import type { ActorVisualEntry, AssetClass, ItemVisualEntry, MapVisualEntry, SkillVisualEntry, VisualIndexData, VisualSet } from "./AssetManifest";
import { assetClassOf } from "./AssetManifest";

export type VisualKind = "actor" | "npc" | "item" | "skill" | "map";

export interface ResolvedSet extends VisualSet {
  /** set 이름 */
  name: string;
  assetClass: AssetClass;
}

export interface VisualLookup<E> {
  /** 조회한 ID */
  id: string;
  /** index 항목. 누락이면 undefined다. */
  entry: E | undefined;
  /** 그릴 기본 set. 누락이면 분류별 대체 set이다. */
  set: ResolvedSet;
  /** index에 ID가 없어 대체 set을 돌려줬는지 여부 */
  missing: boolean;
}

export class VisualIndex {
  private readonly missingIds: Record<VisualKind, Set<string>> = {
    actor: new Set(), npc: new Set(), item: new Set(), skill: new Set(), map: new Set()
  };

  constructor(readonly data: VisualIndexData) {}

  /** 몹·리액터·소환수 등 actor content ID. "npc:" 접두어면 npc()로 넘긴다. */
  actor(contentId: string): VisualLookup<ActorVisualEntry> {
    if (contentId.startsWith("npc:")) return this.npc(contentId);
    const entry = this.data.actors[contentId];
    const fallback = contentId.startsWith("mob:") ? this.data.fallback.mob : this.data.fallback.actor;
    return this.lookup("actor", contentId, entry, entry?.set, fallback);
  }

  /** NPC. 숫자 ID나 "npc:<id>"를 받는다. */
  npc(npcId: number | string): VisualLookup<ActorVisualEntry> {
    const id = typeof npcId === "number" || !npcId.startsWith("npc:") ? `npc:${npcId}` : npcId;
    const entry = this.data.npcs[id];
    return this.lookup("npc", id, entry, entry?.set, this.data.fallback.npc);
  }

  /** 아이템 아이콘 */
  item(itemId: number | string): VisualLookup<ItemVisualEntry> {
    const id = String(itemId);
    const entry = this.data.items[id];
    return this.lookup("item", id, entry, entry?.icon, this.data.fallback.item);
  }

  /** 스킬 아이콘 */
  skill(skillId: number | string): VisualLookup<SkillVisualEntry> {
    const id = String(skillId);
    const entry = this.data.skills[id];
    return this.lookup("skill", id, entry, entry?.icon, this.data.fallback.skill);
  }

  /** 맵 visual. 대체 맵 visual은 없으므로 누락이면 undefined를 돌려주고 수를 센다. */
  map(mapId: number | string): MapVisualEntry | undefined {
    const id = String(mapId);
    const entry = this.data.maps[id];
    if (!entry) this.missingIds.map.add(id);
    return entry;
  }

  /** set 이름 → 자산 묶음 */
  set(name: string): ResolvedSet | undefined {
    const set = this.data.sets[name];
    return set ? { ...set, name, assetClass: assetClassOf(set.status, set.provenance) } : undefined;
  }

  /** atlas 이름 → frame JSON 경로(public/assets 기준) */
  atlasPath(atlas: string): string | undefined {
    return this.data.atlases[atlas];
  }

  /** 개발 overlay용: 분류별로 index에 없어 대체 그림을 쓴 서로 다른 ID 수 */
  missingCounts(): Record<VisualKind, number> {
    return {
      actor: this.missingIds.actor.size, npc: this.missingIds.npc.size, item: this.missingIds.item.size,
      skill: this.missingIds.skill.size, map: this.missingIds.map.size
    };
  }

  missingIdList(kind: VisualKind): string[] {
    return [...this.missingIds[kind]];
  }

  private lookup<E>(kind: VisualKind, id: string, entry: E | undefined, setName: string | undefined, fallbackSet: string): VisualLookup<E> {
    const set = setName === undefined ? undefined : this.set(setName);
    if (entry && set) return { id, entry, set, missing: false };
    this.missingIds[kind].add(id);
    const fallback = this.set(fallbackSet);
    if (!fallback) throw new Error(`visual index에 대체 set '${fallbackSet}'가 없다`);
    return { id, entry: undefined, set: fallback, missing: true };
  }
}
