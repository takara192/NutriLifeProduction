export class ApiFailure extends Error {
  constructor(message, status = 0, fields = {}, code = "NETWORK_ERROR") {
    super(message);
    Object.assign(this, { status, fields, code });
  }
}
const object = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const int = (n, min = 0) => Number.isSafeInteger(n) && n >= min;
const modes = ["REPS", "DURATION", "CONTINUOUS_DURATION"];
const string = (v) => typeof v === "string" && v.length > 0;
function requireShape(condition) {
  if (!condition)
    throw new ApiFailure(
      "Phản hồi không đầy đủ. Hãy tải lại; chưa coi đây là dữ liệu hợp lệ.",
      0,
      {},
      "INVALID_RESPONSE",
    );
}
function summary(w) {
  requireShape(
    object(w) &&
      string(w.id) &&
      string(w.name) &&
      string(w.startedAt) &&
      Number.isFinite(Date.parse(w.startedAt)) &&
      int(w.recordedDurationSeconds, 1) &&
      w.kind === "INTERNAL_DETAIL" &&
      w.status === "COMPLETED" &&
      ["MANUAL", "INTERNAL"].includes(w.source) &&
      w.timeZone === "Asia/Ho_Chi_Minh" &&
      w.durationBasis === "MANUAL" &&
      int(w.revision, 1) &&
      object(w.overview) &&
      int(w.overview.exerciseEntryCount, 1) &&
      int(w.overview.exerciseTypeCount, 1) &&
      int(w.overview.confirmedSetCount) &&
      Array.isArray(w.exerciseNames) &&
      w.exerciseNames.every(string),
  );
}
export function validateCatalog(data) {
  requireShape(Array.isArray(data) && data.length > 0);
  const ids = new Set();
  for (const e of data) {
    requireShape(
      object(e) &&
        string(e.id) &&
        !ids.has(e.id) &&
        string(e.name) &&
        string(e.code) &&
        modes.includes(e.measurementMode) &&
        typeof e.cameraAvailable === "boolean" &&
        typeof e.instructions === "string",
    );
    ids.add(e.id);
  }
  return data;
}
export function validateDetail(w) {
  summary(w);
  requireShape(
    Array.isArray(w.items) && w.items.length === w.overview.exerciseEntryCount,
  );
  let setCount = 0;
  const ids = new Set();
  w.items.forEach((i, index) => {
    requireShape(
      object(i) &&
        string(i.id) &&
        !ids.has(i.id) &&
        i.position === index + 1 &&
        string(i.exerciseTypeId) &&
        string(i.exerciseNameSnapshot) &&
        modes.includes(i.measurementModeSnapshot) &&
        Array.isArray(i.sets),
    );
    ids.add(i.id);
    if (i.measurementModeSnapshot === "CONTINUOUS_DURATION")
      requireShape(int(i.continuousDurationSeconds, 1) && i.sets.length === 0);
    else {
      requireShape(i.continuousDurationSeconds === null && i.sets.length > 0);
      const setIds = new Set();
      i.sets.forEach((s, si) => {
        requireShape(
          object(s) &&
            string(s.id) &&
            !setIds.has(s.id) &&
            s.position === si + 1 &&
            s.status === "CONFIRMED" &&
            ["MANUAL", "CAMERA"].includes(s.recordingMethod) &&
            typeof s.endedEarly === "boolean",
        );
        setIds.add(s.id);
        if (s.recordingMethod === "CAMERA") {
          const a = s.analysis;
          requireShape(object(a) && ["squat", "push_up", "plank", "jumping_jack", "lunge", "glute_bridge"].includes(a.exerciseCode) &&
            string(a.captureId) && string(a.modelId) && string(a.algorithmVersion) &&
            int(a.machineReps) && int(a.activeDurationMs, 1) &&
            int(a.meetsCriteriaReps) && int(a.needsAdjustmentReps) && int(a.unassessedReps) &&
            a.meetsCriteriaReps + a.needsAdjustmentReps + a.unassessedReps === a.machineReps &&
            Array.isArray(a.repetitions) && a.repetitions.length === a.machineReps &&
            (a.measurement === "HOLD" ? object(a.hold) && int(a.hold.qualifiedMs) && int(a.hold.needsAdjustmentMs) && int(a.hold.unobservedMs) && a.hold.qualifiedMs + a.hold.needsAdjustmentMs + a.hold.unobservedMs === a.activeDurationMs : s.recordedDurationSeconds === Math.ceil(a.activeDurationMs / 1000)));
        } else requireShape(!s.analysis);
        if (i.measurementModeSnapshot === "REPS")
          requireShape(
            int(s.confirmedReps) &&
              (s.recordedDurationSeconds === null ||
                int(s.recordedDurationSeconds, 1)) &&
              (s.confirmedReps > 0 || int(s.recordedDurationSeconds, 1)),
          );
        else
          requireShape(
            s.confirmedReps === null && int(s.recordedDurationSeconds, 1),
          );
      });
    }
    setCount += i.sets.length;
  });
  requireShape(setCount === w.overview.confirmedSetCount);
  return w;
}
export function validatePage(data) {
  requireShape(
    object(data) &&
      Array.isArray(data.items) &&
      (data.nextCursor === null || string(data.nextCursor)) &&
      data.timeZone === "Asia/Ho_Chi_Minh",
  );
  const ids = new Set();
  for (const w of data.items) {
    summary(w);
    requireShape(!ids.has(w.id));
    ids.add(w.id);
  }
  return data;
}
export const webSession = Symbol("shared web session");

