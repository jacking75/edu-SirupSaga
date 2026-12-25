// 그림이 없는 몹·NPC·기타 actor·아이템 아이콘의 대체 sprite를 만든다(CL04, status temporary, provenance fallback).
//
// - actor: content/visuals/actors.json의 visualBounds 크기에 둥근 실루엣·분류별 색·이름 첫 글자를 그린다.
//   origin은 서버 anchor(발 기준점)와 같고 실루엣 아래 끝이 origin.y에 닿는다. 왼쪽을 보도록 눈을 왼쪽에 둔다(4.4절).
// - 아이템: 32×32(1x)/64×64(2x) 아이콘에 분류 색과 이름 첫 글자를 그린다.
// - 같은 (분류, 크기, anchor, 글자) 그림은 frame 하나를 여러 ID가 공유한다.
// - 승인 그림·procart가 이미 bind한 ID는 건너뛴다.
//
// 글자는 sharp(librsvg + fontconfig)로 SVG를 그린다. Windows에서는 맑은 고딕(Malgun Gothic)을 쓰며,
// 글꼴이 없으면 fontconfig 대체 글꼴로 그려 결과 PNG와 hash가 달라진다.
//
// 출력: .runtime/assets/fallback/{actors,icons}.sprites.json 과 PNG
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { FALLBACK_DIR, compareText, loadContentPack, sha256, writeJson } from "./lib/common.mjs";
import { SOURCE_SCHEMA, findSourceDescriptors } from "./lib/sources.mjs";

const FONT_FAMILY = "'Malgun Gothic','Apple SD Gothic Neo','Noto Sans CJK KR','NanumGothic',sans-serif";
const ICON_SIZE = 32;

/** actor 분류별 채움·외곽선 색. 키 색(#FF00FF, #00FF00)과 멀리 떨어진 색만 쓴다. */
const ACTOR_STYLE = {
  monster: { fill: "#E8894A", stroke: "#7A3B16", shape: "blob" },
  npc: { fill: "#4F8FD8", stroke: "#1F3F6E", shape: "humanoid" },
  character: { fill: "#F2C9A0", stroke: "#7A5534", shape: "humanoid" },
  summon: { fill: "#9A7FD0", stroke: "#43307A", shape: "blob" },
  reactor: { fill: "#B08850", stroke: "#5A4020", shape: "box" },
  mist: { fill: "#A9B8C8", stroke: "#5D6B7A", shape: "cloud" },
  placeholder: { fill: "#9AA0A6", stroke: "#3C4043", shape: "blob" }
};

/** 아이템 category(1 장비, 2 소비, 3 설치, 4 기타, 5 캐시)별 색 */
const ITEM_STYLE = {
  1: { name: "equip", fill: "#6E8FB0", stroke: "#2E4560" },
  2: { name: "use", fill: "#E0566B", stroke: "#7A1F2E" },
  3: { name: "setup", fill: "#E3B341", stroke: "#7A5A10" },
  4: { name: "etc", fill: "#8A9A5B", stroke: "#3F4A22" },
  5: { name: "cash", fill: "#B98AE0", stroke: "#56307A" }
};
const ICON_PLACEHOLDER = {
  item: { name: "item-unknown", fill: "#9AA0A6", stroke: "#3C4043" },
  skill: { name: "skill-unknown", fill: "#3FA7A0", stroke: "#1B4F4B" }
};

function glyphOf(name) {
  const first = [...String(name ?? "").trim()][0];
  return first ? first.toLocaleUpperCase("ko-KR") : "?";
}

function escapeXml(text) {
  return text.replace(/[&<>"']/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&apos;" })[ch]);
}

function textSvg(glyph, cx, cy, size, stroke) {
  // 한글 음절은 em box 가운데보다 약간 위에 그려지므로 기준선을 0.36em 내린다.
  return `<text x="${cx}" y="${(cy + size * 0.36).toFixed(2)}" font-family="${FONT_FAMILY}" font-weight="bold" font-size="${size}" `
    + `text-anchor="middle" fill="#FFFFFF" stroke="${stroke}" stroke-width="${(size * 0.16).toFixed(2)}" stroke-linejoin="round" `
    + `paint-order="stroke">${escapeXml(glyph)}</text>`;
}

