// 커밋된 자산 출력(client/public/assets)을 현재 content pack과 대조한다. 실패가 하나라도 있으면 종료 코드 1이다.
//
// 잡는 결함
// - manifest SHA·크기 불일치, manifest에 없는 파일·참조(오래된 캐시·빠진 커밋)
// - 손상 PNG, frame JSON과 page 크기 불일치, page 밖 frame
// - visual index가 가리키는 ID가 content pack에 없음, 없는 set·atlas·frame 참조
// - actor frame origin이 서버 anchor(발 기준점)와 다름, 그림 아래 끝이 origin에서 떨어짐(발이 뜨거나 묻힘)
// - 템플릿 부위 frame(attach)의 origin이 템플릿 칸 pivot과 다름(리그에 붙이면 부위가 어긋남)
// - 맵 visual·지역 세트 JSON(manifest.data)의 SHA 불일치, 등록되지 않은 maps/ 파일, index가 가리키는 data 누락(CL08)
// - sprite 가장자리에 남은 키 색(#FF00FF, #00FF00) 픽셀(분홍·초록 테두리)
// - 클립이 리그에 없는 뼈를 움직임, 몹 부위 배치(mobRigs)가 없는 리그·부위 set을 가리킴, manifest에 없는 리그·클립 파일
//
// 사용: node tools/assets/verify-assets.mjs [--assets <client/public/assets 대신 검사할 디렉터리>]
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import sharp from "sharp";
import { PUBLIC_ASSETS_DIR, REPO_ROOT, assetClass, idTables, loadContentPack, sha256 } from "./lib/common.mjs";

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const KEY_COLORS = [{ name: "#FF00FF", rgb: [255, 0, 255] }, { name: "#00FF00", rgb: [0, 255, 0] }];
/** 키 색과 채널별 차이가 이 값 이하이면 잔여로 본다. */
const KEY_TOLERANCE = 48;
/** 이보다 투명한 픽셀은 화면에 보이지 않으므로 키 색 검사에서 뺀다. */
const KEY_MIN_ALPHA = 16;
/** 가장자리 띠 폭(px). 투명 픽셀에서 이 거리 안의 불투명 픽셀을 가장자리로 본다. */
const EDGE_BAND = 2;
/** 발이 닿았다고 보는 알파 값 */
const FEET_ALPHA = 128;
/** 정식 그림 index 항목이 쓰는 set 필드. 첫 필드가 기본 그림이다. */
const SET_FIELDS = { actors: ["set", "portrait"], npcs: ["set", "portrait"], items: ["icon", "equip"], skills: ["icon", "effect", "hit"] };

const argAssets = process.argv.indexOf("--assets");
const ASSETS = argAssets > 0 ? resolve(process.argv[argAssets + 1]) : PUBLIC_ASSETS_DIR;

const failures = [];
const warnings = [];
const fail = message => failures.push(message);

function readJsonFile(path, label) {
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch (error) {
    fail(`${label}: JSON을 읽지 못했다 (${error.message})`);
    return undefined;
  }
}

