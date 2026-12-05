import { z } from "zod";
import { validate } from "../library/rules.js";
import { dateSchema, draftSchema, editSchema, idSchema, setSchema, settingsSchema, versionSchema } from "./rules.js";
import { workoutPlanningService } from "./service.js";

const path = "/api/v1/planning";
const reference = z.object({ id: idSchema, version: versionSchema });
const startInput = draftSchema.extend({
  program: reference, replacing: reference.nullable(), profileVersion: versionSchema.nullable(),
  confirmReplace: z.boolean(), requestId: idSchema,
});
const settingsInput = z.object({ settings: settingsSchema, version: versionSchema });
const editInput = z.object({ version: versionSchema, edits: z.array(editSchema).min(1).max(180) });
const newSet = setSchema.extend({ copiedFrom: idSchema.nullable().optional() });
const editSet = setSchema.extend({ version: versionSchema });
const send = (res, data, status = 200) => res.status(status).json({ data });

export function registerWorkoutPlanning(app, db, now, resolveContext, syncReminder) {
  if (!db) return;
  const service = workoutPlanningService(db, now, syncReminder);
  app.get(path, async (req, res) => {
    const week = validate(dateSchema.optional(), req.query.week);
    const data = await service.overview(req.userId, week);
    const account = await resolveContext(req, data.today.date).catch(() => ({ weightKg: null, goal: null }));
    send(res, { ...data, account });
  });
  app.post(path + "/preview", async (req, res) => send(res,
    await service.preview(req.userId, validate(draftSchema, req.body))));
  app.post(path + "/plans", async (req, res) => send(res,
    await service.start(req.userId, validate(startInput, req.body)), 201));
  app.get(path + "/plans/:id", async (req, res) => send(res,
    await service.readPlan(req.userId, validate(idSchema, req.params.id))));
  app.patch(path + "/plans/:id", async (req, res) => send(res,
    await service.editPlan(req.userId, validate(idSchema, req.params.id), validate(editInput, req.body))));
  app.put(path + "/profile", async (req, res) => send(res,
    await service.changeSettings(req.userId, validate(settingsInput, req.body))));
  app.post(path + "/sets", async (req, res) => send(res,
    await service.saveSet(req.userId, null, validate(newSet, req.body)), 201));
  app.put(path + "/sets/:id", async (req, res) => send(res,
    await service.saveSet(req.userId, validate(idSchema, req.params.id), validate(editSet, req.body))));
  app.delete(path + "/sets/:id", async (req, res) => {
    await service.removeSet(req.userId, validate(idSchema, req.params.id), validate(versionSchema, Number(req.query.version)));
    res.status(204).end();
  });
}
