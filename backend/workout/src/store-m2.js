import { randomUUID } from "node:crypto";
import { ApiError, invalid } from "./errors.js";
import { estimateCoachEnergy } from './coach-energy.js';
import {attachAnalysis} from './motion-analysis.js';
import {attachTimer} from './activity-timers.js';
import {quarantineImportedOverlaps} from './import-duplicates.js';

export function installMilestoneTwo(store) {
  const { db, detail } = store;
  async function receipt(userId, key, operation, id, hash) {
    const previous = await db
      .prepare(
        "SELECT * FROM mutation_receipts WHERE user_id=? AND request_key=?",
      )
      .get(userId, key);
    if (!previous) return null;
    if (
      previous.operation !== operation ||
      previous.target_id !== id ||
      previous.payload_hash !== hash
    )
      throw new ApiError(
        409,
        "IDEMPOTENCY_KEY_REUSED",
        "Mã thao tác đã dùng với nội dung khác. Không tự gửi thành thao tác mới.",
      );
    return JSON.parse(previous.response_json);
  }
  async function remember(userId, key, operation, id, hash, data) {
    await db.prepare("INSERT INTO mutation_receipts VALUES(?,?,?,?,?,?)").run(
      userId,
      key,
      operation,
      id,
      hash,
      JSON.stringify(data),
    );
  }
  function checkVersion(actual, expected) {
    if (actual !== expected)
      throw new ApiError(
        409,
        "REVISION_CONFLICT",
        "Dữ liệu đã thay đổi trên thiết bị khác. Hãy xem bản mới trước khi sửa tiếp.",
      );
  }
  async function ownedWorkout(userId, id) {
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
      throw new ApiError(410, "WORKOUT_DELETED", "Buổi tập đã bị xóa.");
    return row;
  }
  function update(userId, id, revision, key, hash, payload, profileWeight = null) {
    return db.write(userId, async () => {
      const replay = await receipt(userId, key, "update", id, hash);
      if (replay) return { data: await detail(userId, id), replayed: true };
      const original = await ownedWorkout(userId, id);
      checkVersion(original.revision, revision);
      if (await db.prepare('SELECT 1 FROM training_sessions WHERE workout_id=?').get(id))
        throw new ApiError(409, 'TRAINING_LINKED', 'Buổi được giao giữ nguyên kết quả từng bước. Mở tổng kết buổi để xem chi tiết.');
      const old = await detail(userId, id),
        itemIds = new Set(),
        setIds = new Set();
      const prepared = await Promise.all(payload.items.map(async (item, index) => {
        const existing = item.id
          ? old.items.find((i) => i.id === item.id)
          : null;
        if (
          item.id &&
          (!existing ||
            existing.exerciseTypeId !== item.exerciseTypeId ||
            itemIds.has(item.id))
        )
          throw invalid(
            `items[${index}].id`,
            "ID lượt bài không hợp lệ cho buổi này.",
          );
        if (item.id) itemIds.add(item.id);
        const type = await db
          .prepare("SELECT * FROM exercise_types WHERE id=? AND is_active=1")
          .get(item.exerciseTypeId);
        if (!type || type.measurement_mode !== item.measurementMode)
          throw invalid(
            `items[${index}].exerciseTypeId`,
            "Bài không còn hợp lệ.",
          );
        return {
          ...item,
          id: item.id || randomUUID(),
          snapshot: existing,
          timer:item.timer??existing?.timer??null,
          type,
          sets: item.sets.map((set, si) => {
            const originalSet=existing?.sets.find(s=>s.id===set.id);
            if (
              set.id &&
              (!existing?.sets.some((s) => s.id === set.id) ||
                setIds.has(set.id))
            )
              throw invalid(
                `items[${index}].sets[${si}].id`,
                "ID hiệp không thuộc lượt bài này.",
              );
            if (set.id) setIds.add(set.id);
            const analysis=set.analysis??originalSet?.analysis??null;
            if(analysis&&analysis.measurement!=='HOLD'&&set.recordedDurationSeconds!==Math.ceil(analysis.activeDurationMs/1000))throw invalid(`items[${index}].sets[${si}].recordedDurationSeconds`,'Giữ thời lượng gốc của hiệp camera.');
            return { ...set, id: set.id || randomUUID(),analysis };
          }),
        };
      }));
      // Move positions out of the unique range, then update retained rows in place.
      await db.prepare('UPDATE workout_exercises SET position=position+10000 WHERE workout_id=?').run(id);
      for(const e of old.items){await db.prepare('UPDATE workout_sets SET position=position+10000 WHERE workout_exercise_id=?').run(e.id);if(!prepared.some(i=>i.id===e.id))await db.prepare('DELETE FROM workout_exercises WHERE id=? AND workout_id=?').run(e.id,id);}
      const insertItem = db.prepare(
        "INSERT INTO workout_exercises VALUES(?,?,?,?,?,?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE position=incoming.position,continuous_seconds=incoming.continuous_seconds,notes=incoming.notes",
      );
      const insertSet = db.prepare(
        "INSERT INTO workout_sets VALUES(?,?,?,?,?,?,?) AS incoming ON DUPLICATE KEY UPDATE position=incoming.position,reps=incoming.reps,duration_seconds=incoming.duration_seconds,ended_early=incoming.ended_early,notes=incoming.notes",
      );
      for (const [index, i] of prepared.entries()) {
        await insertItem.run(
          i.id,
          id,
          i.exerciseTypeId,
          index + 1,
          i.snapshot?.exerciseCodeSnapshot ?? i.type.code,
          i.snapshot?.exerciseNameSnapshot ?? i.type.name,
          i.measurementMode,
          i.continuousDurationSeconds,
          i.notes,
        );
        const retained=old.items.find(e=>e.id===i.id);
        for(const s of retained?.sets??[])if(!i.sets.some(next=>next.id===s.id))await db.prepare('DELETE FROM workout_sets WHERE id=? AND workout_exercise_id=?').run(s.id,i.id);
        await attachTimer(db,userId,i.id,i.timer);
        for (const [si, s] of i.sets.entries()) {
          await insertSet.run(
            s.id,
            i.id,
            si + 1,
            s.confirmedReps,
            s.recordedDurationSeconds,
            Number(s.endedEarly),
            s.notes,
          );
          await attachAnalysis(db,userId,s.id,s.analysis);
        }
      }
      const coachEnergy = estimateCoachEnergy(prepared, profileWeight, old.coachEnergy);
      await db.prepare(
        "UPDATE workouts SET name=?,started_at=?,ended_at=?,duration_seconds=?,notes=?,coach_energy_json=?,revision=revision+1,updated_at=? WHERE id=?",
      ).run(
        payload.name,
        payload.startedAt,
        payload.endedAt,
        payload.recordedDurationSeconds,
        payload.notes,
        coachEnergy ? JSON.stringify(coachEnergy) : null,
        new Date().toISOString(),
        id,
      );
      const data = await detail(userId, id);
      await quarantineImportedOverlaps(db,userId,id);
      await remember(userId, key, "update", id, hash, {
        id,
        revision: data.revision,
      });
      return { data, replayed: false };
    });
  }
  function remove(userId, id, revision, key, hash) {
    return db.write(userId, async () => {
      const replay = await receipt(userId, key, "delete", id, hash);
      if (replay) return { data: replay, replayed: true };
      const row = await ownedWorkout(userId, id);
      checkVersion(row.revision, revision);
      const now = new Date().toISOString();
      await db.prepare("UPDATE training_sessions SET status='VOID',workout_id=NULL,results_json='[]',summary_json=NULL WHERE workout_id=?").run(id);
      await db.prepare("DELETE FROM workout_exercises WHERE workout_id=?").run(id);
      // Keep a tombstone and creation key so a delayed original POST cannot resurrect it.
      await db.prepare(
        "UPDATE workouts SET name='Buổi đã xóa',notes=NULL,coach_energy_json=NULL,ended_at=NULL,started_at=created_at,duration_seconds=1,deleted_at=?,updated_at=?,revision=revision+1 WHERE id=?",
      ).run(now, now, id);
      const data = { id, deleted: true, revision: revision + 1 };
      await remember(userId, key, "delete", id, hash, data);
      return { data, replayed: false };
    });
  }
  function draftRecord(row) {
    return {
      id: row.id,
      form: JSON.parse(row.form_json),
      revision: row.revision,
      updatedAt: row.updated_at,
    };
  }
  async function draft(userId, id) {
    const row = await db
      .prepare("SELECT * FROM workout_drafts WHERE id=? AND user_id=?")
      .get(id, userId);
    if (!row)
      throw new ApiError(
        404,
        "DRAFT_NOT_FOUND",
        "Không tìm thấy bản nháp bạn có quyền xem.",
      );
    if (row.deleted_at)
      throw new ApiError(
        410,
        "DRAFT_CLOSED",
        row.completed_workout_id
          ? "Bản nháp đã hoàn tất thành buổi tập."
          : "Bản nháp đã bị xóa.",
      );
    return draftRecord(row);
  }
  async function drafts(userId) {
    return (await db
      .prepare(
        "SELECT id,revision,updated_at,JSON_UNQUOTE(JSON_EXTRACT(form_json,'$.name')) AS name FROM workout_drafts WHERE user_id=? AND deleted_at IS NULL ORDER BY updated_at DESC,id DESC",
      )
      .all(userId))
      .map((r) => ({
        id: r.id,
        name: r.name || "Buổi chưa đặt tên",
        revision: r.revision,
        updatedAt: r.updated_at,
      }));
  }
  async function checkCameraLease(userId, id, at) {
    const active = await db.prepare("SELECT 1 FROM motion_leases WHERE user_id=? AND draft_id=? AND expires_at>?").get(userId, id, at);
    if (active) throw new ApiError(409, "DRAFT_CONTROLLED_BY_CAMERA", "Bản nháp đang có hiệp camera điều khiển trực tiếp. Kết thúc hiệp trước khi sửa/xóa.");
  }
  function saveDraft(userId, id, revision, key, hash, form, clock = Date.now) {
    return db.write(userId, async () => {
      await checkCameraLease(userId, id, clock());
      const replay = await receipt(userId, key, "draft-save", id, hash);
      if (replay) {
        if (replay.closed)
          throw new ApiError(
            410,
            "DRAFT_CLOSED",
            "Bản nháp đã hoàn tất hoặc bị xóa.",
          );
        return { data: await draft(userId, id), replayed: true };
      }
      const row = await db.prepare("SELECT * FROM workout_drafts WHERE id=?").get(id);
      if (row && row.user_id !== userId)
        throw new ApiError(404, "DRAFT_NOT_FOUND", "Không tìm thấy bản nháp.");
      if (row?.deleted_at)
        throw new ApiError(
          410,
          "DRAFT_CLOSED",
          "Bản nháp đã hoàn tất hoặc bị xóa.",
        );
      checkVersion(row?.revision ?? 0, revision);
      const now = new Date().toISOString();
      if (row)
        await db.prepare(
          "UPDATE workout_drafts SET form_json=?,revision=revision+1,updated_at=? WHERE id=?",
        ).run(JSON.stringify(form), now, id);
      else {
        try {
          await db.prepare(
            "INSERT INTO workout_drafts(id,user_id,form_json,revision,updated_at) VALUES(?,?,?,1,?)",
          ).run(id, userId, JSON.stringify(form), now);
        } catch (error) {
          if (error.code !== "ER_DUP_ENTRY") throw error;
          throw new ApiError(404, "DRAFT_NOT_FOUND", "Không tìm thấy bản nháp.");
        }
      }
      const data = await draft(userId, id);
      await remember(userId, key, "draft-save", id, hash, { id });
      return { data, replayed: false };
    });
  }
  function removeDraft(userId, id, revision, key, hash, clock = Date.now) {
    return db.write(userId, async () => {
      await checkCameraLease(userId, id, clock());
      const replay = await receipt(userId, key, "draft-delete", id, hash);
      if (replay) return { data: replay, replayed: true };
      const row = await draft(userId, id);
      checkVersion(row.revision, revision);
      await db.prepare(
        "UPDATE mutation_receipts SET response_json=? WHERE user_id=? AND target_id=? AND operation='draft-save'",
      ).run(JSON.stringify({ closed: true }), userId, id);
      await db.prepare(
        "UPDATE workout_drafts SET deleted_at=?,revision=revision+1,form_json='{}' WHERE id=?",
      ).run(new Date().toISOString(), id);
      const data = { id, deleted: true, revision: revision + 1 };
      await remember(userId, key, "draft-delete", id, hash, data);
      return { data, replayed: false };
    });
  }
  function completeDraft(userId, id, revision, key, hash, payload, clock = Date.now, profileWeight = null) {
    return db.write(userId, async () => {
      await checkCameraLease(userId, id, clock());
      const replay = await receipt(userId, key, "draft-complete", id, hash);
      if (replay) return { data: await detail(userId, replay.id), replayed: true };
      const row = await draft(userId, id);
      checkVersion(row.revision, revision);
      // create joins this transaction; draft closure and completed workout are inseparable.
      const result = await store.create(userId, key, hash, payload, profileWeight);
      await db.prepare(
        "UPDATE mutation_receipts SET response_json=? WHERE user_id=? AND target_id=? AND operation='draft-save'",
      ).run(JSON.stringify({ closed: true }), userId, id);
      await db.prepare(
        "UPDATE workout_drafts SET deleted_at=?,completed_workout_id=?,revision=revision+1,form_json='{}' WHERE id=?",
      ).run(new Date().toISOString(), result.data.id, id);
      await remember(userId, key, "draft-complete", id, hash, { id: result.data.id });
      return result;
    });
  }
  async function weekly(userId, weekStart) {
    const first = new Date(weekStart + "T00:00:00+07:00");
    const next = new Date(first.getTime() + 7 * 86400000);
    const rows = await db
      .prepare(
        "SELECT DATE_FORMAT(DATE_ADD(STR_TO_DATE(started_at, '%Y-%m-%dT%H:%i:%s.%fZ'), INTERVAL 7 HOUR), '%Y-%m-%d') AS date,count(*) AS workoutCount,sum(duration_seconds) AS recordedDurationSeconds FROM workouts WHERE user_id=? AND deleted_at IS NULL AND started_at>=? AND started_at<? GROUP BY date",
      )
      .all(userId, first.toISOString(), next.toISOString());
    const days = Array.from({ length: 7 }, (_, i) => {
      const date = new Date(Date.parse(weekStart + "T00:00:00Z") + i * 86400000)
        .toISOString()
        .slice(0, 10);
      const row = rows.find((r) => r.date === date);
      return {
        date,
        workoutCount: Number(row?.workoutCount ?? 0),
        recordedDurationSeconds: Number(row?.recordedDurationSeconds ?? 0),
        dataStatus: row ? "RECORDED" : "NO_RECORDS",
      };
    });
    return {
      weekStart,
      weekEnd: new Date(Date.parse(weekStart + "T00:00:00Z") + 7 * 86400000)
        .toISOString()
        .slice(0, 10),
      timeZone: "Asia/Ho_Chi_Minh",
      source: "INTERNAL",
      workoutCount: days.reduce((n, d) => n + d.workoutCount, 0),
      recordedDurationSeconds: days.reduce(
        (n, d) => n + d.recordedDurationSeconds,
        0,
      ),
      recordedDayCount: days.filter((d) => d.workoutCount > 0).length,
      days,
      generatedAt: new Date().toISOString(),
    };
  }
  return {
    ...store,
    update,
    remove,
    draft,
    drafts,
    saveDraft,
    removeDraft,
    completeDraft,
    weekly: (...args) => db.read(() => weekly(...args)),
  };
}
