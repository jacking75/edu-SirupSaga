// 피해 숫자 sprite를 자체 획 경로로 그린다(CL12, 계획 6.4.6).
//
// - 0~9·MISS를 4색 그라데이션 + 짙은 외곽선으로 그리고, 치명타 표시(별 모양 배지)를 따로 그린다(2x를 그리고 1x는 atlas가 만든다).
//     dealt     내가 준 피해: 주황 그라데이션
//     critical  내 치명타: 빨강 그라데이션
//     received  내가 받은 피해: 보라 그라데이션
//     other     다른 캐릭터가 준 피해(S2): 옅은 하늘색 그라데이션
// - 숫자는 같은 높이 칸에 그리고 가로만 잉크 경계로 자른다. 그래서 모든 숫자의 기준선이 같다. origin은 왼쪽 아래(기준선)다.
//   클라이언트(DamageNumbers.ts)가 글자 간격 −3px로 겹쳐 놓는다.
// - 글꼴 파일을 쓰지 않는다(E04). 예전에는 Windows의 Arial Black을 비트맵으로 구웠는데, Microsoft 글꼴 FAQ는 Windows 글꼴의
//   비트맵 글꼴 변환·재배포를 허용하지 않는다. 글자 모양은 아래 GLYPHS의 획 중심선이며 이 저장소에서 작성했다.
//
// 출력: .runtime/assets/digits/digits.sprites.json 과 PNG. 다음에 build-atlas → build-visual-index → verify-assets를 실행한다.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { DIGIT_DIR, writeJson } from "./lib/common.mjs";
import { SOURCE_SCHEMA } from "./lib/sources.mjs";

const VERSION = 2;
const PROVENANCE = `digit-shapes:self-made@${VERSION}`;
const ATLAS = "fx-digits";
/** 1x 칸 높이·기준선·획 굵기·외곽선(px) */
const CELL_HEIGHT = 38;
const BASELINE = 31;
const WEIGHT = 6;
const STROKE = 3.4;
const CAP_HEIGHT = 22;

/** 획 중심선. 폭은 글자마다 다르고 높이는 0..16이다(CAP_HEIGHT - WEIGHT). */
const GLYPHS = {
  "0": [11, "M0 5C0 1.6 2.2 0 5.5 0S11 1.6 11 5V11C11 14.4 8.8 16 5.5 16S0 14.4 0 11Z"],
  "1": [7, "M0 3.5L6 0V16"],
  "2": [11, "M.3 4C.8 1.4 2.8 0 5.6 0C9 0 11 1.8 11 4.6C11 7.6 8 9.6 0 16H11"],
  "3": [11, "M.5 0H10.5L5 6.4C8.8 6 11 8.2 11 11.2C11 14.2 8.6 16 5.4 16C3 16 1.1 15 0 13.2"],
  "4": [12, "M8.5 16V0L0 11.2H12"],
  "5": [11, "M10 0H1.2L.4 7.4C1.8 6.4 3.6 5.9 5.5 5.9C8.8 5.9 11 7.9 11 10.9C11 14 8.6 16 5.3 16C3 16 1.2 15.1 0 13.6"],
  "6": [11, "M9.4 .8C8.4 .3 7.4 0 6.2 0C2.4 0 0 3.6 0 9V11C0 14 2.4 16 5.5 16S11 14 11 11S8.6 6.4 5.8 6.4C3 6.4 .8 8 0 10"],
  "7": [11, "M0 0H11L3.8 16"],
  "8": [11, "M5.5 7.4C2.8 7.4 1.1 5.9 1.1 3.7S3 0 5.5 0S9.9 1.5 9.9 3.7S8.2 7.4 5.5 7.4C2.2 7.4 0 9 0 11.7S2.4 16 5.5 16S11 14.4 11 11.7S8.8 7.4 5.5 7.4Z"],
  "9": [11, "M1.6 15.2C2.6 15.7 3.6 16 4.8 16C8.6 16 11 12.4 11 7V5C11 2 8.6 0 5.5 0S0 2 0 5S2.4 9.6 5.2 9.6C8 9.6 10.2 8 11 6"]
};
// MISS는 M·I·S 두 개를 획 중심 간격을 두고 놓는다.
const S_PATH = "M10 2.2C8.8 .7 7 0 5 0C2 0 0 1.5 0 4C0 9.2 10 6.8 10 12C10 14.5 7.8 16 4.8 16C2.6 16 .6 15.2-.5 13.6";
const MISS_PARTS = [[0, "M0 16V0L6.5 9L13 0V16"], [21.5, "M0 0V16"], [30.5, S_PATH], [49, S_PATH]];

export const DIGIT_STYLES = {
  dealt: { top: "#FFF3A0", bottom: "#FF8A00", stroke: "#4A1C00" },
  critical: { top: "#FFD6C8", bottom: "#F2142E", stroke: "#3D0010" },
  received: { top: "#F4D9FF", bottom: "#9B3FE0", stroke: "#2A0845" },
  other: { top: "#FFFFFF", bottom: "#9CC3E6", stroke: "#1B2C40" }
};

