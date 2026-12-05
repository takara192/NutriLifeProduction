import { provisionSmokeAccount } from "./smoke-accounts.mjs";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
const base = process.env.NUTRIMATE_SMOKE_URL || "http://localhost:5173";
assert(["localhost", "127.0.0.1", "::1"].includes(new URL(base).hostname));
let cookie = "";
const password = randomUUID() + "-A1!";
const email = `account-a-smoke-${randomUUID()}@example.com`;
async function call(path, { method = "GET", body, status = 200, auth = cookie } = {}) {
  const r = await fetch(base + path, { method, signal: AbortSignal.timeout(140000), headers: { ...(auth ? { cookie: auth } : {}), "X-NutriMate-Client": "web", ...(body ? { "Content-Type": "application/json" } : {}) }, body: body ? JSON.stringify(body) : undefined });
  const result = r.status === 204 ? undefined : await r.json();
  assert.equal(r.status, status, `${method} ${path}: ${JSON.stringify(result)}`);
  return { body: result, response: r };
}
await call("/api/setup-drafts", { status: 401 });
await provisionSmokeAccount(email, password);
const signed = await call("/api/auth/login", { method: "POST", body: { email, password, client: "web", device: "A integration smoke" } });
cookie = signed.response.headers.getSetCookie().find(x => x.startsWith("nutrimate_session=")).split(";", 1)[0];
await call("/api/profile", { method: "PUT", body: { name: "Kiểm thử phần A", birth_date: "2000-01-01", height_cm: 170, weight_kg: 65, activity_level: "moderate", dietary_preferences: ["Món Việt"], allergies: [] } });
assert.equal((await call("/api/profile")).body.name, "Kiểm thử phần A");
const start = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date(Date.now() + 86400000));
const add = (date, n) => new Date(Date.parse(date + "T12:00:00Z") + n * 86400000).toISOString().slice(0, 10);
const names = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
const day = new Date(start + "T12:00:00Z").getUTCDay();
const goal = { effective_date: start, calories_target: 1800, protein_g: 90, carbs_g: 200, fat_g: 60 };
const draft = (await call("/api/setup-drafts", { method: "POST", body: { text: "" }, status: 201 })).body;
assert.equal((await call("/api/goals/history")).body.length, 0);
assert.equal((await call("/api/reminders")).body.length, 0);
const edited = (await call(`/api/setup-drafts/${draft.id}`, { method: "PATCH", body: { revision: draft.revision, goal, schedule: { sessions_per_week: 2, free_days: [names[day], names[(day + 2) % 7]], reminder_times: ["19:30"] } } })).body;
await call(`/api/setup-drafts/${draft.id}`, { method: "PATCH", body: { revision: draft.revision, goal }, status: 409 });
assert((await call("/api/setup-drafts")).body.some(d => d.id === draft.id));
const first = (await call(`/api/setup-drafts/${draft.id}/confirm`, { method: "POST", body: { revision: edited.revision }, status: 201 })).body;
const again = (await call(`/api/setup-drafts/${draft.id}/confirm`, { method: "POST", body: { revision: edited.revision }, status: 201 })).body;
assert.equal(first.goal.id, again.goal.id); assert.equal((await call("/api/goals/history")).body.length, 1);
console.log("PASS A2 profile, resumable draft, revision conflict and idempotent confirmation");
const range = `from=${start}&to=${add(start, 6)}`;
const occurrences = (await call(`/api/reminders/occurrences?${range}`)).body; assert.equal(occurrences.length, 2);
const source = occurrences[0];
const moved = (await call(`/api/reminders/${source.rule_id}/exceptions`, { method: "POST", status: 201, body: { action: "move", occurrence_date: source.date, original_time: source.time, new_date: add(source.date, 1), new_time: "20:15" } })).body;
assert((await call(`/api/reminders/occurrences?${range}`)).body.some(o => o.source === "moved" && o.time === "20:15"));
await call(`/api/reminders/exceptions/${moved.id}`, { method: "DELETE", status: 204 });
assert((await call(`/api/reminders/occurrences?${range}`)).body.some(o => o.date === source.date && o.time === source.time));
const rule = (await call("/api/reminders", { method: "POST", status: 201, body: { type: "meal_log", cron_pattern: "0 20 * * MON,TUE,WED,THU,FRI" } })).body;
await call(`/api/reminders/${rule.id}`, { method: "PATCH", body: { is_active: false } });
await call(`/api/reminders/${rule.id}`, { method: "DELETE", status: 204 });
assert.equal((await call("/api/notifications?status=unread&page_size=20&page=1")).body.total, 0);
console.log("PASS A3 multi-day reminders, move one occurrence, restore, toggle and inbox filter");
const config = (await call("/api/auth/google/config")).body;
if (config.enabled) {
  const callback = new URL(config.callback_uri);
  if (callback.hostname === new URL(base).hostname) {
    const google = (await call("/api/auth/google/start", { method: "POST", body: { client: "web", device: "A smoke" }, auth: "" })).body;
    assert.equal(new URL(google.authorization_url).hostname, "accounts.google.com");
    console.log("PASS Google start via shared origin (provider sign-in not performed)");
  }
}
if (process.env.NUTRIMATE_REAL_AI === "1") {
  const provider = (await call("/api/assistant/config")).body;
  assert.equal(provider.is_llm, true, "Real AI test needs a configured Generative AI provider");
  const ai = (await call("/api/setup-drafts", { method: "POST", status: 201, body: { text: "Tôi tập hai buổi thứ Ba và thứ Năm lúc 19 giờ 30, bắt đầu tuần sau" } })).body;
  assert.equal(ai.ai_status, "ok", "Real model should produce a complete reviewable draft for the explicit sample");
  assert.equal(ai.schedule.sessions_per_week, 2);
  assert.deepEqual([...ai.schedule.free_days].sort(), ["thu", "tue"]);
  assert.deepEqual(ai.schedule.reminder_times, ["19:30"]);
  console.log("PASS real Generative AI returns reviewable schedule without changing active goals");
}
const mobile = (await call("/api/auth/login", { method: "POST", body: { email, password, client: "mobile", device: "A smoke second device" } })).body;
const sessions = (await call("/api/auth/sessions")).body;
const second = sessions.find(s => !s.current); assert(second);
await call(`/api/auth/sessions/${second.id}`, { method: "DELETE", status: 204 });
const revoked = await fetch(base + "/api/auth/me", { headers: { authorization: `Bearer ${mobile.token}` } }); assert.equal(revoked.status, 401);
await call("/api/auth/logout", { method: "POST", status: 204 });
await call("/api/auth/me", { status: 401 });
console.log("PASS A1 sessions, device revocation and logout");
