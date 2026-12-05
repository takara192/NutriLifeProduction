import { provisionSmokeAccount } from "./smoke-accounts.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

// This creates verified synthetic accounts directly in an isolated test schema; no real Gmail is contacted.
const base = new URL(process.env.NUTRIMATE_SMOKE_URL || "http://127.0.0.1:5173");
assert(["127.0.0.1", "localhost", "::1"].includes(base.hostname), "Run the write smoke test against a local dev instance.");
const password = randomUUID() + "-Test1!";
const week = new Date();
const date = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(week);
const monday = new Date(date + "T12:00:00Z");
monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
const weekStart = monday.toISOString().slice(0, 10);

async function call(path, { status = 200, method = "GET", data, auth, headers = {}, csrf = true } = {}) {
  const response = await fetch(new URL(path, base), { method, signal: AbortSignal.timeout(25000),
    headers: { ...(data === undefined ? {} : { "content-type": "application/json" }),
      ...(csrf ? { "x-nutrimate-client": "web" } : {}), ...auth, ...headers },
    body: data === undefined ? undefined : JSON.stringify(data) });
  const body = response.status === 204 ? undefined : await response.json().catch(() => undefined);
  assert.equal(response.status, status, `${method} ${path} (${body?.code ?? body?.error?.code ?? body?.detail ?? body?.message ?? "no detail"})`);
  return { body, response };
}
async function register() {
  const email = `nutrimate-smoke-${randomUUID()}@example.com`;
  await provisionSmokeAccount(email, password);
  const { response } = await call("/api/auth/login", { method: "POST", data: { email, password } });
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith("nutrimate_session="));
  assert(cookie);
  if (base.protocol === "https:") {
    assert.match(cookie, /; Secure(?:;|$)/i);
    assert.match(cookie, /; HttpOnly(?:;|$)/i);
    assert.match(cookie, /; SameSite=lax(?:;|$)/i);
  }
  return { email, auth: { cookie: cookie.split(";", 1)[0] } };
}

for (const path of ["/api/auth/me", "/api/foods", "/api/v1/recipes", "/api/workout/exercise-types"]) await call(path, { status: 401 });
const owner = await register();
const other = await register();
const auth = owner.auth;
const { body: mobile } = await call("/api/auth/login", { method: "POST", data: { email: owner.email, password, client: "mobile", device: "Smoke Android" } });
const native = { authorization: `Bearer ${mobile.token}` };
const { body: catalog } = await call("/native-workout/api/v1/exercise-types", { auth: native });
assert(Array.isArray(catalog.data));
assert.equal(new Set(catalog.data.map(item => item.id)).size, catalog.data.length);
assert(catalog.data.every(item => ["REPS", "DURATION", "CONTINUOUS_DURATION"].includes(item.measurementMode)));
assert(catalog.data.some(item => item.id === "squat" && item.measurementMode === "REPS"), "Enable squat in the test catalog for this smoke fixture.");
console.log("PASS shared cookie/Bearer identity and protected guest routes");

await call("/api/goals", { method: "POST", status: 201, auth, data: { effective_date: weekStart, calories_target: 2100 } });
const { body: foodOptions } = await call("/api/v1/recipe-foods?q=C%C6%A1m%20tr%E1%BA%AFng", { auth });
const rice = (Array.isArray(foodOptions) ? foodOptions : foodOptions.items).find((food) => food.name === "Cơm trắng");
assert(rice);
const fields = { title: "Cơm kiểm thử NutriMate", servings: "1", instructions: "Kiểm thử nội bộ", mealTypes: ["LUNCH"],
  ingredients: [{ foodId: rice.id, amount: "1", unit: "1 chén cơm" }] };
const { body: recipePreview } = await call("/api/v1/recipe-previews", { auth, method: "POST", data: fields });
assert.equal(recipePreview.perServing.energyKcal, "195.000000");
const { body: recipe } = await call("/api/v1/recipes", { status: 201, method: "POST", auth,
  data: { ...fields, state: "ACTIVE", requestId: randomUUID(), sourceToken: recipePreview.sourceToken } });
const items = [{ date, mealType: "LUNCH", recipeVersionId: recipe.published.id, portions: "1" }];
const { body: weekPreview } = await call("/api/v1/weekly-plan-previews", { method: "POST", auth, data: { weekStart, items } });
const { body: plan } = await call("/api/v1/weekly-plans", { status: 201, method: "POST", auth,
  data: { weekStart, requestId: randomUUID(), items, sourceToken: weekPreview.sourceToken } });
const { body: draft } = await call(`/api/v1/plan-items/${plan.items[0].id}/meal-draft`, { status: 201, method: "POST", auth,
  data: { requestId: randomUUID(), expectedPlanRevision: plan.plan.revision } });
const confirm = `/api/v1/nutrition-plan-drafts/${draft.draftId}/confirm`;
await call(`/api/v1/nutrition-plan-drafts/${draft.draftId}`, { status: 404, auth: other.auth });
await call(confirm, { status: 403, auth, method: "POST", data: { portions: "0.75" }, csrf: false });
const confirmations = await Promise.all([1, 2].map(() => call(confirm, { auth: native, method: "POST", data: { portions: "0.75" } })));
assert.equal(confirmations[0].body.mealId, confirmations[1].body.mealId);
await call(confirm, { auth: native, status: 409, method: "POST", data: { portions: "0.5" } });
const { body: diary } = await call(`/api/diary?date=${date}`, { auth });
assert.equal(diary.data.meals.length, 1);
assert.equal(diary.data.meals[0].items[0].grams, 112.5);
assert.equal(diary.data.meals[0].totals.calories, 146.3);
const { body: linkedPlan } = await call(`/api/v1/weekly-plans?week=${weekStart}`, { auth });
assert.equal(linkedPlan.items[0].logged, true);
console.log("PASS catalog serving conversion, plan→meal snapshot and concurrent idempotency");

const { body: workout } = await call("/native-workout/api/v1/workouts", { auth: native, status: 201, method: "POST",
  headers: { "idempotency-key": randomUUID() }, data: { name: "Buổi kiểm thử NutriMate", startedAt: date + "T00:00:00+07:00", recordedDurationSeconds: 600,
    items: [{ exerciseTypeId: "squat", sets: [{ confirmedReps: 5 }] }] } });
const { body: weekly } = await call(`/api/workout/reports/workouts/weekly?weekStart=${weekStart}`, { auth });
assert.equal(weekly.data.workoutCount, 1);
const question = { weekStart, question: "Tôi đã tập bao nhiêu buổi?" };
const { body: answer } = await call("/api/workout/progress/questions", { auth, method: "POST", data: question });
assert.match(answer.data.message, /1 buổi/);
assert.equal(answer.data.evidence[0].id, workout.data.id);
const { body: exercise } = await call(`/api/workout/progress/exercises/squat?weekStart=${weekStart}`, { auth });
assert.equal(exercise.data.totals.confirmedReps, 5);
assert.equal(exercise.data.workouts[0].id, workout.data.id);
await call(`/api/workout/workouts/${workout.data.id}`, { status: 404, auth: other.auth });
const { body: isolated } = await call("/api/workout/progress/questions", { auth: other.auth, method: "POST", data: question });
assert.deepEqual(isolated.data.evidence, []);
await call("/api/auth/logout", { status: 204, auth: native, method: "POST" });
await call("/native-workout/api/v1/exercise-types", { status: 401, auth: native });
console.log("PASS native workout→web report→evidence, owner isolation and session revocation");
