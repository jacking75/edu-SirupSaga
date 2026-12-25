// 갤러리(`/procart/?gallery&category=<분류>`)를 Chrome headless(swiftshader)로 열어 분류별 전체 화면을 PNG로 저장한다.
// 사용: node tools/procart/screenshot.mjs <출력 디렉터리> [접두어=CL31-gallery] [분류...]
// render.mjs를 먼저 실행해 .runtime/procart에 결과가 있어야 한다.
import { mkdirSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import { createServer } from "vite";

const TOOL_DIR = dirname(fileURLToPath(import.meta.url));
const CHROME = process.env.PROCART_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = Number(process.env.PROCART_PORT ?? 25049);
const ALL = ["mob", "humanoid", "equip", "terrain", "background", "object", "icon", "effect"];

const [outArg, prefix = "CL31-gallery", ...categoriesArg] = process.argv.slice(2);
if (!outArg) {
  console.error("사용: node tools/procart/screenshot.mjs <출력 디렉터리> [접두어] [분류...]");
  process.exit(1);
}
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });
const categories = categoriesArg.length > 0 ? categoriesArg : ALL;

const server = await createServer({ configFile: join(TOOL_DIR, "vite.config.ts"), server: { port: PORT, strictPort: true }, logLevel: "warn" });
await server.listen();
const browser = await puppeteer.launch({
  executablePath: CHROME, headless: true, pipe: true, // 디버깅 TCP 포트를 열지 않는다(포트 범위 25041~25049)
  args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "--force-device-scale-factor=1"]
});
try {
  const page = await browser.newPage();
  page.on("pageerror", error => console.error(`페이지 오류: ${error.message}`));
  await page.setViewport({ width: 1270, height: 900, deviceScaleFactor: 1 });
  for (const category of categories) {
    await page.goto(`http://127.0.0.1:${PORT}/procart/?gallery&category=${category}`, { waitUntil: "load" });
    await page.waitForFunction(() => document.title === "procart gallery ready", { timeout: 120000 });
    const file = join(outDir, `${prefix}-${category}.png`);
    await page.screenshot({ path: file, fullPage: true });
    console.log(file);
  }
} finally {
  await browser.close();
  await server.close();
}
