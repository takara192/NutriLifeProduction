import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import knex from "knex";
import { testDatabaseConfig } from "../../test/helpers/mysql.js";
import * as accounts from "../../db/migrations/006_account_mysql.ts";
import * as workouts from "../../db/migrations/007_workouts_mysql.ts";
import * as training from "../../db/migrations/008_guided_training_mysql.ts";
import * as admin from "../../db/migrations/009_admin.ts";
import * as libraryInitial from "../../db/migrations/009_workout_v2_catalog.ts";
import * as libraryNaming from "../../db/migrations/010_workout_catalog_naming.ts";
import * as planning from "../../db/migrations/011_workout_planning.ts";
import * as execution from "../../db/migrations/012_workout_execution.ts";
import * as offline from "../../db/migrations/014_workout_offline.ts";
import { createApp } from "../src/app.js";
import { openWorkoutDatabase } from "../src/database.js";
import { demoExercises, demoPrograms } from "../src/library/demo-content.js";
import { workoutContentLock, workoutLibraryRepository } from "../src/library/repository.js";
import { workoutPlanningService } from "../src/planning/service.js";
import { selectedItems } from "../src/planning/rules.js";
import { adjustmentDirection, summarize, suggest } from "../src/execution/progress.js";

let pool, server, origin, library, service;
let clock = Date.parse("2026-12-07T02:00:00Z");
const now = () => clock;
const alice = "planning-alice", bob = "planning-bob", trainer = "execution-member";
const initial = { level: "BEGINNER", goal: "STRENGTH", sessionsPerWeek: 3, trainingDays: ["MON", "WED", "FRI"],
  reminderTime: "19:00", length: "FULL", weightKg: null, healthAccepted: true };

before(async () => {
  const config = testDatabaseConfig();
  if (!config.connection.database.startsWith("NutriMateTest_workoutPlanning")) throw Error("Use a separate workout planning test database.");
  pool = knex(config);
  await accounts.up(pool); await workouts.up(pool);
  if (!await pool.schema.hasTable("training_sessions")) await training.up(pool);
  await admin.up(pool);
  if (!await pool.schema.hasTable("workout_catalog_exercises")) await libraryInitial.up(pool);
  await libraryNaming.up(pool); await planning.up(pool);
  if (!await pool.schema.hasTable("workout_runs")) await execution.up(pool);
  if (!await pool.schema.hasTable("workout_offline_preparations")) await offline.up(pool);
  const db = openWorkoutDatabase(undefined, pool);
  library = workoutLibraryRepository(db);
  service = workoutPlanningService(db, now);
  const media = JSON.parse(readFileSync(new URL("../src/library/demo-media.json", import.meta.url), "utf8"));
  await db.write(workoutContentLock, async () => {
    const known = new Set((await library.exercises(true)).map(exercise => exercise.code));
    for (const exercise of demoExercises(media)) if (!known.has(exercise.code)) await library.saveExercise(exercise, null);
    const programs = await library.programs();
    for (const { level, goal, content } of demoPrograms().filter(row => row.goal === "STRENGTH" && row.level !== "ADVANCED")) {
      if (programs.some(row => row.level === level && row.goal === goal && row.currentVersion)) continue;
      const draft = await library.openDraft({ level, goal }, "test-fixture");
      const saved = await library.updateDraft(draft.id, draft.version, draft.revision, content, "test-fixture");
      await library.publish(draft.id, draft.version, saved.revision, "test-fixture");
    }
  });
  server = createApp({ store: { db }, now, cursorSecret: "planning-test",
    resolveUser: req => {
      const token = req.get("authorization");
      return [alice, bob, trainer].includes(token) ? { id: token } : null;
    }, resolveProfileWeight: async () => 58, resolvePlanningContext: async () => ({ weightKg: 58, goal: { calories_target: 1800 } }) }).listen(0, "127.0.0.1");
  await once(server, "listening");
  origin = "http://127.0.0.1:" + server.address().port + "/api/v1/planning";
});
after(async () => {
  if (server) await new Promise(resolve => server.close(resolve));
  await pool?.destroy();
});
async function api(path = "", method = "GET", payload, status = 200, user = alice) {
  const address = path.startsWith("/execution") ? origin.replace(/\/planning$/, "") : origin;
  const response = await fetch(address + path, { method, headers: { ...(user ? { Authorization: user } : {}), "Content-Type": "application/json" },
    ...(payload ? { body: JSON.stringify(payload) } : {}) });
  const body = response.status === 204 ? null : await response.json();
  assert.equal(response.status, status, JSON.stringify(body?.error ?? body).slice(0, 350));
  return body?.data;
}
const proposal = (settings = initial) => api("/preview", "POST", { settings });
function startInput(settings, draft, edits = []) {
  return { settings, program: draft.program, replacing: draft.replacing, profileVersion: draft.profileVersion,
    confirmReplace: !!draft.replacing, edits, requestId: randomUUID() };
}
const mainItem = (session, exerciseCode) => session.full.find(item => item.snapshot.category === "MAIN" &&
  (!exerciseCode || item.exerciseCode === exerciseCode));