async function decodePng(path, label) {
  const data = readFileSync(path);
  if (data.length < 8 || !data.subarray(0, 8).equals(PNG_SIGNATURE)) {
    fail(`${label}: PNG 서명이 아니다`);
    return undefined;
  }
  try {
    const { data: rgba, info } = await sharp(data, { failOn: "warning" }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { rgba, width: info.width, height: info.height };
  } catch (error) {
    fail(`${label}: 손상 PNG다 (${error.message})`);
    return undefined;
  }
}

/** frame 영역에서 아래부터 처음 나오는 불투명 행 + 1(=그림 아래 끝 y)을 page 배율 px로 돌려준다. */
function bottomEdge(image, x, y, w, h) {
  for (let row = h - 1; row >= 0; row -= 1) {
    const base = ((y + row) * image.width + x) * 4;
    for (let col = 0; col < w; col += 1) {
      if (image.rgba[base + col * 4 + 3] >= FEET_ALPHA) return row + 1;
    }
  }
  return 0;
}

/** frame 가장자리 띠에서 키 색에 가까운 픽셀 수 */
function keyColorResidue(image, x, y, w, h) {
  const alphaAt = (cx, cy) => (cx < x || cy < y || cx >= x + w || cy >= y + h) ? 0 : image.rgba[(cy * image.width + cx) * 4 + 3];
  let count = 0;
  for (let cy = y; cy < y + h; cy += 1) {
    for (let cx = x; cx < x + w; cx += 1) {
      const offset = (cy * image.width + cx) * 4;
      const alpha = image.rgba[offset + 3];
      if (alpha < KEY_MIN_ALPHA) continue;
      let edge = alpha < 250;
      for (let dy = -EDGE_BAND; !edge && dy <= EDGE_BAND; dy += 1) {
        for (let dx = -EDGE_BAND; dx <= EDGE_BAND; dx += 1) {
          if (alphaAt(cx + dx, cy + dy) <= 8) { edge = true; break; }
        }
      }
      if (!edge) continue;
      const r = image.rgba[offset];
      const g = image.rgba[offset + 1];
      const b = image.rgba[offset + 2];
      if (KEY_COLORS.some(key => Math.abs(r - key.rgb[0]) <= KEY_TOLERANCE && Math.abs(g - key.rgb[1]) <= KEY_TOLERANCE
        && Math.abs(b - key.rgb[2]) <= KEY_TOLERANCE)) count += 1;
    }
  }
  return count;
}

async function main() {
  const manifestPath = join(ASSETS, "asset-manifest.json");
  const indexPath = join(ASSETS, "visual-index.json");
  if (!existsSync(manifestPath) || !existsSync(indexPath)) {
    console.error(`오류: ${ASSETS}에 asset-manifest.json 또는 visual-index.json이 없다`);
    process.exit(1);
  }
  const manifest = readJsonFile(manifestPath, "asset-manifest.json");
  const index = readJsonFile(indexPath, "visual-index.json");
  if (!manifest || !index) return report();
  const pack = loadContentPack();
  if (manifest.contentHash !== pack.contentHash) {
    warnings.push(`manifest contentHash ${String(manifest.contentHash).slice(0, 12)}가 현재 content ${pack.contentHash.slice(0, 12)}와 다르다. 자산 도구를 다시 실행한다`);
  }

  // ---- 1. manifest 파일 SHA·크기 ----
  const files = manifest.files ?? {};
  for (const [path, entry] of Object.entries(files)) {
    const full = join(ASSETS, path);
    if (!existsSync(full)) { fail(`${path}: manifest에 있으나 파일이 없다`); continue; }
    const data = readFileSync(full);
    if (data.length !== entry.bytes) fail(`${path}: 크기 ${data.length}가 manifest ${entry.bytes}와 다르다`);
    if (sha256(data) !== entry.sha256) fail(`${path}: SHA-256이 manifest와 다르다`);
    try { assetClass(entry.status, entry.provenance); } catch (error) { fail(`${path}: ${error.message}`); }
  }
  const indexData = readFileSync(indexPath);
  if (manifest.visualIndex?.sha256 !== sha256(indexData) || manifest.visualIndex?.bytes !== indexData.length) {
    fail("visual-index.json: SHA-256·크기가 manifest.visualIndex와 다르다");
  }
  const atlasDir = join(ASSETS, "atlas");
  if (existsSync(atlasDir)) {
    for (const name of readdirSync(atlasDir)) {
      if (!files[`atlas/${name}`]) fail(`atlas/${name}: manifest에 없는 파일이다(오래된 빌드 산출물)`);
    }
  }

  // ---- 1b. 맵 visual 데이터(CL08) ----
  const data = manifest.data ?? {};
  for (const [path, entry] of Object.entries(data)) {
    const full = join(ASSETS, path);
    if (!existsSync(full)) { fail(`${path}: manifest data에 있으나 파일이 없다`); continue; }
    const bytes = readFileSync(full);
    if (bytes.length !== entry.bytes || sha256(bytes) !== entry.sha256) fail(`${path}: SHA-256·크기가 manifest data와 다르다`);
    if (!path.includes(`.${entry.sha256.slice(0, 6)}.`)) fail(`${path}: 파일 이름 hash가 내용 SHA와 다르다`);
  }
  const mapsDir = join(ASSETS, "maps");
  if (existsSync(mapsDir)) {
    for (const name of readdirSync(mapsDir)) if (!data[`maps/${name}`]) fail(`maps/${name}: manifest data에 없는 파일이다(오래된 빌드 산출물)`);
  }
  for (const [kind, entries] of [["maps", index.maps ?? {}], ["regions", index.regions ?? {}]]) {
    for (const [id, entry] of Object.entries(entries)) {
      // 지역 배정만 있는 맵(CL26)은 visual 파일이 없고 region 세트가 있어야 한다.
      if (kind === "maps" && entry.visual === undefined) { if (!index.regions?.[entry.region]) fail(`maps ${id}: region '${entry.region}' 세트가 없다`); continue; }
      if (!data[entry.visual]) fail(`${kind} ${id}: visual '${entry.visual}'가 manifest data에 없다`);
    }
  }
  if (!index.regions?.forest) fail("regions.forest(기본 지역 세트)가 없다");
  // 사운드(CL16 자체 합성 WAV): index audio → manifest data, 등록되지 않은 audio/ 파일, 맵 visual의 bgm 참조
  const audioDir = join(ASSETS, "audio");
  if (existsSync(audioDir)) {
    for (const name of readdirSync(audioDir)) if (!data[`audio/${name}`]) fail(`audio/${name}: manifest data에 없는 파일이다(오래된 빌드 산출물)`);
  }
  for (const [id, path] of Object.entries(index.audio ?? {})) {
    if (!data[path]) { fail(`audio ${id}: '${path}'가 manifest data에 없다`); continue; }
    const bytes = readFileSync(join(ASSETS, path));
    if (bytes.subarray(0, 4).toString("latin1") !== "RIFF" || bytes.subarray(8, 12).toString("latin1") !== "WAVE") fail(`audio ${id}: WAV 형식이 아니다`);
  }
  for (const [kind, entries] of [["maps", index.maps ?? {}], ["regions", index.regions ?? {}]]) {
    for (const [id, entry] of Object.entries(entries)) {
      if (entry.bgm && index.audio && !index.audio[entry.bgm]) fail(`${kind} ${id}: bgm '${entry.bgm}'가 audio에 없다`);
    }
  }

  // ---- 2. atlas JSON·page PNG ----
  let attachedFrames = 0;
  const atlases = new Map(); // name → { definition, pages: [{ 1: image, 2: image }] }
  let pageCount = 0;
  let frameCount = 0;
  for (const [name, jsonPath] of Object.entries(index.atlases ?? {})) {
    if (!files[jsonPath]) { fail(`atlas ${name}: ${jsonPath}가 manifest에 없다`); continue; }
    if (!existsSync(join(ASSETS, jsonPath))) continue;
    const definition = readJsonFile(join(ASSETS, jsonPath), jsonPath);
    if (!definition) continue;
    if (definition.atlas !== name) fail(`${jsonPath}: atlas 이름 '${definition.atlas}'가 index의 '${name}'와 다르다`);
    const pages = [];
    for (const [pageIndex, page] of (definition.pages ?? []).entries()) {
      const images = {};
      for (const scale of [1, 2]) {
        const pageFile = page[`${scale}x`];
        const label = `${name} page ${pageIndex} @${scale}x`;
        if (!pageFile || !files[pageFile.file]) { fail(`${label}: page 파일이 manifest에 없다`); continue; }
        if (pageFile.width > 2048 || pageFile.height > 2048) fail(`${label}: ${pageFile.width}×${pageFile.height}가 2048 상한을 넘는다`);
        if (!existsSync(join(ASSETS, pageFile.file))) continue;
        const image = await decodePng(join(ASSETS, pageFile.file), pageFile.file);
        if (!image) continue;
        if (image.width !== pageFile.width || image.height !== pageFile.height) {
          fail(`${pageFile.file}: 실제 크기 ${image.width}×${image.height}가 frame JSON ${pageFile.width}×${pageFile.height}와 다르다`);
          continue;
        }
        images[scale] = image;
        pageCount += 1;
      }
      if (images[1] && images[2] && (images[2].width !== images[1].width * 2 || images[2].height !== images[1].height * 2)) {
        fail(`${name} page ${pageIndex}: 2x page가 1x의 정확히 두 배가 아니다`);
      }
      pages.push(images);
    }
    for (const [frameName, frame] of Object.entries(definition.frames ?? {})) {
      frameCount += 1;
      const images = pages[frame.page];
      if (!images) { fail(`${name}/${frameName}: page ${frame.page}가 없다`); continue; }
      for (const scale of [1, 2]) {
        const image = images[scale];
        if (!image) continue;
        if (frame.x < 0 || frame.y < 0 || (frame.x + frame.w) * scale > image.width || (frame.y + frame.h) * scale > image.height) {
          fail(`${name}/${frameName}: frame이 @${scale}x page 밖이다`);
        }
      }
      const [ox, oy] = frame.origin ?? [];
      if (!(ox >= 0 && ox <= frame.w && oy >= 0 && oy <= frame.h)) fail(`${name}/${frameName}: origin ${JSON.stringify(frame.origin)}가 frame 밖이다`);
      if (frame.attach) {
        attachedFrames += 1;
        const expected = templatePivot(frame.attach);
        if (!expected) fail(`${name}/${frameName}: attach 템플릿 칸 ${frame.attach.template}/${frame.attach.cell}이 없다`);
        else if (Math.abs(expected[0] - ox) > 0.01 || Math.abs(expected[1] - oy) > 0.01) {
          fail(`${name}/${frameName}: origin ${JSON.stringify(frame.origin)}가 템플릿 pivot ${JSON.stringify(expected)}(${frame.attach.template}/${frame.attach.cell}, scale ${frame.attach.scale}, pad ${JSON.stringify(frame.attach.pad)})와 다르다`);
        }
      }
      try { assetClass(frame.status, frame.provenance); } catch (error) { fail(`${name}/${frameName}: ${error.message}`); }
    }
    atlases.set(name, { definition, pages });
  }

  // ---- 3. set·참조 ID ----
  const sets = index.sets ?? {};
  for (const [setName, set] of Object.entries(sets)) {
    const atlas = atlases.get(set.atlas);
    if (!atlas) { fail(`set '${setName}': atlas '${set.atlas}'가 없다`); continue; }
    const frame = atlas.definition.frames?.[set.frame];
    if (!frame) { fail(`set '${setName}': frame '${set.frame}'가 atlas ${set.atlas}에 없다`); continue; }
    if (frame.status !== set.status || frame.provenance !== set.provenance) fail(`set '${setName}': status·provenance가 frame과 다르다`);
  }
  const frameOf = setName => {
    const set = sets[setName];
    const atlas = set ? atlases.get(set.atlas) : undefined;
    const frame = atlas?.definition.frames?.[set.frame];
    return frame ? { set, atlas, frame } : undefined;
  };
  const tables = idTables(pack);
  const classCounts = {};
  for (const section of ["actors", "npcs", "items", "skills", "maps"]) {
    const counts = { final: 0, draft: 0, procart: 0, fallback: 0 };
    let unknown = 0;
    for (const [id, entry] of Object.entries(index[section] ?? {})) {
      if (!tables[section].has(id)) { unknown += 1; if (unknown <= 10) fail(`${section}: '${id}'가 현재 content pack에 없다`); }
      for (const field of SET_FIELDS[section] ?? []) {
        if (entry[field] !== undefined && !sets[entry[field]]) fail(`${section} ${id}: ${field} set '${entry[field]}'가 sets에 없다`);
      }
      const main = SET_FIELDS[section] ? sets[entry[SET_FIELDS[section][0]]] : undefined;
      if (main) counts[assetClass(main.status, main.provenance)] += 1;
    }
    if (unknown > 10) fail(`${section}: content pack에 없는 ID가 모두 ${unknown}개다`);
    classCounts[section] = { indexed: Object.keys(index[section] ?? {}).length, content: tables[section].size, ...counts };
  }
  for (const [kind, setName] of Object.entries(index.fallback ?? {})) {
    if (setName !== null && !sets[setName]) fail(`fallback.${kind}: set '${setName}'가 없다`);
  }
  for (const kind of ["mob", "npc", "actor", "item", "skill"]) {
    if (!index.fallback?.[kind]) fail(`fallback.${kind}가 없다`);
  }

  // ---- 3b. 리그·클립·몹 부위 배치(build-rigs.mjs) ----
  // 클립이 리그에 없는 뼈를 가리키거나 부위 배치가 없는 frame·리그를 가리키면 실행 중 리그 로딩이 실패한다.
  const listPublished = dir => !existsSync(dir) ? [] : readdirSync(dir, { withFileTypes: true })
    .flatMap(entry => entry.isDirectory() ? listPublished(join(dir, entry.name)).map(name => `${entry.name}/${name}`) : [entry.name]);
  for (const folder of ["rigs", "anims"]) {
    for (const name of listPublished(join(ASSETS, folder))) {
      if (!files[`${folder}/${name}`]) fail(`${folder}/${name}: manifest에 없는 파일이다(오래된 빌드 산출물)`);
    }
  }
  let rigCount = 0;
  let clipCount = 0;
  const rigBones = new Map();
  for (const [rigName, entry] of Object.entries(index.rigs ?? {})) {
    if (!files[entry.rig] || !existsSync(join(ASSETS, entry.rig))) { fail(`rig ${rigName}: ${entry.rig}가 manifest·파일에 없다`); continue; }
    const rig = readJsonFile(join(ASSETS, entry.rig), entry.rig);
    if (!rig) continue;
    rigCount += 1;
    const bones = new Set((rig.bones ?? []).map(bone => bone.name));
    rigBones.set(rigName, bones);
    for (const [clipName, clipPath] of Object.entries(entry.clips ?? {})) {
      if (!files[clipPath] || !existsSync(join(ASSETS, clipPath))) { fail(`clip ${rigName}/${clipName}: ${clipPath}가 manifest·파일에 없다`); continue; }
      const clip = readJsonFile(join(ASSETS, clipPath), clipPath);
      if (!clip) continue;
      clipCount += 1;
      for (const bone of Object.keys(clip.bones ?? {})) {
        if (!bones.has(bone)) fail(`clip ${rigName}/${clipName}: 리그에 없는 뼈 '${bone}'를 움직인다`);
      }
    }
  }
  for (const [prefix, layout] of Object.entries(index.mobRigs ?? {})) {
    const bones = rigBones.get(layout.rig);
    if (!bones) { fail(`mobRigs ${prefix}: 리그 '${layout.rig}'가 rigs에 없다`); continue; }
    for (const part of layout.parts ?? []) {
      if (!sets[`${prefix}/${part}`]) fail(`mobRigs ${prefix}: 부위 set '${prefix}/${part}'가 sets에 없다`);
    }
    for (const bone of Object.keys(layout.bones ?? {})) {
      if (!bones.has(bone)) fail(`mobRigs ${prefix}: 리그 '${layout.rig}'에 없는 뼈 '${bone}'의 위치가 있다`);
    }
  }

  // ---- 4. actor origin = 서버 anchor, 발 접지 ----
  const checkedFeet = new Set();
  for (const section of ["actors", "npcs"]) {
    for (const [id, entry] of Object.entries(index[section] ?? {})) {
      const actor = tables[section].get(id);
      const resolved = frameOf(entry.set);
      if (!actor || !resolved) continue;
      const { frame, atlas, set } = resolved;
      const bounds = actor.visualBounds;
      const sameSize = frame.w === bounds.width && frame.h === bounds.height;
      if (set.provenance === "fallback" && !sameSize) {
        fail(`${id}: 대체 sprite 크기 ${frame.w}×${frame.h}가 visualBounds ${bounds.width}×${bounds.height}와 다르다`);
      }
      // 그림 크기가 visualBounds와 같으면 origin은 서버 anchor와 정확히 같아야 한다. 크기가 다른 정식 그림은
      // 아래 발 접지 검사로 기준점을 확인한다(6.2절: 그림 크기가 바뀌어도 서버 bounds는 바꾸지 않는다).
      if (sameSize && (frame.origin[0] !== actor.anchor.x || frame.origin[1] !== actor.anchor.y)) {
        fail(`${id}: frame origin ${JSON.stringify(frame.origin)}가 서버 anchor (${actor.anchor.x}, ${actor.anchor.y})와 다르다`);
      }
      const key = `${set.atlas}|${set.frame}`;
      // 안개(ability:mist)는 발 기준 actor가 아니라 hitbox 영역에 까는 바닥 그림이다(MistView). 접지 검사에서 뺀다.
      if (checkedFeet.has(key) || actor.category === "mist") continue;
      checkedFeet.add(key);
      for (const scale of [1, 2]) {
        const image = atlas.pages[frame.page]?.[scale];
        if (!image) continue;
        const edge = bottomEdge(image, frame.x * scale, frame.y * scale, frame.w * scale, frame.h * scale);
        if (Math.abs(edge - frame.origin[1] * scale) > scale) {
          fail(`${set.frame} @${scale}x: 그림 아래 끝 y=${edge}가 발 기준점 y=${frame.origin[1] * scale}에서 ${scale}px 넘게 떨어져 있다`);
        }
      }
    }
  }

  // ---- 5. 가장자리 키 색 ----
  let residueFrames = 0;
  for (const [name, { definition, pages }] of atlases) {
    for (const [frameName, frame] of Object.entries(definition.frames ?? {})) {
      for (const scale of [1, 2]) {
        const image = pages[frame.page]?.[scale];
        if (!image) continue;
        const count = keyColorResidue(image, frame.x * scale, frame.y * scale, frame.w * scale, frame.h * scale);
        if (count > 0) {
          residueFrames += 1;
          fail(`${name}/${frameName} @${scale}x: 가장자리에 키 색 픽셀 ${count}개가 남아 있다`);
        }
      }
    }
  }

  // ---- 보고 ----
  const fileClasses = {};
  let totalBytes = indexData.length;
  for (const entry of Object.values(files)) {
    totalBytes += entry.bytes;
    let cls;
    try { cls = assetClass(entry.status, entry.provenance); } catch { cls = "invalid"; }
    fileClasses[cls] = (fileClasses[cls] ?? 0) + 1;
  }
  console.log(`자산 ${ASSETS}`);
  console.log(`assetVersion ${manifest.assetVersion}, manifest 파일 ${Object.keys(files).length}개(${JSON.stringify(fileClasses)}), visual index 포함 합계 ${totalBytes} bytes`);
  console.log(`atlas ${atlases.size}개, page ${pageCount}장(1x+2x), frame ${frameCount}개, set ${Object.keys(sets).length}개`);
  for (const [section, counts] of Object.entries(classCounts)) {
    console.log(`${section}: index ${counts.indexed}/${counts.content} (final ${counts.final}, draft ${counts.draft}, procart ${counts.procart}, fallback ${counts.fallback})`);
  }
  console.log(`맵 visual 데이터 ${Object.keys(data).length}개(지역 ${Object.keys(index.regions ?? {}).length}, 맵 ${Object.keys(index.maps ?? {}).length})`);
  console.log(`발 접지 검사 actor frame ${checkedFeet.size}개, 템플릿 pivot 검사 부위 frame ${attachedFrames}개, 키 색 잔여 frame ${residueFrames}개`);
  console.log(`리그 ${rigCount}개, 클립 ${clipCount}개, 몹 부위 배치 ${Object.keys(index.mobRigs ?? {}).length}개`);
  report();
}

const templateCache = new Map();

/** 부위 frame의 기대 origin: (pivot - 칸 왼쪽 위) / unitPx × scale + pad. 템플릿은 assets-src/art/templates에서 읽는다. */
function templatePivot(attach) {
  if (!templateCache.has(attach.template)) {
    const path = join(REPO_ROOT, "assets-src", "art", "templates", `${attach.template}.json`);
    templateCache.set(attach.template, existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : null);
  }
  const template = templateCache.get(attach.template);
  const cell = template?.cells?.find(c => c.name === attach.cell);
  if (!cell) return undefined;
  const u = attach.scale / template.unitPx;
  return [(cell.pivot.x - cell.rect.x) * u + attach.pad[0], (cell.pivot.y - cell.rect.y) * u + attach.pad[1]];
}

function report() {
  for (const warning of warnings) console.warn(`경고: ${warning}`);
  if (failures.length > 0) {
    for (const failure of failures.slice(0, 100)) console.error(`실패: ${failure}`);
    if (failures.length > 100) console.error(`... 외 ${failures.length - 100}건`);
    console.error(`검사 실패 ${failures.length}건`);
    process.exit(1);
  }
  console.log("검사 통과");
}

await main();
