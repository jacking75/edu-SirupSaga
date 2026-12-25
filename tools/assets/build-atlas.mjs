// sprite 원본 묶음(lib/sources.mjs 형식)을 atlas page(1x·2x)와 frame JSON으로 묶는다.
//
// 입력: assets-src/art/approved/**/*.sprites.json, .runtime/procart/**/*.sprites.json, .runtime/assets/fallback/*.sprites.json
// 출력: client/public/assets/atlas/<atlas>-<n>@1x.<hash>.png, <atlas>-<n>@2x.<hash>.png, <atlas>.<hash>.json
//       .runtime/assets/atlas-build.json(build-visual-index 입력)
//
// 규칙
// - 1x 좌표로 maxrects 배치를 한 번 하고 2x page는 같은 배치를 두 배로 쓴다. 그래서 1x page는 1024² 이하,
//   2x page는 2048² 이하이고 frame의 page 번호가 두 배율에서 같다.
// - frame마다 둘레에 FRAME_PADDING(1x 2px, 2x 4px) 투명 여백을 둔다. LinearFilter가 이웃 frame 색을 끌어오지 않게 한다.
// - 입력 정렬·고정 PNG 옵션으로 같은 입력이면 같은 바이트를 낸다. 파일명의 hash는 내용 SHA-256 앞 6자리다.
// - frame 이름은 set 이름이다. 같은 이름이 여러 출처에 있으면 final > draft > procart > fallback 순위가 높은 그림만 넣는다
//   (정식 그림이 같은 set 이름의 procart 임시 그림을 교체한다). 템플릿 부위의 attach 표시는 frame JSON에 그대로 옮긴다.
// - 검사: 같은 순위의 중복 frame 이름, origin 범위, 2x/1x 크기 불일치, page 상한 초과, binding이 가리키는 frame 누락.
import { mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { MaxRectsPacker } from "maxrects-packer";
import sharp from "sharp";
import {
  ATLAS_BUILD_REPORT, ATLAS_DIR, CLASS_RANK, FRAME_PADDING, PAGE_MAX_1X, REPO_ROOT,
  assetClass, compareText, shortHash, sortedObject, stableJson, toPosix, writeJson
} from "./lib/common.mjs";
import { findSourceDescriptors } from "./lib/sources.mjs";

const STATUSES = new Set(["final", "draft", "temporary"]);
const PNG_OPTIONS = { compressionLevel: 9, adaptiveFiltering: true, palette: false };

async function decodeRgba(path) {
  const { data, info } = await sharp(path).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  if (info.channels !== 4) throw new Error(`${path}: RGBA로 읽지 못했다`);
  return { data, width: info.width, height: info.height };
}

/** 2x 원본(필수)과 1x(선택)를 읽어 같은 논리 크기의 RGBA 두 장으로 맞춘다. */
async function loadSpriteImages(dir, sprite, where) {
  if (typeof sprite.image2x !== "string") throw new Error(`${where}: image2x가 없다`);
  const image2x = await decodeRgba(join(dir, sprite.image2x));
  const w1 = Math.ceil(image2x.width / 2);
  const h1 = Math.ceil(image2x.height / 2);
  let two = image2x;
  if (image2x.width !== w1 * 2 || image2x.height !== h1 * 2) {
    // 홀수 크기는 오른쪽·아래에 투명 1px을 붙인다. origin은 왼쪽 위 기준이라 바뀌지 않는다.
    const padded = await sharp(image2x.data, { raw: { width: image2x.width, height: image2x.height, channels: 4 } })
      .extend({ right: w1 * 2 - image2x.width, bottom: h1 * 2 - image2x.height, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .raw().toBuffer();
    two = { data: padded, width: w1 * 2, height: h1 * 2 };
  }
  let one;
  if (typeof sprite.image1x === "string") {
    one = await decodeRgba(join(dir, sprite.image1x));
    if (one.width !== w1 || one.height !== h1) {
      throw new Error(`${where}: 1x 크기 ${one.width}×${one.height}가 2x 절반 ${w1}×${h1}과 다르다`);
    }
  } else {
    const data = await sharp(two.data, { raw: { width: two.width, height: two.height, channels: 4 } })
      .resize(w1, h1, { kernel: "lanczos3" }).raw().toBuffer();
    one = { data, width: w1, height: h1 };
  }
  return { one, two, width: w1, height: h1 };
}

function blit(page, pageWidth, image, x, y) {
  const rowBytes = image.width * 4;
  for (let row = 0; row < image.height; row += 1) {
    image.data.copy(page, ((y + row) * pageWidth + x) * 4, row * rowBytes, row * rowBytes + rowBytes);
  }
}

async function encodePage(width, height, rgba) {
  return sharp(rgba, { raw: { width, height, channels: 4 } }).png(PNG_OPTIONS).toBuffer();
}

function packAtlas(atlasName, sprites) {
  const ordered = [...sprites].sort((a, b) => b.height - a.height || b.width - a.width || compareText(a.frame, b.frame));
  const packer = new MaxRectsPacker(PAGE_MAX_1X, PAGE_MAX_1X, 0, { smart: true, pot: false, square: false, allowRotation: false });
  for (const sprite of ordered) {
    const w = sprite.width + FRAME_PADDING * 2;
    const h = sprite.height + FRAME_PADDING * 2;
    if (w > PAGE_MAX_1X || h > PAGE_MAX_1X) {
      throw new Error(`${atlasName}/${sprite.frame}: ${sprite.width}×${sprite.height}가 page 상한 ${PAGE_MAX_1X}(1x)을 넘는다`);
    }
    packer.add(w, h, sprite);
  }
  return packer.bins.map(bin => ({
    width: bin.width,
    height: bin.height,
    placements: bin.rects.map(rect => ({ sprite: rect.data, x: rect.x + FRAME_PADDING, y: rect.y + FRAME_PADDING }))
  }));
}

async function main() {
  const descriptors = findSourceDescriptors();
  const sprites = new Map(); // frame → sprite
  const bindings = [];
  const placeholders = {};

  let replaced = 0;
  for (const { kind, path, dir, descriptor } of descriptors) {
    const where = toPosix(path.slice(REPO_ROOT.length + 1));
    for (const sprite of descriptor.sprites ?? []) {
      const at = `${where} ${sprite.frame}`;
      if (typeof sprite.frame !== "string" || sprite.frame.length === 0) throw new Error(`${where}: frame 이름이 없다`);
      const status = sprite.status ?? descriptor.status;
      const provenance = sprite.provenance ?? descriptor.provenance;
      if (!STATUSES.has(status)) throw new Error(`${at}: status '${status}'는 final/draft/temporary가 아니다`);
      if (typeof provenance !== "string" || provenance.length === 0) throw new Error(`${at}: provenance가 없다`);
      const cls = assetClass(status, provenance);
      // 같은 frame(= set) 이름은 출처 순위가 높은 그림 하나만 남긴다(final > draft > procart > fallback).
      // 정식 그림이 procart 임시 그림과 같은 이름으로 들어오면 그대로 교체된다. 같은 순위끼리는 오류다.
      const existing = sprites.get(sprite.frame);
      if (existing) {
        if (CLASS_RANK[existing.cls] === CLASS_RANK[cls]) throw new Error(`${at}: frame 이름이 같은 순위(${cls})의 ${existing.source}와 중복된다`);
        replaced += 1;
        if (CLASS_RANK[existing.cls] > CLASS_RANK[cls]) continue;
      }
      const images = await loadSpriteImages(dir, sprite, at);
      const origin = sprite.origin;
      if (!Array.isArray(origin) || origin.length !== 2 || !origin.every(Number.isFinite)
        || origin[0] < 0 || origin[0] > images.width || origin[1] < 0 || origin[1] > images.height) {
        throw new Error(`${at}: origin ${JSON.stringify(origin)}가 frame ${images.width}×${images.height} 범위 밖이다`);
      }
      if (sprite.attach !== undefined) validateAttach(sprite.attach, at);
      sprites.set(sprite.frame, {
        frame: sprite.frame, atlas: descriptor.atlas, status, provenance, cls, kind, source: where,
        origin: [origin[0], origin[1]], width: images.width, height: images.height, one: images.one, two: images.two,
        attach: sprite.attach
      });
    }
  }
  for (const { path, descriptor } of descriptors) {
    const where = toPosix(path.slice(REPO_ROOT.length + 1));
    // binding의 순위는 그 binding을 선언한 묶음의 그림 순위다(같은 이름의 더 높은 그림이 frame을 차지해도 바뀌지 않는다).
    const ownClass = new Map((descriptor.sprites ?? []).map(sprite =>
      [sprite.frame, assetClass(sprite.status ?? descriptor.status, sprite.provenance ?? descriptor.provenance)]));
    for (const binding of descriptor.bindings ?? []) {
      // 맵 visual(maps/<mapId>.json)은 sprite가 아니므로 CL08 도구가 따로 bind한다.
      if (!["actors", "npcs", "items", "skills"].includes(binding.section)) {
        throw new Error(`${where}: binding 절 '${binding.section}'는 actors/npcs/items/skills가 아니다`);
      }
      const frameName = binding.section === "items" || binding.section === "skills" ? binding.icon : binding.frame;
      const sprite = sprites.get(frameName);
      if (!sprite) throw new Error(`${where}: ${binding.section} ${binding.id}가 없는 frame '${frameName}'를 가리킨다`);
      bindings.push({ ...binding, atlas: sprite.atlas, status: sprite.status, provenance: sprite.provenance, cls: ownClass.get(frameName) ?? sprite.cls });
    }
    for (const [kind, frameName] of Object.entries(descriptor.placeholders ?? {})) {
      const sprite = sprites.get(frameName);
      if (!sprite) throw new Error(`${where}: placeholder ${kind}가 없는 frame '${frameName}'를 가리킨다`);
      const current = placeholders[kind];
      if (!current || CLASS_RANK[sprite.cls] > CLASS_RANK[current.cls]) {
        placeholders[kind] = { atlas: sprite.atlas, frame: frameName, cls: sprite.cls };
      }
    }
  }

  const byAtlas = new Map();
  for (const sprite of sprites.values()) {
    if (!byAtlas.has(sprite.atlas)) byAtlas.set(sprite.atlas, []);
    byAtlas.get(sprite.atlas).push(sprite);
  }

  rmSync(ATLAS_DIR, { recursive: true, force: true });
  mkdirSync(ATLAS_DIR, { recursive: true });
  const atlasReport = {};
  const frameReport = {};
  let totalBytes = 0;
  for (const atlasName of [...byAtlas.keys()].sort(compareText)) {
    const bins = packAtlas(atlasName, byAtlas.get(atlasName));
    const pages = [];
    const frames = {};
    for (const [pageIndex, bin] of bins.entries()) {
      const page1 = Buffer.alloc(bin.width * bin.height * 4);
      const page2 = Buffer.alloc(bin.width * 2 * bin.height * 2 * 4);
      for (const { sprite, x, y } of bin.placements) {
        blit(page1, bin.width, sprite.one, x, y);
        blit(page2, bin.width * 2, sprite.two, x * 2, y * 2);
        frames[sprite.frame] = {
          page: pageIndex, x, y, w: sprite.width, h: sprite.height, origin: sprite.origin,
          status: sprite.status, provenance: sprite.provenance,
          ...(sprite.attach ? { attach: sprite.attach } : {})
        };
      }
      const pageFiles = {};
      for (const [scale, width, height, rgba] of [[1, bin.width, bin.height, page1], [2, bin.width * 2, bin.height * 2, page2]]) {
        const png = await encodePage(width, height, rgba);
        const file = `atlas/${atlasName}-${pageIndex}@${scale}x.${shortHash(png)}.png`;
        writeFileSync(join(ATLAS_DIR, file.slice("atlas/".length)), png);
        totalBytes += png.length;
        pageFiles[`${scale}x`] = { file, width, height };
      }
      pages.push(pageFiles);
    }
    const definition = { schemaVersion: 1, atlas: atlasName, padding: FRAME_PADDING, pages, frames: sortedObject(frames) };
    const json = stableJson(definition);
    const jsonFile = `atlas/${atlasName}.${shortHash(json)}.json`;
    writeFileSync(join(ATLAS_DIR, jsonFile.slice("atlas/".length)), json);
    totalBytes += Buffer.byteLength(json);
    const members = byAtlas.get(atlasName);
    atlasReport[atlasName] = {
      json: jsonFile,
      pages: pages.flatMap(page => [page["1x"].file, page["2x"].file]),
      frames: members.length,
      statuses: [...new Set(members.map(sprite => sprite.status))].sort(compareText),
      provenances: [...new Set(members.map(sprite => sprite.provenance))].sort(compareText)
    };
    for (const sprite of members) {
      frameReport[sprite.frame] = { atlas: atlasName, status: sprite.status, provenance: sprite.provenance, cls: sprite.cls };
    }
    console.log(`${atlasName}: frame ${members.length}개, page ${pages.length}장 (${pages.map(page => `${page["1x"].width}×${page["1x"].height}`).join(", ")} @1x)`);
  }

  writeJson(ATLAS_BUILD_REPORT, {
    atlases: atlasReport,
    frames: sortedObject(frameReport),
    bindings,
    placeholders: sortedObject(placeholders)
  });
  const files = readdirSync(ATLAS_DIR).length;
  console.log(`atlas 파일 ${files}개, ${totalBytes} bytes → ${toPosix(ATLAS_DIR.slice(REPO_ROOT.length + 1))}`);
  if (replaced > 0) console.log(`같은 이름의 더 높은 순위 그림으로 대체한 frame ${replaced}개`);
}

/** 템플릿 부위 표시: { template, cell, scale, pad: [왼쪽, 위] }. verify-assets가 origin을 템플릿 pivot과 대조한다. */
function validateAttach(attach, at) {
  const ok = attach && typeof attach.template === "string" && typeof attach.cell === "string" && Number.isFinite(attach.scale)
    && attach.scale > 0 && Array.isArray(attach.pad) && attach.pad.length === 2 && attach.pad.every(Number.isFinite);
  if (!ok) throw new Error(`${at}: attach ${JSON.stringify(attach)} 형식이 { template, cell, scale, pad: [x, y] }가 아니다`);
}

await main();
