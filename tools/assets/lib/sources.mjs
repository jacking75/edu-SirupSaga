// sprite 원본 묶음(`*.sprites.json`)을 찾고 읽는다. build-atlas와 gen-fallback이 같은 규칙을 쓴다.
//
// 형식(schema "sirupsaga.sprite-source/1"):
// {
//   "schema": "sirupsaga.sprite-source/1",
//   "atlas": "mob-forest",                       // 넣을 atlas 이름
//   "status": "final" | "draft" | "temporary",   // sprite가 따로 적지 않을 때의 기본값
//   "provenance": "art/approved/mob/100100.json" | "procart:<recipe>@<version>" | "fallback",
//   "sprites": [ { "frame": "mob/forest-snail/idle/0", "image2x": "idle-0@2x.png", "image1x": "idle-0@1x.png"?,
//                  "origin": [19, 32],          // origin은 1x px, 발 기준점이다. image1x가 없으면 2x를 Lanczos로 절반 축소한다.
//                  "status"?, "provenance"?,    // sprite별로 묶음 기본값을 덮어쓴다(procart는 레시피별 provenance)
//                  "attach"?: { "template": "humanoid-parts-v1", "cell": "head", "scale": 1, "pad": [0, 0] } } ],
//                                               // 템플릿 부위: origin = (칸 pivot - 칸 왼쪽 위) / unitPx × scale + pad
//   frame 이름이 곧 set 이름이다. 같은 이름이 여러 출처에 있으면 final > draft > procart > fallback 순으로 하나만 쓴다.
//   "bindings": [ { "section": "actors" | "npcs", "id": "mob:100100", "set": "mob/forest-snail", "frame": "mob/forest-snail/idle/0" },
//                 { "section": "items", "id": "2000000", "icon": "icon/potion-red" },
//                 { "section": "skills", "id": "1001004", "icon": "skill/power-strike" } ],
//   "placeholders": { "mob": "frame", "npc": "frame", "actor": "frame", "item": "frame", "skill": "frame" }
// }
import { existsSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { APPROVED_ART_DIR, DIGIT_DIR, FALLBACK_DIR, PROCART_DIR, compareText, readJson } from "./common.mjs";

export const SOURCE_SCHEMA = "sirupsaga.sprite-source/1";

function walk(dir, out) {
  if (!existsSync(dir)) return out;
  const entries = readdirSync(dir, { withFileTypes: true }).sort((a, b) => compareText(a.name, b.name));
  for (const entry of entries) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (entry.name.endsWith(".sprites.json")) out.push(path);
  }
  return out;
}

/**
 * 승인 그림 → procart → 피해 숫자 → fallback 순서로 원본 묶음을 찾는다. 경로 정렬로 순서를 고정한다.
 * @param {{ includeFallback?: boolean }} [options]
 */
export function findSourceDescriptors(options = {}) {
  const roots = [
    { kind: "approved", dir: APPROVED_ART_DIR },
    { kind: "procart", dir: PROCART_DIR },
    // 글꼴로 그린 피해 숫자(build-digit-font.mjs, status draft)
    { kind: "digits", dir: DIGIT_DIR },
    ...(options.includeFallback === false ? [] : [{ kind: "fallback", dir: FALLBACK_DIR }])
  ];
  const result = [];
  for (const root of roots) {
    for (const path of walk(root.dir, [])) {
      const descriptor = readJson(path);
      if (descriptor.schema !== SOURCE_SCHEMA) {
        throw new Error(`${path}: schema가 ${SOURCE_SCHEMA}가 아니다`);
      }
      if (typeof descriptor.atlas !== "string" || !/^[a-z0-9][a-z0-9-]*$/.test(descriptor.atlas)) {
        throw new Error(`${path}: atlas 이름은 소문자·숫자·'-'만 쓴다`);
      }
      result.push({ kind: root.kind, path, dir: dirname(path), descriptor });
    }
  }
  return result;
}
