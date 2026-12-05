import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const root = import.meta.dirname;
const envDir = resolve(root, "..");
const require = createRequire(import.meta.url);
const poseFiles = new Map<string, string>([
  ["pose_landmarker_lite.task", resolve(root, "../../android/app/src/main/assets/pose_landmarker_lite.task")],
  ...["vision_wasm_internal.js", "vision_wasm_internal.wasm", "vision_wasm_nosimd_internal.js", "vision_wasm_nosimd_internal.wasm"]
    .map(name => [name, resolve(require.resolve("@mediapipe/tasks-vision"), "../wasm", name)] as const),
]);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, "API_PROXY_");
  const target = env.API_PROXY_TARGET || "http://127.0.0.1:3000";
  const proxy = {
    "/api": { target, changeOrigin: false },
    "/native-workout": { target, changeOrigin: false },
    "/healthz": { target, changeOrigin: false },
  };

  return {
    root,
    envDir,
    plugins: [react(), {
      name: "workout-pose-runtime",
      configureServer(server) {
        server.middlewares.use("/workout-pose-runtime", (req, res, next) => {
          const name = req.url?.split("?")[0].slice(1) ?? "";
          const file = poseFiles.get(name);
          if (!file) return next();
          const type = name.endsWith(".wasm") ? "application/wasm" : name.endsWith(".js") ? "text/javascript" : "application/octet-stream";
          res.setHeader("Content-Type", type);
          res.end(readFileSync(file));
        });
      },
      generateBundle() {
        for (const [name, path] of poseFiles) this.emitFile({ type: "asset", fileName: "workout-pose-runtime/" + name, source: readFileSync(path) });
      },
    }],
    server: { strictPort: true, proxy },
    preview: { proxy },
  };
});