function eyeSvg(x, y, r) {
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="#FFFFFF"/><circle cx="${x - r * 0.35}" cy="${y}" r="${r * 0.55}" fill="#1E1E1E"/>`;
}

/** 1x 좌표로 그린 뒤 scale만큼 키운 SVG. 아래 끝이 높이 h에 닿도록 외곽선을 안쪽에 둔다. */
function actorSvg(style, w, h, glyph, scale) {
  const sw = 2;
  const half = sw / 2;
  let body = "";
  let glyphY = h / 2;
  let glyphSize = Math.min(w, h) * 0.5;
  if (style.shape === "humanoid") {
    const headR = w * 0.36;
    const bodyTop = h * 0.4;
    body = `<rect x="${half}" y="${bodyTop}" width="${w - sw}" height="${h - bodyTop - half}" rx="${w * 0.3}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${sw}"/>`
      + `<circle cx="${w / 2}" cy="${headR + half}" r="${headR}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${sw}"/>`
      + eyeSvg(w / 2 - headR * 0.45, headR + half, Math.max(1.6, headR * 0.22));
    glyphY = bodyTop + (h - bodyTop) / 2;
    glyphSize = Math.min(w * 0.6, (h - bodyTop) * 0.55);
  } else if (style.shape === "box") {
    body = `<rect x="${half}" y="${half}" width="${w - sw}" height="${h - sw}" rx="${Math.min(w, h) * 0.18}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${sw}"/>`
      + `<rect x="${w * 0.15}" y="${h * 0.12}" width="${w * 0.7}" height="${h * 0.16}" rx="${h * 0.08}" fill="#FFFFFF" fill-opacity="0.25"/>`;
  } else if (style.shape === "cloud") {
    const base = h * 0.45;
    body = `<g fill="${style.fill}" fill-opacity="0.6" stroke="${style.stroke}" stroke-opacity="0.8" stroke-width="${sw}">`
      + `<circle cx="${w * 0.3}" cy="${h * 0.5}" r="${h * 0.28}"/><circle cx="${w * 0.55}" cy="${h * 0.38}" r="${h * 0.34}"/>`
      + `<circle cx="${w * 0.75}" cy="${h * 0.55}" r="${h * 0.25}"/>`
      + `<rect x="${half}" y="${base}" width="${w - sw}" height="${h - base - half}" rx="${(h - base) * 0.5}"/></g>`;
    glyphY = h * 0.55;
  } else {
    body = `<rect x="${half}" y="${half}" width="${w - sw}" height="${h - sw}" rx="${Math.min(w, h) * 0.42}" fill="${style.fill}" stroke="${style.stroke}" stroke-width="${sw}"/>`
      + `<ellipse cx="${w * 0.42}" cy="${h * 0.22}" rx="${w * 0.22}" ry="${h * 0.08}" fill="#FFFFFF" fill-opacity="0.3"/>`
      + eyeSvg(w * 0.2, h * 0.42, Math.max(1.6, Math.min(w, h) * 0.07));
    glyphY = h * 0.56;
    glyphSize = Math.min(w, h) * 0.48;
  }
  const text = textSvg(glyph, style.shape === "blob" ? w * 0.58 : w / 2, glyphY, glyphSize.toFixed(2), style.stroke);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w * scale}" height="${h * scale}" viewBox="0 0 ${w} ${h}">${body}${text}</svg>`;
}

function iconSvg(style, glyph, scale) {
  const s = ICON_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${s * scale}" height="${s * scale}" viewBox="0 0 ${s} ${s}">`
    + `<rect x="2" y="2" width="${s - 4}" height="${s - 4}" rx="7" fill="${style.fill}" stroke="${style.stroke}" stroke-width="2"/>`
    + `<rect x="5" y="4.5" width="${s - 10}" height="8" rx="4" fill="#FFFFFF" fill-opacity="0.22"/>`
    + `${textSvg(glyph, s / 2, s / 2 + 0.5, 17, style.stroke)}</svg>`;
}

async function renderPair(svgAt, baseName, outDir) {
  const files = {};
  for (const scale of [1, 2]) {
    const file = `${baseName}@${scale}x.png`;
    const png = await sharp(Buffer.from(svgAt(scale))).png({ compressionLevel: 9 }).toBuffer();
    writeFileSync(join(outDir, file), png);
    files[`image${scale}x`] = file;
  }
  return files;
}

function boundIds(descriptors) {
  const bound = new Set();
  for (const { descriptor } of descriptors) {
    for (const binding of descriptor.bindings ?? []) bound.add(`${binding.section}:${binding.id}`);
  }
  return bound;
}

