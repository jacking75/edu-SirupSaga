// 피해 숫자 sprite를 글꼴로 그린다(CL12, 계획 6.4.6 "숫자 글꼴: 생성하지 않는다 — 빌드 도구가 글꼴로 그린다").
//
// - 0~9·MISS를 4색 그라데이션 + 짙은 외곽선으로 그리고, 치명타 표시(별 모양 배지)를 따로 그린다(2x를 그리고 1x는 atlas가 만든다).
//     dealt     내가 준 피해: 주황 그라데이션
//     critical  내 치명타: 빨강 그라데이션
//     received  내가 받은 피해: 보라 그라데이션
//     other     다른 캐릭터가 준 피해(S2): 옅은 하늘색 그라데이션
// - 숫자는 같은 높이 칸에 그리고 가로만 잉크 경계로 자른다. 그래서 모든 숫자의 기준선이 같다. origin은 왼쪽 아래(기준선)다.
//   클라이언트(DamageNumbers.ts)가 글자 간격 −3px로 겹쳐 놓는다.
// - 원작 글꼴·숫자 그림을 쓰지 않는다. Windows 기본 굵은 글꼴(Arial Black, 없으면 Segoe UI Black·맑은 고딕)을 sharp(librsvg)로 그린다.
//   글꼴이 없는 환경은 대체 글꼴로 그려 PNG hash가 달라진다(README "글꼴 의존").
// - status는 final(2026-10-10 검토 승인: 4색·MISS·치명타 배지 45 frame의 외곽선·기준선·판독성 확인), provenance는 `digit-font:<글꼴>@<버전>`이다.
//
// 출력: .runtime/assets/digits/digits.sprites.json 과 PNG. 다음에 build-atlas → build-visual-index → verify-assets를 실행한다.
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
import { DIGIT_DIR, writeJson } from "./lib/common.mjs";
import { SOURCE_SCHEMA } from "./lib/sources.mjs";

const VERSION = 1;
const FONT_FAMILY = "'Arial Black','Segoe UI Black','Malgun Gothic',sans-serif";
const PROVENANCE = `digit-font:arial-black@${VERSION}`;
const ATLAS = "fx-digits";
/** 1x 글자 크기·칸 높이·외곽선(px) */
const FONT_SIZE = 30;
const CELL_HEIGHT = 38;
const BASELINE = 31;
const STROKE = 3.4;

export const DIGIT_STYLES = {
  dealt: { top: "#FFF3A0", bottom: "#FF8A00", stroke: "#4A1C00" },
  critical: { top: "#FFD6C8", bottom: "#F2142E", stroke: "#3D0010" },
  received: { top: "#F4D9FF", bottom: "#9B3FE0", stroke: "#2A0845" },
  other: { top: "#FFFFFF", bottom: "#9CC3E6", stroke: "#1B2C40" }
};

function glyphSvg(text, style, scale, width) {
  const s = scale;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width * s}" height="${CELL_HEIGHT * s}">
  <defs><linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
    <stop offset="0.12" stop-color="${style.top}"/><stop offset="0.92" stop-color="${style.bottom}"/>
  </linearGradient></defs>
  <text x="${(STROKE + 1) * s}" y="${BASELINE * s}" font-family="${FONT_FAMILY}" font-weight="900" font-size="${FONT_SIZE * s}"
    fill="url(#g)" stroke="${style.stroke}" stroke-width="${STROKE * 2 * s}" stroke-linejoin="round" paint-order="stroke">${text}</text>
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
  if (max < 0) throw new Error("빈 글자를 그렸다(글꼴을 확인한다)");
  const width = max - min + 1;
  const png = await sharp(data, { raw: { width: info.width, height: info.height, channels: 4 } })
    .extract({ left: min, top: 0, width, height: info.height }).png({ compressionLevel: 9 }).toBuffer();
  return { png, width, height: info.height };
}

async function main() {
  rmSync(DIGIT_DIR, { recursive: true, force: true });
  mkdirSync(DIGIT_DIR, { recursive: true });
  const sprites = [];
  const glyphs = [..."0123456789"].map(ch => ({ name: ch, text: ch, width: 34 })).concat([{ name: "miss", text: "MISS", width: 110 }]);
  for (const [styleName, style] of Object.entries(DIGIT_STYLES)) {
    for (const glyph of glyphs) {
      // 2x만 그린다. 1x는 build-atlas가 Lanczos로 줄인다(따로 자르면 1x·2x 폭이 1px 어긋난다).
      const { png } = await renderCropped(glyphSvg(glyph.text, style, 2, glyph.width));
      const file = `${styleName}-${glyph.name}@2x.png`;
      writeFileSync(join(DIGIT_DIR, file), png);
      // origin: 왼쪽 아래 기준선(1x px)
      sprites.push({ frame: `digit/${styleName}/${glyph.name}`, image2x: file, origin: [0, BASELINE] });
    }
  }
  writeFileSync(join(DIGIT_DIR, "critical-mark@2x.png"), await sharp(Buffer.from(critMarkSvg(2))).png({ compressionLevel: 9 }).toBuffer());
  sprites.push({ frame: "digit/critical-mark", image2x: "critical-mark@2x.png", origin: [14, 14] });
  writeJson(join(DIGIT_DIR, "digits.sprites.json"), { schema: SOURCE_SCHEMA, atlas: ATLAS, status: "final", provenance: PROVENANCE, sprites });
  console.log(`피해 숫자 ${sprites.length}개 → ${DIGIT_DIR}`);
}

await main();
