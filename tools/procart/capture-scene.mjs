// 개발 장면 스크린샷(CL26 지역 대표 화면·CL27 성능 장면): 실행 중인 클라이언트 Vite(기본 http://127.0.0.1:25041)의 페이지를
// 로컬 Chrome(GPU, headless)으로 열고 지정 시간 기다린 뒤 JPEG로 저장한다. 서버는 필요 없다(개발 장면 전용).
//
// 사용: node tools/procart/capture-scene.mjs <출력 디렉터리> <이름>=<경로> [<이름>=<경로> ...] [--wait 4000] [--base http://127.0.0.1:25041]
// 예:   node tools/procart/capture-scene.mjs docs_working/verification/images CL26-woods=/play/?scene=map&map=101000000&overlay=0
// 페이지가 window.__captureReady를 true로 두면 그때 찍고, 없으면 --wait만큼 기다린다. 콘솔 오류는 출력한다.
// --stats: 찍을 때 개발 overlay 측정값(window.__sirupRenderStats)을 <이름>.json, 기록 CSV(window.__sirupPerfCsv)를 <이름>.csv로 함께 저장한다(CL27).
// --gpu-off: 소프트웨어 렌더(swiftshader)로 연다. 기본은 하드웨어 GPU다. --dpr 2: 고배율 화면(2x atlas)으로 연다. --png: JPEG 대신 PNG(시각 회귀 비교용, CL28).
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import puppeteer from "puppeteer-core";

const CHROME = process.env.PROCART_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const args = process.argv.slice(2);
const take = name => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const wait = Number(take("--wait") ?? 4000);
const base = take("--base") ?? "http://127.0.0.1:25041";
const width = Number(take("--width") ?? 1366), height = Number(take("--height") ?? 768);
const dpr = Number(take("--dpr") ?? 1);
const png = args.includes("--png") ? (args.splice(args.indexOf("--png"), 1), true) : false;
const stats = args.includes("--stats") ? (args.splice(args.indexOf("--stats"), 1), true) : false;
const gpuOff = args.includes("--gpu-off") ? (args.splice(args.indexOf("--gpu-off"), 1), true) : false;
const [outArg, ...shots] = args;
if (!outArg || shots.length === 0) { console.error("사용: capture-scene.mjs <출력 디렉터리> <이름>=<경로> ..."); process.exit(1); }
const outDir = resolve(outArg);
mkdirSync(outDir, { recursive: true });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, args: ["--no-first-run", `--force-device-scale-factor=${dpr}`, ...(gpuOff ? ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"] : ["--enable-gpu", "--ignore-gpu-blocklist", "--disable-gpu-vsync", "--disable-frame-rate-limit"])] });
try {
  for (const shot of shots) {
    const eq = shot.indexOf("=");
    const name = shot.slice(0, eq), path = shot.slice(eq + 1);
    const page = await browser.newPage();
    page.on("console", message => { if (message.type() === "error" || message.type() === "warn") console.log(`  [${name} ${message.type()}] ${message.text().slice(0, 300)}`); });
    page.on("pageerror", error => console.log(`  [${name} pageerror] ${error.message}`));
    await page.setViewport({ width, height, deviceScaleFactor: dpr });
    await page.goto(`${base}${path}`, { waitUntil: "load" });
    await Promise.race([page.waitForFunction(() => window.__captureReady === true, { timeout: wait }).catch(() => undefined), new Promise(r => setTimeout(r, wait))]);
    const file = join(outDir, `${name}.${png ? "png" : "jpg"}`);
    await page.screenshot(png ? { path: file, type: "png" } : { path: file, type: "jpeg", quality: 85 });
    if (stats) {
      const data = await page.evaluate(() => ({ stats: window.__sirupRenderStats, csv: window.__sirupPerfCsv?.(), gl: (() => { const gl = document.createElement("canvas").getContext("webgl2"); const info = gl?.getExtension("WEBGL_debug_renderer_info"); return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown"; })(), ua: navigator.userAgent }));
      writeFileSync(join(outDir, `${name}.json`), `${JSON.stringify({ url: path, gl: data.gl, ua: data.ua, stats: data.stats }, null, 2)}\n`);
      if (data.csv) writeFileSync(join(outDir, `${name}.csv`), data.csv);
    }
    console.log(file);
    await page.close();
  }
} finally {
  await browser.close();
}
