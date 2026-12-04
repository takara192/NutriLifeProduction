import knex from "knex";
import { importLegacy } from "../../db/import-legacy.mjs";
import { testDatabaseConfig } from "../../test/helpers/mysql.js";
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openTestStore } from "./mysql-fixture.js";
import { createApp } from "../src/app.js";
let store, server, url;
const workout = (name = "M2 sample", date = "2026-11-23T18:00:00+07:00") => ({
  name,
  startedAt: date,
  recordedDurationSeconds: 1800,
  items: [
    {
      exerciseTypeId: "squat",
      sets: [{ confirmedReps: 10 }, { confirmedReps: 8 }],
    },
  ],
});
const form = () => ({
  name: "Nháp chưa đủ",
  date: "2026-11-23",
  time: "18:00",
  minutes: "",
  notes: "",
  items: [
    {
      exerciseTypeId: "squat",
      continuousSeconds: "",
      sets: [{ reps: "", seconds: "", endedEarly: false }],
    },
  ],
});
async function call(
  path,
  { user = "alice", method = "GET", body, key, revision } = {},
) {
  const response = await fetch(url + "/api/v1" + path, {
    method,
    headers: {
      Authorization: "Bearer " + user,
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(revision !== undefined ? { "If-Match": '"' + revision + '"' } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: response.status, ...(await response.json()) };
}
const create = async (name, date) => {
  const r = await call("/workouts", {
    method: "POST",
    body: workout(name, date),
    key: randomUUID(),
  });
  assert.equal(r.status, 201);
  return r.data;
};
const editBody = (w) => ({
  name: w.name,
  startedAt: w.startedAt,
  endedAt: w.endedAt,
  recordedDurationSeconds: w.recordedDurationSeconds,
  notes: w.notes,
  items: w.items.map((i) => ({
    id: i.id,
    exerciseTypeId: i.exerciseTypeId,
    sets: i.sets.map((s) => ({
      id: s.id,
      confirmedReps: s.confirmedReps,
      recordedDurationSeconds: s.recordedDurationSeconds,
      endedEarly: s.endedEarly,
      notes: s.notes,
    })),
  })),
});
before(async () => {
  store = await openTestStore();
  server = createApp({
    store,
    resolveUser: (req) => ({ id: req.get("Authorization").slice(7) }),
    cursorSecret: "test-secret",
    now: () => Date.parse("2026-11-28T12:00:00Z"),
  }).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  url = "http://127.0.0.1:" + server.address().port;
});
after(async () => {
  await new Promise((r) => server.close(r));
  await store.close();
});
test("editing preserves IDs, increments revision, blocks stale writes, and replays the same edit", async () => {
  const w = await create("Edit me"),
    body = editBody(w),
    key = randomUUID();
  body.items[0].sets[0].confirmedReps = 12;
  const saved = await call("/workouts/" + w.id, {
    method: "PUT",
    body,
    key,
    revision: 1,
  });
  assert.equal(saved.status, 200);
  assert.equal(saved.data.revision, 2);
  assert.equal(saved.data.items[0].id, w.items[0].id);
  assert.equal(saved.data.items[0].sets[0].id, w.items[0].sets[0].id);
  assert.equal(
    (await call("/workouts/" + w.id, { method: "PUT", body, key, revision: 1 }))
      .meta.replayed,
    true,
  );
  assert.equal(
    (
      await call("/workouts/" + w.id, {
        method: "PUT",
        body,
        key: randomUUID(),
        revision: 1,
      })
    ).error.code,
    "REVISION_CONFLICT",
  );
  assert.equal(
    (
      await call("/workouts/" + w.id, {
        method: "PUT",
        body,
        key: randomUUID(),
      })
    ).status,
    428,
  );
  assert.equal(
    (
      await call("/workouts/" + w.id, {
        user: "bob",
        method: "PUT",
        body,
        key: randomUUID(),
        revision: 2,
      })
    ).status,
    404,
  );
});
test("foreign child IDs and database failure cannot partially overwrite a workout", async () => {
  const w = await create("Atomic edit"),
    other = await create("Other"),
    body = editBody(w);
  body.items[0].sets[0].id = other.items[0].sets[0].id;
  assert.equal(
    (
      await call("/workouts/" + w.id, {
        method: "PUT",
        body,
        key: randomUUID(),
        revision: 1,
      })
    ).status,
    422,
  );
  const safe = editBody(w);
  safe.items[0].sets[0].confirmedReps = 999;
  await store.db.exec(
    "CREATE TRIGGER edit_failure BEFORE INSERT ON workout_sets FOR EACH ROW BEGIN IF NEW.reps=999 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='test failure'; END IF; END",
  );
  try {
    assert.equal(
      (
        await call("/workouts/" + w.id, {
          method: "PUT",
          body: safe,
          key: randomUUID(),
          revision: 1,
        })
      ).status,
      500,
    );
  } finally {
    await store.db.exec("DROP TRIGGER edit_failure");
  }
  const current = (await call("/workouts/" + w.id)).data;
  assert.equal(current.revision, 1);
  assert.equal(current.items[0].sets[0].confirmedReps, 10);
});
test("weekly report counts sessions, excludes drafts, and recomputes both weeks after edit/delete", async () => {
  const names = ["Week one", "Week two", "Week three"];
  const saved = [];
  for (const [i, name] of names.entries())
    saved.push(await create(name, `2026-10-${19 + i}T18:00:00+07:00`));
  let report = await call("/reports/workouts/weekly?weekStart=2026-10-19");
  assert.equal(report.data.workoutCount, 3);
  assert.equal(report.data.recordedDurationSeconds, 5400);
  assert.equal(report.data.recordedDayCount, 3);
  assert.equal(report.data.days[6].dataStatus, "NO_RECORDS");
  const body = editBody(saved[0]);
  body.startedAt = "2026-10-26T18:00:00+07:00";
  body.recordedDurationSeconds = 1200;
  assert.equal(
    (
      await call("/workouts/" + saved[0].id, {
        method: "PUT",
        body,
        key: randomUUID(),
        revision: 1,
      })
    ).status,
    200,
  );
  assert.equal(
    (await call("/reports/workouts/weekly?weekStart=2026-10-19")).data
      .workoutCount,
    2,
  );
  assert.equal(
    (await call("/reports/workouts/weekly?weekStart=2026-10-26")).data
      .recordedDurationSeconds,
    1200,
  );
  const key = randomUUID(),
    r = await call("/workouts/" + saved[1].id, {
      method: "DELETE",
      key,
      revision: 1,
    });
  assert.equal(r.status, 200);
  assert.equal(
    (
      await call("/workouts/" + saved[1].id, {
        method: "DELETE",
        key,
        revision: 1,
      })
    ).meta.replayed,
    true,
  );
  assert.equal((await call("/workouts/" + saved[1].id)).status, 410);
  assert.equal(
    (await call("/workouts/" + saved[1].id, { user: "bob" })).status,
    404,
  );
  assert.equal(
    (await call("/reports/workouts/weekly?weekStart=2026-10-19")).data
      .workoutCount,
    1,
  );
  assert.equal(
    (
      await call("/reports/workouts/weekly?weekStart=2026-10-19", {
        user: "bob",
      })
    ).data.workoutCount,
    0,
  );
  assert.equal(
    (await call("/reports/workouts/weekly?weekStart=2026-10-20")).status,
    422,
  );
});
test("deletion tombstone prevents a delayed original creation POST from resurrecting data", async () => {
  const key = randomUUID(),
    body = workout("No resurrection");
  const w = (await call("/workouts", { method: "POST", key, body })).data;
  await call("/workouts/" + w.id, {
    method: "DELETE",
    key: randomUUID(),
    revision: 1,
  });
  assert.equal(
    (await call("/workouts", { method: "POST", key, body })).status,
    410,
  );
  assert.equal(
    (await store.db
      .prepare("SELECT CAST(COUNT(*) AS DOUBLE) n FROM workout_exercises WHERE workout_id=?")
      .get(w.id)).n,
    0,
  );
});
test("partial draft persists, conflicts across devices, finalizes exactly once and is owner scoped", async () => {
  const id = randomUUID(),
    path = "/workout-drafts/" + id,
    key = randomUUID();
  const initial = await call(path, {
    method: "PUT",
    revision: 0,
    key,
    body: { form: form() },
  });
  assert.equal(initial.status, 200);
  assert.equal(initial.data.revision, 1);
  assert.equal(
    (
      await call(path, {
        method: "PUT",
        revision: 0,
        key,
        body: { form: form() },
      })
    ).meta.replayed,
    true,
  );
  assert.equal((await call(path, { user: "bob" })).status, 404);
  assert.equal(
    (
      await call(path, {
        method: "PUT",
        revision: 0,
        key: randomUUID(),
        body: { form: form() },
      })
    ).error.code,
    "REVISION_CONFLICT",
  );
  const completeKey = randomUUID(),
    payload = workout("Completed draft");
  const replies = await Promise.all(
    [1, 2].map(() =>
      call(path + "/complete", {
        method: "POST",
        revision: 1,
        key: completeKey,
        body: payload,
      }),
    ),
  );
  assert.deepEqual(replies.map((r) => r.status).sort(), [200, 201]);
  assert.equal(replies[0].data.id, replies[1].data.id);
  assert.equal((await call(path)).status, 410);
  assert.equal(
    (
      await call(path + "/complete", {
        method: "POST",
        revision: 1,
        key: randomUUID(),
        body: payload,
      })
    ).status,
    410,
  );
  assert.equal(
    (await call("/workout-drafts")).data.some((d) => d.id === id),
    false,
  );
});
test("draft completion is atomic even if a late set fails; deleting drafts is retry safe", async () => {
  const id = randomUUID(),
    path = "/workout-drafts/" + id;
  await call(path, {
    method: "PUT",
    revision: 0,
    key: randomUUID(),
    body: { form: form() },
  });
  const body = workout();
  body.items[0].sets[1].confirmedReps = 999;
  await store.db.exec(
    "CREATE TRIGGER complete_failure BEFORE INSERT ON workout_sets FOR EACH ROW BEGIN IF NEW.reps=999 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='test failure'; END IF; END",
  );
  try {
    assert.equal(
      (
        await call(path + "/complete", {
          method: "POST",
          revision: 1,
          key: randomUUID(),
          body,
        })
      ).status,
      500,
    );
  } finally {
    await store.db.exec("DROP TRIGGER complete_failure");
  }
  assert.equal((await call(path)).data.revision, 1);
  const key = randomUUID();
  assert.equal(
    (await call(path, { method: "DELETE", key, revision: 1 })).status,
    200,
  );
  assert.equal(
    (await call(path, { method: "DELETE", key, revision: 1 })).meta.replayed,
    true,
  );
});
test("name and exercise filters match entire sessions once and cursor is filter bound", async () => {
  const w = await create("ĐẠP thử bộ lọc");
  let body = editBody(w);
  body.items.push({ exerciseTypeId: "squat", sets: [{ confirmedReps: 2 }] });
  await call("/workouts/" + w.id, {
    method: "PUT",
    key: randomUUID(),
    revision: 1,
    body,
  });
  const page = await call(
    "/workouts?q=" + encodeURIComponent("đạp") + "&exerciseTypeId=squat",
  );
  assert.equal(page.data.items.length, 1);
  assert.equal(page.data.items[0].id, w.id);
  const first = await call("/workouts?limit=1&exerciseTypeId=squat");
  assert.ok(first.data.nextCursor);
  assert.equal(
    (
      await call(
        "/workouts?limit=1&cursor=" + encodeURIComponent(first.data.nextCursor),
      )
    ).status,
    422,
  );
  const alice = (await call("/workout-context")).data.storageScope,
    bob = (await call("/workout-context", { user: "bob" })).data.storageScope;
  assert.notEqual(alice, bob);
  assert.equal(alice, (await call("/workout-context")).data.storageScope);
});

test("closing a draft clears saved form receipts and cannot expose or revive the old form", async () => {
  const id = randomUUID(),
    path = "/workout-drafts/" + id,
    key = randomUUID(),
    body = { form: form() };
  await call(path, { method: "PUT", revision: 0, key, body });
  await call(path, { method: "DELETE", revision: 1, key: randomUUID() });
  assert.equal(
    (await call(path, { method: "PUT", revision: 0, key, body })).status,
    410,
  );
  const receipts = await store.db
    .prepare(
      "SELECT response_json FROM mutation_receipts WHERE target_id=? AND operation='draft-save'",
    )
    .all(id);
  assert.ok(receipts.every((r) => !r.response_json.includes("Nháp chưa đủ")));
  assert.equal(
    (await call(path, { method: "PUT", revision: 0, key: randomUUID(), body }))
      .status,
    410,
  );
});
test("overnight Sunday session stays in its start week and day", async () => {
  const before = (await call("/reports/workouts/weekly?weekStart=2026-11-23"))
    .data.workoutCount;
  const body = workout("Overnight report", "2026-11-22T23:50:00+07:00");
  body.endedAt = "2026-11-23T00:20:00+07:00";
  assert.equal(
    (await call("/workouts", { method: "POST", key: randomUUID(), body }))
      .status,
    201,
  );
  const report = (await call("/reports/workouts/weekly?weekStart=2026-11-16"))
    .data;
  assert.equal(report.days[6].date, "2026-11-22");
  assert.equal(report.days[6].workoutCount, 1);
  assert.equal(
    (await call("/reports/workouts/weekly?weekStart=2026-11-23")).data
      .workoutCount,
    before,
  );
});
test("imports a version-one workout backup with IDs and creation receipts intact", async () => {
  const folder = mkdtempSync(join(tmpdir(), "nutrimate-workout-backup-"));
  const path = join(folder, "fixture.sqlite");
  const legacy = new DatabaseSync(path);
  legacy.exec(`CREATE TABLE exercise_types(id TEXT PRIMARY KEY,code TEXT UNIQUE,name TEXT,measurement_mode TEXT,instructions TEXT,is_active INTEGER DEFAULT 1);
    CREATE TABLE workouts(id TEXT PRIMARY KEY,user_id TEXT,name TEXT,started_at TEXT,ended_at TEXT,duration_seconds INTEGER,notes TEXT,request_key TEXT,payload_hash TEXT,created_at TEXT,UNIQUE(user_id,request_key));
    CREATE TABLE workout_exercises(id TEXT PRIMARY KEY,workout_id TEXT,exercise_type_id TEXT,position INTEGER,code_snapshot TEXT,name_snapshot TEXT,mode_snapshot TEXT,continuous_seconds INTEGER,notes TEXT);
    CREATE TABLE workout_sets(id TEXT PRIMARY KEY,workout_exercise_id TEXT,position INTEGER,reps INTEGER,duration_seconds INTEGER,ended_early INTEGER,notes TEXT);
    INSERT INTO exercise_types VALUES('squat','squat','Squat','REPS','',1);
    INSERT INTO workouts VALUES('legacy-workout','alice','Before M2','2020-01-01T11:00:00.000Z',NULL,1800,NULL,'legacy-key','legacy-hash','2020-01-01T12:00:00.000Z');
    INSERT INTO workout_exercises VALUES('legacy-entry','legacy-workout','squat',1,'squat','Squat','REPS',NULL,NULL);
    INSERT INTO workout_sets VALUES('legacy-set','legacy-entry',1,10,NULL,0,NULL);
    PRAGMA user_version=1;`);
  legacy.close();
  const isolated = await openTestStore();
  const connection = knex(testDatabaseConfig());
  try {
    assert.equal((await importLegacy(connection, { workout: path })).workouts, 1);
    const w = await isolated.detail("alice", "legacy-workout");
    assert.equal(w.items[0].sets[0].id, "legacy-set");
    assert.equal(w.revision, 1);
    assert.equal(w.updatedAt, w.createdAt);
    assert.equal((await isolated.create("alice", "legacy-key", "legacy-hash", {})).data.id, "legacy-workout");
    await assert.rejects(importLegacy(connection, { workout: path }), /already contains workouts/);
  } finally {
    await connection.destroy();
    await isolated.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
