// 맵 visual·지역 기본 세트 JSON(CL08)을 검사하고 client/public/assets/maps/에 내용 hash 이름으로 복사한다.
// build-visual-index.mjs가 부른다. 형식은 client/src/game/render/field/mapVisualData.ts 머리 주석이 기준이다.
//
// 입력: assets-src/maps/regions/<region>.json, assets-src/maps/visual/<mapId>.json
// 출력: maps/region-<region>.<hash6>.json, maps/<mapId>.<hash6>.json
//   index.regions[region] = { visual }, index.maps[mapId] = { visual, region, bgm?, minimapName? }
//   visual 파일이 없는 맵: index.maps[mapId] = { region } (assets-src/maps/map-regions.json 배정, 없으면 forest)
//   manifest.data[path] = { sha256, bytes, source }
// 검사: 파일 이름 = mapId, content pack에 있는 맵, 알려진 region, 참조 set(배경·오브젝트·장식·포탈 frame)이 sets에 있음,
//       배경 type, 카메라 한계 순서. 지형 재료 조각과 발판 덮임은 check-terrain.mjs가 검사한다.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { PUBLIC_ASSETS_DIR, REPO_ROOT, compareText, sha256, shortHash, sortedObject, stableJson, toPosix } from "./common.mjs";

export const MAP_SOURCE_DIR = join(REPO_ROOT, "assets-src", "maps");
export const MAPS_OUTPUT_DIR = join(PUBLIC_ASSETS_DIR, "maps");
const BACKGROUND_TYPES = new Set(["fill", "htile", "vtile", "tile", "scroll"]);

function readSources(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir).filter(name => name.endsWith(".json")).sort(compareText).map(name => {
    const path = join(dir, name);
    return { name: basename(name, ".json"), source: toPosix(path.slice(REPO_ROOT.length + 1)), json: JSON.parse(readFileSync(path, "utf8")) };
  });
}

function referencedSets(visual) {
  const names = [];
  for (const layer of visual.backgrounds ?? []) names.push(layer.sprite);
  for (const object of [...(visual.objects ?? []), ...(visual.front ?? [])]) names.push(object.sprite);
  if (visual.decor) for (const item of visual.decor.items ?? []) names.push(item.sprite);
  for (const frame of visual.portal?.frames ?? []) names.push(frame);
  return names;
}

function validate(label, visual, sets, errors) {
  for (const name of referencedSets(visual)) {
    if (typeof name !== "string" || !sets[name]) errors.push(`${label}: set '${name}'가 visual index sets에 없다`);
  }
  for (const layer of visual.backgrounds ?? []) {
    if (!BACKGROUND_TYPES.has(layer.type)) errors.push(`${label}: 배경 type '${layer.type}'를 모른다`);
  }
  for (const object of [...(visual.objects ?? []), ...(visual.front ?? [])]) {
    if (!Number.isFinite(object.x) || !Number.isFinite(object.y)) errors.push(`${label}: 오브젝트 ${object.sprite} 좌표가 없다`);
    if (object.layer !== undefined && !(Number.isInteger(object.layer) && object.layer >= 0 && object.layer <= 7)) errors.push(`${label}: 오브젝트 layer ${object.layer}는 0~7이어야 한다`);
  }
  const c = visual.camera;
  if (c && !(c.left < c.right && c.top < c.bottom)) errors.push(`${label}: camera 한계 순서가 맞지 않다`);
  if (visual.terrain?.thickness !== undefined && !(visual.terrain.thickness >= 20)) errors.push(`${label}: terrain.thickness는 20 이상이어야 한다`);
}

/** sets: 이번 빌드의 visual index sets, maps: content pack 맵(Map<string, map>) */
export function buildMapVisuals(sets, maps, errors) {
  const regions = readSources(join(MAP_SOURCE_DIR, "regions"));
  const visuals = readSources(join(MAP_SOURCE_DIR, "visual"));
  const outputs = [];
  const regionIndex = {};
  const mapIndex = {};
  const data = {};
  const regionNames = new Set(regions.map(region => region.name));
  if (!regionNames.has("forest")) errors.push("assets-src/maps/regions/forest.json(기본 지역 세트)이 없다");

  const emit = (prefix, entry) => {
    const text = stableJson(entry.json);
    const path = `maps/${prefix}.${shortHash(text)}.json`;
    outputs.push({ path, text });
    data[path] = { sha256: sha256(text), bytes: Buffer.byteLength(text), source: entry.source };
    return path;
  };
  for (const region of regions) {
    if (region.json.region !== undefined && region.json.region !== region.name) errors.push(`${region.source}: region '${region.json.region}'가 파일 이름과 다르다`);
    if (region.json.mapId !== undefined) errors.push(`${region.source}: 지역 세트에는 mapId를 쓰지 않는다`);
    validate(region.source, region.json, sets, errors);
    regionIndex[region.name] = { visual: emit(`region-${region.name}`, region) };
  }
  for (const visual of visuals) {
    const id = visual.name;
    if (String(visual.json.mapId) !== id) errors.push(`${visual.source}: mapId ${visual.json.mapId}가 파일 이름과 다르다`);
    if (!maps.has(id)) errors.push(`${visual.source}: 맵 ${id}가 현재 content pack에 없다`);
    const region = visual.json.region ?? "forest";
    if (!regionNames.has(region)) errors.push(`${visual.source}: region '${region}' 세트가 없다`);
    validate(visual.source, visual.json, sets, errors);
    const entry = { visual: emit(id, visual), region };
    if (visual.json.bgm) entry.bgm = visual.json.bgm;
    if (visual.json.minimapName) entry.minimapName = visual.json.minimapName;
    mapIndex[id] = entry;
  }
  // visual 파일이 없는 맵은 지역 배정(assets-src/maps/map-regions.json, CL26)만 적는다. 클라이언트는 지역 기본 세트로 자동 구성한다.
  const assignmentPath = join(MAP_SOURCE_DIR, "map-regions.json");
  const assignment = existsSync(assignmentPath) ? JSON.parse(readFileSync(assignmentPath, "utf8")).maps ?? {} : {};
  let assigned = 0;
  for (const id of maps.keys()) {
    if (mapIndex[id]) continue;
    const region = assignment[id] ?? "forest";
    if (!regionNames.has(region)) { errors.push(`map-regions.json: 맵 ${id}의 region '${region}' 세트가 없다`); continue; }
    mapIndex[id] = { region };
    assigned += 1;
  }
  for (const id of Object.keys(assignment)) if (!maps.has(id)) errors.push(`map-regions.json: 맵 ${id}가 현재 content pack에 없다`);
  return { regions: sortedObject(regionIndex), maps: sortedObject(mapIndex), data: sortedObject(data), outputs, sourceCount: { regions: regions.length, maps: visuals.length, assigned } };
}

/** maps/ 디렉터리를 비우고 출력 파일을 쓴다(오래된 hash 파일을 남기지 않는다). */
export function writeMapVisuals(outputs) {
  rmSync(MAPS_OUTPUT_DIR, { recursive: true, force: true });
  if (outputs.length === 0) return;
  mkdirSync(MAPS_OUTPUT_DIR, { recursive: true });
  for (const output of outputs) writeFileSync(join(PUBLIC_ASSETS_DIR, output.path), output.text);
}
