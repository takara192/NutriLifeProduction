import express from "express";
import knex from "knex";
import { randomUUID } from "node:crypto";
import { readApiConfig, readDatabaseConfig } from "./config.ts";
import { createAccountAccess } from "./account/src/access.js";
import { createAccountApp } from "./account/src/app.js";
import { accountAuth } from "./account/src/auth.js";
import { startGoogleLoopback } from "./account/src/google-loopback.js";
import { startScheduler } from "./account/src/scheduler.js";
import { syncWorkoutPlanReminder } from "./account/src/reminders.js";
import { accountCredentials, accountWriteAllowed } from "./integration/account-session.ts";
import nutrition from "./nutrition/src/app.js";
import nutritionPool from "./nutrition/src/config/database.js";
import { createApp as createPlanningApp } from "./planning/src/app.ts";
import { createIntegratedApi } from "./planning/src/integration/load-api.ts";
import { createApp as createWorkoutApp } from "./workout/src/app.js";
import { ApiError } from "./workout/src/errors.js";
import { openStore } from "./workout/src/store.js";

const database = knex(readDatabaseConfig(process.env));
let workoutStore;
let stopScheduler;
let server;
let googleLoopback;

async function shutdown() {
  if (googleLoopback) await new Promise(resolve => googleLoopback.close(resolve));
  await stopScheduler?.();
  const store = await workoutStore?.catch(() => undefined);
  await Promise.all([store?.close(), nutritionPool?.end(), database.destroy()]);
}

try {
  const auth = accountAuth(database, process.env);
  const account = createAccountAccess(database, auth);

  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  const accountApp = createAccountApp(database, process.env, auth);
  nutrition.locals.accountAccess = account;
  const planning = createPlanningApp(() => database.raw("SELECT 1"), createIntegratedApi(database, account));
  if (!process.env.CURSOR_SECRET) throw new Error("CURSOR_SECRET is required.");
  const workoutOptions = {
    syncWorkoutReminder: syncWorkoutPlanReminder,
    cursorSecret: process.env.CURSOR_SECRET,
    approvedHealthOrigins: JSON.parse(process.env.HEALTH_CONNECT_APPROVED_ORIGINS || "{}"),
    async resolveUser(req) {
      const credentials = accountCredentials(req);
      if (!credentials) return null;
      if (!accountWriteAllowed(req, credentials)) throw new ApiError(403, "INVALID_WEB_REQUEST", "Yêu cầu từ web không hợp lệ.");
      try {
        const identity = await account.verify(credentials);
        req.workoutIdentity = identity;
        return identity;
      } catch {
        throw new ApiError(503, "ACCOUNT_UNAVAILABLE", "Chưa kết nối được dịch vụ tài khoản.");
      }
    },
    async resolvePlanningContext(req, date) {
      const id = req.workoutIdentity?.id;
      if (!id) return { weightKg: null, goal: null };
      const [profile, goal] = await Promise.allSettled([account.profile(id), account.activeGoal(id, date)]);
      return { weightKg: profile.status === "fulfilled" && profile.value.weight_kg != null ? Number(profile.value.weight_kg) : null,
        goal: goal.status === "fulfilled" ? goal.value ?? null : null };
    },
    async resolveProfileWeight(req) {
      if (!req.workoutIdentity) return null;
      try {
        const weight = (await account.profile(req.workoutIdentity.id)).weight_kg;
        return weight == null ? null : Number(weight);
      } catch {
        return null;
      }
    },
  };
  let workoutApp;
  function workoutError(res, status, code, message) {
    const requestId = randomUUID();
    res.set({ "X-Request-Id": requestId, "Cache-Control": "no-store" })
      .status(status).json({ error: { code, message, fields: {} }, requestId });
  }
  async function serveWorkout(req, res, next) {
    if (!accountCredentials(req)) {
      workoutError(res, 401, "AUTH_REQUIRED", "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.");
      return;
    }
    try {
      workoutStore ??= openStore(undefined, database).catch((error) => {
        workoutStore = undefined;
        console.error("Workout storage unavailable", error.code ?? error.name);
        throw error;
      });
      const store = await workoutStore;
      workoutApp ??= createWorkoutApp({ ...workoutOptions, store });
      workoutApp(req, res, next);
    } catch {
      workoutError(res, 503, "DATABASE_UNAVAILABLE", "Chưa kết nối được dữ liệu vận động.");
    }
  }

  app.get("/healthz", (_req, res) => res.json({ status: "ok" }));

  // Dispatch whole sub-apps so their parsers, status codes and error formats remain scoped.
  app.use((req, res, next) => {
    if (/^\/api\/workout(?=\/|$)/.test(req.path)) {
      req.url = req.url.replace(/^\/api\/workout(?=\/|\?|$)/, "/api/v1");
      return serveWorkout(req, res, next);
    }
    if (/^\/native-workout\/api\/v1(?=\/|$)/.test(req.path)) {
      req.url = req.url.slice("/native-workout".length);
      return serveWorkout(req, res, next);
    }
    if (req.path === "/health" || /^\/api\/(admin|auth|profile|goals|reminders|notifications|setup|setup-drafts|assistant)(?=\/|$)/.test(req.path)) {
      return accountApp(req, res, next);
    }
    if (/^\/api\/(foods|diary|meal-analyses|health)(?=\/|$)/.test(req.path)) {
      return nutrition(req, res, next);
    }
    if (/^\/api\/v1(?=\/|$)/.test(req.path)) return planning(req, res, next);
    res.status(404).json({ code: "NOT_FOUND", message: "Không tìm thấy API." });
  });

  stopScheduler = startScheduler(database, process.env);
  const { host, port } = readApiConfig(process.env);
  googleLoopback = await startGoogleLoopback(accountApp, process.env, port);
  if (googleLoopback) console.log(`Google local callback listening on port ${googleLoopback.address().port}`);
  server = app.listen(port, host, () => console.log(`NutriMate A–D API: http://${host}:${port}`));
  server.once("error", (error) => {
    console.error(error.message);
    process.exitCode = 1;
    void shutdown();
  });
  let closing = false;
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.once(signal, () => {
      if (closing) return;
      closing = true;
      server.close(() => void shutdown());
    });
  }
} catch (error) {
  await shutdown();
  throw error;
}
