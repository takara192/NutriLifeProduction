import { test } from "node:test";
import assert from "node:assert/strict";
import { toPayload } from "../src/workout.js";
import { validateDetail } from "../src/api.js";
const catalog = [
  { id: "squat", measurementMode: "REPS" },
  { id: "plank", measurementMode: "DURATION" },
  { id: "walking", measurementMode: "CONTINUOUS_DURATION" },
];
const draft = () => ({
  name: "Test",
  date: "2026-11-23",
  time: "18:00",
  minutes: "30",
  notes: "",
  items: [
    {
      exerciseTypeId: "squat",
      sets: [{ reps: "10", seconds: "", endedEarly: false }],
    },
  ],
});
test("blank reps is not converted to zero; attempted zero requires duration", () => {
  const d = draft();
  d.items[0].sets[0].reps = "";
  assert.throws(() => toPayload(d, catalog), /Nhập số lần/);
  d.items[0].sets[0].reps = "0";
  assert.throws(() => toPayload(d, catalog), /thời lượng/);
  d.items[0].sets[0].seconds = "10";
  assert.equal(toPayload(d, catalog).items[0].sets[0].confirmedReps, 0);
});
test("Vietnam timestamp and known durations remain explicit, continuous activity has no sets", () => {
  const d = draft();
  d.items.push({
    exerciseTypeId: "walking",
    continuousSeconds: "600",
    sets: [],
  });
  const p = toPayload(d, catalog);
  assert.equal(p.startedAt, "2026-11-23T18:00:00+07:00");
  assert.equal(p.items[0].sets[0].recordedDurationSeconds, undefined);
  assert.deepEqual(p.items[1].sets, []);
  d.minutes = "1";
  assert.throws(() => toPayload(d, catalog), /lớn hơn/);
});
test("incomplete response is rejected as a whole instead of silently dropping a set", () => {
  assert.throws(
    () => validateDetail({ id: "w", items: [{ sets: [null] }] }),
    /không đầy đủ/,
  );
});
