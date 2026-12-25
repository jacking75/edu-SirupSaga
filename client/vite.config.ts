import { readFile } from "node:fs/promises";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin, type ViteDevServer, type PreviewServer } from "vite";
import { createCollector } from "../tools/playtest/collector.mjs";

// 개발 서버 전용(apply: "serve") 읽기 전용 경로다. 맵 편집기(CL07, `/play/?editor=<mapId>`)가 API 서버 없이
// Vite만 띄운 상태에서 저장소의 운영 content와 맵 설계 파일을 읽는다. 배포 빌드·preview에는 없다.
//   GET /__sirup-dev/content/<경로>.json → <저장소>/content/<경로>.json
//   GET /__sirup-dev/designs/<mapId>.json → <저장소>/assets-src/maps/designs/<mapId>.json
// 경로는 영문·숫자·`_-/`와 끝의 `.json`만 받는다(`..` 불가). 쓰기 경로는 없다.
function sirupDevFiles(): Plugin {
  const repo = fileURLToPath(new URL("..", import.meta.url));
  const roots: Record<string, string> = { content: resolve(repo, "content"), designs: resolve(repo, "assets-src/maps/designs") };
  return {
    name: "sirup-dev-files",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/__sirup-dev", (req, res, next) => {
        const match = /^\/(content|designs)\/([A-Za-z0-9_\-/]+\.json)$/.exec((req.url ?? "").split("?")[0]);
        if (req.method !== "GET" || !match) return next();
        const root = roots[match[1]];
        const file = resolve(root, match[2]);
        if (!file.startsWith(root + sep)) {
          res.statusCode = 403;
          res.end();
          return;
        }
        readFile(file).then(bytes => {
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.setHeader("Cache-Control", "no-store");
          res.end(bytes);
        }, () => {
          res.statusCode = 404;
          res.end();
        });
      });
    }
  };
}

// 검증 전용 표시(CL28): 운영 빌드(`vite build`, mode가 verification이 아닌 빌드)에서는 JSX의 `data-testid` 속성을 소스 단계에서 지운다.
// E2E 시나리오(client/scripts/game)는 `--mode verification` 개발 서버·빌드에서만 data-testid와 window.sirupSagaGame을 쓴다.
// 속성 값은 문자열("...")이나 중괄호 한 겹 안 중괄호(템플릿 문자열의 ${...})까지의 식만 쓴다. 더 깊은 식은 빌드 결과 검색(CL28 검증)이 잡는다.
const TEST_ID_ATTRIBUTE = /\s+data-testid=(?:"[^"]*"|\{(?:[^{}]|\{[^{}]*\})*\})/g;
function stripTestIds(mode: string): Plugin {
  return {
    name: "sirup-strip-test-ids",
    apply: "build",
    enforce: "pre",
    transform(code, id) {
      if (mode === "verification" || !/\.[jt]sx$/.test(id.split("?")[0]) || !code.includes("data-testid")) return null;
      return { code: code.replace(TEST_ID_ATTRIBUTE, ""), map: null };
    }
  };
}

function sirupPlaytest(): Plugin {
  const file = process.env.SIRUP_PLAYTEST_EVENTS;
  const install = (server: ViteDevServer | PreviewServer) => {
    if (file) server.middlewares.use("/__sirup-playtest", createCollector(resolve(file)));
  };
  return { name: "sirup-playtest", configureServer: install, configurePreviewServer: install };
}

export default defineConfig(({ mode }) => ({
  plugins: [sirupDevFiles(), stripTestIds(mode), sirupPlaytest()],
  build: {
    rollupOptions: {
      // CL28: 정식 클라이언트는 `/`, 기존 검사·테스트 도구는 `/dev/`(같은 src/main.ts), `/play/`는 예전 주소를 `/`로 보내는 이동 페이지다.
      input: {
        main: fileURLToPath(new URL("./index.html", import.meta.url)),
        dev: fileURLToPath(new URL("./dev/index.html", import.meta.url)),
        demo: fileURLToPath(new URL("./demo/index.html", import.meta.url)),
        play: fileURLToPath(new URL("./play/index.html", import.meta.url))
      },
      output: {
        // three는 core/renderer, 생성 protocol(약 850kB, gzip 약 70kB)은 파일 이름 앞 글자로 두 청크로 나눈다(CL27: 500kB 청크 경고 제거).
        manualChunks: id => {
          if (id.includes("/node_modules/three/")) return id.endsWith("/three.core.js") ? "three-core" : "three-renderer";
          const protocol = /\/src\/generated\/protocol\/([^/]+)$/.exec(id.split("?")[0]);
          if (protocol) return /^[A-La-l]/.test(protocol[1]) ? "protocol-a" : "protocol-m";
          return undefined;
        }
      }
    }
  },
  server: {
    port: 25041,
    strictPort: true,
    hmr: mode === "verification" ? false : undefined,
    proxy: {
      "/api": process.env.SIRUP_VITE_API ?? "http://127.0.0.1:25042",
      "/ws": { target: process.env.SIRUP_VITE_GATEWAY ?? "ws://127.0.0.1:25043", ws: true, rewrite: path => path.replace(/^\/ws/, "/game") }
    }
  },
  // 프로젝트 포트는 25041~25049만 쓴다(README 포트 표). preview는 dev와 동시에 띄우지 않으므로 같은 포트를 쓴다.
  preview: { port: 25041, strictPort: true }
}));
