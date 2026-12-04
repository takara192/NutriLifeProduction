import { test } from "node:test";
import assert from "node:assert/strict";
import { readWeekly, weeklyCron, scheduleValues, exceptionFor, sessionWhen } from "../src/account-a/models.ts";
test("weekday names and numeric lists both survive editing without becoming a single day", () => {
  assert.deepEqual(readWeekly("30 19 * * TUE,THU"), { clock: "19:30", days: [2, 4] });
  assert.deepEqual(readWeekly("0 20 * * 1,2,3,4,5"), { clock: "20:00", days: [1, 2, 3, 4, 5] });
  assert.deepEqual(readWeekly("0 6 * * 7"), { clock: "06:00", days: [0] });
  assert.equal(weeklyCron("20:00", [5, 1, 2, 3, 4]), "0 20 * * 1,2,3,4,5");
});
test("advanced schedules are preserved instead of silently simplified", () => {
  for (const cron of ["0,30 18 * * MON", "0 8 1 * *", "0 20 * * 1-5", "0 24 * * *", "0 20 * * 8"]) assert.equal(readWeekly(cron), null, cron);
});
test("daily schedule and invalid inputs remain explicit", () => {
  assert.equal(readWeekly("5 7 * * *")?.days.length, 7);
  assert.equal(weeklyCron("07:05", [0, 1, 2, 3, 4, 5, 6]), "5 7 * * *");
  assert.throws(() => weeklyCron("24:00", [1])); assert.throws(() => weeklyCron("19:00", []));
});
test("AI review rejects count mismatch and removes duplicate times before validation", () => {
  assert.deepEqual(scheduleValues("2", ["tue", "thu"], "19:30,19:30"), { sessions_per_week: 2, free_days: ["tue", "thu"], reminder_times: ["19:30"] });
  assert.throws(() => scheduleValues("3", ["tue", "thu"], "19:30"));
  assert.throws(() => scheduleValues("2", ["tue", "thu"], "7:30"));
  assert.throws(() => scheduleValues("0", [], ""));
  assert.equal(scheduleValues("3", ["mon", "wed", "fri"], "").reminder_times.length, 0);
});
test("editing an already moved reminder addresses the original occurrence", () => {
  const item = { rule_id: "rule-a", date: "2026-12-11", time: "20:00", kind: "workout", source: "moved", moved_from: { date: "2026-12-10", time: "19:30" } };
  assert.deepEqual(exceptionFor(item, "move", "2026-12-12", "18:00"), { action: "move", occurrence_date: "2026-12-10", original_time: "19:30", new_date: "2026-12-12", new_time: "18:00" });
  assert.equal(exceptionFor(item, "skip").new_date, null);
  assert.equal(exceptionFor(item, "skip").occurrence_date, "2026-12-10");
});

test("session activity accepts backend ISO timestamps and older epoch timestamps safely", () => {
  const iso = sessionWhen("2026-12-02T12:00:00");
  assert.match(iso, /19:00/);
  assert.equal(sessionWhen(Date.UTC(2026, 11, 2, 12)), iso);
  assert.equal(sessionWhen(Date.UTC(2026, 11, 2, 12) / 1000), iso);
  assert.equal(sessionWhen("not-a-date"), "Chưa ghi nhận");
});
