import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { randomUUID } from "node:crypto";
import { ApiError } from "./errors.js";
import { installMilestoneTwo } from "./store-m2.js";
import {readAnalysis,attachAnalysis} from './motion-analysis.js';
import {CAMERA_PROFILES,CONTINUOUS_CODES} from './exercise-profiles.js';
import {readTimer,attachTimer} from './activity-timers.js';
import {quarantineImportedOverlaps} from './import-duplicates.js';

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

export function openStore(path) {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(
    "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;",
  );
  const version = db.prepare("PRAGMA user_version").get().user_version;
  if (version > 4)
    throw new Error("Database schema is newer than this application.");
  db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE IF NOT EXISTS exercise_types (
      id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
      measurement_mode TEXT NOT NULL CHECK(measurement_mode IN ('REPS','DURATION','CONTINUOUS_DURATION')),
      instructions TEXT NOT NULL, is_active INTEGER NOT NULL DEFAULT 1
    );
    CREATE TABLE IF NOT EXISTS workouts (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, name TEXT NOT NULL,
      started_at TEXT NOT NULL, ended_at TEXT, duration_seconds INTEGER NOT NULL CHECK(duration_seconds>0),
      notes TEXT, request_key TEXT NOT NULL, payload_hash TEXT NOT NULL,
      created_at TEXT NOT NULL, UNIQUE(user_id,request_key)
    );
    CREATE INDEX IF NOT EXISTS workouts_history ON workouts(user_id,started_at DESC,id DESC);
    CREATE TABLE IF NOT EXISTS workout_exercises (
      id TEXT PRIMARY KEY, workout_id TEXT NOT NULL REFERENCES workouts(id) ON DELETE CASCADE,
      exercise_type_id TEXT NOT NULL REFERENCES exercise_types(id), position INTEGER NOT NULL,
      code_snapshot TEXT NOT NULL, name_snapshot TEXT NOT NULL, mode_snapshot TEXT NOT NULL,
      continuous_seconds INTEGER CHECK(continuous_seconds>0), notes TEXT,
      UNIQUE(workout_id,position)
    );
    CREATE TABLE IF NOT EXISTS workout_sets (
      id TEXT PRIMARY KEY, workout_exercise_id TEXT NOT NULL REFERENCES workout_exercises(id) ON DELETE CASCADE,
      position INTEGER NOT NULL, reps INTEGER CHECK(reps>=0), duration_seconds INTEGER CHECK(duration_seconds>0),
      ended_early INTEGER NOT NULL, notes TEXT, UNIQUE(workout_exercise_id,position)
    );
    PRAGMA user_version=${Math.max(version, 1)};
    COMMIT;`);
  if (version < 2)
    db.exec(`BEGIN IMMEDIATE;
    ALTER TABLE workouts ADD COLUMN revision INTEGER NOT NULL DEFAULT 1;
    ALTER TABLE workouts ADD COLUMN updated_at TEXT;
    ALTER TABLE workouts ADD COLUMN deleted_at TEXT;
    UPDATE workouts SET updated_at=created_at;
    CREATE TABLE mutation_receipts (
      user_id TEXT NOT NULL, request_key TEXT NOT NULL, operation TEXT NOT NULL,
      target_id TEXT NOT NULL, payload_hash TEXT NOT NULL, response_json TEXT,
      PRIMARY KEY(user_id,request_key)
    );
    CREATE TABLE workout_drafts (
      id TEXT PRIMARY KEY, user_id TEXT NOT NULL, form_json TEXT NOT NULL,
      revision INTEGER NOT NULL, updated_at TEXT NOT NULL,
      deleted_at TEXT, completed_workout_id TEXT
    );
    CREATE INDEX drafts_owner ON workout_drafts(user_id,updated_at DESC);
    PRAGMA user_version=2; COMMIT;`);
  if(version<3)db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE workout_set_analyses(capture_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,workout_set_id TEXT NOT NULL UNIQUE REFERENCES workout_sets(id) ON DELETE CASCADE,data_json TEXT NOT NULL);
    CREATE INDEX analysis_owner ON workout_set_analyses(user_id,capture_id);
    CREATE TABLE motion_leases(user_id TEXT PRIMARY KEY,capture_id TEXT NOT NULL,controller_id TEXT NOT NULL,lease_token TEXT NOT NULL,draft_id TEXT,expires_at INTEGER NOT NULL);
    PRAGMA user_version=3; COMMIT;`);
  if(version<4)db.exec(`BEGIN IMMEDIATE;
    CREATE TABLE activity_timers(capture_id TEXT PRIMARY KEY,user_id TEXT NOT NULL,workout_exercise_id TEXT NOT NULL UNIQUE REFERENCES workout_exercises(id) ON DELETE CASCADE,data_json TEXT NOT NULL);
    CREATE TABLE hc_connections(user_id TEXT NOT NULL,scope_id TEXT NOT NULL,permission_status TEXT NOT NULL,checked_at TEXT NOT NULL,accepting INTEGER NOT NULL DEFAULT 1,PRIMARY KEY(user_id,scope_id));
    CREATE TABLE hc_imports(id TEXT PRIMARY KEY,user_id TEXT NOT NULL,scope_id TEXT NOT NULL,record_id TEXT NOT NULL,origin TEXT NOT NULL,source_modified_at TEXT NOT NULL,name TEXT NOT NULL,exercise_code TEXT NOT NULL,started_at TEXT NOT NULL,ended_at TEXT NOT NULL,duration_seconds INTEGER NOT NULL,status TEXT NOT NULL,revision INTEGER NOT NULL,source_hash TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,deleted_at TEXT,decision TEXT,UNIQUE(user_id,scope_id,origin,record_id));
    CREATE INDEX hc_history ON hc_imports(user_id,started_at DESC);
    PRAGMA user_version=4; COMMIT;`);
  db.function("fold_text", (v) =>
    String(v ?? "")
      .normalize("NFC")
      .toLocaleLowerCase("vi-VN"),
  );
  const seed = db.prepare(
    "INSERT OR IGNORE INTO exercise_types(id,code,name,measurement_mode,instructions) VALUES(?,?,?,?,?)",
  );
  for (const [code, name, mode, instructions] of EXERCISES)
    seed.run(code, code, name, mode, instructions);

  function catalog() {
    return db
      .prepare("SELECT * FROM exercise_types WHERE is_active=1 ORDER BY rowid")
      .all()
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
  function summary(row) {
    const cameraSetCount=db.prepare('SELECT count(*) n FROM workout_set_analyses a JOIN workout_sets s ON s.id=a.workout_set_id JOIN workout_exercises e ON e.id=s.workout_exercise_id WHERE e.workout_id=?').get(row.id).n;
    const items = db
      .prepare(
        "SELECT id,exercise_type_id,name_snapshot FROM workout_exercises WHERE workout_id=? ORDER BY position",
      )
      .all(row.id);
    const setCount = db
      .prepare(
        "SELECT count(*) AS n FROM workout_sets s JOIN workout_exercises e ON e.id=s.workout_exercise_id WHERE e.workout_id=?",
      )
      .get(row.id).n;
    return {
      id: row.id,
      name: row.name,
      kind: "INTERNAL_DETAIL",
      status: "COMPLETED",
      source: cameraSetCount>0||db.prepare('SELECT 1 FROM activity_timers t JOIN workout_exercises e ON e.id=t.workout_exercise_id WHERE e.workout_id=?').get(row.id)?'INTERNAL':'MANUAL',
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
        confirmedSetCount: setCount,
      },
      exerciseNames: items.map((i) => i.name_snapshot),
    };
  }
  function detail(userId, id) {
    const row = db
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
    return {
      ...summary(row),
      items: db
        .prepare(
          "SELECT * FROM workout_exercises WHERE workout_id=? ORDER BY position",
        )
        .all(id)
        .map((e) => {
          const sets = db
            .prepare(
              "SELECT * FROM workout_sets WHERE workout_exercise_id=? ORDER BY position",
            )
            .all(e.id)
            .map((s) => ({
              id: s.id,
              position: s.position,
              status: "CONFIRMED",
              recordingMethod: readAnalysis(db,s.id)?'CAMERA':'MANUAL',
              analysis:readAnalysis(db,s.id),
              confirmedReps: s.reps,
              recordedDurationSeconds: s.duration_seconds,
              endedEarly: Boolean(s.ended_early),
              notes: s.notes,
            }));
          return {
            id: e.id,
            exerciseTypeId: e.exercise_type_id,
            position: e.position,
            exerciseCodeSnapshot: e.code_snapshot,
            exerciseNameSnapshot: e.name_snapshot,
            measurementModeSnapshot: e.mode_snapshot,
            continuousDurationSeconds: e.continuous_seconds,
            timer:readTimer(db,e.id),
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
        }),
    };
  }
  function create(userId, key, hash, payload) {
    const ownsTransaction = !db.isTransaction;
    if (ownsTransaction) db.exec("BEGIN IMMEDIATE");
    try {
      const previous = db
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
        const data = detail(userId, previous.id);
        if (ownsTransaction) db.exec("COMMIT");
        return { data, replayed: true };
      }
      const id = randomUUID(),
        now = new Date().toISOString();
      db.prepare(
        "INSERT INTO workouts(id,user_id,name,started_at,ended_at,duration_seconds,notes,request_key,payload_hash,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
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
      );
      const insertItem = db.prepare(
        "INSERT INTO workout_exercises VALUES(?,?,?,?,?,?,?,?,?)",
      );
      const insertSet = db.prepare(
        "INSERT INTO workout_sets VALUES(?,?,?,?,?,?,?)",
      );
      payload.items.forEach((item, index) => {
        const type = db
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
        insertItem.run(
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
        attachTimer(db,userId,entryId,item.timer);
        item.sets.forEach((set, si) => {
          const setId=randomUUID();
          insertSet.run(
            setId,
            entryId,
            si + 1,
            set.confirmedReps,
            set.recordedDurationSeconds,
            Number(set.endedEarly),
            set.notes,
          );
          attachAnalysis(db,userId,setId,set.analysis);
        });
      });
      quarantineImportedOverlaps(db,userId,id);
      const data = detail(userId, id);
      if (ownsTransaction) db.exec("COMMIT");
      return { data, replayed: false };
    } catch (error) {
      if (ownsTransaction) db.exec("ROLLBACK");
      throw error;
    }
  }
  function list(userId, { limit, from, to, after, q, exerciseTypeId }) {
    const clauses = ["user_id=?", "deleted_at IS NULL"],
      args = [userId];
    if (q) {
      clauses.push("instr(fold_text(name),fold_text(?))>0");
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
    const rows = db
      .prepare(
        `SELECT * FROM workouts WHERE ${clauses.join(" AND ")} ORDER BY started_at DESC,id DESC LIMIT ?`,
      )
      .all(...args, limit + 1);
    const more = rows.length > limit;
    const page = rows.slice(0, limit);
    return {
      items: page.map(summary),
      last: more
        ? { startedAt: page.at(-1).started_at, id: page.at(-1).id }
        : null,
    };
  }
  return installMilestoneTwo({
    db,
    catalog,
    create,
    list,
    detail,
    close: () => db.close(),
  });
}
