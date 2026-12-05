import assert from "node:assert/strict";
import { before, beforeEach, after, test } from "node:test";
import { once } from "node:events";
import knex from "knex";
import { testDatabaseConfig } from "../../test/helpers/mysql.js";
import * as accountMigration from "../../db/migrations/006_account_mysql.ts";
import * as adminMigration from "../../db/migrations/009_admin.ts";
import * as emailMigration from "../../db/migrations/010_email_verification.ts";
import { createAccountApp } from "../src/app.js";
import { linkVerifiedGoogleIdentity } from "../src/google.js";
import { runScheduler } from "../src/scheduler.js";
import { accountAuth } from "../src/auth.js";
import { stamp, uid } from "../src/common.js";

let db, auth, server, noMailServer, base, noMailBase, failing = false;
let testIp = 1;
beforeEach(() => { testIp += 1; });
const messages = [], password = "Synthetic-Gmail-password-2026!";
const email = () => `verify-${uid()}@gmail.com`;
const env = { NODE_ENV: "test", JWT_SECRET: "synthetic-email-verification-test-key-at-least-32-characters" };
before(async () => {
  db = knex(testDatabaseConfig()); await accountMigration.up(db); await adminMigration.up(db); await emailMigration.up(db);
  auth = accountAuth(db, env, { sendVerification: async message => { if (failing) throw new Error("Synthetic delivery failure"); messages.push(message); } });
  server = createAccountApp(db, env, auth).listen(0, "127.0.0.1"); await once(server, "listening"); base = `http://127.0.0.1:${server.address().port}`;
  noMailServer = createAccountApp(db, env).listen(0, "127.0.0.1"); await once(noMailServer, "listening"); noMailBase = `http://127.0.0.1:${noMailServer.address().port}`;
});
after(async () => { for (const item of [server, noMailServer]) if (item) await new Promise(resolve => item.close(resolve)); await db?.destroy(); });
const call = (path, body, origin = base) => fetch(origin + "/api/auth" + path, { method: "POST", headers: { "Content-Type": "application/json", "X-NutriMate-Client": "web", "X-Forwarded-For": `192.0.2.${testIp}` }, body: JSON.stringify(body) });
async function register(address = email(), secret = password) {
  const response = await call("/register", { email: address, password: secret }); assert.equal(response.status, 202);
  return { address, ...await response.json(), mail: messages.at(-1) };
}
async function verify(item, code = item.mail.code) { return call("/email/verify", { email: item.address, challenge_id: item.challenge_id, code }); }
async function age(address) { const user = await db("users").where({ email: address }).first("id"); await db("emailverifications").where({ user_id: user.id }).update({ last_sent: stamp(Date.now() - 61000) }); }

