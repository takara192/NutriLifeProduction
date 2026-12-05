import { createHash } from "node:crypto";
import { z } from "zod";
import { ApiError, invalid } from "../errors.js";
import { categories, goals, levels, variantKey } from "../library/rules.js";

export const weekdays = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"];
export const dateSchema = z.iso.date().refine(value => value >= "2000-01-01" && value <= "2100-12-31");
export const versionSchema = z.int().min(1);
export const idSchema = z.uuid();
const code = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
export const settingsSchema = z.object({
  level: z.enum(levels), goal: z.enum(goals), sessionsPerWeek: z.int().min(2).max(5),
  trainingDays: z.array(z.enum(weekdays)).min(2).max(5),
  reminderTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).nullable(),
  length: z.enum(["SHORT", "FULL", "LONG"]),
  weightKg: z.number().positive().max(700).nullable(), healthAccepted: z.boolean(),
}).superRefine((value, ctx) => {
  if (new Set(value.trainingDays).size !== value.sessionsPerWeek || value.trainingDays.length !== value.sessionsPerWeek) {
    ctx.addIssue({ code: "custom", path: ["trainingDays"], message: "Số ngày tập phải bằng số buổi mỗi tuần." });
  }
  if (value.level === "BEGINNER" && value.sessionsPerWeek > 4) {
    ctx.addIssue({ code: "custom", path: ["sessionsPerWeek"], message: "Beginner chọn từ 2 đến 4 buổi mỗi tuần." });
  }
});

const values = {
  sets: z.int().min(1).max(10), target: z.int().min(1).max(300), restSeconds: z.int().min(0).max(300),
};
const selection = { exerciseCode: code, variantCode: code, ...values };
const base = { sequence: z.int().min(1).max(100), format: z.enum(["full", "short"]) };
const scope = z.enum(["ONE", "REMAINING"]);
const keyed = { ...base, itemKey: z.string().min(1).max(36) };
export const editSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("replace"), ...keyed, scope, exerciseCode: code, variantCode: code }),
  z.object({ type: z.literal("values"), ...keyed, scope, ...values }),
  z.object({ type: z.literal("remove"), ...keyed, scope }),
  z.object({ type: z.literal("add"), ...base, ...selection, itemKey: idSchema }),
  z.object({ type: z.literal("move"), ...keyed, to: z.int().min(0).max(31) }),
  z.object({ type: z.literal("restore"), sequence: base.sequence.optional() }),
]);
export const setSchema = z.object({
  name: z.string().trim().min(1).max(120), dates: z.array(dateSchema).max(60),
  items: z.array(z.object(selection)).min(1).max(32),
});
export const draftSchema = z.object({
  settings: settingsSchema, edits: z.array(editSchema).max(180).default([]),
  program: z.object({ id: idSchema, version: versionSchema }).optional(),
});
export function conflict(message = "Dữ liệu đã thay đổi trên thiết bị khác. Hãy tải lại.") {
  return new ApiError(409, "REVISION_CONFLICT", message);
}
export const missing = () => new ApiError(404, "NOT_FOUND", "Không tìm thấy nội dung của tài khoản này.");
export function trackFor(count) { return count <= 3 ? "FULL_BODY" : "SPLIT"; }
export function needsReplacement(old, next) {
  return old && (old.level !== next.level || old.goal !== next.goal || trackFor(old.sessionsPerWeek) !== trackFor(next.sessionsPerWeek));
}
export function hasConsecutive(trainingDays) {
  return trainingDays.some(day => trainingDays.includes(weekdays[(weekdays.indexOf(day) + 1) % 7]));
}

export function dateInVietnam(time) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Ho_Chi_Minh", year: "numeric", month: "2-digit", day: "2-digit" }).format(time);
}
export function addDays(date, count) {
  const value = new Date(date + "T12:00:00Z");
  value.setUTCDate(value.getUTCDate() + count);
  return value.toISOString().slice(0, 10);
}
function dayOf(date) { return weekdays[(new Date(date + "T12:00:00Z").getUTCDay() + 6) % 7]; }
export function monday(date) { return addDays(date, -weekdays.indexOf(dayOf(date))); }