test("validates acknowledgment, number of days, tracks and the common final assessment", async () => {
  await api("", "GET", null, 401, null);
  await api("/preview", "POST", { settings: { ...initial, healthAccepted: false } }, 422);
  await api("/preview", "POST", { settings: { ...initial, sessionsPerWeek: 2 } }, 422);
  await api("/preview", "POST", { settings: { ...initial, sessionsPerWeek: 5, trainingDays: ["MON", "TUE", "WED", "THU", "FRI"] } }, 422);
  const picks = [];
  for (const count of [2, 3, 4, 5]) {
    const next = await proposal({ ...initial, level: "MEDIUM", length: "SHORT", sessionsPerWeek: count,
      trainingDays: ["MON", "TUE", "WED", "THU", "FRI"].slice(0, count) });
    assert.equal(next.sessions.length, 4 * count);
    assert.equal(next.track, count > 3 ? "SPLIT" : "FULL_BODY");
    assert.equal(next.consecutive, true);
    assert.equal(next.sessions.filter(row => row.testKind === "FINAL").length, 1);
    assert.equal(next.sessions.at(-1).week, 4);
    assert.deepEqual(next.sessions.at(-1).short, []);
    picks.push(next.sessions.at(-1).sourceId);
  }
  assert.equal(new Set(picks).size, 1);
  const overview = await api();
  assert.equal(overview.plan, null);
  assert.deepEqual(overview.account, { weightKg: 58, goal: { calories_target: 1800 } });
});

test("starts once, replays safely, preserves ownership, rejects stale template and edits locked sessions", async () => {
  const draft = await proposal();
  const request = startInput(initial, draft);
  await api("/plans", "POST", { ...request, program: { ...request.program, version: request.program.version + 1 } }, 409);
  const plan = await api("/plans", "POST", request, 201);
  assert.equal((await api("/plans", "POST", request, 201)).id, plan.id);
  await api("/plans", "POST", { ...request, settings: { ...initial, length: "LONG" } }, 409);
  await api("/plans/" + plan.id, "GET", null, 404, bob);
  await api("/plans/" + plan.id, "PATCH", { version: plan.version, edits: [{ type: "restore", sequence: 12 }] }, 422);
  const data = await api();
  assert.equal(data.today.kind, "SCHEDULED");
  assert.equal(data.today.next.sequence, 1);
  assert.equal(data.today.next.full.length, data.today.next.items.length);
  assert.deepEqual(data.days.filter(day => day.planned).map(day => day.planned.sequence), [1, 2, 3]);
});

