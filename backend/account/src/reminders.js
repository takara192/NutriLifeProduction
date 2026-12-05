import { CronExpressionParser } from "cron-parser";
import { z } from "zod";
import { accountAssistant, days } from "./assistant.js";
import { AccountError, addDays, clock, date, json, ownerWrite, parse, stamp, today, uid, unique } from "./common.js";

const ruleSchema = z.strictObject({
  type: z.enum(["meal_log", "workout", "meal_plan"]),
  cron_pattern: z.string().trim().min(1).max(120).transform((pattern) => pattern.toUpperCase().split(/\s+/).join(" ")),
  is_active: z.boolean().default(true),
  device_tokens: z.array(z.string().trim().min(1).max(512)).max(100).default([]).transform(unique),
  active_from: date.nullable().default(null),
  active_until: date.nullable().default(null),
});
const patchSchema = z.strictObject({
  type: ruleSchema.shape.type.optional(), cron_pattern: z.string().optional(), is_active: z.boolean().optional(),
  device_tokens: z.array(z.string()).optional(), active_from: date.nullable().optional(), active_until: date.nullable().optional(),
});
const exceptionSchema = z.strictObject({
  action: z.enum(["skip", "move"]), occurrence_date: date, original_time: z.union([clock, z.literal("")]).default(""),
  new_date: date.nullable().default(null), new_time: clock.nullable().default(null),
}).refine((data) => data.action === "move" ? data.new_date && data.new_time : !data.new_date && !data.new_time);
const missingRule = () => new AccountError(404, "Không tìm thấy lịch nhắc");
const dayMilliseconds = 86400000;

const ruleView = (row) => ({
  id: row.id, type: row.type, cron_pattern: row.cron_pattern, is_active: Boolean(row.is_active),
  device_tokens: json(row.device_tokens), active_from: row.active_from ?? null, active_until: row.active_until ?? null,
});
const changeView = ({ id, reminder_rule_id, occurrence_date, original_time, action, new_date, new_time }) => ({
  id, reminder_rule_id, occurrence_date, original_time, action, new_date, new_time,
});
const localTime = (day, time = "00:00") => Date.parse(day + "T" + time + ":00+07:00");
const earlier = (a, b) => (a.date + a.time).localeCompare(b.date + b.time);
const difference = (a, b) => (Date.parse(a) - Date.parse(b)) / dayMilliseconds;

function validateRule(input) {
  const values = parse(ruleSchema, input);
  try {
    if (values.cron_pattern.split(" ").length !== 5) throw new Error();
    CronExpressionParser.parse(values.cron_pattern);
  } catch {
    throw new AccountError(422, "Cron phải là biểu thức 5 trường hợp lệ",
      [{ field: "cron_pattern", message: "Cron phải là biểu thức 5 trường hợp lệ" }]);
  }
  if (values.active_from && values.active_until && values.active_until <= values.active_from) {
    throw new AccountError(422, "Ngày kết thúc phải sau ngày bắt đầu");
  }
  return { ...values, device_tokens: JSON.stringify(values.device_tokens) };
}

function ownedRule(db, owner, id) {
  return db("reminderrules").where({ user_id: owner, id }).whereNull("deleted_at");
}
function activeRules(db, owner, id, kind) {
  const query = db("reminderrules").where({ is_active: 1 }).whereNull("deleted_at");
  if (owner) query.where({ user_id: owner });
  if (id) query.where({ id });
  if (kind) query.where({ type: kind });
  return query;
}
function ruleOccurrences(rule, start, end) {
  const found = [];
  const lower = rule.active_from && rule.active_from > start ? rule.active_from : start;
  const higher = rule.active_until && rule.active_until <= end ? addDays(rule.active_until, -1) : end;
  if (higher < lower) return found;
  // Treat these dates as local wall time. The scheduler converts the resulting slots from UTC+7 to UTC.
  try {
    const iterator = CronExpressionParser.parse(rule.cron_pattern, {
      currentDate: new Date(Date.parse(lower) - 1000), endDate: new Date(higher + "T23:59:00Z"), tz: "UTC",
    });
    while (iterator.hasNext()) {
      const moment = iterator.next().toISOString();
      found.push({ date: moment.slice(0, 10), time: moment.slice(11, 16),
        rule_id: rule.id, user_id: rule.user_id, kind: rule.type, source: "rule" });
    }
  } catch {
    // Imported rules can predate cron validation.
  }
  return found;
}