export async function request(
  token,
  path,
  { payload, key, signal, method, revision, lease } = {},
) {
  let response;
  try {
    response = await fetch((token === webSession ? "/api/workout" : "/api/v1") + path, {
      method: method ?? (payload ? "POST" : "GET"),
      signal: signal ?? AbortSignal.timeout(30000),
      headers: {
        ...(token === webSession ? { "X-NutriMate-Client": "web" } : { Authorization: "Bearer " + token }),
        ...(lease ? {"X-Motion-Lease":lease} : {}),
        ...(key ? { "Idempotency-Key": key } : {}),
        ...(revision !== undefined ? { "If-Match": '"' + revision + '"' } : {}),
        ...(payload ? { "Content-Type": "application/json" } : {}),
      },
      body: payload ? JSON.stringify(payload) : undefined,
    });
  } catch (error) {
    if (error.name === "AbortError" && signal?.aborted) throw error;
    throw new ApiFailure(
      "Không kết nối được hoặc đã hết thời gian chờ. Nội dung đang gửi được giữ nguyên để thử lại.",
    );
  }
  let result;
  if (response.status === 401 && token === webSession) window.dispatchEvent(new Event("nutrimate:session-expired"));
  try {
    result = await response.json();
  } catch {
    throw new ApiFailure(
      "Phản hồi không đọc được. Hãy thử lại đúng thao tác.",
      response.status,
    );
  }
  if (!response.ok)
    throw new ApiFailure(
      result.error?.message || "Chưa thực hiện được yêu cầu.",
      response.status,
      result.error?.fields || {},
      result.error?.code || "REQUEST_FAILED",
    );
  if (!object(result) || !("data" in result))
    throw new ApiFailure(
      "Phản hồi thiếu dữ liệu. Hãy thử lại.",
      0,
      {},
      "INVALID_RESPONSE",
    );
  return result.data;
}

export function validateDraftRecord(data) {
  requireShape(
    object(data) &&
      string(data.id) &&
      int(data.revision, 1) &&
      string(data.updatedAt) &&
      object(data.form),
  );
  const f = data.form;
  requireShape(
    ["name", "date", "time", "minutes", "notes"].every(
      (k) => typeof f[k] === "string",
    ) &&
      Array.isArray(f.items) &&
      f.items.length <= 50,
  );
  f.items.forEach((i) => {
    requireShape(
      object(i) &&
        string(i.exerciseTypeId) &&
        typeof i.continuousSeconds === "string" &&
        Array.isArray(i.sets),
    );
    i.sets.forEach((s) =>
      requireShape(
        object(s) &&
          typeof s.reps === "string" &&
          typeof s.seconds === "string" &&
          typeof s.endedEarly === "boolean",
      ),
    );
  });
  return data;
}
export function validateWeekly(data) {
  requireShape(
    object(data) &&
      /^\d{4}-\d{2}-\d{2}$/.test(data.weekStart) &&
      string(data.weekEnd) &&
      data.timeZone === "Asia/Ho_Chi_Minh" &&
      ["MANUAL", "INTERNAL"].includes(data.source) &&
      int(data.workoutCount) &&
      int(data.recordedDurationSeconds) &&
      int(data.recordedDayCount) &&
      Array.isArray(data.days) &&
      data.days.length === 7,
  );
  data.days.forEach((d) =>
    requireShape(
      object(d) &&
        string(d.date) &&
        int(d.workoutCount) &&
        int(d.recordedDurationSeconds) &&
        d.dataStatus === (d.workoutCount ? "RECORDED" : "NO_RECORDS"),
    ),
  );
  requireShape(
    data.days.reduce((n, d) => n + d.workoutCount, 0) === data.workoutCount &&
      data.days.reduce((n, d) => n + d.recordedDurationSeconds, 0) ===
        data.recordedDurationSeconds &&
      data.days.filter((d) => d.workoutCount).length === data.recordedDayCount,
  );
  return data;
}
