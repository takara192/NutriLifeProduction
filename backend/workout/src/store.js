import { openWorkoutDatabase } from "./database.js";
import { randomUUID } from "node:crypto";
import { ApiError } from "./errors.js";
import { installMilestoneTwo } from "./store-m2.js";
import {readAnalysis,attachAnalysis} from './motion-analysis.js';
import {CAMERA_PROFILES,CONTINUOUS_CODES} from './exercise-profiles.js';
import {readTimer,attachTimer} from './activity-timers.js';
import {quarantineImportedOverlaps} from './import-duplicates.js';
import { estimateCoachEnergy } from './coach-energy.js';

export const EXERCISES = [
  ["squat", "Squat", "REPS", "Ghi số lần thực sự làm ở từng hiệp."],
  ["push_up", "Chống đẩy", "REPS", "Ghi số lần thực sự làm ở từng hiệp."],
  ["plank", "Plank", "DURATION", "Ghi số giây giữ tư thế ở từng hiệp."],
  ["jumping_jack", "Jumping jack", "REPS", "Bật nhảy dang tay chân; camera chính diện, thấy cả tay và chân."],
  ["lunge", "Lunge", "REPS", "Một chân trước cho mỗi hiệp; camera bên hông. Đổi chân ở hiệp mới."],
  ["glute_bridge", "Nâng hông", "REPS", "Nằm ngửa nâng hông; camera nhìn ngang bên hông."],
  [
    "walking",
    "Đi bộ",
    "CONTINUOUS_DURATION",
    "Ghi thời lượng đi bộ liên tục, không chia hiệp giả.",
  ],
  [
    "running",
    "Chạy bộ",
    "CONTINUOUS_DURATION",
    "Ghi thời lượng chạy, chưa ghi quãng đường.",
  ],
  [
    "cycling",
    "Đạp xe",
    "CONTINUOUS_DURATION",
    "Ghi thời lượng đạp xe, chưa ghi quãng đường.",
  ],
];

