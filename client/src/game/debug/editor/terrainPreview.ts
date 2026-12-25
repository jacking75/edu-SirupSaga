// 맵 편집기의 섬 지형(CL08) 미리보기 연결점이다(CL07, 개발 전용).
//
// 계약: CL08의 `client/src/game/render/field/IslandTerrain.ts`가 다음 함수를 내보내면 편집기의 "섬 지형 미리보기"
// 토글이 자동으로 켜진다. 파일이 없거나 함수가 없으면 토글은 비활성이고 이유를 표시한다.
//
//   export function createTerrainPreview(renderer: Renderer, map: TerrainPreviewMap): TerrainPreview;
//
//   - map은 편집 중인 지형(content MapContent와 같은 모양, 정수 px)이다. visual 파일이 없으면 지역 기본 재료로 그린다.
//   - 미리보기는 자기 mesh를 renderer.layers.add로 맵 layer 키에 넣는다. 편집기 도형은 FOREGROUND 키,
//     격자는 BACKGROUND 키라서 지형 mesh가 격자 위·판정 선 아래에 그려진다.
//   - update(map)은 편집으로 지형이 바뀔 때마다(드래그 중에는 놓을 때) 호출된다. 재료 조립 결과를 다시 만든다.
//   - setVisible(false)는 토글을 끌 때, dispose()는 편집기가 다른 맵을 열거나 끝날 때 호출된다.
//   - 미리보기는 서버 판정을 바꾸지 않는다(그림과 판정 비교용).
//
// import.meta.glob은 파일이 없으면 빈 객체를 돌려주므로 CL08 병합 전에도 빌드가 깨지지 않는다.
import type { MapContent } from "../../../content";
import type { Renderer } from "../../render/Renderer";

export type TerrainPreviewMap = Pick<MapContent, "mapId" | "name" | "bounds" | "footholds" | "ladders" | "portals" | "spawns">;

export interface TerrainPreview {
  update(map: TerrainPreviewMap): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export type TerrainPreviewFactory = (renderer: Renderer, map: TerrainPreviewMap) => TerrainPreview;

const modules = import.meta.glob<{ createTerrainPreview?: TerrainPreviewFactory }>("../../render/field/IslandTerrain.ts");

/** CL08 미리보기 함수. 없으면 { factory: null, reason }. */
export async function loadTerrainPreview(): Promise<{ factory: TerrainPreviewFactory | null; reason: string }> {
  const load = Object.values(modules)[0];
  if (!load) return { factory: null, reason: "CL08 render/field/IslandTerrain.ts가 아직 없다" };
  const module = await load();
  if (typeof module.createTerrainPreview !== "function") return { factory: null, reason: "IslandTerrain.ts에 createTerrainPreview가 없다" };
  return { factory: module.createTerrainPreview, reason: "" };
}
