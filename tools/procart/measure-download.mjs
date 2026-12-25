// 최초 다운로드 측정(CL27 예산 "로그인 화면까지 gzip 6MB 이하"): 실행 중인 클라이언트(기본 vite preview http://127.0.0.1:25047)의
// 진입 경로를 빈 캐시 Chrome으로 열고 네트워크가 잠잠해질 때까지 받은 모든 응답을 모은다. 응답 본문을 gzip(-9)으로 다시 압축한
// 크기를 더해 "gzip 전송량" 추정으로 쓰고, 실제 전송량(CDP encodedDataLength, 서버 압축 반영)도 함께 더한다.
// 사용: node tools/procart/measure-download.mjs [경로=/play/] [--base http://127.0.0.1:25047] [--json <파일>]
import { writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import puppeteer from "puppeteer-core";

const CHROME = process.env.PROCART_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const args = process.argv.slice(2);
const take = name => { const i = args.indexOf(name); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const base = take("--base") ?? "http://127.0.0.1:25047";
const jsonOut = take("--json");
const path = args[0] ?? "/play/";
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true, pipe: true, args: ["--no-first-run"] });
const rows = [];
try {
  const page = await browser.newPage();
  await page.setCacheEnabled(false);
  let transferred = 0;
  const cdp = await page.createCDPSession();
  await cdp.send("Network.enable");
  cdp.on("Network.loadingFinished", event => { transferred += event.encodedDataLength; });
  await page.setViewport({ width: 1366, height: 768 });
  page.on("response", async response => {
    try {
      const url = response.url();
      if (!url.startsWith(base) || response.status() >= 300) return;
      const body = await response.buffer();
      rows.push({ url: url.slice(base.length), bytes: body.length, gzip: gzipSync(body, { level: 9 }).length, type: response.headers()["content-type"] ?? "" });
    } catch { /* 본문 없는 응답 */ }
  });
  const started = Date.now();
  await page.goto(`${base}${path}`, { waitUntil: "networkidle0", timeout: 120000 });
  const elapsed = Date.now() - started;
  const total = rows.reduce((sum, row) => sum + row.bytes, 0);
  const gzip = rows.reduce((sum, row) => sum + row.gzip, 0);
  const byKind = {};
  for (const row of rows) {
    const kind = /\.js(\?|$)/.test(row.url) ? "js" : /\.css/.test(row.url) ? "css" : /\.png/.test(row.url) ? "png" : /\.json/.test(row.url) ? "json" : /\.wav/.test(row.url) ? "audio" : "other";
    byKind[kind] = (byKind[kind] ?? 0) + row.gzip;
  }
  const mb = value => (value / 1048576).toFixed(2);
  console.log(`${path}: 응답 ${rows.length}개, 원본 ${mb(total)}MB, gzip 추정 ${mb(gzip)}MB, 실제 전송 ${mb(transferred)}MB, networkidle까지 ${elapsed}ms`);
  console.log(`분류별 gzip(MB): ${Object.entries(byKind).map(([kind, value]) => `${kind} ${mb(value)}`).join(" · ")}`);
  for (const row of [...rows].sort((a, b) => b.gzip - a.gzip).slice(0, 12)) console.log(`  ${mb(row.gzip)}MB  ${row.url}`);
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify({ path, base, elapsed, total, gzip, transferred, byKind, rows }, null, 2)}\n`);
} finally {
  await browser.close();
}
