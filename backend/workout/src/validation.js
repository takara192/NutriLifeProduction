import { invalid } from "./errors.js";
import {normalizeAnalysis} from './motion-analysis.js';
import {normalizeTimer} from './activity-timers.js';

export function onlyKeys(value, allowed, path) {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw invalid(path, "Cần một đối tượng dữ liệu.");
  for (const key of Object.keys(value))
    if (!allowed.includes(key))
      throw invalid(
        path ? `${path}.${key}` : key,
        "Trường này không thuộc hợp đồng gửi.",
      );
}
function text(value, path, max) {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.length > max)
    throw invalid(path, `Cần văn bản tối đa ${max} ký tự.`);
  return value.trim() || null;
}
function integer(value, path, min = 1) {
  if (!Number.isSafeInteger(value) || value < min)
    throw invalid(path, `Cần số nguyên từ ${min} trở lên.`);
  return value;
}
function timestamp(value, path) {
  if (
    typeof value !== "string" ||
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) ||
    !Number.isFinite(Date.parse(value))
  )
    throw invalid(path, "Cần thời điểm ISO 8601 có múi giờ.");
  if (
    new Date(value).toISOString().slice(0, 4) !== value.slice(0, 4) &&
    value.slice(5, 10) !== "01-01" &&
    value.slice(5, 10) !== "12-31"
  )
    throw invalid(path, "Thời điểm không hợp lệ.");
  // Check calendar date before Date.parse can normalize e.g. February 30.
  const date = value.slice(0, 10);
  if (new Date(date + "T00:00:00Z").toISOString().slice(0, 10) !== date)
    throw invalid(path, "Ngày không tồn tại.");
  return new Date(value).toISOString();
}
export function normalizeWorkout(
  body,
  catalog,
  now = Date.now(),
  allowIds = false,
) {
  onlyKeys(
    body,
    [
      "name",
      "startedAt",
      "endedAt",
      "recordedDurationSeconds",
      "notes",
      "items",
    ],
    "",
  );
  const startedAt = timestamp(body.startedAt, "startedAt");
  if (Date.parse(startedAt) > now)
    throw invalid(
      "startedAt",
      "Chỉ ghi buổi đã tập; giờ bắt đầu không được ở tương lai.",
    );
  const duration = integer(
    body.recordedDurationSeconds,
    "recordedDurationSeconds",
  );
  const endedAt =
    body.endedAt == null ? null : timestamp(body.endedAt, "endedAt");
  if (
    endedAt &&
    (Date.parse(endedAt) <= Date.parse(startedAt) ||
      Date.parse(endedAt) > now ||
      duration > (Date.parse(endedAt) - Date.parse(startedAt)) / 1000)
  )
    throw invalid(
      "endedAt",
      "Giờ kết thúc phải sau giờ bắt đầu, không ở tương lai và chứa đủ thời lượng đã ghi.",
    );
  const name =
    text(body.name, "name", 120) ||
    `Buổi tập ${new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short" }).format(new Date(startedAt))}`;
  const notes = text(body.notes, "notes", 2000);
  if (
    !Array.isArray(body.items) ||
    body.items.length < 1 ||
    body.items.length > 50
  )
    throw invalid("items", "Cần từ 1 đến 50 lượt bài.");
  let knownSeconds = 0,
    setCount = 0;
  const items = body.items.map((item, index) => {
    const path = `items[${index}]`;
    onlyKeys(
      item,
      [
        "exerciseTypeId",
        "continuousDurationSeconds",
        "timer",
        "notes",
        "sets",
        ...(allowIds ? ["id"] : []),
      ],
      path,
    );
    const type = catalog.find((e) => e.id === item.exerciseTypeId);
    if (!type)
      throw invalid(
        path + ".exerciseTypeId",
        "Bài không tồn tại hoặc không còn được chọn.",
      );
    const mode = type.measurementMode,
      continuous = mode === "CONTINUOUS_DURATION";
    if (
      !Array.isArray(item.sets) ||
      (!continuous && (item.sets.length < 1 || item.sets.length > 50)) ||
      (continuous && item.sets.length !== 0)
    )
      throw invalid(
        path + ".sets",
        continuous
          ? "Hoạt động liên tục không có hiệp."
          : "Cần từ 1 đến 50 hiệp.",
      );
    let continuousSeconds = null;
    if (continuous) {
      continuousSeconds = integer(
        item.continuousDurationSeconds,
        path + ".continuousDurationSeconds",
      );
      knownSeconds += continuousSeconds;
    } else if (item.continuousDurationSeconds != null)
      throw invalid(
        path + ".continuousDurationSeconds",
        "Bài theo hiệp không dùng trường thời lượng liên tục.",
      );
    const sets = item.sets.map((set, si) => {
      const sp = `${path}.sets[${si}]`;
      onlyKeys(
        set,
        [
          "confirmedReps",
          "recordedDurationSeconds",
          "endedEarly",
          "notes",
          "analysis",
          ...(allowIds ? ["id"] : []),
        ],
        sp,
      );
      const reps =
        mode === "REPS"
          ? integer(set.confirmedReps, sp + ".confirmedReps", 0)
          : null;
      if (mode !== "REPS" && set.confirmedReps != null)
        throw invalid(
          sp + ".confirmedReps",
          "Bài tính thời lượng không ghi số lần.",
        );
      const seconds =
        set.recordedDurationSeconds == null
          ? null
          : integer(
              set.recordedDurationSeconds,
              sp + ".recordedDurationSeconds",
            );
      const analysis=normalizeAnalysis(set.analysis,type.code,sp+'.analysis');
      if(analysis&&(analysis.measurement==='HOLD'?mode!=='DURATION'||seconds==null:mode!=='REPS'||seconds!==Math.ceil(analysis.activeDurationMs/1000)))throw invalid(sp+'.recordedDurationSeconds','Thời lượng/kiểu đo hiệp camera không phù hợp.');
      if ((mode === "DURATION" || reps === 0) && seconds === null)
        throw invalid(
          sp + ".recordedDurationSeconds",
          reps === 0
            ? "Hiệp 0 lần cần thời lượng thực sự đã thử."
            : "Nhập thời lượng hiệp.",
        );
      if (set.endedEarly !== undefined && typeof set.endedEarly !== "boolean")
        throw invalid(sp + ".endedEarly", "Cần giá trị đúng/sai.");
      knownSeconds += seconds ?? 0;
      setCount++;
      return {
        ...(allowIds && set.id != null
          ? { id: identifier(set.id, sp + ".id") }
          : {}),
        confirmedReps: reps,
        recordedDurationSeconds: seconds,
        endedEarly: set.endedEarly ?? false,
        notes: text(set.notes, sp + ".notes", 2000),
        ...(analysis?{analysis}:{}),
      };
    });
    return {
      ...(allowIds && item.id != null
        ? { id: identifier(item.id, path + ".id") }
        : {}),
      exerciseTypeId: type.id,
      ...(item.timer?{timer:normalizeTimer(item.timer,type.code,path+'.timer')}:{}),
      measurementMode: mode,
      continuousDurationSeconds: continuousSeconds,
      notes: text(item.notes, path + ".notes", 2000),
      sets,
    };
  });
  if (setCount > 500) throw invalid("items", "Tối đa 500 hiệp trong một buổi.");
  if (!Number.isSafeInteger(knownSeconds) || knownSeconds > duration)
    throw invalid(
      "recordedDurationSeconds",
      "Tổng thời lượng thành phần đã biết không được vượt thời lượng buổi.",
    );
  return {
    name,
    startedAt,
    endedAt,
    recordedDurationSeconds: duration,
    notes,
    items,
  };
}

