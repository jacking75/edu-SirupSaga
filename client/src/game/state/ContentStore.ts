import type { ActorContent, ContentPreview, MapContent } from "../../content";

export type RulePackName = "combat" | "items" | "abilities" | "npcs" | "events";

/**
 * 콘텐츠 preview와 rule pack을 한 번만 받아 공유한다. controller마다 따로 내려받지 않는다.
 * 조회 함수는 아직 받지 않은 pack이면 undefined를 돌려준다.
 */
export class ContentStore {
  private previewValue: ContentPreview | undefined;
  private readonly packs = new Map<RulePackName, Promise<unknown>>();
  private readonly loaded = new Map<RulePackName, unknown>();

  constructor(private readonly fetcher: typeof fetch = (input, init) => fetch(input, init)) {}

  setPreview(preview: ContentPreview | undefined): void { this.previewValue = preview; }
  get preview(): ContentPreview | undefined { return this.previewValue; }

  /** rule pack을 내려받는다. 같은 이름은 한 번만 요청하고, 실패하면 다음 호출에서 다시 요청한다. */
  rules<T>(name: RulePackName): Promise<T> {
    let pack = this.packs.get(name);
    if (!pack) {
      pack = this.fetcher(`/api/content/rules/${name}`).then(async response => {
        if (!response.ok) throw new Error(`${name} 규칙 응답을 받지 못했다.`);
        const value = await response.json();
        this.loaded.set(name, value);
        return value;
      });
      pack.catch(() => { if (this.packs.get(name) === pack) this.packs.delete(name); });
      this.packs.set(name, pack);
    }
    return pack as Promise<T>;
  }

  loadedRules<T>(name: RulePackName): T | undefined { return this.loaded.get(name) as T | undefined; }

  map(id: number): MapContent | undefined { return this.previewValue?.maps.find(map => map.mapId === id); }
  npc(id: number): ActorContent | undefined { return this.previewValue?.actors.find(actor => actor.contentId === `npc:${id}`); }
  mob(id: number): { mobId: number } & Record<string, unknown> | undefined {
    return this.loadedRules<{ mobs?: ({ mobId: number } & Record<string, unknown>)[] }>("combat")?.mobs?.find(mob => mob.mobId === id);
  }
  itemName(id: number): string | undefined {
    return this.loadedRules<{ items?: { itemId: number; name: string }[] }>("items")?.items?.find(item => item.itemId === id)?.name;
  }
  skill(id: number): ({ skillId: number } & Record<string, unknown>) | undefined {
    return this.loadedRules<{ skills?: ({ skillId: number } & Record<string, unknown>)[] }>("abilities")?.skills?.find(skill => skill.skillId === id);
  }
}
