import { z } from "zod";
import { ApiError } from "../errors.js";

export const categories = ["WARMUP", "MAIN", "COOLDOWN"];
export const levels = ["BEGINNER", "MEDIUM", "ADVANCED"];
export const goals = ["FAT_LOSS", "STRENGTH", "FLEXIBILITY"];
const code = z.string().regex(/^[a-z][a-z0-9_]{0,63}$/);
const name = z.string().trim().min(1).max(120);
const text = z.string().trim().max(2000);
const integer = (min, max) => z.number().int().min(min).max(max);
const https = z.url({ protocol: /^https$/ });
const media = z.object({
  source: https, publisher: name,
  clip: z.string().regex(/^[a-z][a-z0-9_-]*\.mp4$/).optional(),
  video: https.optional(),
  start: integer(0, 7200).optional(), end: integer(1, 7200).optional(),
}).refine((value) => value.clip || (value.video && value.start !== undefined && value.end > value.start),
  { message: "Chọn clip hoặc đoạn video hợp lệ." });
const variant = z.object({
  code, name, active: z.boolean(), difficulty: integer(1, 50),
  measurement: z.enum(["REPS", "SECONDS"]),
  counting: z.enum(["TOTAL", "PER_SIDE"]),
  equipment: z.string().trim().max(120), instructions: text.min(1), commonMistakes: text,
  tempoSeconds: integer(1, 30).nullable(),
  met: z.number().positive().max(25).nullable(),
  aiPlanned: z.boolean(), cameraAngle: z.enum(["SIDE", "FRONT"]).nullable(),
  media: z.array(media).min(1).max(4),
});
export const exerciseSchema = z.object({
  code, name, active: z.boolean(), category: z.enum(categories),
  muscles: z.string().trim().min(1).max(200),
  variants: z.array(variant).min(1).max(30),
}).superRefine((exercise, ctx) => {
  const keys = new Set();
  const ranks = new Set();
  exercise.variants.forEach((v, index) => {
    const issue = (field, message) => ctx.addIssue({ code: "custom", path: ["variants", index, field], message });
    if (keys.has(v.code)) issue("code", "Mã biến thể bị trùng.");
    if (ranks.has(v.difficulty)) issue("difficulty", "Bậc độ khó bị trùng.");
    if (v.aiPlanned && (exercise.category !== "MAIN" || !v.cameraAngle)) {
      issue("cameraAngle", "Chỉ bài chính dùng AI và cần góc máy.");
    }
    if (v.measurement === "REPS" && v.tempoSeconds === null) issue("tempoSeconds", "Bài tính lần cần nhịp mẫu.");
    keys.add(v.code);
    ranks.add(v.difficulty);
  });
  if (exercise.active && !exercise.variants.some(v => v.active)) {
    ctx.addIssue({ code: "custom", path: ["variants"], message: "Bài đang dùng cần một biến thể đang dùng." });
  }
});
const item = z.object({
  exerciseCode: code, variantCode: code,
  sets: integer(1, 20), target: integer(1, 1800), restSeconds: integer(0, 600),
});
const session = z.object({
  title: name, minutes: integer(1, 120),
  full: z.array(item).max(32), short: z.array(item).max(32),
});
const week = z.object({ fullBody: z.array(session).max(3), split: z.array(session).max(5) });
export const draftSchema = z.object({
  title: name, weeks: z.array(week).max(4), assessment: session.nullable(),
});
export const pairSchema = z.object({ level: z.enum(levels), goal: z.enum(goals) });
export const revisionSchema = integer(1, Number.MAX_SAFE_INTEGER);
export const variantKey = (exerciseCode, variantCode) => exerciseCode + "/" + variantCode;

export function validate(schema, value) {
  const result = schema.safeParse(value);
  if (result.success) return result.data;
  const issues = Object.fromEntries(result.error.issues.map(issue => [issue.path.join(".") || "value", issue.message]));
  throw new ApiError(422, "VALIDATION_ERROR", Object.values(issues)[0], issues);
}

function programLocation(path) {
  const [root, week, track, session, format, item] = path.split(".");
  if (root === "assessment") {
    return ["Buổi kiểm tra", track === undefined ? null : "Bài " + (Number(track) + 1)].filter(Boolean).join(" · ");
  }
  if (week === undefined) return "Chương trình";
  return [
    "Tuần " + (Number(week) + 1), track === "fullBody" ? "Toàn thân" : "Trên/dưới",
    session === undefined ? null : "Buổi " + (Number(session) + 1),
    format === undefined ? null : format === "full" ? "Bản đầy đủ" : "Bản ngắn",
    item === undefined ? null : "Bài " + (Number(item) + 1),
  ].filter(Boolean).join(" · ");
}

export function materialize(draft, variants) {
  const errors = {};
  const snapshot = (session, path, assessment) => {
    if (!session) {
      errors[path] = "Cần soạn buổi kiểm tra.";
      return null;
    }
    const result = { ...session };
    for (const format of assessment ? ["full"] : ["full", "short"]) {
      const items = session[format];
      const sections = new Set();
      let previousCategory = -1;
      result[format] = items.map((entry, index) => {
        const key = path + "." + format + "." + index;
        const variant = variants.get(variantKey(entry.exerciseCode, entry.variantCode));
        if (!variant || !variant.active || !variant.exerciseActive) {
          errors[key] = "Biến thể đã ngừng dùng hoặc không tồn tại.";
          return entry;
        }
        const category = categories.indexOf(variant.category);
        if (category < previousCategory) errors[key] = "Thứ tự phải là khởi động, bài chính, giãn cơ.";
        previousCategory = category;
        sections.add(variant.category);
        if ((variant.measurement === "REPS" && entry.target > 300) ||
            (assessment && variant.category === "MAIN" && !variant.aiPlanned)) {
          errors[key] = "Chỉ tiêu hoặc khả năng đo của biến thể không phù hợp.";
        }
        return { ...entry, snapshot: variant };
      });
      if (sections.size !== 3) errors[path + "." + format] = "Buổi cần đủ khởi động, bài chính và giãn cơ.";
    }
    if (assessment) result.short = [];
    return result;
  };
  if (draft.weeks.length !== 4) errors.weeks = "Chương trình cần đủ bốn tuần.";
  const weeks = draft.weeks.map((week, index) => {
    const result = {};
    for (const [track, count] of [["fullBody", 3], ["split", 5]]) {
      const expected = index === 3 ? count - 1 : count;
      if (week[track].length !== expected) errors["weeks." + index + "." + track] =
        "Cần " + expected + " buổi thường cho nhóm lịch này.";
      result[track] = week[track].map((session, position) =>
        snapshot(session, "weeks." + index + "." + track + "." + position, false));
    }
    return result;
  });
  const assessment = snapshot(draft.assessment, "assessment", true);
  const first = Object.entries(errors)[0];
  if (first) throw new ApiError(422, "INVALID_PROGRAM", programLocation(first[0]) + " · " + first[1], errors);
  return { weeks, assessment };
}
