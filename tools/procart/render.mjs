// procart 실행기: Vite 렌더 페이지 + Chrome headless(swiftshader)로 작업 목록을 렌더해
// tools/assets가 읽는 sprite 원본 묶음(.runtime/procart/**)과 커밋 대상 기록을 만든다(계획 6.7, CL31).
//
// 사용: node tools/procart/render.mjs [--force] [--only <작업 이름 접두어>] [--list]
//   --force  입력 hash가 같아도 다시 렌더하고, 이전 기록과 출력 SHA가 같은지 보고한다(결정성 확인).
//   --only   이름이 접두어로 시작하는 작업만 렌더한다(묶음·기록은 전체로 다시 쓴다).
//   --list   작업 목록만 출력한다.
//
// 출력
//   .runtime/procart/<atlas>/<set>@2x.png, @1x.png   2x는 렌더 결과, 1x는 sharp Lanczos 축소(Git 제외)
//   .runtime/procart/<atlas>/<atlas>.sprites.json     sprite 원본 묶음(schema sirupsaga.sprite-source/1)
//   .runtime/procart/jobs/<작업>.json                 shot 크기·origin·meta(재렌더 생략 시 다시 읽는다)
//   .runtime/procart/gallery.json                     갤러리 목록
//   assets-src/art/procart-manifest.json              작업별 입력 hash → 출력 SHA-256(커밋)
//   assets-src/art/procart/catalog.json               set별 origin·부위·뼈·반복·손잡이 정보(커밋, CL08~CL10 입력)
//
// 결정성: 같은 입력이면 같은 PNG가 나와야 한다. 렌더는 swiftshader(소프트웨어)이고 레시피는 seed 난수만 쓴다.
// premultiplied 프레임버퍼 값을 정수 연산으로 straight alpha로 되돌린 뒤 고정 옵션으로 PNG를 쓴다.
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import puppeteer from "puppeteer-core";
import sharp from "sharp";
import { createServer } from "vite";
import { buildJobs } from "./jobs/vertical-slice.mjs";
import { buildWorldJobs } from "./jobs/world.mjs";

const TOOL_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(TOOL_DIR, "..", "..");
const OUT_DIR = join(REPO_ROOT, ".runtime", "procart");
const JOB_META_DIR = join(OUT_DIR, "jobs");
const MANIFEST_PATH = join(REPO_ROOT, "assets-src", "art", "procart-manifest.json");
const CATALOG_PATH = join(REPO_ROOT, "assets-src", "art", "procart", "catalog.json");
const CHROME = process.env.PROCART_CHROME ?? "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const PORT = Number(process.env.PROCART_PORT ?? 25049);
/** 렌더 방식(초표본·변환 규칙)을 바꾸면 올린다. 모든 입력 hash가 바뀐다. */
const RENDER_PROTOCOL = 1;
const SOURCE_SCHEMA = "sirupsaga.sprite-source/1";
const PNG_OPTIONS = { compressionLevel: 9, adaptiveFiltering: true, palette: false };
const CATEGORY_FILE = {
  mob: "mob.ts", humanoid: "humanoid.ts", equip: "equip.ts", terrain: "terrain.ts",
  background: "background.ts", object: "object.ts", icon: "icon.ts", effect: "effect.ts"
};

const args = process.argv.slice(2);
const FORCE = args.includes("--force");
const ONLY = args.includes("--only") ? args[args.indexOf("--only") + 1] : undefined;

const sha256 = data => createHash("sha256").update(data).digest("hex");
const compare = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
const toPosix = path => path.split("\\").join("/");

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort(compare).map(key => [key, stable(value[key])]));
  }
  return value;
}
const stableJson = value => `${JSON.stringify(stable(value), null, 2)}\n`;

function writeFile(path, data) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
}

function readJsonIfExists(path, fallback) {
  return existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : fallback;
}

// ---------- 입력 hash ----------

function listFiles(dir, filter) {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    return entry.isDirectory() ? listFiles(path, filter) : filter(path) ? [path] : [];
  }).sort(compare);
}

