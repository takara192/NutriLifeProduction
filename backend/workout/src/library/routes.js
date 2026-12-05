import express from "express";
import { z } from "zod";
import { AccountError } from "../../../account/src/common.js";
import { openWorkoutDatabase } from "../database.js";
import { ApiError } from "../errors.js";
import { exerciseSchema, pairSchema, revisionSchema, validate } from "./rules.js";
import { workoutLibraryRepository } from "./repository.js";

const root = "/api/v1/library";
const reasonInput = z.object({ reason: z.string().trim().min(5, "Lý do thay đổi cần ít nhất 5 ký tự.").max(500) });
const send = (res, data, status = 200) => res.status(status).json({ data });

export function registerWorkoutLibrary(app, db) {
  if (!db) return;
  const store = workoutLibraryRepository(db);
  app.get(root + "/exercises", async (_req, res) => send(res, await store.exercises(false)));
  app.get(root + "/exercises/:code", async (req, res) => send(res, await store.exercise(req.params.code, false)));
}

export function mountWorkoutAdmin(admin, pool, adminWrite, audit) {
  const router = express.Router();
  const db = openWorkoutDatabase(undefined, pool);
  const store = workoutLibraryRepository(db);
  const versionNumber = (req) => validate(revisionSchema, Number(req.params.number));
  function write(req, actionKey, mutate) {
    const { reason } = validate(reasonInput, req.body);
    return adminWrite(req, (trx, actor) => db.withinTransaction(trx, async () => {
      const result = await mutate(actor);
      await audit(trx, actor, actionKey, result.id ?? result.code, {
        reason, revision: result.revision, ...(result.version ? { version: result.version } : {}),
      });
      return result;
    }));
  }
  router.get("/exercises", async (_req, res) => send(res, await store.exercises(true)));
  router.post("/exercises", async (req, res) => send(res,
    await write(req, "workout.exercise.create", () => store.saveExercise(req.body.exercise, null)), 201));
  router.put("/exercises/:code", async (req, res) => {
    const value = validate(exerciseSchema, req.body?.exercise);
    if (value.code !== req.params.code) throw new ApiError(422, "INVALID_CODE", "Mã bài đã tạo được giữ cố định.");
    send(res, await write(req, "workout.exercise.update", () =>
      store.saveExercise(value, validate(revisionSchema, req.body?.revision))));
  });
  router.get("/programs", async (_req, res) => send(res, await store.programs()));
  router.post("/programs/draft", async (req, res) => send(res,
    await write(req, "workout.program.open_draft", (actor) =>
      store.openDraft(validate(pairSchema, req.body), actor))));
  router.get("/programs/:id/versions/:number", async (req, res) =>
    send(res, await store.version(req.params.id, versionNumber(req))));
  router.put("/programs/:id/versions/:number", async (req, res) => send(res,
    await write(req, "workout.program.update", (actor) =>
      store.updateDraft(req.params.id, versionNumber(req),
        validate(revisionSchema, req.body?.revision), req.body?.content, actor))));
  router.post("/programs/:id/versions/:number/publish", async (req, res) => send(res,
    await write(req, "workout.program.publish", (actor) =>
      store.publish(req.params.id, versionNumber(req), validate(revisionSchema, req.body?.revision), actor))));
  router.use((error, _req, _res, next) => {
    if (!(error instanceof ApiError)) return next(error);
    const fields = Object.entries(error.fields).map(([field, message]) => ({ field, message }));
    next(new AccountError(error.status, error.message, fields));
  });
  admin.use("/workout", router);
}
