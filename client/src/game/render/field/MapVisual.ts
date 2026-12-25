// 맵 표현 묶음(CL08): 섬 지형·사다리(한 mesh) + 배경 parallax + 장식 오브젝트 + 포탈 + 미니맵.
//
// 입력은 판정 지형(MapGeometry: content MapContent 모양, 서버 MapEnter·WorldStore가 나중에 준다) + map visual JSON +
// visual index·AssetLoader다. 개발 장면은 개발 전용 content 로더로 MapGeometry를 만든다. 이 모듈은 로더를 모른다.
//
// 사용(게임 장면·개발 장면):
//   const sources = await loadRegionAndVisual(meta, index, map.mapId);
//   const visual = await MapVisual.create({ renderer, loader, index }, map, sources);
//   renderer.camera.setBounds(visual.cameraBounds);
//   매 프레임 renderer.beginFrame() 뒤 visual.draw(nowMs) → actor push → renderer.render()
//   visual.minimap.element를 UI에 붙이고 visual.updateMinimap(dots, nowMs)
//   스크립트·이벤트 포탈: visual.portals.setActive(id, true)
//   맵을 떠날 때 visual.dispose()(atlas 묶음 release)
import type { MapContent } from "../../../content";
import type { AssetLoader } from "../../assets/AssetLoader";
import { loadAssetData, type AssetMeta } from "../../assets/AssetManifest";
import type { VisualIndex } from "../../assets/VisualIndex";
import { mapActorAtlases } from "../actors/ActorAssets";
import type { AtlasFrame } from "../Atlas";
import type { Renderer } from "../Renderer";
import { Background } from "./Background";
import { IslandTerrain, pieceMetrics, terrainAtlases, terrainFrames } from "./IslandTerrain";
import { DEFAULT_REGION, resolveMapVisual, scatterDecor, visualSetNames, type MapObject, type MapVisualSource, type ResolvedMapVisual } from "./mapVisualData";
import { Minimap, type MinimapDot } from "./Minimap";
import { ObjectLayer } from "./ObjectLayer";
import { PortalView } from "./PortalView";
import { layoutTerrain, type TerrainLayout } from "./terrainLayout";

/** 판정 지형. content MapContent에서 표현에 필요한 부분이다(CL07 편집기 TerrainPreviewMap과 같다). */
export type MapGeometry = Pick<MapContent, "mapId" | "name" | "bounds" | "footholds" | "ladders" | "portals" | "spawns">;

export interface MapVisualSources {
  region: MapVisualSource;
  /** 맵 visual 파일. 없으면 지역 기본 세트로 자동 구성한다. */
  visual?: MapVisualSource;
}

/** visual index의 지역 기본 세트와 맵 visual 파일을 읽는다(manifest data에 등록된 것만). */
export async function loadRegionAndVisual(meta: AssetMeta, index: VisualIndex, mapId: number): Promise<MapVisualSources> {
  const entry = index.map(mapId);
  const regions = meta.index.regions ?? {};
  const regionEntry = regions[entry?.region ?? DEFAULT_REGION] ?? regions[DEFAULT_REGION];
  const [region, visual] = await Promise.all([
    regionEntry ? loadAssetData<MapVisualSource>(meta, regionEntry.visual) : Promise.resolve({} as MapVisualSource),
    entry?.visual ? loadAssetData<MapVisualSource>(meta, entry.visual) : Promise.resolve(undefined)
  ]);
  return { region, visual };
}

export interface MapVisualDeps {
  renderer: Renderer;
  loader: AssetLoader;
  index: VisualIndex;
}

export interface MapVisualStats {
  terrainQuads: number;
  terrainMeshes: number;
  chains: string;
  backgroundLayers: number;
  objects: number;
  objectsDrawn: number;
  portalsDrawn: number;
  missingSets: number;
}

export class MapVisual {
  readonly minimap = new Minimap();
  readonly portals: PortalView;
  private terrain: IslandTerrain;
  private readonly background: Background;
  private readonly objectLayer: ObjectLayer;
  private readonly bundle: string;
  private objectsDrawn = 0;
  private portalsDrawn = 0;

  private constructor(
    private readonly deps: MapVisualDeps,
    readonly map: MapGeometry,
    readonly visual: ResolvedMapVisual,
    readonly layout: TerrainLayout,
    readonly objects: { objects: MapObject[]; front: MapObject[] },
    readonly missingSets: string[],
    bundle: string
  ) {
    const { renderer, loader, index } = deps;
    this.bundle = bundle;
    const frameOf = (name: string): AtlasFrame | undefined => {
      const set = index.set(name);
      return set ? loader.resolveSet(set) : undefined;
    };
    this.terrain = new IslandTerrain(renderer, layout, terrainFrames(index, loader, visual.terrain));
    this.background = new Background(
      visual.backgrounds.flatMap(def => { const frame = frameOf(def.sprite); return frame ? [{ def, frame }] : []; }),
      visual.camera
    );
    this.objectLayer = new ObjectLayer(objects.objects, objects.front, frameOf);
    const portalFrames = (visual.portal?.frames ?? []).map(frameOf).filter((frame): frame is AtlasFrame => frame !== undefined);
    this.portals = new PortalView(map.portals, visual.portal, portalFrames);
    this.minimap.setMap(visual.areaName, visual.minimapName, { limits: visual.camera, chains: layout.chains, ladders: map.ladders });
  }

