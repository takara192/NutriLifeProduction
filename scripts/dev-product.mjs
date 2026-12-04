import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const backend = resolve(repo, "backend");
const frontend = resolve(repo, "frontend");
const envFile = process.env.NUTRIMATE_ENV_FILE ? resolve(process.env.NUTRIMATE_ENV_FILE) : resolve(backend, ".env");
if (!existsSync(envFile) && !(process.env.DB_HOST && process.env.DB_NAME && process.env.DB_USER)) {
  console.error("Cấu hình backend/.env với địa chỉ MySQL và schema hiện có. Xem docs/PRODUCT_RELEASE.md.");
  process.exit(1);
}
const apiPort = process.env.NUTRIMATE_API_PORT || process.env.NUTRIMATE_PLAN_PORT || "3000";
const webPort = process.env.NUTRIMATE_WEB_PORT || "5173";
const address = (port) => `http://127.0.0.1:${port}`;
const env = { ...process.env, NODE_ENV: "development", API_HOST: "127.0.0.1" };
const processes = [];
let closing = false;

function stop(exitCode) {
  if (closing) return;
  closing = true;
  for (const child of processes) child.kill();
  process.exitCode = exitCode;
}

function launch(name, executable, args, cwd, overrides) {
  const child = spawn(executable, args, { cwd, env: { ...env, ...overrides }, stdio: "inherit", windowsHide: true });
  processes.push(child);
  child.on("error", (error) => { console.error(`${name}: ${error.message}`); stop(1); });
  child.on("exit", (code) => {
    if (!closing) { console.error(`${name} đã dừng (${code ?? "signal"}).`); stop(code || 1); }
  });
}

process.once("SIGINT", () => stop(0));
process.once("SIGTERM", () => stop(0));
const accountEnv = existsSync(resolve(backend, "account/.env")) ? ["--env-file=account/.env"] : [];
const databaseEnv = existsSync(envFile) ? [`--env-file=${envFile}`] : [];
launch("API A–D", process.execPath, ["--watch", ...databaseEnv, ...accountEnv, "product.js"], backend, { API_PORT: apiPort, COOKIE_SECURE: "0" });
launch("Web", process.execPath, [resolve(frontend, "node_modules/vite/bin/vite.js"), "--config", "web/vite.config.ts", "--host", "127.0.0.1", "--port", webPort], frontend, {
  API_PROXY_TARGET: address(apiPort),
});
