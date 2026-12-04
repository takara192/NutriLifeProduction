export const TIME_ZONE = "Asia/Ho_Chi_Minh";
export const localParts = (date = new Date()) =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  })
    .format(date)
    .split(" ");
export const initialDraft = () => {
  const [date, time] = localParts();
  return { name: "", date, time, minutes: "30", notes: "", items: [] };
};
export const formatDate = (value) =>
  new Intl.DateTimeFormat("vi-VN", {
    timeZone: TIME_ZONE,
    dateStyle: "short",
    timeStyle: "short",
  }).format(new Date(value));
export const formatDuration = (seconds) => {
  const minutes = Math.floor(seconds / 60),
    rest = seconds % 60;
  return minutes
    ? minutes + " phút" + (rest ? " " + rest + " giây" : "")
    : rest + " giây";
};
const formError = (path, message) => {
  const error = new Error(message);
  error.fields = { [path]: message };
  return error;
};
function inputInt(value, path, label, optional = false, min = 1) {
  if (value === "" || value == null) {
    if (optional) return null;
    throw formError(path, "Nhập " + label + ".");
  }
  const n = Number(value);
  if (!Number.isSafeInteger(n) || n < min)
    throw formError(path, label + " cần là số nguyên từ " + min + " trở lên.");
  return n;
}
export function toPayload(draft, catalog, now = Date.now()) {
  if(draft.items.some(i=>i.timerState&&i.timerState.phase!=="READY"))throw formError("items","Kết thúc và xác nhận đồng hồ hoặc bỏ lần ghi đang dở trước khi lưu buổi.");
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(draft.date) ||
    !/^\d{2}:\d{2}$/.test(draft.time)
  )
    throw formError("startedAt", "Nhập ngày và giờ bắt đầu.");
  const originalParts = draft.originalStartedAt
    ? localParts(new Date(draft.originalStartedAt))
    : [];
  const startedAt =
    originalParts[0] === draft.date && originalParts[1] === draft.time
      ? draft.originalStartedAt
      : draft.date + "T" + draft.time + ":00+07:00";
  if (!Number.isFinite(Date.parse(startedAt)) || Date.parse(startedAt) > now)
    throw formError("startedAt", "Chọn thời điểm đã tập, không ở tương lai.");
  const minutes = Number(draft.minutes),
    seconds =
      draft.originalDurationSeconds != null &&
      draft.minutes === String(draft.originalDurationSeconds / 60)
        ? draft.originalDurationSeconds
        : minutes * 60;
  if (!draft.minutes || !Number.isSafeInteger(seconds) || seconds <= 0)
    throw formError(
      "recordedDurationSeconds",
      "Thời lượng phải lớn hơn 0 và quy đổi được thành giây nguyên.",
    );
  if (!draft.items.length)
    throw formError("items", "Thêm ít nhất một bài tập.");
  if (draft.items.length > 50) throw formError("items", "Tối đa 50 lượt bài.");
  let known = 0,
    setsCount = 0;
  const items = draft.items.map((item, index) => {
    const p = `items[${index}]`,
      e = catalog.find((e) => e.id === item.exerciseTypeId);
    if (!e) throw formError(p, "Tải lại danh mục bài.");
    if (e.measurementMode === "CONTINUOUS_DURATION") {
      const value = inputInt(
        item.continuousSeconds,
        p + ".continuousDurationSeconds",
        "thời lượng hoạt động",
      );
      known += value;
      return {
        ...(item.id ? { id: item.id } : {}),
        ...(item.notes != null ? { notes: item.notes } : {}),
        exerciseTypeId: e.id,
        continuousDurationSeconds: value,
        ...(item.timer ? {timer:item.timer} : {}),
        sets: [],
      };
    }
    if (item.sets.length < 1 || item.sets.length > 50)
      throw formError(p + ".sets", "Cần từ 1 đến 50 hiệp.");
    const sets = item.sets.map((set, si) => {
      const sp = `${p}.sets[${si}]`,
        reps = e.measurementMode === "REPS";
      const count = reps
        ? inputInt(set.reps, sp + ".confirmedReps", "số lần", false, 0)
        : null;
      const duration = inputInt(
        set.seconds,
        sp + ".recordedDurationSeconds",
        "thời lượng (giây)",
        reps && count > 0,
      );
      if (duration !== null) known += duration;
      setsCount++;
      return {
        ...(set.id ? { id: set.id } : {}),
        ...(set.notes != null ? { notes: set.notes } : {}),
        ...(reps ? { confirmedReps: count } : {}),
        ...(duration !== null ? { recordedDurationSeconds: duration } : {}),
        ...(set.analysis ? { analysis: set.analysis } : {}),
        endedEarly: set.endedEarly,
      };
    });
    return {
      ...(item.id ? { id: item.id } : {}),
      ...(item.notes != null ? { notes: item.notes } : {}),
      exerciseTypeId: e.id,
      sets,
    };
  });
  if (setsCount > 500) throw formError("items", "Tối đa 500 hiệp trong buổi.");
  if (known > seconds)
    throw formError(
      "recordedDurationSeconds",
      "Thời lượng thành phần đang lớn hơn thời lượng buổi.",
    );
  return {
    name: draft.name.trim() || null,
    startedAt,
    recordedDurationSeconds: seconds,
    notes: draft.notes.trim() || null,
    items,
    ...(draft.endedAt ? { endedAt: draft.endedAt } : {}),
  };
}

export function recordToDraft(w) {
  const [date, time] = localParts(new Date(w.startedAt));
  return {
    name: w.name,
    date,
    time,
    minutes: String(w.recordedDurationSeconds / 60),
    originalDurationSeconds: w.recordedDurationSeconds,
    notes: w.notes ?? "",
    endedAt: w.endedAt,
    originalStartedAt: w.startedAt,
    items: w.items.map((i) => ({
      id: i.id,
      uiKey: i.id,
      exerciseTypeId: i.exerciseTypeId,
      ...(i.timer ? {timer:i.timer} : {}),
      continuousSeconds:
        i.continuousDurationSeconds == null
          ? ""
          : String(i.continuousDurationSeconds),
      notes: i.notes,
      sets: i.sets.map((s) => ({
        id: s.id,
        reps: s.confirmedReps == null ? "" : String(s.confirmedReps),
        seconds:
          s.recordedDurationSeconds == null
            ? ""
            : String(s.recordedDurationSeconds),
        endedEarly: s.endedEarly,
        notes: s.notes,
        ...(s.analysis ? { analysis: s.analysis } : {}),
      })),
    })),
  };
}
export function mondayFor(date = localParts()[0]) {
  const stamp = Date.parse(date + "T00:00:00Z");
  if (!Number.isFinite(stamp)) return "";
  const weekday = new Date(stamp).getUTCDay();
  return new Date(stamp - ((weekday + 6) % 7) * 86400000)
    .toISOString()
    .slice(0, 10);
}
export const nextDate = (date) =>
  new Date(Date.parse(date + "T00:00:00Z") + 86400000)
    .toISOString()
    .slice(0, 10);
export function draftAsRecord(draft, catalog, payload) {
  return {
    ...payload,
    name: payload.name || "Buổi tập " + draft.date,
    overview: {
      exerciseEntryCount: payload.items.length,
      confirmedSetCount: payload.items.reduce((n, i) => n + i.sets.length, 0),
    },
    items: payload.items.map((i) => {
      const e = catalog.find((e) => e.id === i.exerciseTypeId);
      return {
        ...i,
        exerciseNameSnapshot: e.name,
        measurementModeSnapshot: e.measurementMode,
      };
    }),
  };
}
