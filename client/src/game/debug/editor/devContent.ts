// 맵 편집기가 Vite 개발 서버의 읽기 전용 경로(vite.config.ts `sirupDevFiles`)로 저장소 파일을 읽는다(CL07, 개발 전용).
// API 서버 없이 동작해야 하므로 `/api/content/preview`를 쓰지 않는다.
import type { MapContent } from "../../../content";
import { parseDesign, type MapDesign } from "./designModel";

const BASE = "/__sirup-dev";

export interface ActorSummary {
  contentId: string;
  name: string;
  category: string;
}

export interface DevContent {
  maps: MapContent[];
  /** event-maps.json에 있는 맵 id */
  eventMapIds: Set<number>;
  actors: ActorSummary[];
}

async function getJson(path: string): Promise<unknown> {
  const response = await fetch(`${BASE}/${path}`, { cache: "no-store" });
  if (!response.ok) throw new Error(`${path}: ${response.status}(Vite 개발 서버의 /__sirup-dev 경로가 필요하다)`);
  return response.json();
}

export async function loadDevContent(): Promise<DevContent> {
  const [maps, eventMaps, preview] = await Promise.all([
    getJson("content/rules/maps.json") as Promise<{ maps: MapContent[] }>,
    getJson("content/rules/event-maps.json") as Promise<{ maps: { mapId: number }[] }>,
    getJson("content/preview.json") as Promise<{ actors: ActorSummary[] }>
  ]);
  return {
    maps: maps.maps,
    eventMapIds: new Set(eventMaps.maps.map(map => map.mapId)),
    actors: preview.actors.map(({ contentId, name, category }) => ({ contentId, name, category }))
  };
}

/** 저장소의 assets-src/maps/designs/<mapId>.json. 없으면 null. */
export async function loadRepoDesign(mapId: number): Promise<MapDesign | null> {
  const response = await fetch(`${BASE}/designs/${mapId}.json`, { cache: "no-store" });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`설계 ${mapId}: ${response.status}`);
  return parseDesign(await response.json(), `assets-src/maps/designs/${mapId}.json`);
}
