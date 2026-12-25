// 지역 기본 세트 JSON(CL26)을 지역 정의표(tools/procart/jobs/regions.mjs)로 다시 쓴다.
// 출력: assets-src/maps/regions/<region>.json(커밋), assets-src/maps/map-regions.json(맵 → 지역 배정, 커밋)
// forest.json(CL08·CL16 Poe 정식 그림 세트)은 손으로 관리하므로 쓰지 않는다. 지형 수치·포탈 frame은 forest 값을 따른다.
//
// 사용: node tools/assets/write-regions.mjs   (그 뒤 npm --prefix tools/assets run build)
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REGIONS, regionOfMap } from "../procart/jobs/regions.mjs";
import { REPO_ROOT, compareText, stableJson } from "./lib/common.mjs";

const REGION_DIR = join(REPO_ROOT, "assets-src", "maps", "regions");
const forest = JSON.parse(readFileSync(join(REGION_DIR, "forest.json"), "utf8"));

for (const region of REGIONS) {
  const bg = layer => `bg/${region.name}/${layer}`;
  const backgrounds = [
    { sprite: bg("sky"), type: "fill" },
    ...(region.clouds ? [{ sprite: bg("clouds"), type: "scroll", rx: 0.08, ry: 0.04, x: 0, y: -430, vx: -6, fillBelow: false, alpha: 0.95 }] : []),
    { sprite: bg("mountains"), type: "htile", rx: 0.15, ry: 0.06, x: -200, y: -170 },
    { sprite: bg("hills"), type: "htile", rx: 0.35, ry: 0.15, x: 120, y: -120 },
    { sprite: bg("treeline"), type: "htile", rx: 0.6, ry: 0.3, x: 0, y: -40 }
  ];
  const json = {
    region: region.name,
    areaName: region.areaName,
    bgm: forest.bgm,
    terrain: { ...forest.terrain, material: `terrain/${region.name}` },
    backgrounds,
    decor: {
      spacing: forest.decor.spacing,
      clearance: forest.decor.clearance,
      items: region.decor.map(item => ({ ...item, sprite: `obj/${region.name}/${item.sprite}` }))
    },
    portal: forest.portal
  };
  writeFileSync(join(REGION_DIR, `${region.name}.json`), stableJson(json));
}

// 맵 → 지역 배정(build-visual-index가 visual 파일 없는 맵의 index 항목에 쓴다)
const maps = JSON.parse(readFileSync(join(REPO_ROOT, "content", "rules", "maps.json"), "utf8")).maps;
const assignment = {};
for (const map of [...maps].sort((a, b) => compareText(String(a.mapId), String(b.mapId)))) assignment[String(map.mapId)] = regionOfMap(map.mapId);
writeFileSync(join(REPO_ROOT, "assets-src", "maps", "map-regions.json"), stableJson({
  comment: "맵 → 지역 기본 세트(CL26). tools/assets/write-regions.mjs가 tools/procart/jobs/regions.mjs의 규칙으로 만든다. 맵 visual 파일의 region이 있으면 그것이 우선이다.",
  maps: assignment
}));
const counts = {};
for (const region of Object.values(assignment)) counts[region] = (counts[region] ?? 0) + 1;
console.log(`지역 세트 ${REGIONS.length}개를 썼다. 맵 배정: ${JSON.stringify(counts)}`);
