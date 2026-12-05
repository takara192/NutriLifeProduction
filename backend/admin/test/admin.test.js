import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { before, after, test } from "node:test";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import knex from "knex";
import { testDatabaseConfig } from "../../test/helpers/mysql.js";
import { createAccountApp } from "../../account/src/app.js";
import { runScheduler } from "../../account/src/scheduler.js";
import { accountAuth } from "../../account/src/auth.js";
import { createAdapters } from "../../planning/src/integration/group-adapters.ts";
import { nutritionFoodUuid } from "../../planning/src/integration/plan-meals.ts";
import { createAccountAccess } from "../../account/src/access.js";
import { stamp, uid } from "../../account/src/common.js";
import * as accounts from "../../db/migrations/006_account_mysql.ts";
import * as workouts from "../../db/migrations/007_workouts_mysql.ts";
import * as admin from "../../db/migrations/009_admin.ts";
import * as initialWorkoutCatalog from "../../db/migrations/009_workout_v2_catalog.ts";
import * as workoutCatalogNaming from "../../db/migrations/010_workout_catalog_naming.ts";

let db, server, origin, auth, adminToken, memberToken, adminId, memberId, foodId, recipeId, exerciseId;
const secret = "synthetic-admin-test-secret-at-least-32-characters";
before(async () => {
  const config = testDatabaseConfig();
  if (!config.connection.database.includes("_admin")) throw new Error("Use a separate NutriMateTest_admin schema for admin tests.");
  db = knex(config);
  await accounts.up(db); await workouts.up(db);
  // Fixture schema is isolated and is never loaded into a user's database.
  for (const file of ["001_food_catalog.sql", "003_meal_diary.sql"]) {
    const sql = readFileSync(new URL(`../../nutrition/database/${file}`, import.meta.url), "utf8");
    for (const statement of sql.split(/;\s*(?:\r?\n|$)/).filter(s => s.trim())) await db.raw(statement);
  }
  if (!await db.schema.hasTable("Recipes")) {
    await (await import("../../db/migrations/001_create_recipes.ts")).up(db);
    await (await import("../../db/migrations/002_create_weekly_plans.ts")).up(db);
  }
  await admin.up(db);
  if (!await db.schema.hasTable("workout_catalog_exercises")) await initialWorkoutCatalog.up(db);
  await workoutCatalogNaming.up(db);
  auth = accountAuth(db, { NODE_ENV: "test", JWT_SECRET: secret });
  adminId = uid(); memberId = uid();
  await db("users").insert([
    { id: adminId, email: `admin-${adminId}@example.test`, password: "not-a-login-password", created: stamp(), role: "admin" },
    { id: memberId, email: `member-${memberId}@example.test`, password: "not-a-login-password", created: stamp() },
  ]);
  adminToken = (await auth.createSession(db, { id: adminId }, "mobile", "Admin test")).token;
  memberToken = (await auth.createSession(db, { id: memberId }, "mobile", "Member test")).token;
  exerciseId = "admin_test_" + uid();
  await db("exercise_types").insert({ id: exerciseId, code: exerciseId, name: "Synthetic exercise", measurement_mode: "REPS", instructions: "Synthetic instructions", display_order: 999 });
  recipeId = randomUUID();
  await db("Recipes").insert({ id: recipeId, ownerId: randomUUID(), revision: 1 });
  server = createAccountApp(db, { NODE_ENV: "test", JWT_SECRET: secret }, auth).listen(0, "127.0.0.1");
  await once(server, "listening"); origin = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { if (server) await new Promise(resolve => server.close(resolve)); await db?.destroy(); });
const call = (path, { method = "GET", body, token = adminToken, cookie = false, csrf = true } = {}) => fetch(origin + path, {
  method, headers: { ...(token ? cookie ? { Cookie: `nutrimate_session=${token}` } : { Authorization: `Bearer ${token}` } : {}),
    ...(csrf ? { "X-NutriMate-Client": "web" } : {}), ...(body ? { "Content-Type": "application/json" } : {}) },
  ...(body ? { body: JSON.stringify(body) } : {}),
});
const food = () => ({ name: "Synthetic admin food", category: "Test", calories: 100, protein: 10, carbs: 12, fat: 2,
  is_active: true, servings: [{ name: "1 phần", grams: 100 }], reason: "Synthetic integration test" });

test("guest and member cannot access any admin resource", async () => {
  for (const path of ["overview", "users", "foods", "recipes", "exercises", "audit"]) {
    assert.equal((await call(`/api/admin/${path}`, { token: null })).status, 401);
    assert.equal((await call(`/api/admin/${path}`, { token: memberToken })).status, 403);
  }
  assert.equal((await call("/api/admin/foods", { method: "POST", body: food(), token: memberToken })).status, 403);
});
test("Workout uses the real Admin role and records committed edits in the shared audit", async () => {
  const base = "/api/admin/workout/exercises";
  const code = "catalog_" + uid();
  const exercise = {
    code, name: "Workout fixture", category: "MAIN", muscles: "Core", active: true,
    variants: [{
      code: "standard", name: "Standard", difficulty: 1, active: true, measurement: "REPS",
      counting: "TOTAL", equipment: "", instructions: "Synthetic instructions", commonMistakes: "",
      tempoSeconds: 3, met: null, aiPlanned: false, cameraAngle: null,
      media: [{ clip: "example-v1.mp4", source: "https://example.test/demo", publisher: "Fixture" }],
    }],
  };
  const reason = "Synthetic Workout audit test";
  assert.equal((await call(base, { token: null })).status, 401);
  assert.equal((await call(base, { token: memberToken })).status, 403);
  assert.equal((await call(base, { method: "POST", body: { exercise, reason }, token: memberToken })).status, 403);
  assert.equal((await call(base, { method: "POST", body: { exercise } })).status, 422);
  const created = await call(base, { method: "POST", body: { exercise, reason } });
  assert.equal(created.status, 201);
  assert.equal((await created.json()).data.revision, 1);
  const update = { exercise: { ...exercise, active: false }, revision: 1, reason };
  const changed = await call(base + "/" + code, { method: "PUT", body: update });
  assert.equal(changed.status, 200);
  assert.equal((await changed.json()).data.revision, 2);
  assert.equal((await call(base + "/" + code, { method: "PUT", body: update })).status, 409);
  const events = await db("admin_audit").where({ target_id: code }).orderBy("id");
  assert.deepEqual(events.map(row => row.action), ["workout.exercise.create", "workout.exercise.update"]);
  assert.ok(events.every(row => row.actor_id === adminId && JSON.parse(row.details).reason === reason));
});
test("public registration cannot inject an administrator role", async () => {
  const email = `registration-${uid()}@example.test`;
  const response = await call("/api/auth/register", { method: "POST", token: null,
    body: { email, password: "Synthetic-registration-password!", role: "admin", is_active: true } });
  assert.equal(response.status, 202);
  assert.equal((await db("users").where({ email }).first("role")).role, "member");
});
test("dashboard and lists query real MySQL without exposing secrets", async () => {
  const result = await call("/api/admin/overview"); assert.equal(result.status, 200); assert.ok((await result.json()).counts.users >= 2);
  const users = await (await call("/api/admin/users")).json();
  assert.ok(users.total >= 2); assert.equal(JSON.stringify(users).includes("not-a-login-password"), false);
  const detail = await (await call(`/api/admin/users/${memberId}`)).json();
  assert.equal(detail.sessions.length, 1); assert.equal("digest" in detail.sessions[0], false); assert.equal("password" in detail.user, false);
});
test("cookie writes enforce CSRF and reject malformed payloads", async () => {
  assert.equal((await call("/api/admin/foods", { method: "POST", body: food(), cookie: true, csrf: false })).status, 403);
  assert.equal((await call("/api/admin/foods", { method: "POST", body: { ...food(), calories: -1 } })).status, 422);
  assert.equal((await call("/api/admin/foods", { method: "POST", body: { ...food(), servings: [{ name: "x", grams: 1 }, { name: "X", grams: 2 }] } })).status, 422);
  assert.equal((await call("/api/admin/users?page=0")).status, 422);
});
test("food CRUD uses revisions, soft archive, and atomic servings/audit", async () => {
  const created = await call("/api/admin/foods", { method: "POST", body: food() }); assert.equal(created.status, 201); foodId = (await created.json()).id;
  const list = await (await call("/api/admin/foods?q=Synthetic")).json(); assert.ok(list.items.some(r => String(r.id) === String(foodId)));
  const changed = { ...food(), name: "Updated synthetic food", revision: 1, is_active: false, servings: [{ name: "1 chén", grams: 150 }] };
  assert.equal((await call(`/api/admin/foods/${foodId}`, { method: "PUT", body: changed })).status, 200);
  assert.equal((await call(`/api/admin/foods/${foodId}`, { method: "PUT", body: changed })).status, 409);
  assert.equal(await createAdapters(db).foods.get(memberId, nutritionFoodUuid(foodId)), null);
  const row = await db("foods").where({ id: foodId }).first(); assert.equal(row.is_active, 0); assert.equal(row.revision, 2);
  const servings = await db("food_servings").where({ food_id: foodId }); assert.equal(servings.length, 1); assert.equal(servings[0].name, "1 chén");
  assert.equal(Number((await db("admin_audit").where({ target_id: String(foodId) }).count({ n: "*" }).first()).n), 2);
});
test("admin cannot modify a user's private food through shared catalog endpoint", async () => {
  const [id] = await db("foods").insert({ name: "Private", category: "Test", owner_id: memberId });
  assert.equal((await call(`/api/admin/foods/${id}`, { method: "PUT", body: { ...food(), revision: 1 } })).status, 404);
});
test("self lock/demotion is prevented", async () => {
  const row = await db("users").where({ id: adminId }).first();
  for (const patch of [{ role: "member", is_active: true }, { role: "admin", is_active: false }]) {
    assert.equal((await call(`/api/admin/users/${adminId}`, { method: "PATCH", body: { ...patch, revision: row.revision, reason: "Synthetic self lock" } })).status, 409);
  }
});
test("blocking revokes existing sessions across all modules and prevents Google session creation", async () => {
  const current = await db("users").where({ id: memberId }).first();
  const body = { role: "member", is_active: false, revision: current.revision, reason: "Synthetic security test" };
  assert.equal((await call(`/api/admin/users/${memberId}`, { method: "PATCH", body })).status, 204);
  assert.equal((await call("/api/auth/me", { token: memberToken })).status, 401);
  assert.equal(await createAccountAccess(db, auth).verify({ headers: { Authorization: `Bearer ${memberToken}` } }), null);
  await assert.rejects(auth.createSession(db, { id: memberId }, "web", "Google callback"), error => error.status === 403);
  assert.equal((await call(`/api/admin/users/${memberId}`, { method: "PATCH", body: { ...body, is_active: true } })).status, 409);
  const ruleId = uid();
  await db("reminderrules").insert({ id: ruleId, user_id: memberId, type: "workout", cron_pattern: "* * * * *", device_tokens: JSON.stringify(["ExpoPushToken[synthetic-blocked]"]) });
  const sent = [];
  await runScheduler(db, async tokens => { sent.push(...tokens); return tokens.map(t => [t, "sent"]); });
  assert.equal(sent.includes("ExpoPushToken[synthetic-blocked]"), false);
  assert.equal(Number((await db("notifications").where({ reminder_rule_id: ruleId }).count({ n: "*" }).first()).n), 0);
  await db("reminderrules").where({ id: ruleId }).update({ is_active: 0 });
  body.revision += 1; body.is_active = true;
  assert.equal((await call(`/api/admin/users/${memberId}`, { method: "PATCH", body })).status, 204);
  assert.equal((await call("/api/auth/me", { token: memberToken })).status, 401);
});
test("role changes invalidate sessions and freshly granted administrators can access admin", async () => {
  const row = await db("users").where({ id: memberId }).first();
  assert.equal((await call(`/api/admin/users/${memberId}`, { method: "PATCH", body: { role: "admin", is_active: true, revision: row.revision, reason: "Synthetic role change" } })).status, 204);
  memberToken = (await auth.createSession(db, { id: memberId }, "mobile", "Fresh session")).token;
  assert.equal((await call("/api/admin/users", { token: memberToken })).status, 200);
  const me = await (await call("/api/auth/me", { token: memberToken })).json(); assert.equal(me.role, "admin");
});
test("session revocation makes other devices require login again", async () => {
  assert.equal((await call(`/api/admin/users/${memberId}/revoke-sessions`, { method: "POST", body: { reason: "Synthetic revoke test" } })).status, 204);
  assert.equal((await call("/api/auth/me", { token: memberToken })).status, 401);
});
test("stale admin privileges are rechecked for writes", async () => {
  await db("users").where({ id: memberId }).update({ role: "member" });
  memberToken = (await auth.createSession(db, { id: memberId }, "mobile", "Member again")).token;
  assert.equal((await call(`/api/admin/users/${adminId}/revoke-sessions`, { method: "POST", token: memberToken, body: { reason: "Synthetic forbidden action" } })).status, 403);
});
test("recipe moderation preserves rows and versions and checks revision", async () => {
  const body = { revision: 1, reason: "Synthetic moderation test" };
  assert.equal((await call(`/api/admin/recipes/${recipeId}/archive`, { method: "POST", body })).status, 204);
  const row = await db("Recipes").where({ id: recipeId }).first(); assert.ok(row.archivedAt); assert.equal(row.revision, 2);
  assert.equal((await call(`/api/admin/recipes/${recipeId}/archive`, { method: "POST", body })).status, 409);
  assert.equal((await call("/api/admin/recipes?status=inactive")).status, 200);
});
test("exercise edits preserve machine code and reject concurrent edits", async () => {
  const row = await db("exercise_types").where({ id: exerciseId }).first();
  const body = { name: "Updated exercise", instructions: "Updated instructions", is_active: false, display_order: 1000,
    previous: JSON.stringify([row.name, row.instructions, !!row.is_active, row.display_order]), reason: "Synthetic catalog test" };
  assert.equal((await call(`/api/admin/exercises/${exerciseId}`, { method: "PUT", body })).status, 204);
  assert.equal((await call(`/api/admin/exercises/${exerciseId}`, { method: "PUT", body })).status, 409);
  const updated = await db("exercise_types").where({ id: exerciseId }).first(); assert.equal(updated.code, exerciseId); assert.equal(updated.is_active, 0);
});
test("recipe content can be reviewed before moderation and missing IDs return 404", async () => {
  const response = await call(`/api/admin/recipes/${recipeId}`); assert.equal(response.status, 200);
  assert.equal((await response.json()).recipe.id, recipeId);
  assert.equal((await call(`/api/admin/recipes/${randomUUID()}`)).status, 404);
});
test("simultaneous cross-demotion leaves an authorized administrator", async () => {
  await db("users").where({ id: memberId }).update({ role: "admin" });
  const a = await db("users").where({ id: adminId }).first();
  const b = await db("users").where({ id: memberId }).first();
  const second = (await auth.createSession(db, { id: memberId }, "mobile", "Concurrent administrator")).token;
  const responses = await Promise.all([
    call(`/api/admin/users/${memberId}`, { method: "PATCH", body: { role: "member", is_active: true, revision: b.revision, reason: "Synthetic concurrent demotion" } }),
    call(`/api/admin/users/${adminId}`, { method: "PATCH", token: second, body: { role: "member", is_active: true, revision: a.revision, reason: "Synthetic concurrent demotion" } }),
  ]);
  assert.deepEqual(responses.map(r => r.status).sort(), [204, 403]);
  const survivors = await db("users").whereIn("id", [adminId, memberId]).where({ role: "admin", is_active: 1 });
  assert.equal(survivors.length, 1);
  if (survivors[0].id !== adminId) await db("users").where({ id: adminId }).update({ role: "admin" });
  adminToken = (await auth.createSession(db, { id: adminId }, "mobile", "Restored test context")).token;
});
test("audit is searchable and cannot be changed through API", async () => {
  const response = await call("/api/admin/audit?q=user.update"); assert.equal(response.status, 200);
  const rows = await response.json(); assert.ok(rows.total >= 3); assert.ok(rows.items[0].details.reason);
  assert.equal((await call(`/api/admin/audit/${rows.items[0].id}`, { method: "DELETE" })).status, 404);
});

test("operator CLI grants only an existing account and revokes its old sessions", async () => {
  const id = uid(), email = `cli-${uid()}@example.test`;
  await db("users").insert({ id, email, password: "synthetic-unusable-password", created: stamp() });
  const previous = (await auth.createSession(db, { id }, "mobile", "Before CLI grant")).token;
  const command = fileURLToPath(new URL("../grant.mjs", import.meta.url));
  await promisify(execFile)(process.execPath, [command, email], { env: process.env });
  assert.equal((await db("users").where({ id }).first("role")).role, "admin");
  assert.equal(await auth.identify({ get: key => key === "authorization" ? `Bearer ${previous}` : undefined }), undefined);
  assert.equal(Number((await db("admin_audit").where({ target_id: id, action: "admin.bootstrap_cli" }).count({ n: "*" }).first()).n), 1);
  await assert.rejects(promisify(execFile)(process.execPath, [command, `absent-${uid()}@example.test`], { env: process.env }));
});