test("supports recurring scopes, selected format, restore, conflicts and paused programs", async () => {
  const before = await api();
  const source = mainItem(before.sessions[0]);
  const edit = { type: "values", sequence: 1, itemKey: source.itemKey, scope: "REMAINING", format: "full",
    sets: 1, target: 12, restSeconds: 25 };
  const result = await api("/plans/" + before.plan.id, "PATCH", { version: before.plan.version, edits: [edit] });
  assert.equal(mainItem(result.sessions[0]).target, 12);
  for (const session of result.sessions.slice(0, -1)) {
    assert.ok(session.full.filter(item => item.exerciseCode === source.exerciseCode).every(item => item.target === 12));
  }
  assert.deepEqual(result.sessions.at(-1), before.sessions.at(-1));
  assert.deepEqual(result.sessions[0].short, before.sessions[0].short);
  await api("/plans/" + before.plan.id, "PATCH", { version: before.plan.version, edits: [edit] }, 409);
  const restored = await api("/plans/" + before.plan.id, "PATCH", { version: result.plan.version, edits: [{ type: "restore" }] });
  assert.deepEqual(restored.sessions[0].full, before.sessions[0].full);
  const exercise = await library.exercise("squat", true);
  try {
    await library.saveExercise({ ...exercise, active: false }, exercise.revision);
    await api("/preview", "POST", { settings: initial }, 409);
    assert.deepEqual((await api()).sessions[0].full, before.sessions[0].full);
  } finally {
    const retired = await library.exercise("squat", true);
    await library.saveExercise(exercise, retired.revision);
  }
});

test("keeps the next session across skipped days, counts partial and prevents duplicate advancement", async () => {
  const before = await api();
  const details = { planId: before.plan.id, sessionId: before.sessions[0].id, workoutId: randomUUID(), startedOn: "2026-12-07" };
  await service.advance(alice, { ...details, outcome: "CANCELLED" });
  assert.equal((await api()).plan.nextSequence, 1);
  await service.advance(alice, { ...details, outcome: "PARTIAL" });
  await service.advance(alice, { ...details, outcome: "PARTIAL" });
  assert.equal((await api()).today.kind, "TRAINED");
  await assert.rejects(() => service.advance(alice, { ...details, sessionId: before.sessions[1].id, workoutId: randomUUID(), outcome: "DONE" }), { status: 409 });
  clock = Date.parse("2026-12-11T02:00:00Z");
  const current = await api();
  assert.equal(current.plan.nextSequence, 2);
  assert.equal(current.today.next.sequence, 2);
  assert.equal(current.sessions[0].status, "PARTIAL");
  await api("/plans/" + current.plan.id, "PATCH", { version: current.plan.version, edits: [{ type: "restore", sequence: 1 }] }, 422);
});

test("persists settings and extra sets, and replaces a different track only after confirmation", async () => {
  const state = await api();
  const settings = { ...initial, sessionsPerWeek: 2, trainingDays: ["MON", "FRI"], length: "LONG" };
  const profile = await api("/profile", "PUT", { settings, version: state.profile.version });
  assert.equal(profile.sessionsPerWeek, 2);
  const afterSettings = await api();
  assert.equal(afterSettings.plan.id, state.plan.id);
  const picked = afterSettings.today.next;
  assert.ok(picked.items.some((item, i) => item.snapshot.category === "MAIN" && item.sets === picked.full[i].sets + 1));
  const assessment = afterSettings.sessions.at(-1);
  assert.deepEqual(selectedItems(assessment, "LONG"), assessment.full);
  assert.deepEqual(selectedItems(assessment, "SHORT"), assessment.full);
  const set = await api("/sets", "POST", { name: "Tập thêm", copiedFrom: state.sessions[0].id,
    dates: ["2026-12-11", "2026-12-12"], items: [mainItem(state.sessions[0])] }, 201);
  assert.equal((await api()).today.sets[0].id, set.id);
  assert.equal((await api()).plan.nextSequence, 2);
  const changedSet = await api("/sets/" + set.id, "PUT", { ...set, name: "Tập thêm đã sửa" });
  assert.equal(changedSet.version, 2);
  await api("/sets/" + set.id + "?version=2", "DELETE", null, 204);
  assert.deepEqual((await api()).sets, []);
  const nextSettings = { ...settings, sessionsPerWeek: 4, trainingDays: ["MON", "TUE", "THU", "FRI"] };
  await api("/profile", "PUT", { settings: nextSettings, version: profile.version }, 409);
  const draft = await proposal(nextSettings);
  const input = startInput(nextSettings, draft);
  await api("/plans", "POST", { ...input, confirmReplace: false }, 409);
  const replacement = await api("/plans", "POST", input, 201);
  assert.equal(replacement.total, 16);
  assert.equal((await api("/plans/" + state.plan.id)).plan.status, "REPLACED");
  assert.equal((await api("/plans/" + state.plan.id)).sessions[0].status, "PARTIAL");
});

