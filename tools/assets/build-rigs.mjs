// cutout 리그(`*.rig.json`)·클립(`*.clip.json`)을 검사해 내용 hash 파일명으로 내보내고, 몹 부위 배치를 만든다(6.2·6.5절, CL10).
//
// 입력: assets-src/rigs/*.rig.json, assets-src/anims/**/*.clip.json, assets-src/rigs/mob-parts.json,
//       assets-src/art/procart/catalog.json(몹 '<접두어>/full'의 bones·unitScale), .runtime/assets/atlas-build.json(frame 존재 확인)
// 출력: client/public/assets/rigs/<rig>.<hash>.rig.json, client/public/assets/anims/<폴더>/<rig>.<clip>.<hash>.clip.json
//       .runtime/assets/rig-build.json(build-visual-index 입력: rigs·mobRigs 절과 manifest 파일 목록)
//
// 규칙
// - 클립은 JSON의 "rig" 필드, 없으면 파일 이름 `<rig>.<clip>.clip.json`의 앞부분으로 리그에 묶는다. 클립 이름은 "name" 또는 파일 이름 뒷부분이다.
// - 리그·클립 형식 검사는 client/src/game/render/Rig.ts의 parseRig·bindClip과 같은 조건(뼈·부모·slot·키 시각)만 본다.
// - 몹 부위 배치(mobRigs): mob-parts.json의 접두어(+ catalog 작업의 mobRig)마다 catalog의 bones(리그 단위, root 기준, y 아래) × unitScale = px.
//   부위 frame(`<접두어>/<부위>`)이 atlas에 있는 부위만 넣는다. eyesBlink는 eyes slot에 바꿔 끼우는 그림이다.
// - 출력 폴더(rigs/, anims/)는 이 도구가 소유하며 실행할 때마다 비우고 다시 쓴다. 같은 입력이면 같은 바이트다.
// - manifest의 status는 "draft"(사람이 만든 정의, CL16 검토 전), provenance는 원본 경로다.
import { existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { basename, dirname, join, relative } from "node:path";
import {
  ATLAS_BUILD_REPORT, PUBLIC_ASSETS_DIR, REPO_ROOT, RIG_BUILD_REPORT, compareText, readJson, shortHash, sortedObject, stableJson, toPosix, writeJson
} from "./lib/common.mjs";

const RIG_SRC = join(REPO_ROOT, "assets-src", "rigs");
const ANIM_SRC = join(REPO_ROOT, "assets-src", "anims");
const MOB_PARTS = join(RIG_SRC, "mob-parts.json");
const CATALOG = join(REPO_ROOT, "assets-src", "art", "procart", "catalog.json");
const RIG_OUT = join(PUBLIC_ASSETS_DIR, "rigs");
const ANIM_OUT = join(PUBLIC_ASSETS_DIR, "anims");
const INTERPS = new Set(["linear", "step", "easeInOut"]);
/** 부위 그림 이름 → 붙일 slot(같은 이름이 아니면 여기 적는다) */
const PART_SLOT = { eyesBlink: "eyes" };

const errors = [];
const fail = message => errors.push(message);

function listFiles(dir, suffix) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort(compareText)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...listFiles(full, suffix));
    else if (name.endsWith(suffix)) out.push(full);
  }
  return out;
}

function checkRig(def, where) {
  if (!def || !Array.isArray(def.bones) || def.bones.length === 0 || !Array.isArray(def.slots)) { fail(`${where}: bones·slots가 필요하다`); return undefined; }
  const bones = new Set();
  for (const bone of def.bones) {
    if (typeof bone?.name !== "string" || bone.name === "" || bones.has(bone.name)) fail(`${where}: 뼈 이름이 없거나 중복된다: ${bone?.name}`);
    for (const key of ["x", "y", "rotation", "scaleX", "scaleY"]) {
      if (bone[key] !== undefined && !Number.isFinite(bone[key])) fail(`${where}: 뼈 '${bone.name}'의 ${key}가 숫자가 아니다`);
    }
    bones.add(bone.name);
  }
  for (const bone of def.bones) {
    if (bone.parent !== undefined && !bones.has(bone.parent)) fail(`${where}: 뼈 '${bone.name}'의 부모 '${bone.parent}'가 없다`);
  }
  const slots = new Set();
  for (const slot of def.slots) {
    if (typeof slot?.name !== "string" || slots.has(slot.name)) fail(`${where}: slot 이름이 없거나 중복된다: ${slot?.name}`);
    if (!bones.has(slot.bone)) fail(`${where}: slot '${slot.name}'의 뼈 '${slot.bone}'가 없다`);
    if (!Number.isInteger(slot.z) || slot.z < 0) fail(`${where}: slot '${slot.name}'의 z는 0 이상 정수여야 한다`);
    slots.add(slot.name);
  }
  return { bones, slots };
}