async function baseOccurrences(db, owner, start, end, id = null, kind = "workout") {
  return (await activeRules(db, owner, id, kind)).flatMap((rule) => ruleOccurrences(rule, start, end)).sort(earlier);
}

function exceptionsIn(db, owner, start, end) {
  const query = db("reminderexceptions").where((q) => q.whereBetween("occurrence_date", [start, end]).orWhereBetween("new_date", [start, end]));
  return owner ? query.where({ user_id: owner }) : query;
}

export async function occurrences(db, owner, start, end, kind = null) {
  const rules = await activeRules(db, owner, null, kind);
  const changes = await exceptionsIn(db, owner, start, end);
  const sections = new Map();
  for (const change of changes) {
    const key = change.user_id + ":" + change.occurrence_date;
    if (!sections.has(key)) sections.set(key, []);
    sections.get(key).push(change);
  }
  const results = rules.flatMap((rule) => ruleOccurrences(rule, start, end)).filter((item) =>
    !sections.get(item.user_id + ":" + item.date)?.some((change) =>
      (!change.original_time || change.original_time === item.time) &&
      (!change.reminder_rule_id || change.reminder_rule_id === item.rule_id)));
  const byId = new Map(rules.map((rule) => [rule.id, rule]));
  for (const change of changes) {
    if (change.action !== "move" || change.new_date < start || change.new_date > end) continue;
    const source = byId.get(change.reminder_rule_id);
    if (change.reminder_rule_id && (!source || !ruleOccurrences(source, change.occurrence_date, change.occurrence_date).length)) continue;
    results.push({ date: change.new_date, time: change.new_time, user_id: change.user_id,
      rule_id: change.reminder_rule_id, kind: source?.type ?? null, source: "moved",
      moved_from: { date: change.occurrence_date, time: change.original_time } });
  }
  return results.sort(earlier);
}

export async function applySchedule(db, owner, schedule, start) {
  const weekdays = schedule.free_days.map((day) => day.toUpperCase()).join(",") || "*";
  const wanted = unique(schedule.reminder_times.map((time) => {
    const [hour, min] = time.split(":").map(Number);
    return `${min} ${hour} * * ${weekdays}`;
  })).sort();
  const rules = db("reminderrules").where({ user_id: owner, type: "workout" }).whereNull("deleted_at");
  const rows = await rules.clone();
  const existing = new Map();
  let end = null;
  if (start) {
    const drafts = await db("setupdrafts").where({ user_id: owner, status: "confirmed" }).select("payload");
    const boundary = [
      ...rows.filter((r) => r.setup_managed && r.is_active).map((r) => r.active_from),
      ...drafts.map((r) => json(r.payload).goal?.effective_date),
    ].filter((value) => value && value > start).sort();
    end = boundary[0] ?? null;
    for (const r of rows.filter((row) => row.is_active)) {
      if (r.active_from > start || r.active_until && r.active_until <= start) continue;
      await rules.clone().where({ id: r.id }).update(r.active_from === start ? { is_active: 0 } : { active_until: start });
    }
  } else {
    for (const r of rows) {
      const isActive = wanted.includes(r.cron_pattern);
      await rules.clone().where({ id: r.id }).update({ is_active: isActive });
      if (isActive) existing.set(r.cron_pattern, { ...r, is_active: 1 });
    }
  }
  const added = wanted.filter((pattern) => !existing.has(pattern)).map((pattern) => ({
    id: uid(), user_id: owner, type: "workout", cron_pattern: pattern, is_active: 1,
    active_from: start, active_until: end, setup_managed: start ? 1 : 0, device_tokens: "[]",
  }));
  if (added.length) await db("reminderrules").insert(added);
  return [...existing.values(), ...added];
}