/** 공통 코드·템플릿·팔레트 원본 hash */
function coreSourceHash() {
  const files = [
    ...listFiles(join(TOOL_DIR, "core"), path => path.endsWith(".ts")),
    join(TOOL_DIR, "main.ts"),
    join(TOOL_DIR, "palette.json"),
    join(REPO_ROOT, "assets-src", "art", "style", "palette.json"),
    join(REPO_ROOT, "assets-src", "art", "templates", "humanoid-parts-v1.json"),
    join(REPO_ROOT, "assets-src", "art", "templates", "mob-parts-v1.json")
  ];
  const hash = createHash("sha256");
  for (const file of files) hash.update(toPosix(relative(REPO_ROOT, file))).update(readFileSync(file));
  return hash.digest("hex");
}

/** 레시피 파일과 그 파일이 import하는 다른 레시피 파일의 hash */
function recipeSourceHash(category) {
  const seen = new Set();
  const visit = file => {
    if (seen.has(file)) return;
    seen.add(file);
    const text = readFileSync(join(TOOL_DIR, "recipes", file), "utf8");
    for (const match of text.matchAll(/from\s+"\.\/([a-z-]+\.ts)"/g)) visit(match[1]);
  };
  visit(CATEGORY_FILE[category]);
  const hash = createHash("sha256");
  for (const file of [...seen].sort(compare)) hash.update(file).update(readFileSync(join(TOOL_DIR, "recipes", file)));
  return hash.digest("hex");
}

// ---------- 픽셀 ----------

/** premultiplied RGBA → straight RGBA(정수 반올림). alpha 0은 RGB도 0이다. */
function unpremultiply(data) {
  const out = Buffer.alloc(data.length);
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    out[i + 3] = a;
    for (let c = 0; c < 3; c += 1) out[i + c] = Math.min(255, Math.floor((data[i + c] * 255 + (a >> 1)) / a));
  }
  return out;
}

async function encodeShot(shot, atlas) {
  const premultiplied = Buffer.from(shot.rgba, "base64");
  if (premultiplied.length !== shot.width * shot.height * 4) throw new Error(`${shot.name}: 픽셀 크기가 맞지 않다`);
  const straight = unpremultiply(premultiplied);
  const raw = { raw: { width: shot.width, height: shot.height, channels: 4 } };
  const png2x = await sharp(straight, raw).png(PNG_OPTIONS).toBuffer();
  const png1x = await sharp(straight, raw).resize(shot.size[0], shot.size[1], { kernel: "lanczos3" }).png(PNG_OPTIONS).toBuffer();
  const base = join(OUT_DIR, atlas, shot.name);
  writeFile(`${base}@2x.png`, png2x);
  writeFile(`${base}@1x.png`, png1x);
  let opaque = 0;
  for (let i = 3; i < straight.length; i += 4) if (straight[i] > 0) opaque += 1;
  return { png2x: sha256(png2x), png1x: sha256(png1x), empty: opaque === 0 };
}

// ---------- 실행 ----------

