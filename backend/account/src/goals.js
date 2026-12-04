import { z } from "zod";
import { accountAssistant, days, questions } from "./assistant.js";
import { AccountError, addDays, clock, date, digest, json, ownerWrite, parse, revision, stamp, today, uid, unique, weekday } from "./common.js";
import { applySchedule } from "./reminders.js";

const gram = z.number().min(0).max(100000).nullable().default(null);
const goalSchema = z.strictObject({
  effective_date: date.refine((value) => value >= "2000-01-01" && value <= "2100-01-01"),
  calories_target: z.int().positive().max(20000), protein_g: gram, carbs_g: gram, fat_g: gram,
});
const scheduleSchema = z.strictObject({
  sessions_per_week: z.int().min(1).max(7),
  free_days: z.array(weekday).max(7).transform(unique),
  reminder_times: z.array(clock).max(10).transform(unique),
});
const profileText = z.string().trim().min(1).max(100);
const profileSchema = z.strictObject({
  name: profileText.nullable().default(null),
  birth_date: date.refine((value) => value >= "1900-01-01" && value <= today()).nullable().default(null),
  height_cm: z.number().positive().max(300).nullable().default(null),
  weight_kg: z.number().positive().max(700).nullable().default(null),
  activity_level: z.enum(["sedentary", "light", "moderate", "high", "very_high"]).nullable().default(null),
  dietary_preferences: z.array(profileText).max(50).default([]),
  allergies: z.array(profileText).max(50).default([]),
});

const manual = { status: "manual", message: "Vui lòng nhập thủ công" };
const expiredAt = () => stamp(Date.now() + 86400000);
const noDraft = () => new AccountError(404, "Không tìm thấy bản nháp");
const conflict = () => new AccountError(409, "Bản nháp đã thay đổi. Hãy tải lại trước khi sửa");
const prompt = (keys) => keys.length ? "Cho mình hỏi thêm: " + keys.map((key) => questions[key]).join(", ") + "?" : null;
const missing = (schedule) => Object.keys(questions).filter((k) => !schedule[k] || Array.isArray(schedule[k]) && !schedule[k].length);
const numberOrNull = (value) => value === null ? null : Number(value);

function goalView({ id, effective_date, calories_target, protein_g, carbs_g, fat_g }) {
  return { id, effective_date, calories_target, protein_g: numberOrNull(protein_g),
    carbs_g: numberOrNull(carbs_g), fat_g: numberOrNull(fat_g) };
}

async function stageGoal(trx, userId, values) {
  await trx("goalversions").insert({ id: uid(), user_id: userId, ...values })
    .onConflict(["user_id", "effective_date"]).merge(Object.keys(values));
  return goalView(await trx("goalversions").where({ user_id: userId, effective_date: values.effective_date }).first());
}

function preview(row) {
  const payload = json(row.payload);
  return { id: row.id, revision: row.revision, status: row.status, expires_at: row.expires,
    source_text: row.source_text, ...payload, question: prompt((payload.missing_fields ?? []).filter((key) => key in questions)), result: json(row.result) ?? null };
}

function editable(row, expected) {
  if (row.status === "confirmed") throw new AccountError(409, "Bản nháp đã được áp dụng");
  if (row.expires <= stamp()) throw new AccountError(410, "Bản nháp đã hết hạn. Hãy tạo bản mới");
  if (row.revision !== expected) throw conflict();
}

export async function readProfile(db, userId) {
  const profile = await db("profiles").where({ user_id: userId }).first();
  if (!profile) return profileSchema.parse({});
  const { user_id, ...values } = profile;
  return { ...values, dietary_preferences: json(values.dietary_preferences), allergies: json(values.allergies) };
}

export async function readActiveGoal(db, userId, target) {
  const row = await db("goalversions").where({ user_id: userId }).where("effective_date", "<=", target)
    .orderBy("effective_date", "desc").first();
  return row ? goalView(row) : null;
}