export function snapshotLookup(exercises) {
  return new Map(exercises.flatMap(exercise => exercise.variants.map(variant => [
    variantKey(exercise.code, variant.code),
    { ...variant, exerciseCode: exercise.code, exerciseName: exercise.name, category: exercise.category, muscles: exercise.muscles },
  ])));
}
export function copySelection(entry, lookup) {
  const snapshot = lookup.get(variantKey(entry.exerciseCode, entry.variantCode));
  if (!snapshot) throw invalid("exercise", "Bài hoặc biến thể hiện không còn sử dụng.");
  const item = { ...entry, snapshot };
  validateTarget(item);
  return item;
}
function validateTarget(item) {
  const min = item.snapshot.measurement === "REPS" ? 1 : 5;
  const max = item.snapshot.measurement === "REPS" ? 100 : 300;
  if (item.target < min || item.target > max) throw invalid("target", "Mục tiêu phải trong khoảng " + min + "–" + max + ".");
}
export function validateItems(items) {
  if (!items.some(item => item.snapshot.category === "MAIN")) throw invalid("items", "Buổi tập cần ít nhất một bài chính.");
  if (items.length > 32) throw invalid("items", "Mỗi bản có tối đa 32 bài.");
  const order = items.map(item => categories.indexOf(item.snapshot.category));
  if (order.some((index, position) => index < 0 || position > 0 && index < order[position - 1])) {
    throw invalid("items", "Thứ tự bài phải là khởi động, bài chính, giãn cơ.");
  }
}

export function buildPlan(program, settings) {
  const count = settings.sessionsPerWeek;
  const track = trackFor(count);
  const branch = track === "FULL_BODY" ? "fullBody" : "split";
  const sessions = program.content.weeks.flatMap((week, index, all) => {
    const final = index === all.length - 1;
    const main = week[branch].slice(0, count - Number(final));
    const picked = main.map(session => ({ session, testKind: null }));
    if (final) picked.push({ session: program.content.assessment, testKind: "FINAL" });
    if (all.length >= 6 && index === Math.ceil(all.length / 2) - 1 && program.content.midAssessment) {
      picked[picked.length - 1] = { session: program.content.midAssessment, testKind: "MID" };
    }
    if (picked.length !== count || picked.some(entry => !entry.session)) throw conflict("Chương trình chưa đủ buổi để lập kế hoạch.");
    return picked.map(({ session, testKind }) => ({ session, testKind, week: index + 1 }));
  }).map(({ session, testKind, week }, index) => {
    function list(items) {
      const occurrences = new Map();
      return items.map(item => {
        const occurrence = (occurrences.get(item.exerciseCode) ?? 0) + 1;
        occurrences.set(item.exerciseCode, occurrence);
        const itemKey = createHash("sha256").update([session.sourceId, item.exerciseCode, occurrence].join(":")).digest("hex").slice(0, 32);
        return { ...item, itemKey, modified: false };
      });
    }
    const origin = { full: list(session.full), short: testKind ? [] : list(session.short) };
    return { sourceId: session.sourceId, sequence: index + 1, week, testKind, title: session.title,
      minutes: session.minutes, status: "PENDING", origin, ...structuredClone(origin) };
  });
  const explanation = program.title + " · " + count + " buổi/tuần · " + sessions.length + " buổi " +
    (track === "FULL_BODY" ? "toàn thân" : "luân phiên trên/dưới") + ", buổi cuối là kiểm tra.";
  return { program: { id: program.id, version: program.version }, track, explanation, sessions };
}

