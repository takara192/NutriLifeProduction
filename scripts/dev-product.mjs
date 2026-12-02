import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../", import.meta.url));
const backend = resolve(repo, "back_end");
const account = resolve(backend, "account");
const web = resolve(repo, "front_end");
const localPython = resolve(account, ".venv", process.platform === "win32" ? "Scripts/python.exe" : "bin/python");
const python = process.env.NUTRIMATE_PYTHON || (existsSync(localPython) ? localPython : null);
if (!python || !existsSync(resolve(backend, ".env"))) {
  console.error("Tạo back_end/.env và môi trường Python cho back_end/account trước. Xem docs/PRODUCT_RELEASE.md.");
  process.exit(1);
}
const accountPort = process.env.NUTRIMATE_ACCOUNT_PORT || "8000";
const mainPort = process.env.NUTRIMATE_PLAN_PORT || "3000";
const nutritionPort = process.env.NUTRIMATE_NUTRITION_PORT || "5000";
const workoutPort = process.env.NUTRIMATE_WORKOUT_PORT || "3002";
const webPort = process.env.NUTRIMATE_WEB_PORT || "5173";
const address = (port) => `http://127.0.0.1:${port}`;
const env = { ...process.env, NODE_ENV: "development", ACCOUNT_API_URL: address(accountPort), API_HOST: "127.0.0.1", HOST: "127.0.0.1", NUTRITION_HOST: "127.0.0.1" };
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
launch("Tài khoản", python, ["-m", "uvicorn", "nutrimate.main:app", "--host", "127.0.0.1", "--port", accountPort], account, { COOKIE_SECURE: "0" });
launch("Kế hoạch", process.execPath, ["--watch", "--env-file=.env", "dev/main.ts"], backend, { API_PORT: mainPort });
launch("Dinh dưỡng", process.execPath, ["--watch", "--env-file=.env", "nutrition/src/app.js"], backend, { NUTRITION_PORT: nutritionPort });
launch("Vận động", process.execPath, ["--watch", "--env-file=.env", "workout/src/server.js"], backend, { PORT: workoutPort });
launch("Web", process.execPath, [resolve(web, "node_modules/vite/bin/vite.js"), "--host", "127.0.0.1", "--port", webPort], web, {
  API_PROXY_ACCOUNT: address(accountPort), API_PROXY_TARGET: address(mainPort), API_PROXY_NUTRITION: address(nutritionPort), API_PROXY_WORKOUT: address(workoutPort),
});
