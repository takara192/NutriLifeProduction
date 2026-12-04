import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const root = import.meta.dirname;
const envDir = resolve(root, "..");

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, envDir, "API_PROXY_");
  const account = env.API_PROXY_ACCOUNT || "http://127.0.0.1:8000";
  const proxy = {
    "^/api/(auth|profile|goals|reminders|notifications|setup|setup-drafts|assistant)(/|$|\\?)": { target: account, changeOrigin: false },
    "^/api/(foods|diary|meal-analyses)(/|$|\\?)": env.API_PROXY_NUTRITION || "http://127.0.0.1:5000",
    "/api/workout": {
      target: env.API_PROXY_WORKOUT || "http://127.0.0.1:3002",
      rewrite: (path: string) => path.replace(/^\/api\/workout(?=\/|$)/, "/api/v1"),
    },
    "/native-workout/api/v1": {
      target: env.API_PROXY_WORKOUT || "http://127.0.0.1:3002",
      rewrite: (path: string) => path.replace(/^\/native-workout/, ""),
    },
    "/api/v1": env.API_PROXY_TARGET || "http://127.0.0.1:3000",
  };

  return {
    root,
    envDir,
    plugins: [react()],
    server: { strictPort: true, proxy },
    preview: { proxy },
  };
});