const executionPath = "/execution";
const trainerApi = (path, method, body, status = 200) => api(path, method, body, status, trainer);
const device = randomUUID(), phone = randomUUID();
const payload = (run, action, fields = {}) => ({ action, commandId: randomUUID(), revision: run.revision, epoch: run.epoch,
  device: run.device, cursor: run.state.cursor, activeSeconds: run.activeSeconds, ...fields });
const command = (run, action, fields, status = 200) => trainerApi(executionPath + "/" + run.id + "/commands", "POST", payload(run, action, fields), status);

test("guides a plan across devices, rejects stale writers, replays a hiệp and finishes atomically", async () => {
  clock = Date.parse("2026-12-14T02:00:00Z");
  const proposal = await trainerApi("/preview", "POST", { settings: initial });
  await trainerApi("/plans", "POST", startInput(initial, proposal), 201);
  const data = await trainerApi("");
  const source = { kind: "PLAN", planId: data.plan.id, id: data.today.next.id };
  const input = { device, id: randomUUID(), source };
  let run = await trainerApi(executionPath, "POST", input, 201);
  assert.equal(run.snapshot.steps[0].snapshot.category, "WARMUP");
  assert.equal((await trainerApi(executionPath, "POST", input, 201)).id, run.id);
  await api(executionPath + "/" + run.id, "GET", null, 404, alice);
  await trainerApi(executionPath, "POST", { ...input, id: randomUUID() }, 409);
  const draft = await trainerApi("/preview", "POST", { settings: { ...initial, level: "MEDIUM" } });
  await trainerApi("/plans", "POST", startInput({ ...initial, level: "MEDIUM" }, draft), 409);
  const saved = await command(run, "TAKE_OVER", { device: phone });
  assert.equal(saved.epoch, 2);
  await command(saved, "RESUME", { device }, 409);
  run = await command(saved, "RESUME");
  for (const step of run.snapshot.steps) {
    clock += (step.target * 5 + 5) * 1000;
    const seconds = step.snapshot.measurement === "SECONDS" ? step.target : step.target * step.snapshot.tempoSeconds;
    const set = payload(run, "SET", { result: { value: step.target, seconds }, activeSeconds: run.activeSeconds + seconds });
    run = await trainerApi(executionPath + "/" + run.id + "/commands", "POST", set);
    assert.equal((await trainerApi(executionPath + "/" + run.id + "/commands", "POST", set)).revision, run.revision);
    await trainerApi(executionPath + "/" + run.id + "/commands", "POST", { ...set, activeSeconds: set.activeSeconds + 1 }, 409);
  }
  await command(run, "FINISH", {}, 422);
  run = await command(run, "FINISH", { feedback: { effort: "MEDIUM", pain: true, note: "" } });
  assert.equal(run.status, "COMPLETED");
  assert.equal(run.state.adjustment.reason, "PAIN");
  const after = await trainerApi("");
  assert.equal(after.plan.nextSequence, 2);
  assert.equal(after.today.kind, "TRAINED");
  await trainerApi(executionPath, "POST", { ...input, id: randomUUID(), source: { ...source, id: after.sessions[1].id } }, 409);
  const undone = await trainerApi(executionPath + "/" + run.id, "PATCH", { revision: run.revision, undo: true });
  assert.ok(undone.state.adjustment.undone && undone.state.adjustment.restored > 0);
  const report = await trainerApi(executionPath + "/progress?period=WEEK");
  assert.equal(report.count, 1);
  assert.equal(report.week.days, 1);
  assert.equal(report.week.target, 3);
  assert.ok(report.kcalEstimate > 0 && report.exercises.every(row => row.quality.length === 0));
  const energy = await trainerApi(executionPath + "/energy?from=2026-12-14&to=2026-12-14");
  assert.ok(energy[0].estimated && energy[0].kcal === report.kcalEstimate);
});

