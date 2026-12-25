// atlas 빌드 결과의 binding과 현재 content pack으로 visual-index.json과 asset-manifest.json을 만든다(6.2절).
//
// 입력: .runtime/assets/atlas-build.json(build-atlas 출력), content/**
// 출력: client/public/assets/visual-index.json, client/public/assets/asset-manifest.json
//
// visual-index.json 형식
//   atlases: atlas 이름 → frame JSON 경로
//   sets:    자산 묶음 이름 → { atlas, frame, status, provenance }. 여러 ID가 같은 set을 공유한다.
//            ID에 묶이지 않은 정식·draft·procart frame도 frame 이름 그대로 set으로 넣는다(지형 재료·부위·이펙트 등).
//   actors/npcs: content ID → { set }, items: itemId → { icon, equip?, weaponType? }, skills: skillId → { icon, effect?, hit? }
//   maps: mapId → { visual?, region, bgm?, minimapName? } (CL08 맵 visual, CL26 지역 배정, lib/mapVisuals.mjs)
//   regions: 지역 이름 → { visual } (CL08 지역 기본 세트. visual이 없는 맵은 이 세트로 자동 구성한다)
//   manifest.data: 맵 visual·지역 JSON(그림이 아닌 자산 데이터)의 SHA·크기·원본 경로
//   fallback: { mob, npc, actor, item, skill } → set 이름, equip·map → null
//   rigs:    리그 이름 → { rig: rig JSON 경로, clips: 클립 이름 → clip JSON 경로 } (build-rigs.mjs)
//   mobRigs: 몹 부위 set 접두어(actors 항목의 set) → { rig, unitScale, bones: 부위 → [x, y] px(root 기준), parts }
// 항목마다 atlas·status를 반복하지 않고 sets로 모아 3,000여 개 ID의 index를 작게 유지한다.
//
// - 같은 ID에 그림이 여럿이면 final > draft > procart > fallback 순으로 하나만 쓴다. 같은 순위가 둘이면 오류다.
// - binding이 가리키는 ID가 현재 content pack에 없으면 오류로 끝낸다.
// - 그림이 하나도 없는 ID와 분류별 개수를 보고한다.
// - assetVersion은 파일 목록이 바뀔 때만 "YYYY.MM.DD-<hash6>"(KST)로 새로 정하고, 같으면 이전 값을 유지한다.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  ATLAS_BUILD_REPORT, CLASS_RANK, PUBLIC_ASSETS_DIR, REPO_ROOT, RIG_BUILD_REPORT, assetClass, compareText, idTables, kstDate,
  loadContentPack, readJson, sha256, sortedObject, stableJson
} from "./lib/common.mjs";
import { buildMapVisuals, writeMapVisuals } from "./lib/mapVisuals.mjs";
import { AUDIO_BUILD_REPORT } from "./lib/common.mjs";

const SECTIONS = ["actors", "npcs", "items", "skills", "maps"];
/** 각 절에서 set 이름을 담는 필드. 첫 필드가 기본 그림이다. */
const SET_FIELDS = {
  actors: ["set", "portrait"],
  npcs: ["set", "portrait"],
  items: ["icon", "equip"],
  skills: ["icon", "effect", "hit"]
};
const EXTRA_FIELDS = { items: ["weaponType"] };
const STATUS_CONFIDENCE = { temporary: 0, draft: 1, final: 2 };
const INDEX_PATH = join(PUBLIC_ASSETS_DIR, "visual-index.json");
const MANIFEST_PATH = join(PUBLIC_ASSETS_DIR, "asset-manifest.json");

/** binding → index 항목과 그 항목이 쓰는 set 목록 */
function entryFor(binding) {
  const entry = {};
  const sets = [];
  for (const field of SET_FIELDS[binding.section]) {
    // actor binding은 set 이름과 기본 frame을 따로 적을 수 있다. 아이콘은 frame 이름이 곧 set 이름이다.
    // 여러 부위로 된 장비는 `equipFrame`처럼 `<필드>Frame`으로 기본 frame을 따로 적는다(부위는 `<set>/<부위>` frame).
    const value = field === "set" ? binding.set ?? binding.frame : binding[field];
    if (value === undefined || value === null) continue;
    const frame = field === "set" ? binding.frame : binding[`${field}Frame`] ?? value;
    entry[field] = value;
    sets.push({ name: value, frame });
  }
  for (const field of EXTRA_FIELDS[binding.section] ?? []) {
    if (binding[field] !== undefined) entry[field] = binding[field];
  }
  return { entry, sets };
}

function fileStatus(statuses) {
  return [...statuses].sort((a, b) => STATUS_CONFIDENCE[a] - STATUS_CONFIDENCE[b])[0];
}

