import { resolve } from "node:path";
import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

const root = import.meta.dirname;
const envDir = resolve(root, "..");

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
    plugins: [react()],
    server: { strictPort: true, proxy },
    preview: { proxy },
  };
});
