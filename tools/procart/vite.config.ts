import { createReadStream, existsSync, statSync } from "node:fs";
import { join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const TOOL_DIR = fileURLToPath(new URL(".", import.meta.url));
const REPO_ROOT = resolve(TOOL_DIR, "..", "..");
const OUTPUT_DIR = join(REPO_ROOT, ".runtime", "procart");

/** 갤러리가 렌더 결과(`.runtime/procart/**`)를 `/procart/out/…`로 읽게 한다. 개발 서버 전용이다. */
function serveOutputs(): Plugin {
  return {
    name: "procart-outputs",
    configureServer(server) {
      server.middlewares.use("/procart/out/", (req, res, next) => {
        const path = decodeURIComponent((req.url ?? "").split("?")[0]);
        const file = normalize(join(OUTPUT_DIR, path));
        if (!file.startsWith(OUTPUT_DIR) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader("Content-Type", file.endsWith(".png") ? "image/png" : "application/json");
        res.setHeader("Cache-Control", "no-store");
        createReadStream(file).pipe(res);
      });
    }
  };
}

export default defineConfig({
  root: TOOL_DIR,
  base: "/procart/",
  plugins: [serveOutputs()],
  // 렌더 결과는 같은 입력에서 같은 바이트여야 하므로 HMR로 페이지가 바뀌지 않게 한다.
  server: { host: "127.0.0.1", port: 25049, strictPort: true, hmr: false, fs: { allow: [REPO_ROOT] } },
  preview: { host: "127.0.0.1", port: 25049, strictPort: true },
  build: { outDir: join(REPO_ROOT, ".runtime", "procart-dist"), emptyOutDir: true, chunkSizeWarningLimit: 1200 }
});
