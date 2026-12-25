// procart 결과 접촉 시트(검토용): .runtime/procart의 2x PNG를 격자로 모아 한 장으로 만든다.
// 사용: node tools/procart/contact-sheet.mjs <출력 PNG> <배경 hex> <set 이름 정규식> [최대 개수=60] [칸 px=160]
// 예: node tools/procart/contact-sheet.mjs out.png "#bfe3c8" "^mob/[0-9]+/full$" 48
import { readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";

const TOOL_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = join(TOOL_DIR, "..", "..", ".runtime", "procart");
const [out, background = "#d8e8f0", pattern = ".", maxArg = "60", cellArg = "160"] = process.argv.slice(2);
const re = new RegExp(pattern);
const max = Number(maxArg), cell = Number(cellArg);
const files = [];
const walk = dir => { for (const name of readdirSync(dir)) { const p = join(dir, name); if (statSync(p).isDirectory()) walk(p); else if (name.endsWith("@2x.png")) files.push(p); } };
walk(ROOT);
const picked = files.map(path => ({ path, set: relative(ROOT, path).split("\\").slice(1).join("/").replace(/@2x\.png$/, "") }))
  .filter(item => re.test(item.set)).sort((a, b) => (a.set < b.set ? -1 : 1));
const step = Math.max(1, Math.floor(picked.length / max));
const chosen = picked.filter((_, i) => i % step === 0).slice(0, max);
const cols = Math.min(10, chosen.length);
const rows = Math.ceil(chosen.length / cols);
const composites = [];
for (const [i, item] of chosen.entries()) {
  const img = sharp(item.path);
  const meta = await img.metadata();
  const scale = Math.min(1, (cell - 8) / meta.width, (cell - 8) / meta.height);
  const buf = await img.resize(Math.max(1, Math.round(meta.width * scale)), Math.max(1, Math.round(meta.height * scale))).png().toBuffer();
  const m2 = await sharp(buf).metadata();
  composites.push({ input: buf, left: (i % cols) * cell + Math.round((cell - m2.width) / 2), top: Math.floor(i / cols) * cell + Math.round((cell - m2.height) / 2) });
}
await sharp({ create: { width: cols * cell, height: rows * cell, channels: 4, background } }).composite(composites).png().toFile(out);
console.log(`${out}: ${chosen.length}/${picked.length}`);