export async function syncWorkoutPlanReminder(db, user, settings, date) {
  const accountUser = user.replaceAll("-", "");
  const managed = await db("workout_plan_reminders").where({ user_id: user }).first("rule_id");
  const owned = managed && await ownedRule(db, accountUser, managed.rule_id).first();
  const time = settings?.reminderTime;
  if (!time && !owned) return;
  let pattern;
  if (time) {
    const [hour, minute] = time.split(":").map(Number);
    pattern = [minute, hour, "*", "*", settings.trainingDays.join(",")].join(" ");
    if (owned?.is_active && owned.cron_pattern === pattern) return;
  } else if (!owned.is_active) return;
  if (owned) {
    await ownedRule(db, accountUser, owned.id).update({ is_active: !!time, ...(time ? { cron_pattern: pattern, active_from: date, active_until: null } : {}) });
    await db("notifications").where({ user_id: accountUser, reminder_rule_id: owned.id }).whereNull("sent_at")
      .where("scheduled_at", ">=", stamp(localTime(date))).delete();
  } else {
    const id = uid();
    await db("reminderrules").insert({ id, user_id: accountUser, type: "workout", cron_pattern: pattern,
      is_active: 1, device_tokens: "[]", active_from: date });
    await db("workout_plan_reminders").insert({ user_id: user, rule_id: id }).onConflict("user_id").merge();
  }
}

async function cancel(db, owner, rule, day, time) {
  const at = localTime(day, time || "00:00");
  const query = db("notifications").where({ user_id: owner }).whereNull("sent_at")
    .where("scheduled_at", ">=", stamp(at)).where("scheduled_at", "<", stamp(at + (time ? 60000 : dayMilliseconds)));
  if (rule) query.where({ reminder_rule_id: rule });
  await query.delete();
}

async function saveException(db, owner, input, ruleId) {
  const current = today();
  const day = input.occurrence_date;
  if (day < addDays(current, -1)) throw new AccountError(400, "Không thể thay đổi lần nhắc đã qua");
  if (input.new_date && Math.abs(difference(input.new_date, day)) > 60) throw new AccountError(400, "Ngày mới quá xa ngày gốc");
  if (input.action === "move" && input.new_date < current) throw new AccountError(400, "Không thể dời lịch sang ngày đã qua");
  if (ruleId && !await ownedRule(db, owner, ruleId).first("id")) throw missingRule();
  const found = await baseOccurrences(db, owner, day, day, ruleId, ruleId ? null : "workout");
  const times = unique(found.map((row) => row.time));
  if (!times.length) throw new AccountError(400, "Không có lần nhắc nào vào ngày này");
  let original = input.original_time;
  if (original && !times.includes(original)) throw new AccountError(400, "Không có lần nhắc nào vào giờ này");
  if (input.action === "move" && !original) {
    if (times.length !== 1) throw new AccountError(400, "Ngày này có nhiều lần nhắc, hãy chọn lần cần dời");
    original = times[0];
  }
  let scope = ruleId ?? null;
  if (input.action === "move") {
    if (!scope) {
      const matched = found.filter((item) => item.time === original);
      if (matched.length !== 1) throw new AccountError(409, "Có nhiều lịch cùng giờ. Hãy chọn lịch cụ thể để dời");
      scope = matched[0].rule_id;
    }
    if (input.new_date === day && input.new_time === original) throw new AccountError(400, "Ngày và giờ mới phải khác lần nhắc gốc");
    const collision = await baseOccurrences(db, owner, input.new_date, input.new_date, scope, null);
    const other = await db("reminderexceptions").where({ user_id: owner, reminder_rule_id: scope,
      action: "move", new_date: input.new_date, new_time: input.new_time })
      .where((q) => q.whereNot("occurrence_date", day).orWhereNot("original_time", original)).first("id");
    if (other || collision.some((row) => row.time === input.new_time)) throw new AccountError(409, "Lịch này đã có một lần nhắc ở ngày và giờ mới. Hãy chọn giờ khác");
  }
  const existing = db("reminderexceptions").where({ user_id: owner, occurrence_date: day, original_time: original });
  if (ruleId) existing.where({ reminder_rule_id: ruleId });
  else if (scope) existing.where((q) => q.whereNull("reminder_rule_id").orWhere({ reminder_rule_id: scope }));
  else existing.whereNull("reminder_rule_id");
  const rows = await existing.orderBy("id");
  const values = { ...input, original_time: original, reminder_rule_id: scope };
  const row = rows[0];
  if (rows.length > 1) await db("reminderexceptions").whereIn("id", rows.slice(1).map((extra) => extra.id)).delete();
  for (const entry of rows) if (entry.action === "move" && entry.new_date && entry.new_time) {
    await cancel(db, owner, entry.reminder_rule_id, entry.new_date, entry.new_time);
  }
  const id = row?.id ?? uid();
  if (row) await db("reminderexceptions").where({ id, user_id: owner }).update(values);
  else await db("reminderexceptions").insert({ ...values, id, user_id: owner, created: stamp() });
  await cancel(db, owner, scope, day, original);
  return changeView({ ...values, id });
}