async function main() {
  // 수직 단면(CL31·CL16) + 전 지역 적용(CL26). world 목록은 수직 단면에 있는 작업·binding을 건너뛴다.
  const slice = buildJobs();
  const entries = [...slice, ...buildWorldJobs(slice)];
  const names = new Set();
  for (const entry of entries) {
    if (names.has(entry.job.name)) throw new Error(`작업 이름이 중복된다: ${entry.job.name}`);
    names.add(entry.job.name);
  }
  if (args.includes("--list")) {
    for (const entry of entries) console.log(`${entry.job.name}\t${entry.job.recipe}\t${entry.atlas}`);
    console.log(`작업 ${entries.length}개`);
    return;
  }

  const server = await createServer({ configFile: join(TOOL_DIR, "vite.config.ts"), server: { port: PORT, strictPort: true }, logLevel: "warn" });
  await server.listen();
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    // 디버깅 TCP 포트 대신 pipe로 연결한다(프로젝트 포트는 25041~25049만 쓴다).
    pipe: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--no-first-run", "--no-default-browser-check", "--force-device-scale-factor=1"]
  });
  const started = Date.now();
  try {
    const browserVersion = await browser.version();
    const page = await browser.newPage();
    page.on("pageerror", error => console.error(`페이지 오류: ${error.message}`));
    await page.goto(`http://127.0.0.1:${PORT}/procart/`, { waitUntil: "load" });
    await page.waitForFunction(() => window.procart !== undefined, { timeout: 60000 });
    const recipes = new Map((await page.evaluate(() => window.procart.recipes())).map(r => [r.id, r]));
    const palette = await page.evaluate(() => window.procart.palette());
    const renderer = await page.evaluate(() => {
      const gl = document.createElement("canvas").getContext("webgl2");
      const info = gl?.getExtension("WEBGL_debug_renderer_info");
      return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : "unknown";
    });
    if (!/swiftshader/i.test(renderer)) throw new Error(`swiftshader가 아닌 렌더러다: ${renderer}. 결과가 PC마다 달라질 수 있어 멈춘다`);
    const threeVersion = JSON.parse(readFileSync(join(TOOL_DIR, "node_modules", "three", "package.json"), "utf8")).version;
    const coreHash = coreSourceHash();
    const recipeHashes = Object.fromEntries([...new Set([...recipes.values()].map(r => r.category))].map(category => [category, recipeSourceHash(category)]));

    const previous = readJsonIfExists(MANIFEST_PATH, { jobs: {} });
    const manifestJobs = {};
    const stats = { rendered: 0, skipped: 0, shots: 0, same: 0, changed: 0, new: 0 };
    const changedShots = [];
    const jobResults = [];

    for (const entry of entries) {
      const { job, atlas } = entry;
      const recipe = recipes.get(job.recipe);
      if (!recipe) throw new Error(`${job.name}: 없는 레시피 ${job.recipe}`);
      const provenance = `procart:${recipe.id}@${recipe.version}`;
      const inputHash = sha256(stableJson({
        protocol: RENDER_PROTOCOL, job, atlas, recipe: provenance, palette, three: threeVersion, browser: browserVersion,
        core: coreHash, recipeSource: recipeHashes[recipe.category]
      }));
      const metaPath = join(JOB_META_DIR, `${job.name}.json`);
      const old = previous.jobs?.[job.name];
      const selected = ONLY === undefined || job.name.startsWith(ONLY);
      let shots;
      const cached = old && old.inputHash === inputHash && existsSync(metaPath) && Object.entries(old.outputs).every(([file, sha]) =>
        existsSync(join(OUT_DIR, file)) && sha256(readFileSync(join(OUT_DIR, file))) === sha);
      if (!selected || (cached && !FORCE)) {
        if (!existsSync(metaPath)) throw new Error(`${job.name}: 렌더 기록이 없다. --only 없이 다시 실행한다`);
        shots = JSON.parse(readFileSync(metaPath, "utf8")).shots;
        manifestJobs[job.name] = old ?? JSON.parse(readFileSync(metaPath, "utf8")).manifest;
        stats.skipped += 1;
      } else {
        const results = await page.evaluate(j => window.procart.render(j), job);
        const outputs = {};
        shots = [];
        for (const shot of results) {
          if (!shot.name.startsWith(`${job.name}/`) && shot.name !== job.name) throw new Error(`${shot.name}: shot 이름이 작업 이름 ${job.name}으로 시작하지 않는다`);
          const shas = await encodeShot(shot, atlas);
          if (shas.empty) throw new Error(`${shot.name}: 빈 그림이다`);
          const file2x = toPosix(join(atlas, `${shot.name}@2x.png`));
          const file1x = toPosix(join(atlas, `${shot.name}@1x.png`));
          outputs[file2x] = shas.png2x;
          outputs[file1x] = shas.png1x;
          for (const [file, sha] of [[file2x, shas.png2x], [file1x, shas.png1x]]) {
            const before = old?.outputs?.[file];
            if (before === undefined) stats.new += 1;
            else if (before === sha) stats.same += 1;
            else { stats.changed += 1; changedShots.push(file); }
          }
          shots.push({ name: shot.name, size: shot.size, origin: shot.origin, meta: shot.meta ?? {}, image2x: file2x, image1x: file1x });
        }
        manifestJobs[job.name] = { recipe: provenance, inputHash, outputs: Object.fromEntries(Object.entries(outputs).sort(([a], [b]) => compare(a, b))) };
        writeFile(metaPath, stableJson({ shots, manifest: manifestJobs[job.name] }));
        stats.rendered += 1;
        process.stdout.write(`\r렌더 ${stats.rendered} 생략 ${stats.skipped} / ${entries.length} ${job.name}`.padEnd(100));
      }
      stats.shots += shots.length;
      jobResults.push({ entry, provenance, shots });
    }
    process.stdout.write("\n");

    writeDescriptors(jobResults);
    writeFile(MANIFEST_PATH, stableJson({
      schema: "sirupsaga.procart-manifest/1",
      comment: "작업별 입력 hash → 출력 PNG SHA-256. 출력 파일은 .runtime/procart(Git 제외)에 있고 node tools/procart/render.mjs로 다시 만든다.",
      renderer: { three: threeVersion, browser: browserVersion, gl: renderer, protocol: RENDER_PROTOCOL },
      jobs: manifestJobs
    }));
    writeCatalog(jobResults);
    writeGallery(jobResults);

    const seconds = ((Date.now() - started) / 1000).toFixed(1);
    console.log(`작업 ${entries.length}개(렌더 ${stats.rendered}, 생략 ${stats.skipped}), shot ${stats.shots}개, ${seconds}초`);
    console.log(`출력 PNG 비교(이전 기록 대비): 같음 ${stats.same}, 다름 ${stats.changed}, 새 파일 ${stats.new}`);
    for (const file of changedShots.slice(0, 20)) console.log(`  다름: ${file}`);
    console.log(`렌더러: ${renderer}, ${browserVersion}, three ${threeVersion}`);
    if (FORCE && stats.changed > 0) process.exitCode = 2;
  } finally {
    await browser.close();
    await server.close();
  }
}

