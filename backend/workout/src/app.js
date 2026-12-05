import express from "express";
import {
  createHash,
  createHmac,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { ApiError, invalid } from "./errors.js";
import {registerMotionLeases} from './motion-leases.js';
import {registerHealthConnect} from './health-connect.js';
import { hasCoachSets } from './coach-energy.js';
import { registerTraining } from './training.js';
import {
  normalizeWorkout,
  listQuery,
  normalizeDraft,
  weekQuery,
} from "./validation.js";
import { registerProgressQuestions } from "./progress-questions.js";
import { registerWorkoutLibrary } from "./library/routes.js";
import { registerWorkoutPlanning } from "./planning/routes.js";
import { registerWorkoutExecution } from "./execution/routes.js";

export function createApp({
  store,
  resolveUser,
  cursorSecret,
  now = () => Date.now(),
  approvedHealthOrigins = {},
  resolveProfileWeight = async () => null,
  syncWorkoutReminder,
  resolvePlanningContext = async req => ({ weightKg: await resolveProfileWeight(req), goal: null }),
}) {
  if (!resolveUser || !cursorSecret)
    throw new Error(
      "An explicit identity resolver and cursor secret are required.",
    );
  const app = express();
  app.disable("x-powered-by");
  app.use((req, res, next) => {
    req.requestId = randomUUID();
    res.set("X-Request-Id", req.requestId);
    next();
  });
  app.get("/health", (_req, res) => res.json({ status: "ok" }));
  app.use("/api/v1", async (req, res, next) => {
    res.set("Cache-Control", "no-store");
    try {
      const user = await resolveUser(req);
      if (!user || typeof user.id !== "string" || !user.id)
        throw new ApiError(
          401,
          "AUTH_REQUIRED",
          "Phiên đăng nhập không hợp lệ hoặc đã hết hạn.",
        );
      req.userId = user.id;
      next();
    } catch (error) {
      next(error);
    }
  });
  app.use(express.json({ limit: "1mb", strict: true }));
  registerWorkoutLibrary(app, store.db);
  registerWorkoutPlanning(app, store.db, now, resolvePlanningContext, syncWorkoutReminder);
  registerWorkoutExecution(app, store.db, now, resolveProfileWeight, syncWorkoutReminder);
  registerMotionLeases(app,store,now);
  registerHealthConnect(app,store,now,approvedHealthOrigins);
  registerTraining(app, store, now, resolveProfileWeight);
  app.get("/api/v1/exercise-types", async (_req, res) =>
    res.json({ data: await store.catalog() }),
  );
  app.get("/api/v1/workout-context", (req, res) =>
    res.json({
      data: {
        storageScope: createHmac("sha256", cursorSecret)
          .update("workout-local:" + req.userId)
          .digest("hex"),
      },
    }),
  );
  app.post("/api/v1/workouts", async (req, res) => {
    const key = req.get("Idempotency-Key");
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key))
      throw invalid(
        "Idempotency-Key",
        "Cần khóa gửi lại từ 8 đến 128 ký tự chữ, số, gạch ngang/gạch dưới.",
      );
    const payload = normalizeWorkout(req.body, await store.catalog(), now());
    const hash = createHash("sha256")
      .update(JSON.stringify(payload))
      .digest("hex");
    const profileWeight = hasCoachSets(payload.items) ? await resolveProfileWeight(req) : null;
    const result = await store.create(req.userId, key, hash, payload, profileWeight);
    res
      .status(result.replayed ? 200 : 201)
      .location(`/api/v1/workouts/${result.data.id}`)
      .set("ETag", '"' + result.data.revision + '"')
      .json({ data: result.data, meta: { replayed: result.replayed } });
  });
  const sign = (encoded) =>
    createHmac("sha256", cursorSecret).update(encoded).digest("base64url");
  app.get("/api/v1/workouts", async (req, res) => {
    const q = listQuery(req.query);
    if (
      q.exerciseTypeId &&
      !(await store.catalog()).some((e) => e.id === q.exerciseTypeId)
    )
      throw invalid("exerciseTypeId", "Bài không tồn tại.");
    let after = null;
    if (q.cursor) {
      try {
        const parts = q.cursor.split(".");
        if (parts.length !== 2 || parts[1].length !== 43) throw Error();
        const expected = sign(parts[0]);
        if (!timingSafeEqual(Buffer.from(parts[1]), Buffer.from(expected)))
          throw Error();
        const c = JSON.parse(Buffer.from(parts[0], "base64url").toString());
        if (
          c.userId !== req.userId ||
          c.from !== q.from ||
          c.to !== q.to ||
          c.limit !== q.limit ||
          (c.q ?? null) !== q.q ||
          (c.exerciseTypeId ?? null) !== q.exerciseTypeId ||
          typeof c.after?.id !== "string" ||
          typeof c.after?.startedAt !== "string"
        )
          throw Error();
        after = c.after;
      } catch {
        throw invalid(
          "cursor",
          "Con trỏ không hợp lệ với tài khoản hoặc bộ lọc hiện tại. Tải lại trang đầu.",
        );
      }
    }
    const page = await store.list(req.userId, { ...q, after });
    let nextCursor = null;
    if (page.last) {
      const encoded = Buffer.from(
        JSON.stringify({
          userId: req.userId,
          from: q.from,
          to: q.to,
          limit: q.limit,
          q: q.q,
          exerciseTypeId: q.exerciseTypeId,
          after: page.last,
        }),
      ).toString("base64url");
      nextCursor = encoded + "." + sign(encoded);
    }
    res.json({
      data: { items: page.items, nextCursor, timeZone: "Asia/Ho_Chi_Minh" },
    });
  });
  app.get("/api/v1/workouts/:id", async (req, res) => {
    const data = await store.detail(req.userId, req.params.id);
    res.set("ETag", '"' + data.revision + '"').json({ data });
  });
  const digest = (value) =>
    createHash("sha256").update(JSON.stringify(value)).digest("hex");
  function mutation(req, allowZero = false) {
    const key = req.get("Idempotency-Key"),
      match = req.get("If-Match")?.match(/^"(\d+)"$/);
    if (!key || !/^[A-Za-z0-9_-]{8,128}$/.test(key))
      throw invalid("Idempotency-Key", "Cần mã thao tác hợp lệ.");
    if (!match)
      throw new ApiError(
        428,
        "REVISION_REQUIRED",
        "Cần phiên bản dữ liệu (If-Match) trước khi thay đổi.",
      );
    const revision = Number(match[1]);
    if (!Number.isSafeInteger(revision) || revision < (allowZero ? 0 : 1))
      throw invalid("If-Match", "Phiên bản không hợp lệ.");
    return { key, revision };
  }
  app.put("/api/v1/workouts/:id", async (req, res) => {
    const { key, revision } = mutation(req);
    const payload = normalizeWorkout(req.body, await store.catalog(), now(), true);
    const profileWeight = hasCoachSets(payload.items) ? await resolveProfileWeight(req) : null;
    const result = await store.update(
      req.userId,
      req.params.id,
      revision,
      key,
      digest({ revision, payload }),
      payload,
      profileWeight,
    );
    res
      .set("ETag", '"' + result.data.revision + '"')
      .json({ data: result.data, meta: { replayed: result.replayed } });
  });
  app.delete("/api/v1/workouts/:id", async (req, res) => {
    const { key, revision } = mutation(req);
    const result = await store.remove(
      req.userId,
      req.params.id,
      revision,
      key,
      digest({ revision }),
    );
    res.json({ data: result.data, meta: { replayed: result.replayed } });
  });
  app.get("/api/v1/workout-drafts", async (req, res) =>
    res.json({ data: await store.drafts(req.userId) }),
  );
  app.get("/api/v1/workout-drafts/:id", async (req, res) => {
    const data = await store.draft(req.userId, req.params.id);
    res.set("ETag", '"' + data.revision + '"').json({ data });
  });
  app.put("/api/v1/workout-drafts/:id", async (req, res) => {
    const { key, revision } = mutation(req, true);
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        req.params.id,
      )
    )
      throw invalid("id", "ID nháp cần là UUID do client cấp.");
    const form = normalizeDraft(req.body, await store.catalog());
    const result = await store.saveDraft(
      req.userId,
      req.params.id,
      revision,
      key,
      digest({ revision, form }),
      form,
      now,
    );
    res.json({ data: result.data, meta: { replayed: result.replayed } });
  });
  app.delete("/api/v1/workout-drafts/:id", async (req, res) => {
    const { key, revision } = mutation(req);
    const result = await store.removeDraft(
      req.userId,
      req.params.id,
      revision,
      key,
      digest({ revision }),
      now,
    );
    res.json({ data: result.data, meta: { replayed: result.replayed } });
  });
  app.post("/api/v1/workout-drafts/:id/complete", async (req, res) => {
    const { key, revision } = mutation(req),
      payload = normalizeWorkout(req.body, await store.catalog(), now());
    const profileWeight = hasCoachSets(payload.items) ? await resolveProfileWeight(req) : null;
    const result = await store.completeDraft(
      req.userId,
      req.params.id,
      revision,
      key,
      digest({ revision, payload }),
      payload,
      now,
      profileWeight,
    );
    res
      .status(result.replayed ? 200 : 201)
      .json({ data: result.data, meta: { replayed: result.replayed } });
  });
  app.get("/api/v1/reports/workouts/weekly", async (req, res) =>
    res.json({ data: await store.weekly(req.userId, weekQuery(req.query)) }),
  );
  registerProgressQuestions(app, store);
  app.use("/api", (_req, _res, next) =>
    next(new ApiError(404, "ENDPOINT_NOT_FOUND", "Không tìm thấy API.")),
  );
  app.use((error, req, res, _next) => {
    const malformed = error.type === "entity.parse.failed",
      tooLarge = error.type === "entity.too.large";
    const status =
      error instanceof ApiError
        ? error.status
        : malformed
          ? 400
          : tooLarge
            ? 413
            : 500;
    if (status === 500)
      console.error("Request failed", req.requestId, error.code ?? error.name,
        error.code === "ER_DATA_TOO_LONG" ? error.sqlMessage?.match(/column '([a-z_]+)'/i)?.[1] : undefined);
    res.status(status).json({
      error: {
        code:
          error instanceof ApiError
            ? error.code
            : malformed
              ? "MALFORMED_REQUEST"
              : tooLarge
                ? "PAYLOAD_TOO_LARGE"
                : "SERVER_ERROR",
        message:
          status === 500
            ? "Chưa thể xử lý yêu cầu. Hãy thử lại đúng lần gửi."
            : error instanceof ApiError
              ? error.message
              : tooLarge
                ? "Nội dung quá lớn."
                : "Nội dung JSON không hợp lệ.",
        fields: error instanceof ApiError ? error.fields : {},
      },
      requestId: req.requestId,
    });
  });
  return app;
}