function checkClip(def, rig, where) {
  if (!def || !(Number.isFinite(def.duration) && def.duration > 0) || typeof def.loop !== "boolean" || !def.bones || typeof def.bones !== "object") {
    fail(`${where}: duration(양수)·loop·bones가 필요하다`);
    return;
  }
  if (def.interp !== undefined && !INTERPS.has(def.interp)) fail(`${where}: 보간 '${def.interp}'를 모른다`);
  for (const [bone, track] of Object.entries(def.bones)) {
    if (!rig.bones.has(bone)) fail(`${where}: 리그에 없는 뼈 '${bone}'다`);
    for (const kind of ["rotate", "translate", "scale"]) {
      const keys = track[kind];
      if (keys === undefined) continue;
      if (!Array.isArray(keys) || keys.length === 0) { fail(`${where}: ${bone}.${kind} 키가 없다`); continue; }
      let previous = -1;
      for (const key of keys) {
        if (!(Number.isFinite(key.t) && key.t >= 0 && key.t <= def.duration) || key.t <= previous) fail(`${where}: ${bone}.${kind} 키 시각이 0~duration 안에서 증가하지 않는다`);
        if (key.interp !== undefined && !INTERPS.has(key.interp)) fail(`${where}: ${bone}.${kind} 보간 '${key.interp}'를 모른다`);
        const ok = kind === "rotate" ? Number.isFinite(key.v) : Array.isArray(key.v) && key.v.length === 2 && key.v.every(Number.isFinite);
        if (!ok) fail(`${where}: ${bone}.${kind} 값 형식이 틀렸다`);
        previous = key.t;
      }
    }
  }
  for (const event of def.events ?? []) {
    if (typeof event.name !== "string" || !(event.t >= 0 && event.t <= def.duration)) fail(`${where}: event 시각이 0~duration 밖이다`);
  }
}

/** 정규화한 JSON을 내용 hash 파일명으로 쓰고 public/assets 기준 경로를 돌려준다. */
function publish(outDir, stem, suffix, value) {
  const text = stableJson(value);
  const path = join(outDir, `${stem}.${shortHash(text)}${suffix}`);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return toPosix(relative(PUBLIC_ASSETS_DIR, path));
}

const round2 = value => Math.round(value * 100) / 100;