test("queues a same-day checkpoint after midnight, retains raw AI on edit and removes it from progress after deletion", async () => {
  const source = { kind: "FREE", items: [{ exerciseCode: "squat", variantCode: "chair", sets: 1, target: 3, restSeconds: 5 }] };
  clock = Date.parse("2026-12-15T16:58:00Z");
  let run = await trainerApi(executionPath, "POST", { id: randomUUID(), device, source }, 201);
  assert.equal(run.snapshot.steps[0].ai, true);
  const recordedMs = clock + 6000;
  clock += 3 * 60000;
  await command(run, "SET", { activeSeconds: 6, result: { value: 1, seconds: 3 } }, 409);
  const analysis = { version: "pose-rules-1", count: 1, qualified: 1, adjust: 0, unknown: 0,
    repetitions: [{ startMs: 500, endMs: 1500, quality: "qualified", issues: [] }] };
  await command(run, "SET", { recordedMs, activeSeconds: 6, result: { value: 1, seconds: 3, analysis: { ...analysis, count: 2 } } }, 422);
  run = await command(run, "SET", { recordedMs, activeSeconds: 6, result: { value: 1, seconds: 3, analysis } });
  run = await command(run, "FINISH", { feedback: { pain: false, note: "Fixture" } });
  assert.equal(run.startedOn, "2026-12-15");
  run = await trainerApi(executionPath + "/" + run.id, "PATCH", { revision: run.revision, values: [{ index: 0, value: 2 }] });
  assert.deepEqual(run.state.results[0].analysis, analysis);
  const read = await trainerApi(executionPath + "/progress?period=MONTH");
  assert.equal(read.count, 2);
  assert.equal(read.exercises.find(row => row.quality.length > 0).quality[0].qualified, 1);
  await trainerApi(executionPath + "/" + run.id, "PATCH", { revision: run.revision, remove: true });
  assert.equal((await trainerApi(executionPath + "/progress?period=YEAR")).count, 1);
});

test("syncs a prepared Android workout as an extra session after another device moves the plan", async () => {
  clock = Date.parse("2026-12-16T09:00:00Z");
  const set = await trainerApi("/sets", "POST", { name: "Set offline", items: [
    { exerciseCode: "squat", variantCode: "chair", sets: 1, target: 5, restSeconds: 0 },
  ], dates: [] }, 201);
  const packages = await trainerApi(executionPath + "/offline/preparations", "POST", { device: phone });
  assert.equal(packages.filter(pack => pack.source === "PLAN").length, 3);
  assert.equal(packages.filter(pack => pack.source === "CUSTOM_SET").length, 1);
  const pack = packages[0];
  const startedMs = clock + 1000;
  clock += 5 * 60000;
  const prior = await trainerApi("");
  const next = { ...initial, level: "MEDIUM" };
  const proposal = await trainerApi("/preview", "POST", { settings: next });
  const newPlan = await trainerApi("/plans", "POST", startInput(next, proposal), 201);
  assert.notEqual(newPlan.id, prior.plan.id);
  const live = await trainerApi(executionPath, "POST", { id: randomUUID(), device, source: { kind: "CUSTOM_SET", id: set.id } }, 201);
  const firstMain = pack.snapshot.steps.findIndex(step => step.snapshot.category === "MAIN");
  const commands = pack.snapshot.steps.slice(0, firstMain + 1).map((step, index) => ({
    action: index === firstMain ? "SET" : "SKIP", commandId: randomUUID(), revision: index + 1, cursor: index,
    device: phone, epoch: 1, activeSeconds: (index + 1) * 3, recordedMs: startedMs + (index + 1) * 5000,
    ...(index === firstMain ? { result: { value: 1, seconds: 3 } } : {}),
  }));
  const input = { runId: randomUUID(), preparationId: pack.id, startedMs, device: phone, commands: [
    ...commands, { ...commands.at(-1), action: "FINISH", commandId: randomUUID(), revision: commands.length + 1,
      cursor: commands.length, feedback: { effort: "EASY", pain: false, note: "" } },
  ] };
  const synced = await trainerApi(executionPath + "/offline/sync", "POST", input);
  assert.equal(synced.status, "PARTIAL");
  assert.equal(synced.source, "EXTRA");
  assert.equal(synced.snapshot.convertedFromPlan, true);
  assert.equal((await trainerApi(executionPath + "/offline/sync", "POST", input)).id, synced.id);
  assert.equal((await trainerApi(executionPath)).id, live.id);
  assert.equal((await trainerApi("")).plan.nextSequence, 1);
  await command(live, "CANCEL");
});

