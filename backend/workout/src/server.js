import { resolve } from "node:path";
import { pathToFileURL, fileURLToPath } from "node:url";
import { existsSync } from "node:fs";
import express from "express";
import { timingSafeEqual } from "node:crypto";
import { createApp } from "./app.js";
import { openStore } from "./store.js";
import { ApiError } from "./errors.js";
import { accountCredentials, accountWriteAllowed, callAccount, verifyAccount } from "../../integration/account-session.ts";

const development = process.argv.includes("--dev");
if (development && process.env.NODE_ENV === "production")
  throw new Error("Development identities are forbidden in production.");
let resolveUser;
if (process.env.ACCOUNT_API_URL) {
  resolveUser = async (req) => {
    const credentials = accountCredentials(req);
    if (!credentials) return null;
    if (!accountWriteAllowed(req, credentials)) throw new ApiError(403, "INVALID_WEB_REQUEST", "Yêu cầu từ web không hợp lệ.");
    try { return await verifyAccount(credentials); }
    catch { throw new ApiError(503, "ACCOUNT_UNAVAILABLE", "Chưa kết nối được dịch vụ tài khoản."); }
  };
} else if (development) {
  const fixtures = [
    [process.env.DEV_ALICE_TOKEN || "dev-alice-token", "development-alice"],
    [process.env.DEV_BOB_TOKEN || "dev-bob-token", "development-bob"],
  ];
  if (fixtures[0][0] === fixtures[1][0])
    throw new Error("Development fixture tokens must differ.");
  resolveUser = (req) => {
    const token = req.get("Authorization")?.match(/^Bearer (.+)$/)?.[1];
    if (!token) return null;
    const found = fixtures.find(
      ([expected]) =>
        Buffer.byteLength(token) === Buffer.byteLength(expected) &&
        timingSafeEqual(Buffer.from(token), Buffer.from(expected)),
    );
    return found ? { id: found[1] } : null;
  };
  console.log(
    "DEVELOPMENT ONLY: two fixture identities enabled; not the team login.",
  );
} else {
  if (!process.env.AUTH_MODULE || !process.env.CURSOR_SECRET)
    throw new Error(
      "Set AUTH_MODULE (verified team auth adapter) and CURSOR_SECRET, or use npm run dev locally.",
    );
  const adapter = await import(pathToFileURL(resolve(process.env.AUTH_MODULE)));
  if (typeof adapter.resolveUser !== "function")
    throw new Error("AUTH_MODULE must export resolveUser(request).");
  resolveUser = adapter.resolveUser;
}
const store = await openStore();
const app = createApp({
  approvedHealthOrigins: JSON.parse(process.env.HEALTH_CONNECT_APPROVED_ORIGINS || '{}'),
  store,
  resolveUser,
  async resolveProfileWeight(req) {
    const credentials = accountCredentials(req);
    if (!process.env.ACCOUNT_API_URL || !credentials) return null;
    try {
      const response = await callAccount('/api/profile', credentials);
      return response.ok ? (await response.json()).weight_kg ?? null : null;
    } catch {
      return null;
    }
  },
  cursorSecret:
    process.env.CURSOR_SECRET ||
    (development && !process.env.ACCOUNT_API_URL ? "local-development-cursor-secret" : undefined),
});
const web = fileURLToPath(new URL("../../../frontend/workout/dist/", import.meta.url));
if (existsSync(web)) app.use(express.static(web));
const port = Number(process.env.PORT || 3002),
  host = process.env.HOST || "127.0.0.1";
const server = app.listen(port, host, () =>
  console.log(`NutriMate API: http://${host}:${port}`),
);
for (const signal of ["SIGINT", "SIGTERM"])
  process.on(signal, () =>
    server.close(async () => {
      await store.close();
      process.exit(0);
    }),
  );