export function applyEdits(sessions, edits, lookup) {
  const result = structuredClone(sessions);
  const changed = new Set();
  const editable = item => item.status === "PENDING" && !item.testKind;
  const editSession = sequence => {
    const session = result.find(item => item.sequence === sequence);
    if (!session) throw missing();
    if (!editable(session)) throw invalid("sequence", "Buổi kiểm tra và buổi đã tập được khóa.");
    return session;
  };
  for (const edit of edits) {
    if (edit.type === "restore") {
      const targets = edit.sequence ? [editSession(edit.sequence)] : result.filter(editable);
      for (const session of targets) {
        Object.assign(session, structuredClone(session.origin));
        changed.add(session.sequence);
      }
      continue;
    }
    const session = editSession(edit.sequence);
    const items = session[edit.format];
    if (edit.type === "add") {
      if (items.some(item => item.itemKey === edit.itemKey)) throw invalid("itemKey", "Bài đã có trong buổi.");
      const { exerciseCode, variantCode, sets, target, restSeconds, itemKey } = edit;
      const item = copySelection({ exerciseCode, variantCode, sets, target, restSeconds, itemKey, modified: true }, lookup);
      const nextGroup = items.findIndex(other => categories.indexOf(other.snapshot.category) > categories.indexOf(item.snapshot.category));
      items.splice(nextGroup < 0 ? items.length : nextGroup, 0, item);
      validateItems(items);
      changed.add(session.sequence);
      continue;
    }
    const selected = items.find(item => item.itemKey === edit.itemKey);
    if (!selected) throw invalid("itemKey", "Không tìm thấy bài trong buổi.");
    if (edit.type === "move") {
      if (edit.to >= items.length) throw invalid("to", "Vị trí bài không hợp lệ.");
      items.splice(items.indexOf(selected), 1);
      items.splice(edit.to, 0, { ...selected, modified: true });
      validateItems(items);
      changed.add(session.sequence);
      continue;
    }
    const targets = edit.scope === "REMAINING" ? result.filter(editable) : [session];
    for (const target of targets) {
      for (const format of edit.type === "replace" ? ["full", "short"] : [edit.format]) {
        const list = target[format];
        const matches = item => edit.scope === "REMAINING" ? item.exerciseCode === selected.exerciseCode : item.itemKey === selected.itemKey;
        if (!list.some(matches)) continue;
        target[format] = list.flatMap(item => {
          if (!matches(item)) return [item];
          if (edit.type === "remove") return [];
          if (edit.type === "values") {
            if (item.snapshot.measurement !== selected.snapshot.measurement) {
              throw invalid("target", "Các biến thể còn lại dùng đơn vị khác. Hãy sửa riêng từng buổi.");
            }
            const next = { ...item, sets: edit.sets, target: edit.target, restSeconds: edit.restSeconds, modified: true };
            validateTarget(next);
            return [next];
          }
          const snapshot = lookup.get(variantKey(edit.exerciseCode, edit.variantCode));
          if (!snapshot || snapshot.category !== item.snapshot.category) throw invalid("variant", "Chỉ đổi sang bài đang dùng cùng nhóm.");
          return [{ ...item, exerciseCode: edit.exerciseCode, variantCode: edit.variantCode, snapshot,
            target: snapshot.measurement === item.snapshot.measurement ? item.target : snapshot.measurement === "SECONDS" ? 20 : 8, modified: true }];
        });
        validateItems(target[format]);
        changed.add(target.sequence);
      }
    }
  }
  return { sessions: result, changed };
}

export function selectedItems(session, length) {
  if (session.testKind || length === "FULL") return session.full;
  if (length === "SHORT") return session.short;
  return session.full.map(item => item.snapshot.category === "MAIN" && item.sets < 10 ? { ...item, sets: item.sets + 1 } : item);
}

export function calendar(today, first, profile, plan, sessions, scheduledSets, doneToday) {
  const next = plan?.status === "ACTIVE" ? sessions.find(session => session.sequence === plan.nextSequence) : null;
  const start = plan && plan.startedOn > today ? plan.startedOn : today;
  let index = plan ? plan.nextSequence : 1;
  const last = addDays(first, 6);
  const placements = new Map();
  for (let date = start; next && date <= last && index <= sessions.length; date = addDays(date, 1)) {
    if ((date !== today || !doneToday) && profile.trainingDays.includes(dayOf(date))) {
      placements.set(date, sessions[index - 1]);
      index++;
    }
  }
  const finished = Map.groupBy(sessions.filter(row => row.doneOn), row => row.doneOn);
  const weekly = Array.from({ length: 7 }, (_, position) => {
    const date = addDays(first, position);
    return { date, completed: finished.get(date) ?? [], planned: placements.get(date) ?? null,
      sets: scheduledSets.filter(set => set.date === date) };
  });
  const kind = doneToday ? "TRAINED" : next ? (profile.trainingDays.includes(dayOf(today)) ? "SCHEDULED" : "REST") :
    plan?.status === "COMPLETED" ? "COMPLETED" : "NONE";
  return { days: weekly, today: { date: today, kind, next: doneToday ? null : next ?? null,
    sets: scheduledSets.filter(set => set.date === today) } };
}