function main() {
  const files = [];
  const rigs = {};
  const rigInfo = new Map();
  rmSync(RIG_OUT, { recursive: true, force: true });
  rmSync(ANIM_OUT, { recursive: true, force: true });

  const catalogJson = existsSync(CATALOG) ? readJson(CATALOG) : { sets: {}, jobs: {} };
  for (const path of listFiles(RIG_SRC, ".rig.json")) {
    const name = basename(path, ".rig.json");
    const source = toPosix(relative(REPO_ROOT, path));
    const def = readJson(path);
    // 모자 헤어 가림(CL26): procart catalog에서 hidesHair가 all(두건)인 모자 set을 hairRules.sets에 더한다. 원본에 적은 예외가 우선이다.
    if (def.hairRules?.sets) {
      for (const [setName, set] of Object.entries(catalogJson.sets)) {
        if (set.hidesHair !== "all" || !setName.endsWith("/front")) continue;
        const capSet = setName.slice(0, -"/front".length);
        def.hairRules.sets[capSet] ??= ["hairFront", "hairBack"];
      }
      def.hairRules.sets = sortedObject(def.hairRules.sets);
    }
    if (def.name !== undefined && def.name !== name) fail(`${source}: name '${def.name}'가 파일 이름과 다르다`);
    const info = checkRig(def, source);
    if (!info) continue;
    const published = publish(RIG_OUT, name, ".rig.json", def);
    files.push({ path: published, source });
    rigs[name] = { rig: published, clips: {} };
    rigInfo.set(name, info);
  }

  for (const path of listFiles(ANIM_SRC, ".clip.json")) {
    const source = toPosix(relative(REPO_ROOT, path));
    const stem = basename(path, ".clip.json");
    const def = readJson(path);
    const dot = stem.indexOf(".");
    const rigName = def.rig ?? (dot > 0 ? stem.slice(0, dot) : undefined);
    const clipName = def.name ?? (dot > 0 ? stem.slice(dot + 1) : stem);
    const rig = rigName === undefined ? undefined : rigInfo.get(rigName);
    if (!rig) { fail(`${source}: 리그 '${rigName}'를 찾지 못했다("rig" 필드나 <rig>.<clip>.clip.json 이름이 필요하다)`); continue; }
    checkClip(def, rig, source);
    if (rigs[rigName].clips[clipName]) { fail(`${source}: 리그 '${rigName}'에 클립 '${clipName}'가 이미 있다`); continue; }
    const folder = relative(ANIM_SRC, dirname(path));
    const published = publish(join(ANIM_OUT, folder), `${rigName}.${clipName}`, ".clip.json", def);
    files.push({ path: published, source });
    rigs[rigName].clips[clipName] = published;
  }
  for (const entry of Object.values(rigs)) entry.clips = sortedObject(entry.clips);

  // ---- 몹 부위 배치 ----
  const mobRigs = {};
  if (existsSync(MOB_PARTS)) {
    const frames = existsSync(ATLAS_BUILD_REPORT) ? readJson(ATLAS_BUILD_REPORT).frames : undefined;
    if (!frames) fail("atlas 빌드 결과가 없다. build-atlas.mjs를 먼저 실행한다");
    const catalog = catalogJson.sets;
    // 몹 접두어 → 리그: mob-parts.json에 적은 것 + procart catalog 작업의 mobRig(CL26 전 지역 몹). 적은 것이 우선이다.
    const prefixes = {};
    for (const [jobName, job] of Object.entries(catalogJson.jobs ?? {})) if (job.mobRig) prefixes[jobName] = job.mobRig;
    Object.assign(prefixes, readJson(MOB_PARTS).parts ?? {});
    for (const [prefix, rigName] of Object.entries(prefixes)) {
      const rig = rigInfo.get(rigName);
      if (!rig) { fail(`mob-parts.json: '${prefix}'의 리그 '${rigName}'가 없다`); continue; }
      const full = catalog[`${prefix}/full`];
      if (!full?.bones || !Number.isFinite(full.unitScale)) { fail(`mob-parts.json: catalog에 '${prefix}/full'의 bones·unitScale이 없다`); continue; }
      const bones = {};
      const parts = [];
      for (const [part, position] of Object.entries(full.bones)) {
        if (!frames?.[`${prefix}/${part}`]) continue;
        const slot = PART_SLOT[part] ?? part;
        if (!rig.slots.has(slot)) { fail(`${prefix}: 부위 '${part}'를 붙일 slot '${slot}'가 리그 '${rigName}'에 없다`); continue; }
        parts.push(part);
        if (rig.bones.has(part)) bones[part] = [round2(position[0] * full.unitScale), round2(position[1] * full.unitScale)];
      }
      if (!parts.includes("body")) fail(`${prefix}: body 부위 frame이 없다`);
      mobRigs[prefix] = { rig: rigName, unitScale: Math.round(full.unitScale * 10000) / 10000, bones, parts: parts.sort(compareText) };
    }
  }

  if (errors.length > 0) {
    for (const error of errors.slice(0, 50)) console.error(`오류: ${error}`);
    console.error(`오류 ${errors.length}건으로 리그를 내보내지 않는다`);
    rmSync(RIG_OUT, { recursive: true, force: true });
    rmSync(ANIM_OUT, { recursive: true, force: true });
    process.exit(1);
  }
  writeJson(RIG_BUILD_REPORT, { rigs: sortedObject(rigs), mobRigs: sortedObject(mobRigs), files: files.sort((a, b) => compareText(a.path, b.path)) });
  const clipCount = Object.values(rigs).reduce((sum, entry) => sum + Object.keys(entry.clips).length, 0);
  console.log(`리그 ${Object.keys(rigs).length}개, 클립 ${clipCount}개, 몹 부위 배치 ${Object.keys(mobRigs).length}개 → ${toPosix(relative(REPO_ROOT, RIG_OUT))}, ${toPosix(relative(REPO_ROOT, ANIM_OUT))}`);
}

main();