/** 절 하나를 한 줄에 항목 하나로 쓴다. git diff를 읽기 쉽고 들여쓰기보다 작다. */
function formatIndex(index) {
  const lines = ["{"];
  const keys = Object.keys(index);
  keys.forEach((key, keyIndex) => {
    const value = index[key];
    const tail = keyIndex === keys.length - 1 ? "" : ",";
    if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length > 0) {
      const entries = Object.entries(value);
      lines.push(`  ${JSON.stringify(key)}: {`);
      entries.forEach(([id, entry], entryIndex) => {
        lines.push(`    ${JSON.stringify(id)}: ${JSON.stringify(entry)}${entryIndex === entries.length - 1 ? "" : ","}`);
      });
      lines.push(`  }${tail}`);
    } else {
      lines.push(`  ${JSON.stringify(key)}: ${JSON.stringify(value)}${tail}`);
    }
  });
  lines.push("}");
  return `${lines.join("\n")}\n`;
}

function main() {
  if (!existsSync(ATLAS_BUILD_REPORT)) throw new Error("atlas 빌드 결과가 없다. build-atlas.mjs를 먼저 실행한다");
  const build = readJson(ATLAS_BUILD_REPORT);
  const pack = loadContentPack();
  const tables = idTables(pack);

  // ---- binding 선택 ----
  const errors = [];
  const chosen = Object.fromEntries(SECTIONS.map(section => [section, new Map()]));
  for (const binding of build.bindings) {
    const table = tables[binding.section];
    if (!table || !SET_FIELDS[binding.section]) { errors.push(`알 수 없는 절 '${binding.section}' (${binding.id})`); continue; }
    const id = String(binding.id);
    if (!table.has(id)) { errors.push(`${binding.section}: '${id}'가 현재 content pack에 없다`); continue; }
    const current = chosen[binding.section].get(id);
    if (!current || CLASS_RANK[binding.cls] > CLASS_RANK[current.cls]) {
      chosen[binding.section].set(id, binding);
    } else if (CLASS_RANK[binding.cls] === CLASS_RANK[current.cls]
      && JSON.stringify(entryFor(binding).entry) !== JSON.stringify(entryFor(current).entry)) {
      errors.push(`${binding.section}: '${id}'에 같은 순위(${binding.cls}) 그림이 둘 이상 있다`);
    }
  }
  for (const kind of ["mob", "npc", "actor", "item", "skill"]) {
    if (!build.placeholders[kind]) errors.push(`fallback.${kind} placeholder frame이 없다`);
  }

  // ---- set 표 ----
  const sets = {};
  const addSet = (name, frameName) => {
    const frame = build.frames[frameName];
    if (!frame) { errors.push(`set '${name}'의 frame '${frameName}'가 atlas에 없다`); return; }
    const set = { atlas: frame.atlas, frame: frameName, status: frame.status, provenance: frame.provenance };
    if (sets[name] && JSON.stringify(sets[name]) !== JSON.stringify(set)) {
      errors.push(`set '${name}'가 서로 다른 frame을 가리킨다`);
      return;
    }
    sets[name] = set;
  };

  const index = {
    schemaVersion: 1,
    contentHash: pack.contentHash,
    atlases: sortedObject(Object.fromEntries(Object.entries(build.atlases).map(([name, atlas]) => [name, atlas.json])))
  };
  const sectionEntries = {};
  const report = {};
  for (const section of SECTIONS) {
    const entries = {};
    const classes = { final: 0, draft: 0, procart: 0, fallback: 0 };
    for (const [id, binding] of chosen[section]) {
      const { entry, sets: used } = entryFor(binding);
      for (const set of used) addSet(set.name, set.frame);
      entries[id] = entry;
      classes[binding.cls] += 1;
    }
    sectionEntries[section] = sortedObject(entries);
    const missing = [...tables[section].keys()].filter(id => !chosen[section].has(id)).sort(compareText);
    report[section] = { content: tables[section].size, indexed: chosen[section].size, missing: missing.length, missingSample: missing.slice(0, 5), ...classes };
  }
  // 콘텐츠 ID에 묶이지 않은 그림(지형 재료·배경 층·오브젝트·캐릭터 부위·메소 아이콘·이펙트 frame)도
  // 다음 태스크가 이름으로 찾을 수 있게 frame 이름 그대로 set으로 등록한다. 대체 sprite(fallback)는 넣지 않는다.
  let namedSets = 0;
  for (const [frameName, frame] of Object.entries(build.frames)) {
    if (frame.cls === "fallback" || sets[frameName]) continue;
    addSet(frameName, frameName);
    namedSets += 1;
  }
  const fallback = {};
  for (const kind of ["mob", "npc", "actor", "item", "skill"]) {
    const placeholder = build.placeholders[kind];
    if (!placeholder) continue;
    addSet(placeholder.frame, placeholder.frame);
    fallback[kind] = placeholder.frame;
  }
  fallback.equip = null;
  fallback.map = null;

  // ---- 맵 visual(CL08) ----
  const mapVisuals = buildMapVisuals(sets, pack.maps, errors);
  for (const id of Object.keys(mapVisuals.maps)) {
    if (sectionEntries.maps[id]) errors.push(`maps: '${id}'를 binding과 맵 visual 파일이 함께 정의한다`);
  }
  sectionEntries.maps = sortedObject({ ...sectionEntries.maps, ...mapVisuals.maps });
  report.maps.indexed = Object.keys(sectionEntries.maps).length;
  report.maps.missing = tables.maps.size - report.maps.indexed;
  report.maps.missingSample = [...tables.maps.keys()].filter(id => !sectionEntries.maps[id]).sort(compareText).slice(0, 5);

  if (errors.length > 0) {
    for (const error of errors.slice(0, 50)) console.error(`오류: ${error}`);
    console.error(`오류 ${errors.length}건으로 visual index를 만들지 않는다`);
    process.exit(1);
  }
  index.sets = sortedObject(sets);
  Object.assign(index, sectionEntries);
  index.regions = mapVisuals.regions;
  index.fallback = fallback;
  writeMapVisuals(mapVisuals.outputs);
  // 리그·클립 경로와 몹 부위 배치(build-rigs.mjs). 리그 원본이 없으면 절을 만들지 않는다.
  const rigBuild = existsSync(RIG_BUILD_REPORT) ? readJson(RIG_BUILD_REPORT) : undefined;
  // 사운드(build-audio.mjs, CL16): 소리 ID → 파일 경로. 파일은 manifest data에 넣는다(그림이 아닌 자산).
  const audioBuild = existsSync(AUDIO_BUILD_REPORT) ? readJson(AUDIO_BUILD_REPORT) : undefined;
  if (audioBuild) index.audio = sortedObject(audioBuild.sounds);
  if (rigBuild) {
    index.rigs = rigBuild.rigs;
    index.mobRigs = rigBuild.mobRigs;
  }

  const indexJson = formatIndex(index);
  writeFileSync(INDEX_PATH, indexJson);

  // ---- manifest ----
  const files = {};
  for (const atlas of Object.values(build.atlases)) {
    const provenance = atlas.provenances.length === 1 ? atlas.provenances[0] : atlas.provenances;
    const status = fileStatus(atlas.statuses);
    // assetClass는 temporary provenance가 procart:/fallback 규칙에 맞는지도 확인한다.
    if (status === "temporary") assetClass(status, provenance);
    for (const path of [atlas.json, ...atlas.pages]) {
      const data = readFileSync(join(PUBLIC_ASSETS_DIR, path));
      files[path] = { sha256: sha256(data), bytes: data.length, status, provenance };
    }
  }
  // 리그·클립은 사람이 만든 정의이며 CL16 검토 전이므로 draft, provenance는 원본 경로다.
  for (const file of rigBuild?.files ?? []) {
    const data = readFileSync(join(PUBLIC_ASSETS_DIR, file.path));
    files[file.path] = { sha256: sha256(data), bytes: data.length, status: "draft", provenance: file.source };
  }
  const visualIndex = { path: "visual-index.json", sha256: sha256(indexJson), bytes: Buffer.byteLength(indexJson) };
  const sortedFiles = sortedObject(files);
  const data = { ...mapVisuals.data };
  for (const file of audioBuild?.files ?? []) {
    const bytes = readFileSync(join(PUBLIC_ASSETS_DIR, file.path));
    data[file.path] = { sha256: sha256(bytes), bytes: bytes.length, source: file.source };
  }
  const digest = sha256(stableJson({ visualIndex, files: sortedFiles, data }));
  let assetVersion = `${kstDate()}-${digest.slice(0, 6)}`;
  if (existsSync(MANIFEST_PATH)) {
    const previous = readJson(MANIFEST_PATH);
    const previousDigest = sha256(stableJson({ visualIndex: previous.visualIndex, files: previous.files, data: previous.data ?? {} }));
    if (previousDigest === digest) assetVersion = previous.assetVersion;
  }
  const manifest = { schemaVersion: 1, assetVersion, contentHash: pack.contentHash, visualIndex, files: sortedFiles, data };
  writeFileSync(MANIFEST_PATH, stableJson(manifest));

  // ---- 보고 ----
  const totalBytes = visualIndex.bytes + Object.values(sortedFiles).reduce((sum, file) => sum + file.bytes, 0);
  console.log(`visual index ${visualIndex.bytes} bytes, set ${Object.keys(sets).length}개(ID 없이 이름으로 등록 ${namedSets}개), manifest 파일 ${Object.keys(sortedFiles).length}개, 합계 ${totalBytes} bytes, assetVersion ${assetVersion}`);
  for (const section of SECTIONS) {
    const r = report[section];
    console.log(`${section}: content ${r.content}, index ${r.indexed} (final ${r.final}, draft ${r.draft}, procart ${r.procart}, fallback ${r.fallback}), 그림 없음 ${r.missing}`
      + (r.missing > 0 ? ` 예: ${r.missingSample.join(", ")}` : ""));
  }
  console.log(`맵 visual: 지역 세트 ${mapVisuals.sourceCount.regions}개, 맵 파일 ${mapVisuals.sourceCount.maps}개, 지역 배정만 있는 맵 ${mapVisuals.sourceCount.assigned}개(지역 기본 세트로 자동 구성), index 없음 ${report.maps.missing}개`);
  console.log(`출력: ${INDEX_PATH.slice(REPO_ROOT.length + 1)}, ${MANIFEST_PATH.slice(REPO_ROOT.length + 1)}`);
}

main();