  /** 지형을 조립하고 필요한 atlas를 모두 읽은 뒤 돌려준다(로딩 화면이 이 promise를 기다린다, 4.2절). */
  static async create(deps: MapVisualDeps, map: MapGeometry, sources: MapVisualSources): Promise<MapVisual> {
    const { loader, index } = deps;
    const visual = resolveMapVisual(map, sources.region, sources.visual);
    // 지형 조립·장식 배치에 frame 크기가 필요하므로 이 맵이 쓰는 atlas(지형·배경·오브젝트·장식 후보·포탈)를 먼저 모두 읽는다.
    const names = visualSetNames(visual, visual.objects, visual.front);
    const missingSets = names.filter(name => !index.set(name));
    const atlases = new Set(terrainAtlases(index, visual.terrain));
    for (const name of names) {
      const set = index.set(name);
      if (set) atlases.add(set.atlas);
    }
    // 맵 spawn 몹·NPC 그림도 같은 묶음으로 읽는다(CL26: 전 지역 몹·NPC atlas를 미리 다 읽지 않는다).
    for (const atlas of mapActorAtlases(index, map.spawns.map(spawn => spawn.contentId))) atlases.add(atlas);
    const bundle = `map:${map.mapId}`;
    await loader.acquire(bundle, [...atlases]);
    const frames = terrainFrames(index, loader, visual.terrain);
    const layout = layoutTerrain({ footholds: map.footholds, ladders: map.ladders, camera: visual.camera }, visual.terrain, pieceMetrics(frames), map.mapId);
    let objects = { objects: visual.objects, front: visual.front };
    if (visual.decor) {
      const avoid = [...map.portals, ...map.spawns.filter(spawn => !spawn.contentId.startsWith("mob:")),
        ...map.ladders.flatMap(ladder => [{ x: ladder.x, y: ladder.y1 }, { x: ladder.x, y: ladder.y2 }])];
      const sizeOf = (name: string) => {
        const set = index.set(name);
        return set ? loader.resolveSet(set) : undefined;
      };
      const scattered = scatterDecor(layout.chains, visual.decor, map.mapId, avoid, sizeOf);
      objects = { objects: [...visual.objects, ...scattered.objects], front: [...visual.front, ...scattered.front] };
    }
    if (missingSets.length > 0) console.warn(`[map ${map.mapId}] visual index에 없는 set: ${missingSets.join(", ")}`);
    return new MapVisual(deps, map, visual, layout, objects, missingSets, bundle);
  }

  /** 맵 카메라 한계(없으면 content bounds). renderer.camera.setBounds에 넘긴다. */
  get cameraBounds() { return this.visual.camera; }

  /** 배경 층 가로 흐름 속도(px/s). 배 항해 맵(CL21)이 쓴다. */
  setDrift(pxPerSecond: number): void { this.background.drift = pxPerSecond; }
  /** false면 배경 층을 화면에 고정한다(CL27 저사양 옵션) */
  setParallax(enabled: boolean): void { this.background.parallax = enabled; }

  /** 맵 BGM 소리 ID(맵 visual 또는 지역 세트, CL16) */
  get bgm(): string | undefined { return this.visual.bgm; }

  /** 배경·오브젝트·포탈 sprite를 넣는다. 지형 mesh는 층에 이미 있다. renderer.beginFrame() 뒤에 부른다. */
  draw(nowMs: number): void {
    const { renderer } = this.deps;
    this.background.draw(renderer.sprites, renderer.camera, nowMs);
    this.objectsDrawn = this.objectLayer.draw(renderer.sprites, renderer.camera, nowMs);
    this.portalsDrawn = this.portals.draw(renderer.sprites, renderer.camera, nowMs);
  }

  /** 미니맵 점 갱신. 보이는 포탈 점은 여기서 더한다. */
  updateMinimap(dots: readonly MinimapDot[], nowMs: number): void {
    const portalDots: MinimapDot[] = this.portals.visiblePortals().map(portal => ({ x: portal.x, y: portal.y, kind: "portal" }));
    this.minimap.update([...portalDots, ...dots], nowMs);
  }

  /** 지형 mesh 표시(개발 장면에서 판정 선만 볼 때) */
  setTerrainVisible(visible: boolean): void {
    this.terrain.setVisible(visible);
  }

  stats(): MapVisualStats {
    const kinds = { ground: 0, island: 0, plank: 0 };
    for (const chain of this.layout.chains) kinds[chain.kind] += 1;
    return {
      terrainQuads: this.terrain.quadCount, terrainMeshes: this.terrain.meshes.length,
      chains: `ground ${kinds.ground} · island ${kinds.island} · plank ${kinds.plank}`,
      backgroundLayers: this.background.layerCount, objects: this.objectLayer.count, objectsDrawn: this.objectsDrawn,
      portalsDrawn: this.portalsDrawn, missingSets: this.missingSets.length + this.objectLayer.missing
    };
  }

  dispose(): void {
    this.terrain.dispose();
    this.minimap.dispose();
    this.deps.loader.release(this.bundle);
  }
}
