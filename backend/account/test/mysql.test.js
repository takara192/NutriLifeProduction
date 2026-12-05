import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, before, after } from "node:test";
import bcrypt from "bcryptjs";
import knex from "knex";
import { resetTestTables } from "../../test/helpers/mysql.js";
import * as emailMigration from "../../db/migrations/010_email_verification.ts";
import * as adminMigration from "../../db/migrations/009_admin.ts";
import * as migration from "../../db/migrations/006_account_mysql.ts";
import { importLegacy } from "../../db/import-legacy.mjs";
import { createAccountApp } from "../src/app.js";
import { stamp, token, uid, digest } from "../src/common.js";
import { runScheduler } from "../src/scheduler.js";

let db, server, origin;
before(async () => {
  db = knex(await resetTestTables({
    up: async connection => { await migration.up(connection); await adminMigration.up(connection); await emailMigration.up(connection); },
    down: async connection => { await connection.schema.dropTableIfExists("emailverifications"); await migration.down(connection); },
  }));
  // Bind before creating the app so the Google loopback callback points to this server.
  server = createServer();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  server.on("request", createAccountApp(db, {
    NODE_ENV: "test", JWT_SECRET: "synthetic-test-key-nutrimate-account-only", AI_PROVIDER: "local",
    GOOGLE_CLIENT_ID: "synthetic-client", GOOGLE_CLIENT_SECRET: "synthetic-secret",
    GOOGLE_REDIRECT_URI: origin + "/api/auth/google/callback", GOOGLE_WEB_RETURN_URL: origin + "/",
  }));
});
after(async () => {
  if (server) await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  await db?.destroy();
});

function call(path, { method = "GET", body, auth, cookie } = {}) {
  return fetch(origin + path, {
    method, redirect: "manual", headers: {
      "X-NutriMate-Client": "web", ...(body && { "Content-Type": "application/json" }),
      ...(auth && { Authorization: "Bearer " + auth }), ...(cookie && { Cookie: cookie }),
    }, body: body && JSON.stringify(body),
  });
}

test("migrates an existing account without changing its credentials, identity or active opaque session", async () => {
  const temp = mkdtempSync(join(tmpdir(), "nutrimate-account-backup-"));
  const path = join(temp, "account.sqlite3");
  const legacy = new DatabaseSync(path);
  const owner = uid(), oldSession = token();
  const email = "legacy@example.test", password = "legacy-password!";
  legacy.exec(`CREATE TABLE users(id TEXT PRIMARY KEY, email TEXT, password TEXT, created TEXT, revision INTEGER);
    CREATE TABLE sessions(id TEXT PRIMARY KEY,user_id TEXT,digest TEXT,device TEXT,created TEXT,expires TEXT,revoked TEXT);`);
  legacy.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(owner, email, await bcrypt.hash(password, 4), stamp(), 3);
  legacy.prepare("INSERT INTO sessions VALUES(?,?,?,?,?,?,?)").run(uid(), owner, digest(oldSession),
    "Legacy", stamp(), stamp(Date.now() + 3600000), null);
  legacy.close();
  try {
    const counts = await importLegacy(db, { account: path });
    assert.equal(counts.users, 1);
    assert.equal(counts.sessions, 1);
    await assert.rejects(importLegacy(db, { account: path }), /already contains users/);
    const previous = await call("/api/auth/me", { auth: oldSession });
    assert.equal(previous.status, 200);
    assert.equal((await previous.json()).id, owner);
    const login = await call("/api/auth/login", { method: "POST", body: { email, password, client: "mobile" } });
    assert.equal(login.status, 200);
    assert.equal((await login.json()).id, owner);
    const draft = await call("/api/setup-drafts", { method: "POST", auth: oldSession,
      body: { text: "Tập hai buổi thứ Ba và thứ Năm lúc 19 giờ 30, bắt đầu tuần sau" } });
    assert.equal(draft.status, 201);
    assert.deepEqual((await draft.json()).schedule, { sessions_per_week: 2, free_days: ["tue", "thu"], reminder_times: ["19:30"] });
  } finally {
    rmSync(temp, { recursive: true, force: true });
  }
});

test("inbox creation is idempotent and a failed push is retried through the MySQL outbox", async () => {
  const owner = { id: uid(), email: "scheduler@example.test", password: "unused-in-scheduler-fixture", created: stamp() };
  const session = { id: uid(), user_id: owner.id, digest: digest(token()), device: "Scheduler test", created: stamp(), expires: stamp(Date.now() + 3600000) };
  await db("users").insert(owner);
  await db("sessions").insert(session);
  const now = Date.now();
  const [localHour, localMinute] = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Ho_Chi_Minh", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).format(now).split(":").map(Number);
  const rule = uid(), target = "ExpoPushToken[synthetic-test]";
  await db("reminderrules").insert({ id: rule, user_id: owner.id, type: "workout",
    cron_pattern: `${localMinute} ${localHour} * * *`, is_active: 1, device_tokens: "[]" });
  await db("pushdevices").insert({ session_id: session.id, token_hash: digest(target), token: target });
  let sends = 0;
  const fake = async (tokens) => {
    assert.deepEqual(tokens, [target]);
    return [[target, ++sends === 1 ? "pending" : "sent"]];
  };
  assert.equal(await runScheduler(db, fake, now), 1);
  assert.equal(await runScheduler(db, fake, now), 0);
  assert.equal(await runScheduler(db, fake, now), 0);
  assert.equal(sends, 2);
  const item = await db("notifications").where({ reminder_rule_id: rule }).first();
  assert.ok(item.sent_at);
  assert.equal((await db("pushdeliveries").where({ notification_id: item.id }).first()).attempts, 2);
});

test("the Google browser state is bound to its cookie and can be used once", async () => {
  const result = await call("/api/auth/google/start", { method: "POST", body: { client: "web" } });
  assert.equal(result.status, 200);
  const authorization = new URL((await result.json()).authorization_url);
  assert.equal(authorization.origin, "https://accounts.google.com");
  assert.equal(authorization.searchParams.get("code_challenge_method"), "S256");
  const path = "/api/auth/google/callback?" + new URLSearchParams({ state: authorization.searchParams.get("state"), error: "access_denied" });
  const browser = result.headers.getSetCookie()[0].split(";", 1)[0];
  const rejected = await call(path);
  assert.equal(new URL(rejected.headers.get("location")).searchParams.get("google_error"), "invalid_state");
  const accepted = await call(path, { cookie: browser });
  assert.equal(new URL(accepted.headers.get("location")).searchParams.get("google_error"), "cancelled");
  const repeat = await call(path, { cookie: browser });
  assert.equal(new URL(repeat.headers.get("location")).searchParams.get("google_error"), "invalid_state");
});