export function mountGoals(router, db, required, env) {
  const assistant = accountAssistant(env);
  router.get("/assistant/config", required, (_req, res) => res.json(assistant.config));
  router.get("/profile", required, async (req, res) => res.json(await readProfile(db, req.session.user_id)));
  router.put("/profile", required, async (req, res) => {
    const values = parse(profileSchema, req.body);
    await db("profiles").insert({ ...values, user_id: req.session.user_id,
      dietary_preferences: JSON.stringify(values.dietary_preferences), allergies: JSON.stringify(values.allergies) })
      .onConflict("user_id").merge(Object.keys(values));
    res.json(values);
  });

  const active = (parameter) => async (req, res) => {
    const target = parse(z.object({ [parameter]: date }), req.query)[parameter];
    const goal = await readActiveGoal(db, req.session.user_id, target);
    if (!goal) throw new AccountError(404, "Chưa có mục tiêu nào áp dụng cho ngày này");
    res.json(goal);
  };
  router.get("/goals/active", required, active("date"));
  router.get("/goals", required, active("at"));
  router.get("/goals/history", required, async (req, res) => {
    const rows = await db("goalversions").where({ user_id: req.session.user_id }).orderBy("effective_date", "desc");
    res.json(rows.map(goalView));
  });
  router.post("/goals", required, async (req, res) => {
    const values = parse(goalSchema, req.body);
    res.status(201).json(await ownerWrite(db, req.session.user_id, (trx) => stageGoal(trx, req.session.user_id, values)));
  });
  router.post("/goals/ai/draft", required, async (req, res) => {
    const { text } = parse(z.strictObject({ text: z.string().trim().min(1).max(500) }), req.body);
    const candidate = await assistant.extract("goal", text);
    if (!candidate) return res.json(manual);
    const fields = missing(candidate);
    if (fields.length) return res.json({ status: "needs_clarification", missing_fields: fields, question: prompt(fields) });
    const draft = scheduleSchema.parse(candidate);
    const id = uid();
    await db("draftgoals").insert({ id, user_id: req.session.user_id, source_text: text,
      ...draft, free_days: JSON.stringify(draft.free_days), reminder_times: JSON.stringify(draft.reminder_times),
      created: stamp(), expires: expiredAt() });
    res.json({ status: "ok", draft_id: id, draft });
  });
  router.post("/goals/ai/confirm", required, async (req, res) => {
    const { draft_id, schedule, ...values } = parse(goalSchema.extend({
      draft_id: z.string().min(1).max(32), schedule: scheduleSchema.nullish(),
    }), req.body);
    const owner = req.session.user_id;
    const data = await ownerWrite(db, owner, async (trx) => {
      const selected = trx("draftgoals").where({ id: draft_id, user_id: owner }).whereNull("used").where("expires", ">", stamp());
      const draft = await selected.clone().first();
      if (!draft) throw new AccountError(400, "Bản nháp không hợp lệ, đã dùng hoặc đã hết hạn");
      const chosen = schedule ?? { sessions_per_week: draft.sessions_per_week,
        free_days: json(draft.free_days), reminder_times: json(draft.reminder_times) };
      await selected.update({ used: stamp(), sessions_per_week: chosen.sessions_per_week,
        free_days: JSON.stringify(chosen.free_days), reminder_times: JSON.stringify(chosen.reminder_times) });
      const goal = await stageGoal(trx, owner, values);
      const rules = chosen.reminder_times.length || schedule
        ? await applySchedule(trx, owner, chosen, values.effective_date > today() ? values.effective_date : null) : [];
      return { goal, reminder_rules: rules.map(({ id, cron_pattern }) => ({ id, cron_pattern })) };
    });
    res.status(201).json(data);
  });

  async function analyze(text, previous = {}) {
    const payload = { ...previous, interpreter: assistant.config };
    const plan = await assistant.extract("goal", text);
    if (!plan) return { ...payload, ai_status: "manual", missing_fields: [] };
    const fields = missing(plan);
    const target = today();
    const monday = addDays(target, -((new Date(target).getUTCDay() + 6) % 7));
    const lower = text.toLowerCase();
    const currentWeek = lower.lastIndexOf("tuần này");
    const nextWeek = Math.max(lower.lastIndexOf("tuần sau"), lower.lastIndexOf("tuần tới"));
    if (nextWeek > currentWeek) payload.suggested_effective_date = addDays(monday, 7);
    else if (currentWeek >= 0) payload.suggested_effective_date = monday;
    return { ...payload, schedule: { ...plan, free_days: unique(plan.free_days), reminder_times: unique(plan.reminder_times).sort() },
      missing_fields: fields, ai_status: fields.length ? "needs_clarification" : "ok" };
  }

  function owned(connection, owner, id) {
    return connection("setupdrafts").where({ id, user_id: owner });
  }
  router.post("/setup-drafts", required, async (req, res) => {
    const { text } = parse(z.strictObject({ text: z.string().trim().max(1500).default("") }), req.body ?? {});
    const row = { user_id: req.session.user_id, id: uid(), source_text: text, payload: JSON.stringify(await analyze(text)),
      status: "editing", revision: 1, expires: expiredAt() };
    await db("setupdrafts").insert(row);
    res.status(201).json(preview(row));
  });
  router.get("/setup-drafts", required, async (req, res) => {
    const rows = await db("setupdrafts").where({ user_id: req.session.user_id }).whereNot("status", "confirmed")
      .where("expires", ">", stamp()).orderBy("expires", "desc").limit(20);
    res.json(rows.map(preview));
  });
  router.get("/setup-drafts/:id", required, async (req, res) => {
    const row = await owned(db, req.session.user_id, req.params.id).first();
    if (!row) throw noDraft();
    res.json(preview(row));
  });
  router.patch("/setup-drafts/:id", required, async (req, res) => {
    const input = parse(z.strictObject({ revision, answer: z.string().trim().min(1).max(1500).nullish(),
      goal: goalSchema.nullish(), schedule: scheduleSchema.nullish() }), req.body);
    const query = owned(db, req.session.user_id, req.params.id);
    const row = await query.clone().first();
    if (!row) throw noDraft();
    editable(row, input.revision);
    let text = row.source_text;
    let payload = json(row.payload);
    if (input.answer) {
      text += "\nTrả lời bổ sung: " + input.answer;
      if (text.length > 4000) throw new AccountError(422, "Nội dung quá dài. Hãy tạo bản nháp mới");
      payload = await analyze(text, payload);
    }
    if (input.goal) payload.goal = input.goal;
    if (input.schedule) { payload.schedule = input.schedule; payload.missing_fields = []; }
    const change = { source_text: text, payload: JSON.stringify(payload), revision: row.revision + 1 };
    const updated = await query.where({ revision: row.revision }).whereNot("status", "confirmed").where("expires", ">", stamp()).update(change);
    if (!updated) throw conflict();
    res.json(preview({ ...row, ...change }));
  });
  router.post("/setup-drafts/:id/confirm", required, async (req, res) => {
    const input = parse(z.strictObject({ revision }), req.body);
    const owner = req.session.user_id;
    const fingerprint = digest(String(input.revision));
    const data = await ownerWrite(db, owner, async (trx) => {
      const row = await owned(trx, owner, req.params.id).forUpdate().first();
      if (!row) throw noDraft();
      if (row.status === "confirmed" && row.confirmation_hash === fingerprint) return json(row.result);
      editable(row, input.revision);
      const payload = json(row.payload);
      const goalInput = parse(goalSchema, payload.goal);
      const schedule = parse(scheduleSchema, payload.schedule);
      if (payload.missing_fields?.length) throw new AccountError(422, "Bản nháp còn thông tin cần làm rõ");
      if (schedule.reminder_times.length && schedule.free_days.length * schedule.reminder_times.length !== schedule.sessions_per_week) {
        throw new AccountError(422, "Số lần nhắc trong tuần phải khớp số buổi tập; hãy chỉnh ngày hoặc giờ nhắc");
      }
      const goal = await stageGoal(trx, owner, goalInput);
      const rules = await applySchedule(trx, owner, schedule, goal.effective_date);
      const result = { goal, schedule, reminder_rules: rules.map(({ id, cron_pattern, active_from }) => ({ id, cron_pattern, active_from })) };
      await owned(trx, owner, row.id).update({ status: "confirmed", confirmation_hash: fingerprint, result: JSON.stringify(result) });
      return result;
    });
    res.status(201).json(data);
  });
}