function glyphSvg(name, style, scale) {
  const parts = name === "miss" ? MISS_PARTS : [[0, GLYPHS[name][1]]];
  const inner = name === "miss" ? 59.5 : GLYPHS[name][0];
  const margin = STROKE + WEIGHT / 2 + 1;
  const width = Math.ceil(inner + margin * 2);
  const top = BASELINE - CAP_HEIGHT + WEIGHT / 2;
  const paths = (paint, weight) => parts.map(([dx, d]) =>
    `<path transform="translate(${margin + dx} ${top})" d="${d}" fill="none" stroke="${paint}" stroke-width="${weight}" stroke-linecap="round" stroke-linejoin="round"/>`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * scale}" height="${CELL_HEIGHT * scale}" viewBox="0 0 ${width} ${CELL_HEIGHT}">
  <defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="0" y1="${-WEIGHT / 2}" x2="0" y2="${CAP_HEIGHT - WEIGHT / 2}">
    <stop offset="0.12" stop-color="${style.top}"/><stop offset="0.92" stop-color="${style.bottom}"/>
  </linearGradient></defs>
  ${paths(style.stroke, WEIGHT + STROKE * 2)}${paths("url(#g)", WEIGHT)}
</svg>`;
}

/** 치명타 표시: 둥근 별(8각) 배지 + 가운데 작은 별. 글자를 넣지 않는다. */
function critMarkSvg(scale) {
  const s = scale, size = 28, c = size / 2;
  const points = [];
  for (let i = 0; i < 16; i += 1) {
    const r = (i % 2 === 0 ? 13 : 7.5) * s;
    const a = (Math.PI * 2 * i) / 16 - Math.PI / 2;
    points.push(`${(c * s + Math.cos(a) * r).toFixed(2)},${(c * s + Math.sin(a) * r).toFixed(2)}`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size * s}" height="${size * s}">
  <defs><radialGradient id="r" cx="0.5" cy="0.42" r="0.6"><stop offset="0" stop-color="#FFF6B0"/><stop offset="1" stop-color="#FF5A1E"/></radialGradient></defs>
  <polygon points="${points.join(" ")}" fill="url(#r)" stroke="#5A0A00" stroke-width="${2 * s}" stroke-linejoin="round"/>
  <circle cx="${c * s}" cy="${c * s}" r="${3.2 * s}" fill="#FFFFFF" opacity="0.9"/>
</svg>`;
}

/** 칸 전체 높이는 그대로 두고 가로만 잉크 경계로 자른다(기준선을 맞추기 위해). */
async function renderCropped(svg) {
  const { data, info } = await sharp(Buffer.from(svg)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let min = info.width, max = -1;
  for (let y = 0; y < info.height; y += 1) {
    for (let x = 0; x < info.width; x += 1) {
      if (data[(y * info.width + x) * 4 + 3] > 0) { if (x < min) min = x; if (x > max) max = x; }
    }
  }
  if (max < 0) throw new Error("빈 글자를 그렸다(획 경로를 확인한다)");
  const width = max - min + 1;
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left: min, top: 0, width, height: info.height }).png({ compressionLevel: 9 }).toBuffer();
  return { png, width, height: info.height };
}

async function main() {
  rmSync(DIGIT_DIR, { recursive: true, force: true });
  mkdirSync(DIGIT_DIR, { recursive: true });
  const sprites = [];
  for (const [styleName, style] of Object.entries(DIGIT_STYLES)) {
    for (const name of [..."0123456789", "miss"]) {
      // 2x만 그린다. 1x는 build-atlas가 Lanczos로 줄인다(따로 자르면 1x·2x 폭이 1px 어긋난다).
      const { png } = await renderCropped(glyphSvg(name, style, 2));
      const file = `${styleName}-${name}@2x.png`;
      writeFileSync(join(DIGIT_DIR, file), png);
      // origin: 왼쪽 아래 기준선(1x px)
      sprites.push({ frame: `digit/${styleName}/${name}`, image2x: file, origin: [0, BASELINE] });
    }
  }
  writeFileSync(join(DIGIT_DIR, "critical-mark@2x.png"), await sharp(Buffer.from(critMarkSvg(2))).png({ compressionLevel: 9 }).toBuffer());
  sprites.push({ frame: "digit/critical-mark", image2x: "critical-mark@2x.png", origin: [14, 14] });
  writeJson(join(DIGIT_DIR, "digits.sprites.json"), { schema: SOURCE_SCHEMA, atlas: ATLAS, status: "final", provenance: PROVENANCE, sprites });
  console.log(`피해 숫자 ${sprites.length}개 → ${DIGIT_DIR}`);
}

await main();
