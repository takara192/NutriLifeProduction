import { test } from "node:test";
import assert from "node:assert/strict";
import { recordToDraft, toPayload, mondayFor } from "../src/workout.js";
import {
  writeWorkspace,
  readWorkspace,
  clearWorkspace,
} from "../src/local-workspace.js";
test("editing preserves identity, original second precision, unknown durations and notes", () => {
  const w = {
    id: "workout",
    name: "Example",
    startedAt: "2020-01-02T11:00:59.000Z",
    endedAt: null,
    recordedDurationSeconds: 1801,
    notes: "notes",
    items: [
      {
        id: "entry",
        exerciseTypeId: "squat",
        notes: "entry note",
        continuousDurationSeconds: null,
        sets: [
          {
            id: "set",
            confirmedReps: 10,
            recordedDurationSeconds: null,
            endedEarly: false,
            notes: "set note",
          },
        ],
      },
    ],
  };
  const p = toPayload(recordToDraft(w), [
    { id: "squat", measurementMode: "REPS" },
  ]);
  assert.equal(p.startedAt, w.startedAt);
  assert.equal(p.recordedDurationSeconds, 1801);
  assert.equal(p.items[0].id, "entry");
  assert.equal(p.items[0].sets[0].id, "set");
  assert.equal(p.items[0].sets[0].notes, "set note");
  assert.equal(p.items[0].sets[0].recordedDurationSeconds, undefined);
});
test("durable workspace isolates accounts and keeps the pending operation unchanged", () => {
  const values = new Map(),
    storage = {
      getItem: (k) => values.get(k),
      setItem: (k, v) => values.set(k, v),
      removeItem: (k) => values.delete(k),
    };
  const snapshot = {
    draft: { name: "incomplete" },
    meta: { draftId: "d1", draftRevision: 2 },
    submission: {
      kind: "complete",
      key: "same-key",
      payload: { name: "fixed" },
    },
  };
  assert.equal(writeWorkspace("alice", snapshot, storage), true);
  assert.deepEqual(
    readWorkspace("alice", storage).submission,
    snapshot.submission,
  );
  assert.equal(readWorkspace("bob", storage), null);
  clearWorkspace("alice", storage);
  assert.equal(readWorkspace("alice", storage), null);
  assert.equal(
    writeWorkspace("alice", snapshot, {
      setItem() {
        throw Error("quota");
      },
    }),
    false,
  );
});
test("Vietnam weeks start on Monday including Sunday and year boundaries", () => {
  assert.equal(mondayFor("2026-11-29"), "2026-11-23");
  assert.equal(mondayFor("2027-01-01"), "2026-12-28");
});