function range(query) {
  const { from, to } = parse(z.object({ from: date, to: date }), query);
  if (to < from || difference(to, from) > 62) throw new AccountError(422, "Khoảng ngày không hợp lệ (tối đa 62 ngày)");
  return [from, to];
}
function chooseDay(current, weekday, week) {
  const index = (new Date(current).getUTCDay() + 6) % 7;
  const offset = days.indexOf(weekday) - index;
  return addDays(current, week ? offset + (week === "next" ? 7 : 0) : (offset + 7) % 7);
}
function notificationRows(db, owner) {
  return db("notifications as n").leftJoin("reminderrules as r", function () {
    this.on("r.user_id", "=", "n.user_id").andOn("r.id", "=", "n.reminder_rule_id");
  }).where("n.user_id", owner);
}
const inboxFields = ["n.id", "n.reminder_rule_id", "r.type as reminder_type", "n.scheduled_at", "n.sent_at", "n.read_at"];
const inboxView = (row) => Object.fromEntries(Object.entries(row).map(([key, value]) =>
  [key, key.endsWith("_at") && value ? new Date(value).toISOString() : value]));

export function mountReminders(router, db, required, env) {
  const assistant = accountAssistant(env);
  router.get("/reminders", required, async (req, res) => {
    const rows = await db("reminderrules").where({ user_id: req.session.user_id }).whereNull("deleted_at").orderBy(["type", "id"]);
    res.json(rows.map(ruleView));
  });
  router.post("/reminders", required, async (req, res) => {
    const row = { ...validateRule(req.body), id: uid(), user_id: req.session.user_id };
    await ownerWrite(db, row.user_id, (trx) => trx("reminderrules").insert(row));
    res.status(201).json(ruleView(row));
  });
  const changeRule = async (req, res) => {
    const owner = req.session.user_id;
    const row = await ownerWrite(db, owner, async (trx) => {
      const query = ownedRule(trx, owner, req.params.id);
      const previous = await query.clone().first();
      if (!previous) throw missingRule();
      const { id, ...view } = ruleView(previous);
      const data = validateRule(req.method === "PATCH" ? { ...view, ...parse(patchSchema, req.body) } : req.body);
      await query.update(data);
      return ruleView({ ...data, id });
    });
    res.json(row);
  };
  router.put("/reminders/:id", required, changeRule);
  router.patch("/reminders/:id", required, changeRule);
  router.delete("/reminders/:id", required, async (req, res) => {
    const owner = req.session.user_id;
    const count = await ownerWrite(db, owner, (trx) => ownedRule(trx, owner, req.params.id)
      .update({ is_active: 0, deleted_at: stamp(), device_tokens: "[]" }));
    if (!count) throw missingRule();
    res.status(204).end();
  });
  router.get("/reminders/occurrences", required, async (req, res) => {
    const items = await occurrences(db, req.session.user_id, ...range(req.query));
    res.json(items.map(({ user_id, ...value }) => value));
  });
  router.get("/reminders/exceptions", required, async (req, res) => {
    const rows = await exceptionsIn(db, req.session.user_id, ...range(req.query)).orderBy("occurrence_date");
    res.json(rows.map(changeView));
  });
  const createException = async (req, res) => {
    const input = parse(exceptionSchema, req.body);
    const owner = req.session.user_id;
    const row = await ownerWrite(db, owner, (trx) => saveException(trx, owner, input, req.params.id));
    res.status(201).json(row);
  };
  router.post("/reminders/exceptions", required, createException);
  router.post("/reminders/:id/exceptions", required, createException);
  router.delete("/reminders/exceptions/:id", required, async (req, res) => {
    const owner = req.session.user_id;
    await ownerWrite(db, owner, async (trx) => {
      const query = trx("reminderexceptions").where({ id: req.params.id, user_id: owner });
      const row = await query.clone().first();
      if (!row) throw new AccountError(404, "Không tìm thấy ngoại lệ");
      if (row.action === "move" && row.new_date && row.new_time) await cancel(trx, owner, row.reminder_rule_id, row.new_date, row.new_time);
      await query.delete();
    });
    res.status(204).end();
  });
  router.post("/reminders/exceptions/ai/draft", required, async (req, res) => {
    const input = parse(z.strictObject({ text: z.string().trim().min(1).max(500), today: date.nullish() }), req.body);
    const current = input.today ?? today();
    if (Math.abs(difference(current, today())) > 2) throw new AccountError(422, "Ngày hiện tại của thiết bị lệch quá nhiều so với máy chủ");
    const plan = await assistant.extract("exception", input.text);
    const ask = (question) => res.json({ status: "needs_clarification", question });
    if (!plan) return res.json({ status: "manual", message: "Vui lòng nhập thủ công" });
    if (!plan.action || !plan.weekday) return ask("Bạn muốn bỏ hay dời buổi nào (thứ mấy, tuần này hay tuần sau)?");
    const day = chooseDay(current, plan.weekday, plan.week);
    if (day < current) return ask(`Ngày ${day} đã qua rồi. Bạn muốn đổi buổi nào sắp tới?`);
    const rows = await baseOccurrences(db, req.session.user_id, day, day);
    const times = unique(rows.map(({ time }) => time));
    if (!times.length) return ask(`Bạn không có lịch nhắc vào ${day}. Bạn muốn đổi buổi nào?`);
    if (plan.original_time && !times.includes(plan.original_time)) return ask(`Vào ${day} bạn có lịch lúc ${times.join(", ")}. Bạn muốn đổi lần nào?`);
    if (plan.action === "skip") return res.json({ status: "ok", proposal: exceptionSchema.parse({
      action: "skip", occurrence_date: day, original_time: plan.original_time ?? "",
    }) });
    const original = plan.original_time ?? (times.length === 1 ? times[0] : null);
    if (!original) return ask(`Vào ${day} bạn có các lần nhắc lúc ${times.join(", ")}. Bạn muốn dời lần nào?`);
    const newDate = plan.new_weekday ? chooseDay(current, plan.new_weekday, plan.new_week ?? plan.week) : day;
    const newTime = plan.new_time ?? original;
    if (newDate < current || newDate === day && newTime === original) return ask("Bạn muốn dời sang ngày và giờ nào?");
    res.json({ status: "ok", proposal: { action: "move", occurrence_date: day, original_time: original, new_date: newDate, new_time: newTime } });
  });

  router.get("/notifications", required, async (req, res) => {
    const { page, page_size, status } = parse(z.object({ page: z.coerce.number().int().min(1).max(1000000).default(1),
      page_size: z.coerce.number().int().min(1).max(100).default(20), status: z.enum(["all", "read", "unread"]).default("all") }), req.query);
    const query = notificationRows(db, req.session.user_id);
    if (status === "read") query.whereNotNull("n.read_at");
    if (status === "unread") query.whereNull("n.read_at");
    const [{ total }] = await query.clone().count("n.id as total");
    const items = await query.orderBy([{ column: "n.scheduled_at", order: "desc" }, { column: "n.id", order: "desc" }])
      .offset((page - 1) * page_size).limit(page_size).select(inboxFields);
    res.json({ items: items.map(inboxView), page, page_size, total: Number(total) });
  });
  const inbox = async (req, res) => {
    const params = { id: req.params.id, user_id: req.session.user_id };
    if (req.method === "PATCH") await db("notifications").where(params).whereNull("read_at").update({ read_at: stamp() });
    const item = await notificationRows(db, params.user_id).where("n.id", params.id).first(inboxFields);
    if (!item) throw new AccountError(404, "Không tìm thấy thông báo");
    res.json(inboxView(item));
  };
  router.get("/notifications/:id", required, inbox);
  router.patch("/notifications/:id/read", required, inbox);
}
