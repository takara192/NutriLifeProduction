import { randomUUID } from "node:crypto";
import { ApiError } from "../errors.js";
import { draftSchema, exerciseSchema, materialize, validate, variantKey } from "./rules.js";
import { hasPoseProfile } from "../execution/rules.js";

const json = (value) => typeof value === "string" ? JSON.parse(value) : value;
const notFound = () => new ApiError(404, "NOT_FOUND", "Không tìm thấy nội dung Vận động.");
const conflict = (message) => new ApiError(409, "REVISION_CONFLICT", message);
const missingReference = () => new ApiError(422, "INVALID_VARIANT", "Hãy giữ biến thể đã lưu và tắt trạng thái nếu ngừng dùng.");
export const workoutContentLock = "workout-content";
const lock = workoutContentLock;

export function workoutLibraryRepository(db) {
  async function readExercises(includeInactive = false) {
    const [exercises, variants] = await Promise.all([
      db.prepare("SELECT * FROM workout_catalog_exercises ORDER BY FIELD(category,'WARMUP','MAIN','COOLDOWN'), name, code").all(),
      db.prepare("SELECT * FROM workout_catalog_variants ORDER BY difficulty, code").all(),
    ]);
    const byExercise = Map.groupBy(variants, row => row.exercise_code);
    return exercises.filter(row => includeInactive || row.active).map(row => ({
      code: row.code, name: row.name, category: row.category, muscles: row.muscles, active: !!row.active, revision: row.revision,
      variants: (byExercise.get(row.code) ?? []).filter(v => includeInactive || v.active).map(v => {
        const details = json(v.details);
        return { ...details, code: v.code, name: v.name, active: !!v.active, difficulty: v.difficulty,
          measurement: v.measurement, aiAvailable: !!details.aiPlanned && hasPoseProfile(row.code, v.code) };
      }),
    }));
  }

  const exercises = (includeInactive) => db.read(() => readExercises(includeInactive));
  async function exercise(code, includeInactive) {
    const result = (await exercises(includeInactive)).find(row => row.code === code);
    if (!result) throw notFound();
    return result;
  }

  async function saveExercise(input, revision) {
    const value = validate(exerciseSchema, input);
    return db.write(lock, async () => {
      const existing = await db.prepare("SELECT revision FROM workout_catalog_exercises WHERE code=?").get(value.code);
      if (existing ? existing.revision !== revision : revision !== null) throw conflict("Bài đã thay đổi. Hãy tải lại trước khi lưu.");
      const savedVariants = await db.prepare("SELECT code,measurement FROM workout_catalog_variants WHERE exercise_code=?").all(value.code);
      const current = new Map(value.variants.map(v => [v.code, v]));
      for (const previous of savedVariants) {
        const next = current.get(previous.code);
        if (!next) throw missingReference();
        if (next.measurement !== previous.measurement) {
          const used = await db.prepare("SELECT 1 FROM workout_program_items WHERE exercise_code=? AND variant_code=? LIMIT 1")
            .get(value.code, previous.code);
          if (used) throw new ApiError(422, "MEASUREMENT_IN_USE", "Đơn vị đã được công bố. Hãy tạo biến thể mới.");
        }
      }
      await db.prepare("INSERT INTO workout_catalog_exercises (code,name,category,muscles,active,revision) VALUES (?,?,?,?,?,?) " +
        "ON DUPLICATE KEY UPDATE name=?,category=?,muscles=?,active=?,revision=?")
        .run(value.code, value.name, value.category, value.muscles, value.active, (revision ?? 0) + 1,
          value.name, value.category, value.muscles, value.active, (revision ?? 0) + 1);
      for (const { code, name, difficulty, active, measurement, ...details } of value.variants) {
        const encoded = JSON.stringify(details);
        await db.prepare("INSERT INTO workout_catalog_variants (exercise_code,code,name,difficulty,active,measurement,details) " +
          "VALUES (?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE name=?,difficulty=?,active=?,measurement=?,details=?")
          .run(value.code, code, name, difficulty, active, measurement, encoded, name, difficulty, active, measurement, encoded);
      }
      return exercise(value.code, true);
    });
  }

  async function programs() {
    const rows = await db.prepare(
      "SELECT p.*, v.version AS draft_version, v.title AS draft_title, c.title AS current_title, " +
      "EXISTS(SELECT 1 FROM workout_program_sessions s JOIN workout_program_items i ON i.session_id=s.id " +
      "JOIN workout_catalog_exercises e ON e.code=i.exercise_code " +
      "JOIN workout_catalog_variants x ON x.exercise_code=i.exercise_code AND x.code=i.variant_code " +
      "WHERE s.program_id=p.id AND s.version=p.current_version AND (e.active=0 OR x.active=0)) AS contains_inactive " +
      "FROM workout_programs p LEFT JOIN workout_program_versions v ON v.program_id=p.id AND v.published_at IS NULL " +
      "LEFT JOIN workout_program_versions c ON c.program_id=p.id AND c.version=p.current_version ORDER BY p.level,p.goal").all();
    return rows.map(row => ({
      id: row.id, level: row.level, goal: row.goal, draftVersion: row.draft_version, currentVersion: row.current_version,
      title: row.draft_title ?? row.current_title, assignable: row.current_version !== null && Number(row.contains_inactive) === 0,
    }));
  }

  async function readVersion(id, version) {
    const row = await db.prepare(
      "SELECT v.*, p.level,p.goal FROM workout_program_versions v JOIN workout_programs p ON p.id=v.program_id " +
      "WHERE v.program_id=? AND v.version=?").get(id, version);
    if (!row) throw notFound();
    const header = { id, version: row.version, revision: row.revision, level: row.level, goal: row.goal,
      title: row.title, publishedAt: row.published_at };
    if (!row.published_at) return { ...header, content: json(row.draft) };
    const sessions = await db.prepare("SELECT * FROM workout_program_sessions WHERE program_id=? AND version=? ORDER BY week_no,track,position").all(id, version);
    const items = await db.prepare(
      "SELECT i.* FROM workout_program_items i JOIN workout_program_sessions s ON s.id=i.session_id " +
      "WHERE s.program_id=? AND s.version=? ORDER BY i.position").all(id, version);
    const grouped = Map.groupBy(items, item => item.session_id);
    const weeks = Array.from({ length: 4 }, () => ({ fullBody: [], split: [] }));
    let assessment = null;
    for (const session of sessions) {
      const entry = { sourceId: session.id, title: session.title, minutes: session.minutes, full: [], short: [] };
      for (const item of grouped.get(session.id) ?? []) {
        entry[item.format === "FULL" ? "full" : "short"].push({
          exerciseCode: item.exercise_code, variantCode: item.variant_code, sets: item.sets,
          target: item.target, restSeconds: item.rest_seconds, snapshot: json(item.snapshot),
        });
      }
      if (session.track === "ASSESSMENT") assessment = entry;
      else weeks[session.week_no - 1][session.track === "FULL_BODY" ? "fullBody" : "split"].push(entry);
    }
    return { ...header, content: { title: row.title, weeks, assessment } };
  }

  const version = (id, number) => db.read(() => readVersion(id, number));

  async function assignableVersion(level, goal) {
    const selected = (await programs()).find(program => program.level === level && program.goal === goal);
    if (!selected?.assignable) throw new ApiError(409, "PROGRAM_UNAVAILABLE", "Chương trình chưa sẵn sàng để gán mới.");
    return version(selected.id, selected.currentVersion);
  }

  async function openDraft(pair, editorId) {
    return db.write(lock, async () => {
      let program = await db.prepare("SELECT * FROM workout_programs WHERE level=? AND goal=?").get(pair.level, pair.goal);
      if (!program) {
        program = { id: randomUUID(), current_version: null };
        await db.prepare("INSERT INTO workout_programs (id,level,goal) VALUES (?,?,?)").run(program.id, pair.level, pair.goal);
      }
      const number = (program.current_version ?? 0) + 1;
      const present = await db.prepare("SELECT 1 FROM workout_program_versions WHERE program_id=? AND version=?").get(program.id, number);
      if (present) return readVersion(program.id, number);
      const previous = program.current_version ? await readVersion(program.id, program.current_version) : null;
      const initial = previous ? validate(draftSchema, previous.content) :
        { title: "Chương trình mới", weeks: Array.from({ length: 4 }, () => ({ fullBody: [], split: [] })), assessment: null };
      await db.prepare("INSERT INTO workout_program_versions (program_id,version,revision,title,editor_id,draft) VALUES (?,?,1,?,?,?)")
        .run(program.id, number, initial.title, editorId, JSON.stringify(initial));
      return readVersion(program.id, number);
    });
  }

  async function editable(id, number, revision) {
    const current = await readVersion(id, number);
    if (current.publishedAt || current.revision !== revision) throw conflict("Phiên bản đã đổi. Hãy tải lại bản nháp.");
    return current;
  }

  async function updateDraft(id, number, revision, input, editorId) {
    const content = validate(draftSchema, input);
    return db.write(lock, async () => {
      await editable(id, number, revision);
      await db.prepare("UPDATE workout_program_versions SET title=?,draft=?,revision=revision+1,editor_id=? WHERE program_id=? AND version=?")
        .run(content.title, JSON.stringify(content), editorId, id, number);
      return readVersion(id, number);
    });
  }

  async function publish(id, number, revision, editorId) {
    return db.write(lock, async () => {
      const draft = await editable(id, number, revision);
      const lookup = new Map((await readExercises(true)).flatMap(e => e.variants.map(v => [
        variantKey(e.code, v.code),
        { ...v, exerciseCode: e.code, exerciseName: e.name, exerciseActive: e.active, category: e.category, muscles: e.muscles },
      ])));
      const content = materialize(draft.content, lookup);
      const addSession = db.prepare(
        "INSERT INTO workout_program_sessions (id,program_id,version,week_no,track,position,title,minutes) VALUES (?,?,?,?,?,?,?,?)");
      const addItem = db.prepare(
        "INSERT INTO workout_program_items (session_id,format,position,exercise_code,variant_code,sets,target,rest_seconds,snapshot) VALUES (?,?,?,?,?,?,?,?,?)");
      async function saveSession(session, week, track, position) {
        const sessionId = randomUUID();
        await addSession.run(sessionId, id, number, week, track, position, session.title, session.minutes);
        for (const format of ["full", "short"]) {
          for (const [index, item] of session[format].entries()) {
            await addItem.run(sessionId, format.toUpperCase(), index + 1, item.exerciseCode, item.variantCode,
              item.sets, item.target, item.restSeconds, JSON.stringify(item.snapshot));
          }
        }
      }
      for (const [index, week] of content.weeks.entries()) {
        const weekNo = index + 1;
        await db.prepare("INSERT INTO workout_program_weeks (program_id,version,week_no) VALUES (?,?,?)").run(id, number, weekNo);
        for (const [position, session] of week.fullBody.entries()) await saveSession(session, weekNo, "FULL_BODY", position + 1);
        for (const [position, session] of week.split.entries()) await saveSession(session, weekNo, "SPLIT", position + 1);
      }
      await saveSession(content.assessment, 4, "ASSESSMENT", 1);
      await db.prepare("UPDATE workout_program_versions SET draft=NULL,published_at=UTC_TIMESTAMP(3),revision=revision+1,editor_id=? " +
        "WHERE program_id=? AND version=?").run(editorId, id, number);
      await db.prepare("UPDATE workout_programs SET current_version=? WHERE id=?").run(number, id);
      return readVersion(id, number);
    });
  }

  return { exercise, exercises, saveExercise, programs, openDraft, version, assignableVersion, updateDraft, publish };
}
