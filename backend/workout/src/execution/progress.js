import { randomUUID } from "node:crypto";
import { addDays, monday, snapshotLookup } from "../planning/rules.js";
import { runConflict, testResult } from "./rules.js";

const parse = value => typeof value === "string" ? JSON.parse(value) : value;
const reached = run => run.status === "COMPLETED" && run.snapshot.steps.every((step, index) =>
  step.snapshot.category !== "MAIN" || run.state.results[index]?.value >= step.target);

export function adjustmentDirection(current, previous) {
  if (current.state.feedback?.pain) return "PAIN";
  const effort = current.state.feedback?.effort;
  if (!previous || previous.state.feedback?.effort !== effort) return null;
  if (effort === "HARD") return "LOWER";
  return effort === "EASY" && reached(current) && reached(previous) ? "RAISE" : null;
}

export async function adjust(db, user, run, library) {
  const { planId, sequence } = run.snapshot;
  if (run.snapshot.testKind) return null;
  const prior = await db.prepare("SELECT r.state,r.snapshot,r.status FROM workout_runs r JOIN workout_plan_sessions s ON s.id=r.plan_session_id WHERE r.user_id=? AND r.source='PLAN' AND s.plan_id=? AND s.seq_no=? AND r.status IN ('COMPLETED','PARTIAL') AND r.deleted_at IS NULL")
    .get(user, planId, sequence - 1);
  const reason = adjustmentDirection(run, prior && { ...prior, state: parse(prior.state), snapshot: parse(prior.snapshot) });
  if (!reason) return null;
  const direction = reason === "RAISE" ? "RAISE" : "LOWER";
  const previous = await db.prepare("SELECT sequence_no,changes FROM workout_adjustments WHERE plan_id=? AND direction=? AND undone_at IS NULL ORDER BY sequence_no DESC").all(planId, direction);
  if (reason !== "PAIN" && previous[0]?.sequence_no >= sequence - 2) return null;
  const rows = await db.prepare("SELECT i.*,s.seq_no FROM workout_plan_items i JOIN workout_plan_sessions s ON s.id=i.plan_session_id WHERE s.plan_id=? AND s.status='PENDING' AND s.test_kind IS NULL ORDER BY s.seq_no,i.position").all(planId);
  const catalog = [...snapshotLookup(await library.exercises(false)).values()];
  const reduced = new Set(previous.flatMap(row => parse(row.changes).map(change => change.exercise)));
  const changes = [];
  for (const row of rows) {
    const snapshot = parse(row.snapshot);
    if (snapshot.category !== "MAIN") continue;
    const before = { target: row.target, sets: row.sets, rest: row.rest_seconds, variant: row.variant_code, snapshot };
    const after = { ...before };
    const seconds = snapshot.measurement === "SECONDS";
    if (direction === "RAISE") {
      after.target = Math.min(seconds ? 300 : 100, Math.max(row.target + (seconds ? 5 : 1), Math.ceil(row.target * 1.1)));
    } else if (reduced.has(row.exercise_code)) {
      const easier = catalog.filter(item => item.exerciseCode === row.exercise_code && item.measurement === snapshot.measurement &&
        item.counting === snapshot.counting && item.difficulty < snapshot.difficulty).sort((a, b) => b.difficulty - a.difficulty)[0];
      if (easier) {
        after.variant = easier.code;
        after.snapshot = easier;
      } else after.sets = Math.max(1, after.sets - 1);
    } else after.target = Math.min(row.target, Math.max(seconds ? 10 : 3, Math.floor(row.target * 0.8)));
    if (reason === "PAIN" && row.seq_no === sequence + 1) after.rest = Math.min(600, after.rest + 30);
    if (JSON.stringify(before) === JSON.stringify(after)) continue;
    const change = { session: row.plan_session_id, format: row.format, key: row.item_key, exercise: row.exercise_code, before, after };
    await apply(db, change, after);
    changes.push(change);
  }
  if (!changes.length) return null;
  const id = randomUUID();
  await db.prepare("INSERT INTO workout_adjustments (id,run_id,plan_id,sequence_no,direction,changes) VALUES (?,?,?,?,?,?)")
    .run(id, run.id, planId, sequence, direction, JSON.stringify(changes));
  await db.prepare("UPDATE workout_plans SET version=version+1 WHERE id=?").run(planId);
  return { id, direction, reason, changes: changes.slice(0, 3).map(change => ({
    name: change.after.snapshot.exerciseName, before: change.before.target, after: change.after.target,
  })), suggestLower: direction === "LOWER" && previous.length >= 2 };
}

