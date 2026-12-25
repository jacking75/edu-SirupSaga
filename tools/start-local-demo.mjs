import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { closeSync, existsSync, mkdirSync, openSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const runtime = join(root, ".runtime", "playtest");
const client = join(root, "client");
const vite = join(client, "node_modules", "vite", "bin", "vite.js");
const host = "127.0.0.1";
const url = port => `http://${host}:${port}`;
const demo = `${url(25041)}/demo/?source=invite`;
const logDir = join(runtime, "logs");
const content = join(root, "content");
const database = join(runtime, "demo.sqlite");
const events = join(runtime, "events.ndjson");
const services = [
  ["Api", 25042, body => body.status === "ready"],
  ["GameNode", 25045, body => body.frames > 0 && !body.fatalError],
  ["Gateway", 25043, body => body.ready === true]
];
const dll = name => join(root, "src", "Server", `SirupSaga.${name}`, "bin", "Debug", "net10.0", `SirupSaga.${name}.dll`);

// 외부 DB·분산 노드·개발 모드 설정을 상속하지 않는다.
const inheritedConfig = /^(?:ASPNETCORE_|DOTNET_ENVIRONMENT$|(?:Database|Coordinator|Distributed|Server|Node|Gateway|Api|Events|Frame|SirupSaga)(?:__|:))/i;
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !inheritedConfig.test(key)));
Object.assign(env, {
  ASPNETCORE_ENVIRONMENT: "Development",
  DOTNET_ENVIRONMENT: "Development",
  SirupSaga__ServiceKey: randomBytes(32).toString("base64"),
  SIRUP_VITE_API: url(25042),
  SIRUP_VITE_GATEWAY: `ws://${host}:25043`,
  SIRUP_PLAYTEST_EVENTS: events
});

const args = [
  "--ContentCatalogRoot", content,
  "--Database:Provider", "Sqlite",
  "--Database:ConnectionString", `Data Source="${database.replaceAll('"', '""')}"`,
  "--Distributed:Enabled", "false",
  "--Node:Host", host,
  "--Node:Port", "25044",
  "--Api:BaseUrl", url(25042),
  "--Frame:Mode", "Graph"
];

const children = [];
let stopping = false;
let finish;
const finished = new Promise(resolve => { finish = resolve; });

function stop(code) {
  if (stopping) return;
  stopping = true;
  finish(code);
}

function launch(name, program, programArgs, cwd, serviceEnv = env) {
  const log = join(logDir, `${name}.log`);
  const output = openSync(log, "a", 0o600);
  let proc;
  try {
    proc = spawn(program, programArgs, {
      cwd, env: serviceEnv, stdio: ["ignore", output, output],
      detached: process.platform !== "win32", windowsHide: true
    });
  } finally {
    closeSync(output);
  }
  const child = { proc, log, ended: false };
  child.done = new Promise(resolve => {
    const done = code => { child.ended = true; resolve(code); };
    proc.once("error", () => done(1));
    proc.once("exit", code => done(code));
  });
  children.push(child);
  return child;
}

function watch(child, name) {
  void child.done.then(() => {
    if (stopping) return;
    console.error(`${name} 프로세스가 종료됐다. 로그 ${child.log}`);
    stop(1);
  });
}

function checkPort(port) {
  return new Promise((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`${port} 포트를 확보할 수 없다. 기존 프로세스를 확인한다.`)));
    probe.listen({ host, port, exclusive: true }, () => probe.close(resolve));
  });
}

async function ready(child, endpoint, test) {
  for (let attempt = 0; attempt < 80 && !child.ended && !stopping; attempt++) {
    try {
      const response = await fetch(endpoint, { signal: AbortSignal.timeout(750) });
      if (await test(response)) return;
    } catch { /* 준비 중인 HTTP 서비스는 연결을 거절할 수 있다. */ }
    await delay(250);
  }
  if (!stopping) throw new Error(`서비스 준비에 실패했다. 로그 ${child.log}`);
}

async function terminate(child) {
  if (!child.ended) child.proc.kill("SIGTERM");
  for (let attempt = 0; !child.ended && attempt < 40; attempt++) await delay(250);
  if (!child.ended) {
    child.proc.kill("SIGKILL");
    await child.done;
  }
}

process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));

try {
  if (!existsSync(vite)) throw new Error("먼저 npm --prefix client ci를 실행한다.");
  if (services.some(([name]) => !existsSync(dll(name)))) throw new Error("먼저 dotnet build SirupSaga.slnx를 실행한다.");
  await Promise.all([25041, 25042, 25043, 25044, 25045].map(checkPort));
  mkdirSync(logDir, { recursive: true, mode: 0o700 });

  if (!stopping) {
    const migration = launch("migration", "dotnet", [dll("Api"), "--migrate", ...args], root);
    const result = await Promise.race([migration.done, finished.then(() => undefined)]);
    if (!stopping && result !== 0) throw new Error(`데모 DB migration에 실패했다. 로그 ${migration.log}`);
  }
  for (const [name, port, healthy] of services) {
    if (stopping) break;
    const service = launch(name, "dotnet", [dll(name), "--urls", url(port), ...args], root);
    watch(service, name);
    await ready(service, `${url(port)}/health`, async response => response.ok && healthy(await response.json()));
  }
  if (!stopping) {
    const { SirupSaga__ServiceKey, ...viteEnv } = env;
    const web = launch("client", process.execPath, [vite, "--host", host, "--port", "25041", "--strictPort"], client, viteEnv);
    watch(web, "클라이언트");
    await ready(web, demo, async response => response.ok && (await response.text()).includes('id="play"') &&
      (await fetch(`${url(25041)}/__sirup-playtest`, { method: "HEAD", signal: AbortSignal.timeout(750) })).status === 204);
  }
  if (!stopping) console.log(`초대 데모 ${demo}\n게임에서 먼저 퇴장해 저장한 뒤 이 터미널에서 Ctrl-C로 종료한다.`);
} catch (error) {
  console.error(error.message);
  stop(1);
}
process.exitCode = await finished;
for (const child of children.reverse()) await terminate(child);