export function listQuery(query) {
  onlyKeys(
    query,
    ["limit", "cursor", "from", "to", "q", "exerciseTypeId"],
    "query",
  );
  if (
    query.limit !== undefined &&
    (typeof query.limit !== "string" || !/^\d+$/.test(query.limit))
  )
    throw invalid("limit", "Cần số nguyên từ 1 đến 100.");
  const limit = Number(query.limit ?? 20);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100)
    throw invalid("limit", "Cần từ 1 đến 100.");
  const date = (v, k) => {
    if (v === undefined) return null;
    if (
      typeof v !== "string" ||
      !/^\d{4}-\d{2}-\d{2}$/.test(v) ||
      !Number.isFinite(Date.parse(v + "T00:00:00Z")) ||
      new Date(v + "T00:00:00Z").toISOString().slice(0, 10) !== v
    )
      throw invalid(k, "Cần ngày YYYY-MM-DD hợp lệ.");
    return new Date(v + "T00:00:00+07:00").toISOString();
  };
  const from = date(query.from, "from"),
    to = date(query.to, "to");
  if (Boolean(from) !== Boolean(to) || (from && from >= to))
    throw invalid(
      "from",
      "Dùng cả from và to, với from trước to (to không bao gồm).",
    );
  if (
    query.cursor !== undefined &&
    (typeof query.cursor !== "string" || query.cursor.length > 2000)
  )
    throw invalid("cursor", "Con trỏ phân trang không hợp lệ.");
  const q = text(query.q, "q", 120),
    exerciseTypeId =
      query.exerciseTypeId == null
        ? null
        : identifier(query.exerciseTypeId, "exerciseTypeId");
  return { limit, from, to, q, exerciseTypeId, cursor: query.cursor ?? null };
}