function apply(db, change, value) {
  return db.prepare("UPDATE workout_plan_items SET target=?,sets=?,rest_seconds=?,variant_code=?,snapshot=? WHERE plan_session_id=? AND format=? AND item_key=?")
    .run(value.target, value.sets, value.rest, value.variant, JSON.stringify(value.snapshot), change.session, change.format, change.key);
}

export async function undo(db, user, run) {
  const adjustment = await db.prepare("SELECT a.* FROM workout_adjustments a JOIN workout_plans p ON p.id=a.plan_id WHERE a.run_id=? AND p.user_id=? AND p.status='ACTIVE' AND a.undone_at IS NULL").get(run.id, user);
  if (!adjustment) throw runConflict("Điều chỉnh này không còn hoàn tác được.");
  let restored = 0;
  const changes = parse(adjustment.changes);
  for (const change of changes) {
    const row = await db.prepare("SELECT i.* FROM workout_plan_items i JOIN workout_plan_sessions s ON s.id=i.plan_session_id WHERE i.plan_session_id=? AND i.format=? AND i.item_key=? AND s.status='PENDING' AND NOT EXISTS(SELECT 1 FROM workout_runs r WHERE r.plan_session_id=s.id AND r.status='IN_PROGRESS')")
      .get(change.session, change.format, change.key);
    const expected = change.after;
    if (row && row.target === expected.target && row.sets === expected.sets && row.rest_seconds === expected.rest && row.variant_code === expected.variant) {
      await apply(db, change, change.before);
      restored++;
    }
  }
  await db.prepare("UPDATE workout_adjustments SET undone_at=UTC_TIMESTAMP(3) WHERE id=?").run(adjustment.id);
  await db.prepare("UPDATE workout_plans SET version=version+1 WHERE id=?").run(adjustment.plan_id);
  run.state.adjustment = { ...run.state.adjustment, undone: true, restored, skipped: changes.length - restored };
}

