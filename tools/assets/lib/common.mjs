// tools/assets 공통 경로·JSON·hash·content pack 읽기다. 이미지 처리는 각 도구가 직접 한다.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const TOOL_DIR = dirname(dirname(fileURLToPath(import.meta.url)));
export const REPO_ROOT = resolve(TOOL_DIR, "..", "..");
export const CONTENT_DIR = join(REPO_ROOT, "content");
export const PUBLIC_ASSETS_DIR = join(REPO_ROOT, "client", "public", "assets");
export const ATLAS_DIR = join(PUBLIC_ASSETS_DIR, "atlas");
export const RUNTIME_DIR = join(REPO_ROOT, ".runtime", "assets");
export const FALLBACK_DIR = join(RUNTIME_DIR, "fallback");
/** build-digit-font.mjs 출력(피해 숫자 sprite, CL12) */
export const DIGIT_DIR = join(RUNTIME_DIR, "digits");
export const ATLAS_BUILD_REPORT = join(RUNTIME_DIR, "atlas-build.json");
/** build-rigs.mjs 출력(리그·클립 경로와 몹 부위 배치). build-visual-index가 읽는다. */
export const RIG_BUILD_REPORT = join(RUNTIME_DIR, "rig-build.json");
export const AUDIO_BUILD_REPORT = join(RUNTIME_DIR, "audio-build.json");
export const APPROVED_ART_DIR = join(REPO_ROOT, "assets-src", "art", "approved");
export const PROCART_DIR = join(REPO_ROOT, ".runtime", "procart");

/** atlas 한 page의 1x 최대 변이다. 2x page는 좌표를 두 배로 쓰므로 2048 이하가 된다. */
export const PAGE_MAX_1X = 1024;
/** frame마다 둘레에 두는 투명 여백(1x px)이다. 2x에서는 4px이 된다. */
export const FRAME_PADDING = 2;

/** 같은 ID에 여러 그림이 있을 때 쓰는 순서다. 값이 클수록 우선한다. */
export const CLASS_RANK = { final: 4, draft: 3, procart: 2, fallback: 1 };

export function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

/** 줄바꿈과 들여쓰기를 고정해 같은 입력이면 같은 바이트를 쓴다. */
export function stableJson(value) {
  return `${JSON.stringify(value, null, 2)}\n`;
}

export function writeJson(path, value) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, stableJson(value));
}

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function shortHash(data) {
  return sha256(data).slice(0, 6);
}

/** status·provenance를 final/draft/procart/fallback 네 분류로 나눈다(6.2절). */
export function assetClass(status, provenance) {
  if (status === "final") return "final";
  if (status === "draft") return "draft";
  const values = Array.isArray(provenance) ? provenance : [provenance];
  if (values.every(value => value === "fallback")) return "fallback";
  if (values.every(value => typeof value === "string" && value.startsWith("procart:"))) return "procart";
  throw new Error(`분류할 수 없는 temporary provenance다: ${JSON.stringify(provenance)}`);
}

export function sortedObject(object) {
  return Object.fromEntries(Object.keys(object).sort(compareText).map(key => [key, object[key]]));
}

export function compareText(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

/**
 * 현재 content pack에서 visual index가 참조할 수 있는 ID 집합과 actor bounds를 읽는다.
 * actor·NPC는 content/visuals/actors.json, 아이템·스킬·맵은 rule pack이 기준이다.
 */
export function loadContentPack() {
  const manifest = readJson(join(CONTENT_DIR, "manifest.json"));
  const actorsPack = readJson(join(CONTENT_DIR, "visuals", "actors.json"));
  const items = readJson(join(CONTENT_DIR, "rules", "items.json")).items;
  const skills = readJson(join(CONTENT_DIR, "rules", "abilities.json")).skills;
  const maps = readJson(join(CONTENT_DIR, "rules", "maps.json")).maps;

  const actors = new Map();
  const npcs = new Map();
  for (const actor of actorsPack.actors) {
    (actor.category === "npc" ? npcs : actors).set(actor.contentId, actor);
  }
  // 펫(CL26): 클라이언트가 `pet:<아이템 ID>`로 찾는다(ActorRenderer). content actor가 아니므로 펫 아이템(ID 500xxxx)마다 발 기준 표시 영역만 둔다.
  for (const item of items) {
    if (Math.floor(item.itemId / 10000) !== 500) continue;
    const contentId = `pet:${item.itemId}`;
    actors.set(contentId, { contentId, category: "pet", name: item.name, visualBounds: { x: -16, y: -32, width: 32, height: 32 }, anchor: { x: 16, y: 32 } });
  }
  return {
    contentHash: manifest.contentHash,
    contentVersion: manifest.contentVersion,
    actors,
    npcs,
    items: new Map(items.map(item => [String(item.itemId), item])),
    skills: new Map(skills.map(skill => [String(skill.skillId), skill])),
    maps: new Map(maps.map(map => [String(map.mapId), map]))
  };
}

/** visual index 절 이름 → content pack ID 집합 */
export function idTables(pack) {
  return { actors: pack.actors, npcs: pack.npcs, items: pack.items, skills: pack.skills, maps: pack.maps };
}

/** 오늘 날짜(KST)를 YYYY.MM.DD로 돌려준다. */
export function kstDate(now = new Date()) {
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const pad = value => String(value).padStart(2, "0");
  return `${kst.getUTCFullYear()}.${pad(kst.getUTCMonth() + 1)}.${pad(kst.getUTCDate())}`;
}

export function toPosix(path) {
  return path.split("\\").join("/");
}
