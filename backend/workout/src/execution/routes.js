import { z } from "zod";
import { validate } from "../library/rules.js";
import { dateInVietnam, dateSchema, idSchema } from "../planning/rules.js";
import { workoutExecution } from "./service.js";

const number = (min, max) => z.number().int().min(min).max(max);
const count = number(0, 3600);
const timestamp = number(0, Number.MAX_SAFE_INTEGER);
const code = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const source = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("PLAN"), planId: idSchema, id: idSchema, length: z.enum(["SHORT", "FULL", "LONG"]).optional() }),
  z.object({ kind: z.literal("TEST_RETAKE"), planId: idSchema, id: idSchema }),
  z.object({ kind: z.literal("CUSTOM_SET"), id: idSchema }),
  z.object({ kind: z.literal("FREE"), warmup: z.boolean().optional(), items: z.array(z.object({
    exerciseCode: code, variantCode: code, sets: number(1, 10), target: number(1, 300), restSeconds: number(0, 600),
  })).min(1).max(10) }),
]);
const start = z.strictObject({ id: idSchema, device: idSchema, source });
const analysis = z.object({ version: z.literal("pose-rules-1"), count, qualified: count, adjust: count, unknown: count,
  platform: z.enum(["WEB", "ANDROID"]).optional(), model: z.literal("pose-landmarker-lite").optional(), averageFps: number(0, 240).optional(),
  repetitions: z.array(z.object({ startMs: number(0, 3_600_000), endMs: number(1, 3_600_000),
    quality: z.enum(["qualified", "adjust", "unknown"]), issues: z.array(z.enum(["RANGE", "ALIGNMENT", "VISIBILITY"])).max(3) })).max(300),
});
const command = z.object({
  commandId: idSchema, action: z.enum(["TAKE_OVER", "SET", "CONFIRM_LAST", "SKIP", "PAUSE", "RESUME", "FINISH", "CANCEL"]),
  device: idSchema, epoch: number(1, 1e9), revision: number(1, 1e9), cursor: number(0, 1280), activeSeconds: number(0, 86_400),
  recordedMs: timestamp.optional(),
  value: count.optional(),
  result: z.object({ value: count, seconds: count, analysis: analysis.optional() }).optional(),
  feedback: z.object({ effort: z.enum(["EASY", "MEDIUM", "HARD"]).optional(), pain: z.boolean(),
    painArea: z.enum(["WRIST", "SHOULDER", "BACK", "KNEE", "OTHER"]).optional(), note: z.string().trim().max(1000) }).optional(),
});
const journal = z.object({ revision: number(1, 1e9), undo: z.boolean().optional(), remove: z.boolean().optional(),
  effort: z.enum(["EASY", "MEDIUM", "HARD"]).optional(), pain: z.boolean().optional(),
  painArea: z.enum(["WRIST", "SHOULDER", "BACK", "KNEE", "OTHER"]).nullable().optional(),
  note: z.string().trim().max(1000).optional(), values: z.array(z.object({ index: number(0, 1279), value: count })).max(1280).optional(),
});
const stats = z.object({ date: dateSchema.optional(), period: z.enum(["WEEK", "MONTH", "YEAR"]).default("WEEK") });
const offlineBatch = z.object({ runId: idSchema, preparationId: idSchema, device: idSchema, startedMs: timestamp,
  commands: z.array(command.extend({ recordedMs: timestamp })).max(1280) });

export function registerWorkoutExecution(app, db, now, resolveWeight, syncReminder) {
  if (!db) return;
  const service = workoutExecution(db, now, syncReminder);
  const base = "/api/v1/execution";
  app.get(base, async (req, res) => res.json({ data: await service.active(req.userId) }));
  app.post(base, async (req, res) => res.status(201).json({ data: await service.start(req.userId, validate(start, req.body), await resolveWeight(req)) }));
  app.get(base + "/journal", async (req, res) => {
    const filter = validate(z.object({ date: dateSchema.optional(), source: z.enum(["PLAN", "CUSTOM_SET", "FREE", "TEST_RETAKE", "EXTRA"]).optional(),
      status: z.enum(["COMPLETED", "PARTIAL"]).optional() }), req.query);
    res.json({ data: await service.history(req.userId, filter) });
  });
  app.get(base + "/today", async (req, res) => res.json({ data: await service.home(req.userId) }));
  app.post(base + "/offline/preparations", async (req, res) => {
    const { device } = validate(z.object({ device: idSchema }), req.body);
    res.json({ data: await service.prepareOffline(req.userId, device, await resolveWeight(req)) });
  });
  app.post(base + "/offline/sync", async (req, res) => res.json({
    data: await service.syncPrepared(req.userId, validate(offlineBatch, req.body)),
  }));
  app.get(base + "/progress", async (req, res) => {
    const query = validate(stats, req.query);
    res.json({ data: await service.progress(req.userId, query.period, query.date ?? dateInVietnam(now())) });
  });
  app.get(base + "/energy", async (req, res) => {
    const { from, to } = validate(z.object({ from: dateSchema, to: dateSchema }), req.query);
    res.json({ data: await service.calories(req.userId, from, to) });
  });
  app.get(base + "/:id", async (req, res) => res.json({ data: await service.get(req.userId, validate(idSchema, req.params.id)) }));
  app.post(base + "/:id/commands", async (req, res) => res.json({
    data: await service.command(req.userId, validate(idSchema, req.params.id), validate(command, req.body)),
  }));
  app.patch(base + "/:id", async (req, res) => res.json({
    data: await service.journal(req.userId, validate(idSchema, req.params.id), validate(journal, req.body)),
  }));
}