const round = amount => Math.round(amount * 10) / 10;
export function summarize(runs, targets, period, date, today, defaultTarget) {
  const first = period === "WEEK" ? monday(date) : period === "MONTH" ? date.slice(0, 7) + "-01" : date.slice(0, 4) + "-01-01";
  const last = period === "WEEK" ? addDays(first, 6) : new Date(Date.UTC(+first.slice(0, 4), period === "MONTH" ? +first.slice(5, 7) : 12, 0)).toISOString().slice(0, 10);
  const selection = runs.filter(run => run.startedOn >= first && run.startedOn <= last);
  const exercise = new Map();
  const charts = new Map();
  const tests = [];
  for (const run of selection) {
    const slot = period === "WEEK" ? run.startedOn : period === "MONTH" ? monday(run.startedOn) : run.startedOn.slice(0, 7);
    charts.set(slot, (charts.get(slot) ?? 0) + 1);
    const test = testResult(run);
    if (test) tests.push({ id: run.id, date: run.startedOn, title: run.snapshot.title, items: test.map(item => {
      const previous = runs.find(row => row.startedMs < run.startedMs && testResult(row)?.some(entry => entry.key === item.key && entry.measured != null));
      const prior = previous && testResult(previous).find(entry => entry.key === item.key);
      return { ...item, previousMeasured: prior?.measured ?? null };
    }) });
    run.state.results.forEach((result, index) => {
      if (result.mode === "SKIPPED") return;
      const step = run.snapshot.steps[index];
      const unit = step.snapshot.measurement;
      const key = [step.exerciseCode, step.variantCode, unit].join("/");
      const item = exercise.get(key) ?? { key, name: step.snapshot.exerciseName, variant: step.snapshot.name, unit,
        confirmed: 0, best: 0, quality: [], faults: {} };
      item.confirmed += result.value;
      item.best = Math.max(item.best, result.value);
      if (result.analysis) {
        const a = result.analysis;
        const week = monday(run.startedOn);
        const point = item.quality.find(entry => entry.week === week && entry.version === a.version);
        if (point) {
          point.qualified += a.qualified;
          point.observed += a.qualified + a.adjust;
        } else item.quality.push({ week, version: a.version, qualified: a.qualified, observed: a.qualified + a.adjust });
        for (const rep of a.repetitions) for (const fault of rep.issues) item.faults[fault] = (item.faults[fault] ?? 0) + 1;
      }
      exercise.set(key, item);
    });
  }
  const goal = new Map(targets.map(row => [row.week_start, row.target]));
  const days = new Map([...Map.groupBy(runs, run => monday(run.startedOn))].map(([week, rows]) => [week, new Set(rows.map(row => row.startedOn)).size]));
  const week = monday(today);
  const target = goal.get(week) ?? defaultTarget ?? null;
  let streak = target && (days.get(week) ?? 0) >= target ? 1 : 0;
  for (let cursor = addDays(week, -7); goal.has(cursor) && (days.get(cursor) ?? 0) >= goal.get(cursor); cursor = addDays(cursor, -7)) streak++;
  const estimates = selection.flatMap(run => run.state.kcalEstimate == null ? [] : [run.state.kcalEstimate]);
  const slots = period === "YEAR" ? Array.from({ length: 12 }, (_, index) => date.slice(0, 4) + "-" + String(index + 1).padStart(2, "0")) : [];
  if (period !== "YEAR") {
    for (let cursor = period === "MONTH" ? monday(first) : first; cursor <= last; cursor = addDays(cursor, period === "MONTH" ? 7 : 1)) slots.push(cursor);
  }
  return { first, last, count: selection.length, complete: selection.filter(run => run.status === "COMPLETED").length,
    planned: selection.filter(run => run.source === "PLAN").length, activeSeconds: selection.reduce((sum, run) => sum + run.activeSeconds, 0),
    kcalEstimate: estimates.length ? round(estimates.reduce((sum, value) => sum + value, 0)) : null,
    week: { days: days.get(week) ?? 0, target, streak }, chart: slots.map(slot => [slot, charts.get(slot) ?? 0]),
    exercises: [...exercise.values()], tests };
}

export function suggest(runs, plans, today, additionalAttempts = []) {
  const plan = plans.find(row => row.status === "ACTIVE" || row.status === "COMPLETED");
  if (plan?.status !== "COMPLETED") return null;
  const attempts = [...runs.filter(run => run.snapshot.planId === plan.id && run.snapshot.testKind === "FINAL"), ...additionalAttempts]
    .sort((a, b) => (b.startedMs ?? 0) - (a.startedMs ?? 0) || b.startedOn.localeCompare(a.startedOn));
  const original = attempts.find(run => run.source === "PLAN");
  const latest = attempts[0];
  if (!latest || today > addDays(latest.startedOn, 14)) return null;
  const items = testResult(original ?? latest).map(item => ({
    ...item, measured: attempts.map(run => testResult(run).find(row => row.key === item.key)?.measured)
      .reduce((best, value) => value == null ? best : Math.max(best ?? 0, value), null),
  }));
  const missingAI = items.some(item => item.measured == null);
  const passed = items.length > 0 && items.every(item => item.measured != null && item.measured >= item.target);
  const nextLevel = { BEGINNER: "MEDIUM", MEDIUM: "ADVANCED", ADVANCED: null }[plan.level];
  return { type: missingAI ? "RETAKE" : passed && nextLevel ? "LEVEL_UP" : "REPEAT", passed,
    nextLevel: passed ? nextLevel : null, planId: plan.id, sessionId: latest.planSessionId,
    canRetake: missingAI && attempts.length < 3 && latest.startedOn < today, items };
}
