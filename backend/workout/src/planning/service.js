import { createHash, randomUUID } from "node:crypto";
import { ApiError, invalid } from "../errors.js";
import { workoutContentLock, workoutLibraryRepository } from "../library/repository.js";
import { addDays, applyEdits, buildPlan, calendar, conflict, copySelection, dateInVietnam, hasConsecutive, missing,
  monday, needsReplacement, selectedItems, snapshotLookup, validateItems } from "./rules.js";

const json = value => typeof value === "string" ? JSON.parse(value) : value;
const formatNames = ["full", "short"];
const dateString = value => value instanceof Date ? value.toISOString().slice(0, 10) : value;
const planView = row => row && ({
  id: row.id, version: row.version, program: { id: row.program_id, version: row.program_version },
  level: row.level, goal: row.goal, track: row.track, status: row.status, total: row.total_sessions,
  nextSequence: row.next_seq_no, startedOn: dateString(row.started_on), explanation: row.recommendation_reason,
});
const itemView = row => ({ itemKey: row.item_key, exerciseCode: row.exercise_code, variantCode: row.variant_code,
  sets: row.sets, target: row.target, restSeconds: row.rest_seconds, snapshot: json(row.snapshot), modified: !!row.modified });
const publicSession = ({ origin: _origin, ...session }) => session;
const validateVersion = (actual, expected) => { if ((actual ?? null) !== expected) throw conflict(); };