test("only Gmail can register and unavailable SMTP does not create an account", async () => {
  assert.equal((await call("/register", { email: `non-gmail-${uid()}@example.test`, password })).status, 422);
  const address = email(); assert.equal((await call("/register", { email: address, password }, noMailBase)).status, 503);
  assert.equal(await db("users").where({ email: address }).first(), undefined);
  const config = await (await fetch(base + "/api/auth/email/config")).json(); assert.equal(config.gmail_only, true); assert.equal(config.email_delivery_available, true);
});
test("registration cannot log in or create sessions until the correct one-time code is confirmed", async () => {
  const item = await register(); const user = await db("users").where({ email: item.address }).first();
  const record = await db("emailverifications").where({ user_id: user.id }).first();
  assert.match(item.mail.code, /^\d{6}$/); assert.equal(item.code, undefined); assert.notEqual(record.code_hash, item.mail.code); assert.notEqual(record.pending_password, password);
  assert.equal(user.email_verification_required, 1); assert.equal((await call("/login", { email: item.address, password })).status, 403);
  await assert.rejects(auth.createSession(db, user, "mobile", "Bypass test"), error => error.status === 403);
  assert.equal((await verify(item)).status, 204); assert.equal((await verify(item)).status, 400);
  const current = await db("users").where({ id: user.id }).first(); assert.ok(current.email_verified_at); assert.equal(current.email_verification_required, 0);
  assert.equal((await db("emailverifications").where({ user_id: user.id }).first()).pending_password, null);
  assert.equal((await call("/login", { email: item.address, password })).status, 200);
});
test("invalid attempts commit and five failures lock a challenge", async () => {
  const item = await register(); const wrong = item.mail.code === "000000" ? "000001" : "000000";
  for (let i = 0; i < 5; i++) assert.equal((await verify(item, wrong)).status, 400);
  assert.equal((await verify(item)).status, 400);
  const user = await db("users").where({ email: item.address }).first(); assert.equal((await db("emailverifications").where({ user_id: user.id }).first()).attempts, 5);
});
test("expired and foreign challenges cannot activate an account", async () => {
  const first = await register(), second = await register();
  assert.equal((await call("/email/verify", { email: first.address, challenge_id: second.challenge_id, code: second.mail.code })).status, 400);
  await db("emailverifications").where({ challenge_id: first.challenge_id }).update({ expires: stamp(Date.now() - 1000) });
  assert.equal((await verify(first)).status, 400);
});
test("resend has cooldown/hourly quota and invalidates the old code", async () => {
  const item = await register();
  assert.equal((await call("/email/resend", { email: item.address, challenge_id: item.challenge_id })).status, 429);
  await age(item.address);
  assert.equal((await call("/email/resend", { email: item.address, challenge_id: item.challenge_id })).status, 202);
  const latest = messages.at(-1);
  if (latest.code !== item.mail.code) assert.equal((await verify(item)).status, 400);
  assert.equal((await verify({ ...item, mail: latest })).status, 204);
  const quota = await register(); await db("emailverifications").where({ challenge_id: quota.challenge_id }).update({ last_sent: stamp(Date.now() - 61000), send_count: 5 });
  assert.equal((await call("/email/resend", { email: quota.address, challenge_id: quota.challenge_id })).status, 429);
});
test("SMTP failure cannot produce a verified or usable account; password request can retry later", async () => {
  const address = email(); failing = true;
  try { assert.equal((await call("/register", { email: address, password })).status, 503); } finally { failing = false; }
  const user = await db("users").where({ email: address }).first(); assert.equal(user.email_verification_required, 1);
  assert.equal((await db("emailverifications").where({ user_id: user.id }).first()).delivery_state, "failed");
  const request = await call("/email/request", { email: address, password }); assert.equal(request.status, 202);
  const info = await request.json(); assert.equal((await verify({ address, challenge_id: info.challenge_id, mail: messages.at(-1) })).status, 204);
});
test("re-registering verified Gmail never changes its password and does not send OTP", async () => {
  const item = await register(); await verify(item); const before = messages.length;
  assert.equal((await call("/register", { email: item.address, password: "Synthetic-attacker-password!" })).status, 202);
  assert.equal(messages.length, before);
  assert.equal((await call("/login", { email: item.address, password })).status, 200);
});
test("simultaneous verification activates once, never creates an authenticated session", async () => {
  const item = await register(); const responses = await Promise.all([verify(item), verify(item)]);
  assert.deepEqual(responses.map(r => r.status).sort(), [204, 400]);
  for (const response of responses) assert.equal(response.headers.has("set-cookie"), false);
});

test("verified Google Gmail activation discards an unverified pre-registration password", async () => {
  const item = await register();
  const user = await db.transaction(trx => linkVerifiedGoogleIdentity(trx, { sub: uid(), email: item.address }, {}, {}, auth));
  const current = await db("users").where({ id: user.id }).first();
  assert.ok(current.email_verified_at); assert.equal(current.email_verification_required, 0);
  assert.equal((await call("/login", { email: item.address, password })).status, 401);
  assert.equal((await verify(item)).status, 400);
  await assert.rejects(db.transaction(trx => linkVerifiedGoogleIdentity(trx, { sub: uid(), email: `non-gmail-${uid()}@example.test` }, {}, {}, auth)), error => error.message === "gmail_required");
});

test("pending registrations cannot trigger reminder delivery", async () => {
  const item = await register(); const user = await db("users").where({ email: item.address }).first();
  const id = uid(), target = "ExpoPushToken[synthetic-pending-verification]";
  await db("reminderrules").insert({ id, user_id: user.id, type: "workout", cron_pattern: "* * * * *", device_tokens: JSON.stringify([target]) });
  const sent = [];
  await runScheduler(db, async tokens => { sent.push(...tokens); return tokens.map(token => [token, "sent"]); });
  assert.equal(sent.includes(target), false);
  assert.equal(Number((await db("notifications").where({ reminder_rule_id: id }).count({ n: "*" }).first()).n), 0);
  await db("reminderrules").where({ id }).update({ is_active: 0 });
});
