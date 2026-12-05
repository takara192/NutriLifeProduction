import express from "express";
import cors from "cors";
import { randomUUID } from "node:crypto";
import { accountAuth } from "./auth.js";
import { AccountError } from "./common.js";
import { mountGoals } from "./goals.js";
import { mountGoogle } from "./google.js";
import { mountReminders } from "./reminders.js";

import { mountAdmin } from "../../admin/routes.js";

const limited = new Set([
  "/auth/login", "/auth/register", "/auth/email/verify", "/auth/email/resend", "/auth/email/request", "/auth/password/reset/request", "/auth/password/reset/confirm",
  "/goals/ai/draft", "/reminders/exceptions/ai/draft", "/setup-drafts",
  "/auth/google/start", "/auth/google/link/start", "/auth/google/exchange",
]);

export function createAccountApp(db, env = process.env, auth = accountAuth(db, env)) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", "loopback");
  const seen = new Map();
  let lastCleanup = 0;
  const origins = env.WEB_ORIGINS?.split(",").map((origin) => origin.trim()).filter(Boolean);
  if (origins?.length) app.use(cors({ origin: origins, credentials: true }));
  app.use((req, res, next) => {
    req.requestId = randomUUID().replaceAll("-", "");
    res.set({ "X-Request-Id": req.requestId, "Referrer-Policy": "no-referrer" });
    next();
  });
  app.get("/health", async (_req, res) => { await db.raw("SELECT 1 FROM users LIMIT 0"); res.json({ status: "ok" }); });
  const router = express.Router();
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    const path = req.path.replace(/\/$/, "").toLowerCase();
    const controlled = req.method === "POST" && limited.has(path)
      || req.method === "PATCH" && path.startsWith("/setup-drafts/");
    if (!controlled) return next();
    const now = Date.now();
    const window = now - 60000;
    if (lastCleanup < window) {
      for (const [key, attempts] of seen) if (attempts.at(-1) <= window) seen.delete(key);
      lastCleanup = now;
    }
    const group = path.startsWith("/setup-drafts/") ? "/setup-drafts/edit" : path;
    const key = req.ip + ":" + group;
    const attempts = (seen.get(key) ?? []).filter((attempt) => attempt > window);
    if (attempts.length >= 8) throw new AccountError(429, "Vui lòng thử lại sau một phút");
    attempts.push(now);
    seen.set(key, attempts);
    next();
  });
  router.use("/admin/workout", express.json({ limit: "1mb" }));
  router.use(express.json({ limit: "128kb" }));
  auth.mount(router);
  mountAdmin(router, db, auth);
  mountGoogle(router, db, auth, env);
  mountGoals(router, db, auth.required, env);
  mountReminders(router, db, auth.required, env);
  app.use("/api", router);
  app.use((_req, _res) => { throw new AccountError(404, "Không tìm thấy API"); });
  app.use((error, req, res, _next) => {
    const mapped = error instanceof AccountError ? error
      : error.type === "entity.parse.failed" ? new AccountError(422, "Nội dung JSON không hợp lệ")
      : error.type === "entity.too.large" ? new AccountError(413, "Nội dung quá lớn")
      : error.code === "ER_DUP_ENTRY" ? new AccountError(409, "Dữ liệu đã tồn tại hoặc vừa thay đổi. Hãy tải lại")
      : /^(?:ER_LOCK_DEADLOCK|ER_LOCK_WAIT_TIMEOUT|ECONN|ETIMEDOUT|PROTOCOL_CONNECTION_LOST)/.test(error.code ?? "")
        ? new AccountError(503, "Cơ sở dữ liệu tạm thời không phản hồi")
        : new AccountError(500, "Đã xảy ra lỗi máy chủ");
    if (mapped.status === 401) res.set("WWW-Authenticate", "Bearer");
    if (mapped.status === 500) console.error("Account request failed", req.requestId, error.code ?? error.name);
    res.status(mapped.status).json({ code: mapped.status, message: mapped.message, field_errors: mapped.fields, request_id: req.requestId });
  });
  return app;
}