test("assesses promotion using raw AI, retains missing measurements and expires recommendations", () => {
  const plan = { id: randomUUID(), level: "BEGINNER", status: "COMPLETED" };
  const step = { exerciseCode: "plank", variantCode: "knees", target: 20, snapshot: {
    category: "MAIN", exerciseName: "Plank", name: "Plank gối", measurement: "SECONDS",
  } };
  const test = { source: "PLAN", startedOn: "2026-12-15", planSessionId: randomUUID(), snapshot: { planId: plan.id, testKind: "FINAL", steps: [step] },
    state: { results: [{ value: 100, analysis: null }] } };
  assert.equal(suggest([test], [plan], "2026-12-16").type, "RETAKE");
  const retry = { ...test, source: "TEST_RETAKE", startedOn: "2026-12-17", state: { results: [{ value: 2, analysis: { count: 24, qualified: 20 } }] } };
  assert.equal(suggest([retry, test], [plan], "2026-12-17").nextLevel, "MEDIUM");
  assert.equal(suggest([retry, test], [plan], "2027-01-01"), null);
  assert.equal(suggest([test], [{ ...plan, status: "ACTIVE" }], "2026-12-16"), null);
});

test("evaluates two-session difficulty and counts weekly distinct days across year boundaries", () => {
  const complete = { source: "PLAN", status: "COMPLETED", activeSeconds: 100,
    snapshot: { steps: [{ target: 5, exerciseCode: "squat", variantCode: "chair", snapshot: { category: "MAIN", measurement: "REPS" } }] },
    state: { feedback: { effort: "EASY" }, results: [{ mode: "NORMAL", value: 5 }] } };
  assert.equal(adjustmentDirection(complete, complete), "RAISE");
  assert.equal(adjustmentDirection({ ...complete, status: "PARTIAL" }, complete), null);
  const hard = { ...complete, state: { ...complete.state, feedback: { effort: "HARD" } } };
  assert.equal(adjustmentDirection(hard, hard), "LOWER");
  assert.equal(adjustmentDirection({ ...hard, state: { ...hard.state, feedback: { pain: true } } }), "PAIN");
  const dates = ["2026-12-21", "2026-12-21", "2026-12-23", "2026-12-28", "2027-01-02", "2027-01-04"];
  const report = summarize(dates.map(startedOn => ({ ...complete, startedOn })),
    ["2026-12-21", "2026-12-28", "2027-01-04"].map(week_start => ({ week_start, target: 2 })), "YEAR", "2027-01-04", "2027-01-04");
  assert.deepEqual(report.week, { days: 1, target: 2, streak: 2 });
  assert.equal(report.chart.length, 12);
  assert.equal(report.chart[0][1], 2);
});