function writeDescriptors(jobResults) {
  const byAtlas = new Map();
  for (const { entry, provenance, shots } of jobResults) {
    if (!byAtlas.has(entry.atlas)) byAtlas.set(entry.atlas, { sprites: [], bindings: [] });
    const target = byAtlas.get(entry.atlas);
    for (const shot of shots) {
      const sprite = {
        frame: shot.name,
        image2x: toPosix(relative(entry.atlas, shot.image2x)),
        image1x: toPosix(relative(entry.atlas, shot.image1x)),
        origin: shot.origin,
        provenance
      };
      if (shot.meta?.attach) sprite.attach = shot.meta.attach;
      target.sprites.push(sprite);
    }
    target.bindings.push(...(entry.bindings ?? []));
  }
  // 이전 실행의 묶음 중 이번 목록에 없는 atlas는 지운다.
  if (existsSync(OUT_DIR)) {
    for (const dirent of readdirSync(OUT_DIR, { withFileTypes: true })) {
      if (dirent.isDirectory() && dirent.name !== "jobs" && !byAtlas.has(dirent.name)) rmSync(join(OUT_DIR, dirent.name), { recursive: true, force: true });
    }
  }
  for (const [atlas, { sprites, bindings }] of byAtlas) {
    sprites.sort((a, b) => compare(a.frame, b.frame));
    writeFile(join(OUT_DIR, atlas, `${atlas}.sprites.json`), `${JSON.stringify({
      schema: SOURCE_SCHEMA, atlas, status: "temporary", provenance: "procart", sprites, bindings
    }, null, 2)}\n`);
  }
}

function writeCatalog(jobResults) {
  const sets = {};
  const jobs = {};
  for (const { entry, provenance, shots } of jobResults) {
    for (const shot of shots) {
      sets[shot.name] = { atlas: entry.atlas, provenance, size: shot.size, origin: shot.origin, ...shot.meta };
    }
    jobs[entry.job.name] = { recipe: provenance, category: entry.category, ...(entry.catalog ?? {}) };
  }
  writeFile(CATALOG_PATH, stableJson({
    schema: "sirupsaga.procart-catalog/1",
    comment: "procart set 목록. 좌표는 1x px(이미지 왼쪽 위 기준, y 아래)다. origin은 발 기준점·템플릿 pivot·손잡이·반복 기준선이다. attach는 템플릿 칸(origin = (pivot - rect) / unitPx × scale + pad), joints·bones는 pivot/root 기준 리그 단위다. 이름 규칙은 docs_working/verification/CL31.md를 본다.",
    jobs, sets
  }));
}

function writeGallery(jobResults) {
  const items = [];
  for (const { entry, shots } of jobResults) {
    for (const shot of shots) {
      items.push({ category: entry.category, job: entry.job.name, name: shot.name, size: shot.size, origin: shot.origin, image1x: shot.image1x, image2x: shot.image2x, tile: shot.meta?.tile ?? null });
    }
  }
  writeFile(join(OUT_DIR, "gallery.json"), `${JSON.stringify(items)}\n`);
}

await main();
