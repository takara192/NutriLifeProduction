import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openStore } from "../src/store.js";
import { createApp } from "../src/app.js";

let store, server, url;
const body = () => ({
  name: "Tập tại nhà",
  startedAt: "2026-11-23T18:00:00+07:00",
  recordedDurationSeconds: 1800,
  items: [
    {
      exerciseTypeId: "squat",
      sets: [10, 10, 8].map((confirmedReps) => ({ confirmedReps })),
    },
    {
      exerciseTypeId: "push_up",
      sets: [8, 6].map((confirmedReps) => ({ confirmedReps })),
    },
  ],
});
const call = async (
  path,
  { user = "alice", key, body: payload, raw, ...options } = {},
) => {
  const response = await fetch(url + "/api/v1" + path, {
    ...options,
    headers: {
      ...(user ? { Authorization: `Bearer ${user}` } : {}),
      ...(key ? { "Idempotency-Key": key } : {}),
      ...(payload || raw ? { "Content-Type": "application/json" } : {}),
    },
    body: raw ?? (payload ? JSON.stringify(payload) : undefined),
  });
  return { status: response.status, json: await response.json() };
};
before(async () => {
  store = openStore(":memory:");
  const app = createApp({
    store,
    resolveUser: (req) =>
      ["alice", "bob"].includes(req.get("Authorization")?.slice(7))
        ? { id: req.get("Authorization").slice(7) }
        : null,
    cursorSecret: "test-secret",
    now: () => Date.parse("2026-11-28T12:00:00Z"),
  });
  server = app.listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(async () => {
  await new Promise((r) => server.close(r));
  store.close();
});

test("requires identity; returns six measured exercise types, no fake camera", async () => {
  assert.equal((await call("/exercise-types", { user: null })).status, 401);
  const result = await call("/exercise-types");
  assert.equal(result.status, 200);
  assert.equal(result.json.data.length, 9);
  assert.deepEqual(result.json.data.filter(e => e.cameraAvailable).map(e => e.code).sort(), ["glute_bridge", "jumping_jack", "lunge", "plank", "push_up", "squat"]);
});
test("atomic creation, stable ordering/snapshots, per-exercise totals and private ownership", async () => {
  const saved = await call("/workouts", {
    method: "POST",
    key: "create-home",
    body: body(),
  });
  assert.equal(saved.status, 201);
  const w = saved.json.data;
  assert.deepEqual(w.overview, {
    exerciseEntryCount: 2,
    exerciseTypeCount: 2,
    confirmedSetCount: 5,
  });
  assert.equal(w.endedAt, null);
  assert.equal(w.items[0].totals.confirmedReps, 28);
  assert.equal(w.items[1].totals.confirmedReps, 14);
  assert.deepEqual(
    w.items[0].sets.map((s) => s.confirmedReps),
    [10, 10, 8],
  );
  assert.equal(w.startedAt, "2026-11-23T11:00:00.000Z");
  assert.equal("userId" in w, false);
  assert.equal("creationPayloadHash" in w, false);
  assert.equal((await call("/workouts/" + w.id, { user: "bob" })).status, 404);
  assert.equal((await call("/workouts/" + w.id)).json.data.id, w.id);
});
test("same operation retried concurrently produces one row; changed content conflicts; owner scopes key", async () => {
  const replies = await Promise.all(
    Array.from({ length: 5 }, () =>
      call("/workouts", {
        method: "POST",
        key: "concurrent-key",
        body: body(),
      }),
    ),
  );
  assert.equal(replies.filter((r) => r.status === 201).length, 1);
  assert.equal(replies.filter((r) => r.status === 200).length, 4);
  assert.equal(new Set(replies.map((r) => r.json.data.id)).size, 1);
  const changed = body();
  changed.name = "Changed";
  assert.equal(
    (
      await call("/workouts", {
        method: "POST",
        key: "concurrent-key",
        body: changed,
      })
    ).status,
    409,
  );
  assert.equal(
    (
      await call("/workouts", {
        method: "POST",
        user: "bob",
        key: "concurrent-key",
        body: body(),
      })
    ).status,
    201,
  );
});
test("duration, continuous activity, repeated exercise, and attempted zero reps are preserved", async () => {
  const w = body();
  w.items = [
    {
      exerciseTypeId: "plank",
      sets: [{ recordedDurationSeconds: 30 }, { recordedDurationSeconds: 45 }],
    },
    { exerciseTypeId: "walking", continuousDurationSeconds: 600, sets: [] },
    {
      exerciseTypeId: "squat",
      sets: [
        { confirmedReps: 0, recordedDurationSeconds: 10, endedEarly: true },
      ],
    },
    { exerciseTypeId: "squat", sets: [{ confirmedReps: 2 }] },
  ];
  const r = await call("/workouts", {
    method: "POST",
    key: "mixed-activity",
    body: w,
  });
  assert.equal(r.status, 201);
  assert.equal(r.json.data.items[1].sets.length, 0);
  assert.equal(r.json.data.items[0].totals.recordedDurationSeconds, 75);
  assert.equal(r.json.data.items[2].sets[0].confirmedReps, 0);
  assert.equal(r.json.data.overview.exerciseEntryCount, 4);
});
test("invalid last set never saves partial workout; protected fields and malformed JSON rejected", async () => {
  const count = () =>
    store.db.prepare("SELECT count(*) n FROM workouts").get().n;
  const before = count();
  const w = body();
  w.items[1].sets[1].confirmedReps = -1;
  const r = await call("/workouts", {
    method: "POST",
    key: "invalid-last-set",
    body: w,
  });
  assert.equal(r.status, 422);
  assert.ok(r.json.error.fields["items[1].sets[1].confirmedReps"]);
  assert.equal(count(), before);
  const forged = body();
  forged.userId = "bob";
  assert.equal(
    (
      await call("/workouts", {
        method: "POST",
        key: "forged-owner",
        body: forged,
      })
    ).status,
    422,
  );
  assert.equal(
    (
      await call("/workouts", {
        method: "POST",
        key: "malformed",
        raw: "{broken",
      })
    ).status,
    400,
  );
});
test("database failure after parent insertion rolls back all levels", async () => {
  const before = store.db.prepare("SELECT count(*) n FROM workouts").get().n;
  store.db.exec(
    "CREATE TRIGGER reject_test_set BEFORE INSERT ON workout_sets WHEN NEW.reps=999 BEGIN SELECT RAISE(ABORT, 'test failure'); END;",
  );
  try {
    const w = body();
    w.items[1].sets[1].confirmedReps = 999;
    assert.equal(
      (await call("/workouts", { method: "POST", key: "db-rollback", body: w }))
        .status,
      500,
    );
    assert.equal(
      store.db.prepare("SELECT count(*) n FROM workouts").get().n,
      before,
    );
    assert.equal(
      store.db
        .prepare(
          "SELECT count(*) n FROM workout_exercises e LEFT JOIN workouts w ON w.id=e.workout_id WHERE w.id IS NULL",
        )
        .get().n,
      0,
    );
  } finally {
    store.db.exec("DROP TRIGGER reject_test_set");
  }
});
test("rejects contradictory measurement, blank/zero, overflow duration, impossible dates and future times", async () => {
  const mutations = [
    (w) => {
      w.items[0].sets[0].confirmedReps = 0;
    },
    (w) => {
      w.items[0].sets[0].confirmedReps = null;
    },
    (w) => {
      w.items[0].sets[0].recordedDurationSeconds = 1801;
    },
    (w) => {
      w.items[0] = {
        exerciseTypeId: "walking",
        continuousDurationSeconds: 20,
        sets: [{ confirmedReps: 1 }],
      };
    },
    (w) => {
      w.items[0] = {
        exerciseTypeId: "plank",
        sets: [{ confirmedReps: 0, recordedDurationSeconds: 10 }],
      };
    },
    (w) => {
      w.startedAt = "2026-02-30T10:00:00+07:00";
    },
    (w) => {
      w.startedAt = "2027-01-01T10:00:00+07:00";
    },
    (w) => {
      w.endedAt = "2026-11-23T18:01:00+07:00";
    },
  ];
  for (let i = 0; i < mutations.length; i++) {
    const w = body();
    mutations[i](w);
    assert.equal(
      (
        await call("/workouts", {
          method: "POST",
          key: "bad-value-" + i,
          body: w,
        })
      ).status,
      422,
      "case " + i,
    );
  }
});
test("stable cursor pagination at equal timestamps binds owner/filter/limit; tamper rejected", async () => {
  let cursor = null,
    ids = [];
  do {
    const r = await call(
      "/workouts?limit=2" +
        (cursor ? "&cursor=" + encodeURIComponent(cursor) : ""),
    );
    assert.equal(r.status, 200);
    ids.push(...r.json.data.items.map((w) => w.id));
    cursor = r.json.data.nextCursor;
    if (cursor) {
      assert.equal(
        (
          await call("/workouts?limit=2&cursor=" + encodeURIComponent(cursor), {
            user: "bob",
          })
        ).status,
        422,
      );
    }
  } while (cursor);
  assert.equal(ids.length, new Set(ids).size);
  assert.equal(
    ids.length,
    store.db
      .prepare("SELECT count(*) n FROM workouts WHERE user_id='alice'")
      .get().n,
  );
  assert.equal(
    (await call("/workouts?limit=2&cursor=bad.signature")).status,
    422,
  );
  assert.equal((await call("/workouts?from=2026-11-01")).status, 422);
});
test("Vietnam half-open date range assigns overnight session by its start", async () => {
  const w = body();
  w.startedAt = "2026-11-22T23:50:00+07:00";
  w.endedAt = "2026-11-23T00:20:00+07:00";
  const saved = await call("/workouts", {
    method: "POST",
    key: "overnight-session",
    body: w,
  });
  assert.equal(saved.status, 201);
  const before = await call("/workouts?from=2026-11-22&to=2026-11-23");
  assert.ok(before.json.data.items.some((x) => x.id === saved.json.data.id));
  const after = await call("/workouts?from=2026-11-23&to=2026-11-24");
  assert.ok(!after.json.data.items.some((x) => x.id === saved.json.data.id));
});
test("file storage and request keys survive database reopen", () => {
  const dir = mkdtempSync(join(tmpdir(), "nutrimate-m1-")),
    path = join(dir, "test.sqlite");
  try {
    let s = openStore(path);
    const normalized = {
      name: "Saved",
      startedAt: "2026-11-23T11:00:00.000Z",
      endedAt: null,
      recordedDurationSeconds: 20,
      notes: null,
      items: [
        {
          exerciseTypeId: "walking",
          measurementMode: "CONTINUOUS_DURATION",
          continuousDurationSeconds: 20,
          notes: null,
          sets: [],
        },
      ],
    };
    const id = s.create("alice", "persistent-key", "same-hash", normalized).data
      .id;
    s.close();
    s = openStore(path);
    try {
      assert.equal(s.detail("alice", id).name, "Saved");
      assert.equal(
        s.create("alice", "persistent-key", "same-hash", normalized).data.id,
        id,
      );
    } finally {
      s.close();
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