function identifier(value, path) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(value))
    throw invalid(path, "ID không hợp lệ.");
  return value;
}

export function normalizeDraft(body, catalog) {
  onlyKeys(body, ["form"], "");
  const form = body.form;
  onlyKeys(
    form,
    [
      "name",
      "date",
      "time",
      "minutes",
      "notes",
      "items",
      "endedAt",
      "originalStartedAt",
      "originalDurationSeconds",
    ],
    "form",
  );
  const raw = (value, path, max) => {
    if (typeof value !== "string" || value.length > max)
      throw invalid(
        path,
        `Cần chuỗi tối đa ${max} ký tự, có thể để trống khi lưu nháp.`,
      );
    return value;
  };
  const name = raw(form.name ?? "", "form.name", 120),
    date = raw(form.date ?? "", "form.date", 10),
    time = raw(form.time ?? "", "form.time", 8),
    minutes = raw(form.minutes ?? "30", "form.minutes", 30),
    notes = raw(form.notes ?? "", "form.notes", 2000);
  const rawItems = form.items ?? [];
  if (!Array.isArray(rawItems) || rawItems.length > 50)
    throw invalid("form.items", "Tối đa 50 lượt bài.");
  let count = 0;
  const items = rawItems.map((item, index) => {
    const path = `form.items[${index}]`;
    onlyKeys(
      item,
      ["exerciseTypeId", "continuousSeconds", "sets", "notes", "id", "timer"],
      path,
    );
    if (item.id != null)
      throw invalid(path + ".id", "Nháp buổi mới chưa có ID lượt bài.");
    if (!catalog.some((e) => e.id === item.exerciseTypeId))
      throw invalid(path + ".exerciseTypeId", "Bài không còn được chọn.");
    const rawSets = item.sets ?? [];
    if (!Array.isArray(rawSets) || rawSets.length > 50)
      throw invalid(path + ".sets", "Tối đa 50 hiệp mỗi lượt.");
    const sets = rawSets.map((s, si) => {
      const sp = `${path}.sets[${si}]`;
      onlyKeys(s, ["reps", "seconds", "endedEarly", "notes", "id", "analysis"], sp);
      if (s.id != null)
        throw invalid(sp + ".id", "Nháp buổi mới chưa có ID hiệp.");
      if (s.endedEarly !== undefined && typeof s.endedEarly !== "boolean")
        throw invalid(sp + ".endedEarly", "Cần đúng/sai.");
      count++;
      const analysis=normalizeAnalysis(s.analysis,catalog.find(e=>e.id===item.exerciseTypeId).code,sp+'.analysis');
      if(analysis&&analysis.measurement!=='HOLD'&&s.seconds!==String(Math.ceil(analysis.activeDurationMs/1000)))throw invalid(sp+'.seconds','Giữ thời lượng hiệp camera đã ghi.');
      return {
        reps: raw(s.reps ?? "", sp + ".reps", 30),
        seconds: raw(s.seconds ?? "", sp + ".seconds", 30),
        endedEarly: s.endedEarly ?? false,
        ...(analysis?{analysis}:{}),
        ...(s.notes != null
          ? { notes: raw(s.notes, sp + ".notes", 2000) }
          : {}),
      };
    });
    return {
      exerciseTypeId: item.exerciseTypeId,
      ...(item.timer?{timer:normalizeTimer(item.timer,catalog.find(e=>e.id===item.exerciseTypeId).code,path+'.timer')}:{}),
      continuousSeconds: raw(
        item.continuousSeconds ?? "",
        path + ".continuousSeconds",
        30,
      ),
      sets,
      ...(item.notes != null
        ? { notes: raw(item.notes, path + ".notes", 2000) }
        : {}),
    };
  });
  if (count > 500) throw invalid("form.items", "Tối đa 500 hiệp.");
  return {
    name,
    date,
    time,
    minutes,
    notes,
    items,
    ...(form.endedAt != null
      ? { endedAt: timestamp(form.endedAt, "form.endedAt") }
      : {}),
  };
}

export function weekQuery(query) {
  onlyKeys(query, ["weekStart"], "query");
  const value = query.weekStart;
  const q = listQuery({
    from: value,
    to:
      typeof value === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(value) &&
      Number.isFinite(Date.parse(value + "T00:00:00Z"))
        ? new Date(Date.parse(value + "T00:00:00Z") + 7 * 86400000)
            .toISOString()
            .slice(0, 10)
        : "invalid",
  });
  if (!q.from || new Date(value + "T00:00:00Z").getUTCDay() !== 1)
    throw invalid("weekStart", "Chọn ngày thứ Hai bắt đầu tuần (YYYY-MM-DD).");
  return value;
}