async function main() {
  const pack = loadContentPack();
  const artBound = boundIds(findSourceDescriptors({ includeFallback: false }));
  rmSync(FALLBACK_DIR, { recursive: true, force: true });
  mkdirSync(FALLBACK_DIR, { recursive: true });

  // ---- actor ----
  const actorFrames = new Map(); // frame name → { style, w, h, glyph, origin }
  const actorBindings = [];
  const skipped = { actors: 0, npcs: 0, items: 0 };
  const counts = {};
  for (const [section, table] of [["actors", pack.actors], ["npcs", pack.npcs]]) {
    for (const actor of [...table.values()].sort((a, b) => compareText(a.contentId, b.contentId))) {
      if (artBound.has(`${section}:${actor.contentId}`)) { skipped[section] += 1; continue; }
      const style = ACTOR_STYLE[actor.category];
      if (!style) throw new Error(`대체 sprite 색이 없는 actor 분류다: ${actor.category} (${actor.contentId})`);
      const { width: w, height: h } = actor.visualBounds;
      const origin = [actor.anchor.x, actor.anchor.y];
      const glyph = glyphOf(actor.name);
      const frame = `fallback/actor/${actor.category}/${w}x${h}@${origin[0]},${origin[1]}/${glyph}`;
      if (!actorFrames.has(frame)) actorFrames.set(frame, { style, w, h, glyph, origin });
      actorBindings.push({ section, id: actor.contentId, set: frame, frame });
      counts[actor.category] = (counts[actor.category] ?? 0) + 1;
    }
  }
  const placeholderActors = {
    mob: { style: ACTOR_STYLE.placeholder, w: 38, h: 32 },
    npc: { style: { ...ACTOR_STYLE.placeholder, shape: "humanoid" }, w: 32, h: 58 },
    actor: { style: { ...ACTOR_STYLE.placeholder, shape: "box" }, w: 40, h: 40 }
  };
  const placeholders = {};
  for (const [kind, spec] of Object.entries(placeholderActors)) {
    const frame = `fallback/placeholder/${kind}`;
    actorFrames.set(frame, { ...spec, glyph: "?", origin: [spec.w / 2, spec.h] });
    placeholders[kind] = frame;
  }

  const actorSprites = [];
  for (const frame of [...actorFrames.keys()].sort(compareText)) {
    const spec = actorFrames.get(frame);
    const baseName = `actor-${sha256(frame).slice(0, 10)}`;
    const files = await renderPair(scale => actorSvg(spec.style, spec.w, spec.h, spec.glyph, scale), baseName, FALLBACK_DIR);
    actorSprites.push({ frame, ...files, origin: spec.origin });
  }
  writeJson(join(FALLBACK_DIR, "actors.sprites.json"), {
    schema: SOURCE_SCHEMA,
    atlas: "fallback-actor",
    status: "temporary",
    provenance: "fallback",
    sprites: actorSprites,
    bindings: actorBindings,
    placeholders
  });

  // ---- 아이템 아이콘 ----
  const iconFrames = new Map();
  const iconBindings = [];
  for (const item of [...pack.items.values()].sort((a, b) => a.itemId - b.itemId)) {
    const id = String(item.itemId);
    if (artBound.has(`items:${id}`)) { skipped.items += 1; continue; }
    const style = ITEM_STYLE[item.category];
    if (!style) throw new Error(`대체 아이콘 색이 없는 아이템 category다: ${item.category} (${id})`);
    const glyph = glyphOf(item.name);
    const frame = `fallback/icon/${style.name}/${glyph}`;
    if (!iconFrames.has(frame)) iconFrames.set(frame, { style, glyph });
    iconBindings.push({ section: "items", id, icon: frame });
    counts.item = (counts.item ?? 0) + 1;
  }
  const iconPlaceholders = {};
  for (const [kind, style] of Object.entries(ICON_PLACEHOLDER)) {
    const frame = `fallback/placeholder/${kind}`;
    iconFrames.set(frame, { style, glyph: "?" });
    iconPlaceholders[kind] = frame;
  }
  const iconSprites = [];
  for (const frame of [...iconFrames.keys()].sort(compareText)) {
    const spec = iconFrames.get(frame);
    const baseName = `icon-${sha256(frame).slice(0, 10)}`;
    const files = await renderPair(scale => iconSvg(spec.style, spec.glyph, scale), baseName, FALLBACK_DIR);
    iconSprites.push({ frame, ...files, origin: [ICON_SIZE / 2, ICON_SIZE / 2] });
  }
  writeJson(join(FALLBACK_DIR, "icons.sprites.json"), {
    schema: SOURCE_SCHEMA,
    atlas: "fallback-icon",
    status: "temporary",
    provenance: "fallback",
    sprites: iconSprites,
    bindings: iconBindings,
    placeholders: iconPlaceholders
  });

  console.log(`대체 sprite: actor ${actorBindings.length}개 ID → frame ${actorSprites.length}개, 아이템 ${iconBindings.length}개 ID → frame ${iconSprites.length}개`);
  console.log(`분류별 ID 수: ${JSON.stringify(counts)}`);
  console.log(`승인 그림·procart가 있어 건너뛴 ID: ${JSON.stringify(skipped)}`);
}

await main();