export async function openStore(config, sharedPool) {
  const db = openWorkoutDatabase(config, sharedPool);
  try {
    const seed = db.prepare("INSERT INTO exercise_types(id,code,name,measurement_mode,instructions,display_order) VALUES(?,?,?,?,?,?) ON DUPLICATE KEY UPDATE id=id");
    for (const [i, [code, name, mode, instructions]] of EXERCISES.entries()) {
      await seed.run(code, code, name, mode, instructions, i);
    }
  } catch (error) {
    await db.close();
    throw error;
  }

  async function catalog() {
    return (await db
      .prepare("SELECT * FROM exercise_types WHERE is_active=1 ORDER BY display_order, id")
      .all())
      .map((r) => ({
        id: r.id,
        code: r.code,
        name: r.name,
        measurementMode: r.measurement_mode,
        instructions: r.instructions,
        cameraAvailable: Boolean(CAMERA_PROFILES[r.code]),
        cameraStatus: CAMERA_PROFILES[r.code]?'EXPERIMENTAL':'NOT_SUPPORTED',
        cameraProfile: CAMERA_PROFILES[r.code]??null,
        timerAvailable: CONTINUOUS_CODES.includes(r.code),
      }));
  }
  async function summary(row) {
    const cameraSetCount=(await db.prepare('SELECT count(*) n FROM workout_set_analyses a JOIN workout_sets s ON s.id=a.workout_set_id JOIN workout_exercises e ON e.id=s.workout_exercise_id WHERE e.workout_id=?').get(row.id)).n;
    const items = await db
      .prepare(
        "SELECT id,exercise_type_id,name_snapshot FROM workout_exercises WHERE workout_id=? ORDER BY position",
      )
      .all(row.id);
    const setCount = (await db
      .prepare(
        "SELECT count(*) AS n FROM workout_sets s JOIN workout_exercises e ON e.id=s.workout_exercise_id WHERE e.workout_id=?",
      )
      .get(row.id)).n;
    return {
      id: row.id,
      name: row.name,
      kind: "INTERNAL_DETAIL",
      status: "COMPLETED",
      source: cameraSetCount>0||(await db.prepare('SELECT 1 FROM activity_timers t JOIN workout_exercises e ON e.id=t.workout_exercise_id WHERE e.workout_id=?').get(row.id))?'INTERNAL':'MANUAL',
      startedAt: row.started_at,
      endedAt: row.ended_at,
      timeZone: "Asia/Ho_Chi_Minh",
      recordedDurationSeconds: row.duration_seconds,
      durationBasis: "MANUAL",
      notes: row.notes,
      revision: row.revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at || row.created_at,
      overview: {
        exerciseEntryCount: items.length,
        exerciseTypeCount: new Set(items.map((i) => i.exercise_type_id)).size,
        confirmedSetCount: Number(setCount),
      },
      exerciseNames: items.map((i) => i.name_snapshot),
    };
  }
  async function detail(userId, id) {
    const row = await db
      .prepare("SELECT * FROM workouts WHERE id=? AND user_id=?")
      .get(id, userId);
    if (!row)
      throw new ApiError(
        404,
        "WORKOUT_NOT_FOUND",
        "Không tìm thấy buổi tập bạn có quyền xem.",
      );
    if (row.deleted_at)
      throw new ApiError(
        410,
        "WORKOUT_DELETED",
        "Buổi tập đã bị xóa và không còn được tính vào báo cáo.",
      );
    const trainingSessionId = (await db.prepare('SELECT id FROM training_sessions WHERE workout_id=?').get(id))?.id;
    return {
      ...(await summary(row)),
      ...(trainingSessionId ? { trainingSessionId } : {}),
      ...(row.coach_energy_json ? { coachEnergy: typeof row.coach_energy_json === 'string' ? JSON.parse(row.coach_energy_json) : row.coach_energy_json } : {}),
      items: await Promise.all((await db
        .prepare(
          "SELECT * FROM workout_exercises WHERE workout_id=? ORDER BY position",
        )
        .all(id))
        .map(async (e) => {
          const sets = await Promise.all((await db
            .prepare(
              "SELECT * FROM workout_sets WHERE workout_exercise_id=? ORDER BY position",
            )
            .all(e.id))
            .map(async (s) => {
              const analysis = await readAnalysis(db, s.id);
              return {
              id: s.id,
              position: s.position,
              status: "CONFIRMED",
              recordingMethod: analysis ? 'CAMERA' : 'MANUAL',
              analysis,
              confirmedReps: s.reps,
              recordedDurationSeconds: s.duration_seconds,
              endedEarly: Boolean(s.ended_early),
              notes: s.notes,
              };
            }));
          return {
            id: e.id,
            exerciseTypeId: e.exercise_type_id,
            position: e.position,
            exerciseCodeSnapshot: e.code_snapshot,
            exerciseNameSnapshot: e.name_snapshot,
            measurementModeSnapshot: e.mode_snapshot,
            continuousDurationSeconds: e.continuous_seconds,
            timer:await readTimer(db,e.id),
            notes: e.notes,
            sets,
            totals: {
              confirmedReps:
                e.mode_snapshot === "REPS"
                  ? sets.reduce((n, s) => n + s.confirmedReps, 0)
                  : null,
              recordedDurationSeconds:
                e.mode_snapshot === "CONTINUOUS_DURATION"
                  ? e.continuous_seconds
                  : sets.every((s) => s.recordedDurationSeconds !== null)
                    ? sets.reduce((n, s) => n + s.recordedDurationSeconds, 0)
                    : null,
            },
          };
        })),
    };
  }
  function create(userId, key, hash, payload, profileWeight = null, guidedEnergy = undefined) {
    return db.write(userId, async () => {
      const previous = await db
        .prepare(
          "SELECT id,payload_hash FROM workouts WHERE user_id=? AND request_key=?",
        )
        .get(userId, key);
      if (previous) {
        if (previous.payload_hash !== hash)
          throw new ApiError(
            409,
            "IDEMPOTENCY_KEY_REUSED",
            "Lần gửi này đã được dùng với nội dung khác. Hãy xác minh buổi trước khi tạo mới.",
          );
        const data = await detail(userId, previous.id);
        return { data, replayed: true };
      }
      const id = randomUUID(),
        now = new Date().toISOString();
      const coachEnergy = guidedEnergy ?? estimateCoachEnergy(payload.items, profileWeight);
      await db.prepare(
        "INSERT INTO workouts(id,user_id,name,started_at,ended_at,duration_seconds,notes,request_key,payload_hash,created_at,coach_energy_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      ).run(
        id,
        userId,
        payload.name,
        payload.startedAt,
        payload.endedAt,
        payload.recordedDurationSeconds,
        payload.notes,
        key,
        hash,
        now,
        coachEnergy ? JSON.stringify(coachEnergy) : null,
      );
      const insertItem = db.prepare(
        "INSERT INTO workout_exercises VALUES(?,?,?,?,?,?,?,?,?)",
      );
      const insertSet = db.prepare(
        "INSERT INTO workout_sets VALUES(?,?,?,?,?,?,?)",
      );
      for (const [index, item] of payload.items.entries()) {
        const type = await db
          .prepare("SELECT * FROM exercise_types WHERE id=? AND is_active=1")
          .get(item.exerciseTypeId);
        // Recheck under the write transaction, including concurrent catalog changes.
        if (!type || type.measurement_mode !== item.measurementMode)
          throw new ApiError(
            422,
            "VALIDATION_ERROR",
            "Danh mục bài đã thay đổi. Hãy tải lại danh mục.",
          );
        const entryId = randomUUID();
        await insertItem.run(
          entryId,
          id,
          type.id,
          index + 1,
          type.code,
          type.name,
          type.measurement_mode,
          item.continuousDurationSeconds,
          item.notes,
        );
        await attachTimer(db,userId,entryId,item.timer);
        for (const [si, set] of item.sets.entries()) {
          const setId=randomUUID();
          await insertSet.run(
            setId,
            entryId,
            si + 1,
            set.confirmedReps,
            set.recordedDurationSeconds,
            Number(set.endedEarly),
            set.notes,
          );
          await attachAnalysis(db,userId,setId,set.analysis);
        }
      }
      await quarantineImportedOverlaps(db,userId,id);
      const data = await detail(userId, id);
      return { data, replayed: false };
    });
  }
  async function list(userId, { limit, from, to, after, q, exerciseTypeId }) {
    const clauses = ["user_id=?", "deleted_at IS NULL"],
      args = [userId];
    if (q) {
      clauses.push("INSTR(LOWER(name) COLLATE utf8mb4_0900_as_cs, LOWER(?) COLLATE utf8mb4_0900_as_cs)>0");
      args.push(q);
    }
    if (exerciseTypeId) {
      clauses.push(
        "EXISTS(SELECT 1 FROM workout_exercises e WHERE e.workout_id=workouts.id AND e.exercise_type_id=?)",
      );
      args.push(exerciseTypeId);
    }
    if (from) {
      clauses.push("started_at>=?");
      args.push(from);
    }
    if (to) {
      clauses.push("started_at<?");
      args.push(to);
    }
    if (after) {
      clauses.push("(started_at<? OR (started_at=? AND id<?))");
      args.push(after.startedAt, after.startedAt, after.id);
    }
    const rows = await db
      .prepare(
        `SELECT * FROM workouts WHERE ${clauses.join(" AND ")} ORDER BY started_at DESC,id DESC LIMIT ?`,
      )
      .all(...args, limit + 1);
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      items: await Promise.all(page.map(summary)),
      last: more
        ? { startedAt: page.at(-1).started_at, id: page.at(-1).id }
        : null,
    };
  }
  return installMilestoneTwo({
    db,
    catalog,
    create,
    list: (...args) => db.read(() => list(...args)),
    detail: (...args) => db.read(() => detail(...args)),
    close: () => db.close(),
  });
}
