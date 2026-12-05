import { z } from "zod";
import { parse } from "../../../account/src/common.js";
import { addDays, dateInVietnam, dateSchema } from "../planning/rules.js";
import { testResult } from "./rules.js";

const period = z.object({ from: dateSchema, to: dateSchema }).refine(value => value.to >= value.from && value.to <= addDays(value.from, 366));
const json = value => typeof value === "string" ? JSON.parse(value) : value;

export function mountWorkoutStatistics(router, db) {
  router.get("/workout/statistics", async (req, res) => {
    const today = dateInVietnam(Date.now());
    const { from, to } = parse(period, { from: req.query.from ?? addDays(today, -29), to: req.query.to ?? today });
    const data = await db.transaction(async trx => {
      const runs = await trx("workout_runs").whereIn("status", ["COMPLETED", "PARTIAL"]).whereNull("deleted_at")
        .whereBetween("started_on", [from, to]).select("id", "user_id", "snapshot", "state");
      const groups = new Map();
      const modes = new Map();
      for (const run of runs) {
        const snapshot = json(run.snapshot);
        json(run.state).results.forEach((result, index) => {
          if (result.mode === "SKIPPED") return;
          const step = snapshot.steps[index];
          const code = step.exerciseCode + "/" + step.variantCode + "/" + result.mode;
          const group = groups.get(code) ?? { code, name: step.snapshot.exerciseName, variant: step.snapshot.name,
            mode: result.mode, users: new Set(), sessions: new Set(), sets: 0 };
          group.users.add(run.user_id);
          group.sessions.add(run.id);
          group.sets++;
          groups.set(code, group);
          if (step.snapshot.category === "MAIN") {
            const tally = modes.get(step.exerciseCode) ?? { exercise: step.exerciseCode, name: step.snapshot.exerciseName, ai: 0, total: 0,
              users: { AI: new Set(), NORMAL: new Set() } };
            tally.users[result.mode].add(run.user_id);
            tally.total++;
            if (result.mode === "AI") tally.ai++;
            modes.set(step.exerciseCode, tally);
          }
        });
      }
      const plans = await trx("workout_plans as p").join("workout_program_versions as v", function () {
        this.on("v.program_id", "p.program_id").andOn("v.version", "p.program_version");
      }).where(builder => builder.where("p.status", "ACTIVE").orWhere(range => range
        .where("p.ended_at", ">=", new Date(from + "T00:00:00+07:00"))
        .where("p.ended_at", "<", new Date(addDays(to, 1) + "T00:00:00+07:00"))))
        .select("p.id", "p.user_id", "p.program_id", "p.program_version", "p.status", "v.title");
      const finished = plans.filter(plan => plan.status === "COMPLETED");
      const testRuns = finished.length ? await trx("workout_runs as r").join("workout_plan_sessions as s", "r.plan_session_id", "s.id")
        .whereIn("s.plan_id", finished.map(plan => plan.id)).whereNull("r.deleted_at").where("s.test_kind", "FINAL")
        .whereIn("r.status", ["COMPLETED", "PARTIAL"]).select("s.plan_id", "r.snapshot", "r.state") : [];
      const tests = Map.groupBy(testRuns, row => row.plan_id);
      const programs = [...Map.groupBy(plans, row => row.program_id + "/" + row.program_version)].map(([code, rows]) => {
        const completed = rows.filter(row => row.status === "COMPLETED");
        const ended = rows.filter(row => row.status !== "ACTIVE");
        const active = rows.filter(row => row.status === "ACTIVE").length;
        const passed = completed.filter(row => {
          const attempts = (tests.get(row.id) ?? []).map(run => testResult({ snapshot: json(run.snapshot), state: json(run.state) }));
          return attempts[0]?.length && attempts[0].every(item => attempts.some(attempt =>
            attempt.some(result => result.key === item.key && result.measured != null && result.measured >= item.target)));
        }).length;
        const hidden = new Set(rows.map(row => row.user_id)).size < 3;
        return { code, title: rows[0].title, version: rows[0].program_version, active: hidden || active > 0 && active < 3 ? null : active,
          completion: new Set(ended.map(row => row.user_id)).size >= 3 ? completed.length / ended.length : null,
          assessment: new Set(completed.map(row => row.user_id)).size >= 3 ? passed / completed.length : null, hidden };
      });
      return { exercises: [...groups.values()].map(({ users, sessions, sets, ...item }) => ({
        ...item, people: users.size < 3 ? null : users.size, sessions: users.size < 3 ? null : sessions.size, sets: users.size < 3 ? null : sets,
      })).sort((a, b) => (b.sessions ?? 0) - (a.sessions ?? 0)), programs,
      aiUsage: [...modes.values()].map(({ exercise, name, ai, total, users }) => ({
        exercise, name, ratio: Math.max(users.AI.size, users.NORMAL.size) >= 3 &&
          [users.AI, users.NORMAL].every(group => group.size === 0 || group.size >= 3) ? ai / total : null,
      })) };
    }, { isolationLevel: "repeatable read" });
    res.json({ data: { from, to, ...data } });
  });
}