export function workoutPlanningService(db, now = Date.now, syncReminder = async () => {}) {
  const library = workoutLibraryRepository(db);
  const currentDate = () => dateInVietnam(now());
  const profile = async user => {
    const row = await db.prepare("SELECT * FROM workout_profiles WHERE user_id=?").get(user);
    return row ? { ...json(row.settings), healthAccepted: true, version: row.version } : null;
  };
  async function plans(user) {
    return (await db.prepare("SELECT * FROM workout_plans WHERE user_id=? ORDER BY started_at DESC,id DESC").all(user)).map(planView);
  }
  async function plan(user, id) {
    const row = await db.prepare("SELECT * FROM workout_plans WHERE user_id=? AND id=?").get(user, id);
    if (!row) throw missing();
    return planView(row);
  }
  async function currentPlan(user) {
    return planView(await db.prepare("SELECT * FROM workout_plans WHERE user_id=? AND status='ACTIVE'").get(user)) ?? null;
  }
  async function sessions(planId) {
    const rows = await db.prepare("SELECT s.*,r.deleted_at AS result_deleted FROM workout_plan_sessions s " +
      "LEFT JOIN workout_runs r ON r.id=s.workout_id WHERE s.plan_id=? ORDER BY s.seq_no").all(planId);
    const items = await db.prepare("SELECT i.* FROM workout_plan_items i JOIN workout_plan_sessions s ON s.id=i.plan_session_id " +
      "WHERE s.plan_id=? ORDER BY i.position").all(planId);
    const indexed = Map.groupBy(items, row => row.plan_session_id);
    return rows.map(row => {
      const groups = Map.groupBy(indexed.get(row.id) ?? [], item => item.format);
      return { id: row.id, sourceId: row.source_session_id, sequence: row.seq_no, week: row.week_no, testKind: row.test_kind,
        title: row.title, minutes: row.minutes, status: row.status, doneOn: dateString(row.done_on),
        deletedResult: row.result_deleted != null,
        origin: json(row.origin), full: (groups.get("FULL") ?? []).map(itemView), short: (groups.get("SHORT") ?? []).map(itemView) };
    });
  }
  function checkHealth(settings, previous) {
    if (!settings.healthAccepted && !previous?.healthAccepted) throw invalid("healthAccepted", "Hãy xác nhận bạn đã đọc lưu ý sức khỏe.");
  }
  const saveProfile = async (user, settings, previous) => {
    await db.prepare("INSERT IGNORE INTO workout_week_targets VALUES (?,?,?)")
      .run(user, monday(currentDate()), previous?.sessionsPerWeek ?? settings.sessionsPerWeek);
    await db.prepare("INSERT INTO workout_profiles (user_id,settings,health_notice_ack_at,version) VALUES (?,?,UTC_TIMESTAMP(3),1) " +
      "ON DUPLICATE KEY UPDATE settings=?,version=version+1").run(user, JSON.stringify(settings), JSON.stringify(settings));
    return { ...settings, healthAccepted: true, version: (previous?.version ?? 0) + 1 };
  };
  async function build(settings, programRef, edits = []) {
    const source = await library.assignableVersion(settings.level, settings.goal);
    if (programRef && (source.id !== programRef.id || source.version !== programRef.version)) {
      throw conflict("Chương trình mẫu vừa thay đổi. Hãy xem lại đề xuất.");
    }
    const draft = buildPlan(source, settings);
    const result = applyEdits(draft.sessions, edits, snapshotLookup(await library.exercises(false)));
    return { ...draft, sessions: result.sessions };
  }
  async function preview(user, input) {
    return db.read(async () => {
      const before = await profile(user);
      checkHealth(input.settings, before);
      const active = await currentPlan(user);
      const draft = await build(input.settings, input.program, input.edits);
      return { ...draft, sessions: draft.sessions.map(publicSession), profileVersion: before?.version ?? null,
        replacing: active, consecutive: hasConsecutive(input.settings.trainingDays) };
    });
  }
  async function saveItems(sessionId, session) {
    const insert = db.prepare("INSERT INTO workout_plan_items (plan_session_id,format,position,item_key,exercise_code,variant_code,sets,target,rest_seconds,snapshot,modified) VALUES (?,?,?,?,?,?,?,?,?,?,?)");
    for (const format of formatNames) {
      for (const [index, item] of session[format].entries()) {
        await insert.run(sessionId, format.toUpperCase(), index + 1, item.itemKey, item.exerciseCode, item.variantCode,
          item.sets, item.target, item.restSeconds, JSON.stringify(item.snapshot), Number(item.modified));
      }
    }
  }
  async function start(user, input) {
    return db.write(user, async () => {
      const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
      const existing = await db.prepare("SELECT id,request_hash FROM workout_plans WHERE user_id=? AND request_id=?").get(user, input.requestId);
      if (existing) {
        if (digest !== existing.request_hash) throw conflict("Lượt gửi lại có dữ liệu khác.");
        return plan(user, existing.id);
      }
      await db.lockWriter(workoutContentLock);
      const previous = await profile(user);
      validateVersion(previous?.version, input.profileVersion);
      checkHealth(input.settings, previous);
      if (await db.prepare("SELECT id FROM workout_runs WHERE active_user_id=?").get(user))
        throw conflict("Hãy xử lý buổi tập đang dở trước khi lập lại kế hoạch.");
      const active = await currentPlan(user);
      validateVersion(active?.version, input.replacing?.version ?? null);
      if ((active?.id ?? null) !== (input.replacing?.id ?? null)) throw conflict();
      if (active && !input.confirmReplace) throw conflict("Hãy xác nhận thay kế hoạch đang hiệu lực.");
      if (active && await db.prepare("SELECT id FROM training_sessions WHERE user_id=? AND status='ACTIVE' LIMIT 1").get(user)) {
        throw conflict("Hãy kết thúc hoặc hủy buổi đang tập trước khi thay kế hoạch.");
      }
      const draft = await build(input.settings, input.program, input.edits);
      await saveProfile(user, input.settings, previous);
      await syncReminder(db.connection(), user, input.settings, currentDate());
      if (active) await db.prepare("UPDATE workout_plans SET status='REPLACED',ended_at=UTC_TIMESTAMP(3),version=version+1 WHERE id=?").run(active.id);
      const id = randomUUID();
      await db.prepare("INSERT INTO workout_plans (id,user_id,program_id,program_version,level,goal,track,status,total_sessions,next_seq_no,recommendation_reason,version,started_on,started_at,request_id,request_hash) " +
        "VALUES (?,?,?,?,?,?,?,'ACTIVE',?,1,?,1,?,UTC_TIMESTAMP(3),?,?)").run(id, user, draft.program.id, draft.program.version,
        input.settings.level, input.settings.goal, draft.track, draft.sessions.length, draft.explanation, currentDate(), input.requestId, digest);
      const insert = db.prepare("INSERT INTO workout_plan_sessions (id,plan_id,source_session_id,seq_no,week_no,kind,test_kind,title,minutes,status,origin) " +
        "VALUES (?,?,?,?,?,?,?,?,?,'PENDING',?)");
      for (const session of draft.sessions) {
        const sessionId = randomUUID();
        await insert.run(sessionId, id, session.sourceId, session.sequence, session.week, session.testKind ? "TEST" : "NORMAL",
          session.testKind, session.title, session.minutes, JSON.stringify(session.origin));
        await saveItems(sessionId, session);
      }
      return plan(user, id);
    });
  }
  async function changeSettings(user, { settings, version }) {
    return db.write(user, async () => {
      const previous = await profile(user);
      if (!previous) throw missing();
      validateVersion(previous.version, version);
      if (needsReplacement(previous, settings)) throw new ApiError(409, "NEW_PLAN_REQUIRED", "Hãy xem lại và xác nhận kế hoạch mới.");
      checkHealth(settings, previous);
      const result = await saveProfile(user, settings, previous);
      if (await currentPlan(user)) await syncReminder(db.connection(), user, settings, currentDate());
      return result;
    });
  }
  async function editPlan(user, id, input) {
    return db.write(user, async () => {
      await db.lockWriter(workoutContentLock);
      const chosen = await plan(user, id);
      if (chosen.status !== "ACTIVE") throw conflict("Kế hoạch này đã kết thúc.");
      validateVersion(chosen.version, input.version);
      const result = applyEdits(await sessions(id), input.edits, snapshotLookup(await library.exercises(false)));
      for (const changed of result.sessions.filter(row => result.changed.has(row.sequence))) {
        await db.prepare("DELETE FROM workout_plan_items WHERE plan_session_id=?").run(changed.id);
        await saveItems(changed.id, changed);
      }
      await db.prepare("UPDATE workout_plans SET version=version+1 WHERE id=?").run(id);
      return { plan: await plan(user, id), sessions: result.sessions.map(publicSession) };
    });
  }
  async function readPlan(user, id) {
    return db.read(async () => ({ plan: await plan(user, id), sessions: (await sessions(id)).map(publicSession) }));
  }
  async function sets(user) {
    const rows = await db.prepare("SELECT * FROM workout_custom_sets WHERE user_id=? AND deleted_at IS NULL ORDER BY updated_at DESC,id").all(user);
    return Promise.all(rows.map(async row => {
      const [items, days] = await Promise.all([
        db.prepare("SELECT * FROM workout_custom_set_items WHERE custom_set_id=? ORDER BY position").all(row.id),
        db.prepare("SELECT scheduled_date FROM workout_custom_set_days WHERE custom_set_id=? ORDER BY scheduled_date").all(row.id),
      ]);
      return { id: row.id, version: row.version, name: row.name, copiedFrom: row.copied_from_plan_session_id,
        items: items.map(itemView), dates: days.map(day => dateString(day.scheduled_date)) };
    }));
  }
  async function saveSet(user, id, input) {
    return db.write(user, async () => {
      await db.lockWriter(workoutContentLock);
      const present = id ? (await sets(user)).find(row => row.id === id) : null;
      if (id && !present) throw missing();
      if (present) validateVersion(present.version, input.version);
      const source = present ? present.copiedFrom : input.copiedFrom ?? null;
      if (source && !present && !await db.prepare("SELECT s.id FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id WHERE s.id=? AND p.user_id=?").get(source, user)) throw missing();
      const lookup = snapshotLookup(await library.exercises(false));
      for (const item of present?.items ?? []) {
        const key = item.exerciseCode + "/" + item.variantCode;
        if (!lookup.has(key)) lookup.set(key, item.snapshot);
      }
      const items = input.items.map(item => copySelection(item, lookup));
      validateItems(items);
      const setId = id ?? randomUUID();
      if (id) {
        await db.prepare("UPDATE workout_custom_sets SET name=?,version=version+1,updated_at=UTC_TIMESTAMP(3) WHERE id=?").run(input.name, id);
        await db.prepare("DELETE FROM workout_custom_set_items WHERE custom_set_id=?").run(id);
        await db.prepare("DELETE FROM workout_custom_set_days WHERE custom_set_id=?").run(id);
      } else {
        await db.prepare("INSERT INTO workout_custom_sets (id,user_id,name,version,copied_from_plan_session_id,created_at,updated_at) " +
          "VALUES (?,?,?,1,?,UTC_TIMESTAMP(3),UTC_TIMESTAMP(3))").run(setId, user, input.name, source);
      }
      for (const [index, item] of items.entries()) await db.prepare("INSERT INTO workout_custom_set_items " +
        "(custom_set_id,position,exercise_code,variant_code,sets,target,rest_seconds,snapshot) VALUES (?,?,?,?,?,?,?,?)")
        .run(setId, index + 1, item.exerciseCode, item.variantCode, item.sets, item.target, item.restSeconds, JSON.stringify(item.snapshot));
      const dates = [...new Set(input.dates)].sort();
      for (const date of dates) await db.prepare("INSERT INTO workout_custom_set_days (custom_set_id,scheduled_date) VALUES (?,?)").run(setId, date);
      return { id: setId, name: input.name, version: (present?.version ?? 0) + 1, copiedFrom: source, items, dates };
    });
  }
  async function removeSet(user, id, version) {
    return db.write(user, async () => {
      const row = await db.prepare("SELECT version FROM workout_custom_sets WHERE id=? AND user_id=? AND deleted_at IS NULL").get(id, user);
      if (!row) throw missing();
      validateVersion(row.version, version);
      await db.prepare("UPDATE workout_custom_sets SET deleted_at=UTC_TIMESTAMP(3),version=version+1 WHERE id=?").run(id);
    });
  }
  async function overview(user, week) {
    return db.read(async () => {
      const today = currentDate();
      const start = monday(week ?? today);
      if (week && (week > addDays(today, 365) || week < addDays(today, -365))) throw invalid("week", "Chọn tuần trong khoảng một năm tính từ hôm nay.");
      const [settings, history, customSets, doneToday] = await Promise.all([
        profile(user), plans(user), sets(user), db.prepare("SELECT s.id FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id " +
          "WHERE p.user_id=? AND s.done_on=? LIMIT 1").get(user, today),
      ]);
      const selected = history.find(row => row.status === "ACTIVE") ?? history.find(row => row.status === "COMPLETED") ?? null;
      const ordered = selected ? (await sessions(selected.id)).map(publicSession) : [];
      const placements = customSets.flatMap(set => set.dates.map(date => ({ date, id: set.id, name: set.name })));
      const weekData = calendar(today, start, settings, selected, ordered, placements, !!doneToday);
      const next = weekData.today.next;
      return { profile: settings, plan: selected, sessions: ordered, history, sets: customSets, weekStart: start, ...weekData,
        today: { ...weekData.today, next: next ? { ...next, items: selectedItems(next, settings.length) } : null } };
    });
  }
  // Called by the workout execution service after saving the actual workout and its start date.
  async function advance(user, { planId, sessionId, outcome, workoutId, startedOn }) {
    if (outcome === "CANCELLED") return null;
    if (!["DONE", "PARTIAL"].includes(outcome) || !workoutId || !startedOn) throw invalid("outcome", "Kết quả buổi tập không hợp lệ.");
    return db.write(user, async () => {
      const chosen = await plan(user, planId);
      const row = await db.prepare("SELECT * FROM workout_plan_sessions WHERE id=? AND plan_id=?").get(sessionId, planId);
      if (!row) throw missing();
      if (row.workout_id === workoutId) return chosen;
      if (chosen.status !== "ACTIVE" || row.seq_no !== chosen.nextSequence || row.status !== "PENDING") throw conflict("Buổi kế hoạch đã thay đổi.");
      if (await db.prepare("SELECT s.id FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id WHERE p.user_id=? AND s.done_on=?").get(user, startedOn)) {
        throw conflict("Bạn đã tập một buổi kế hoạch trong ngày này.");
      }
      await db.prepare("UPDATE workout_plan_sessions SET status=?,workout_id=?,done_on=? WHERE id=?").run(outcome, workoutId, startedOn, sessionId);
      const complete = chosen.nextSequence === chosen.total;
      await db.prepare("UPDATE workout_plans SET next_seq_no=next_seq_no+1,version=version+1,status=?,ended_at=IF(?,UTC_TIMESTAMP(3),NULL) WHERE id=?")
        .run(complete ? "COMPLETED" : "ACTIVE", Number(complete), planId);
      if (complete) await syncReminder(db.connection(), user, null, currentDate());
      return plan(user, planId);
    });
  }

  return { preview, start, changeSettings, editPlan, readPlan, saveSet, removeSet, overview, advance, profile, sets };
}
