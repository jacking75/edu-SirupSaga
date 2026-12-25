import { readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import sharp from "sharp";
const [root, pattern, out, cellArg = "420"] = process.argv.slice(2);
const cell = Number(cellArg);
const jobs = readdirSync(root).filter(n => new RegExp(pattern).test(n)).sort();
const composites = []; let row = 0; const names = [];
for (const job of jobs) {
  const dirs = readdirSync(join(root, job)).sort();
  for (const [ci, d] of dirs.entries()) {
    const f = join(root, job, d, "original.png"); if (!existsSync(f)) continue;
    const ok = existsSync(join(root, job, d, "post"));
    const buf = await sharp(f).resize(cell, Math.round(cell * 0.6), { fit: "contain", background: ok ? "#ffffff" : "#ff0000" }).png().toBuffer();
    composites.push({ input: buf, left: ci * cell, top: row * Math.round(cell * 0.6) });
  }
  names.push(`${row}:${job}(${dirs.map(d => d.split("-").pop()).join(",")})`); row++;
}
await sharp({ create: { width: cell * 2, height: row * Math.round(cell * 0.6), channels: 4, background: "#888" } }).composite(composites).png().toFile(out);
console.log(names.join(" "));
