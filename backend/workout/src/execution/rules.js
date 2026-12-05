import { ApiError, invalid } from "../errors.js";

export const runConflict = message => new ApiError(409, "WORKOUT_STATE", message);
export const visibleStatuses = ["COMPLETED", "PARTIAL"];
export const analyzerVersion = "pose-rules-1";
const poseVariants = new Map(Object.entries({
  squat: ["chair", "standard", "jump"], push_up: ["wall", "knees", "standard", "decline"],
  plank: ["knees", "standard"], lunge: ["supported", "reverse", "forward"], glute_bridge: ["double", "single"],
  jumping_jack: ["step", "jump"], mountain_climber: ["slow", "fast"], crunch: ["crunch", "sit_up"],
}));
export const hasPoseProfile = (exerciseCode, variantCode) => poseVariants.get(exerciseCode)?.includes(variantCode) ?? false;
export const supportsPose = item => item.snapshot.category === "MAIN" && item.snapshot.aiPlanned && hasPoseProfile(item.exerciseCode, item.variantCode);

export function buildSteps(items) {
  return items.flatMap((item, index) => Array.from({ length: item.sets }, (_, set) =>
    (item.snapshot.counting === "PER_SIDE" ? ["LEFT", "RIGHT"] : ["TOTAL"]).map(side => ({
      ...item, index, set: set + 1, side, ai: supportsPose(item), rest: side === "LEFT" ? 5 : item.restSeconds,
    }))).flat());
}

export function measure(step, data) {
  const reps = step.snapshot.measurement === "REPS";
  const raw = data.analysis;
  if (raw && (!step.ai || raw.version !== analyzerVersion || raw.qualified + raw.adjust + raw.unknown !== raw.count ||
      (!reps && raw.count !== data.seconds) || raw.repetitions.length !== (reps ? raw.count : 0))) {
    throw invalid("analysis", "Kết quả AI không khớp bài hoặc hiệp.");
  }
  if (raw && reps) {
    let previous = 0;
    const counts = { qualified: 0, adjust: 0, unknown: 0 };
    for (const rep of raw.repetitions) {
      if (rep.startMs < previous || rep.endMs <= rep.startMs || rep.endMs > data.seconds * 1000) throw invalid("analysis", "Mốc thời gian của lần lặp không hợp lệ.");
      previous = rep.endMs;
      counts[rep.quality]++;
    }
    if (Object.keys(counts).some(key => counts[key] !== raw[key])) throw invalid("analysis", "Tổng đánh giá tư thế không khớp.");
  }
  if (!raw && data.value > step.target || !reps && data.value > data.seconds && !raw) throw invalid("value", "Số xác nhận vượt thời lượng hoặc mục tiêu.");
  return { value: data.value, seconds: data.seconds, analysis: raw ?? null, mode: raw ? "AI" : "NORMAL" };
}

export function outcome(steps, state, intent) {
  if (intent === "CANCEL") return "CANCELLED";
  const main = steps.map((step, index) => ({ step, result: state.results[index] }))
    .filter(({ step }) => step.snapshot.category === "MAIN");
  const done = new Set(main.filter(({ result }) => result?.value > 0).map(({ step }) => step.index));
  if (!done.size) return "CANCELLED";
  const skipped = main.some(({ result }) => result?.mode === "SKIPPED");
  const all = main.every(({ step }) => done.has(step.index));
  return state.cursor === steps.length && !skipped && all ? "COMPLETED" : "PARTIAL";
}

export function energy(steps, results, weightKg) {
  if (!weightKg) return null;
  let total = 0;
  let known = false;
  results.forEach((result, index) => {
    const met = steps[index].snapshot.met;
    if (!met || !result.seconds || result.mode === "SKIPPED") return;
    known = true;
    total += met * weightKg * result.seconds / 3600;
  });
  return known ? Math.round(total * 10) / 10 : null;
}

export function testResult(run) {
  if (!run.snapshot.testKind) return null;
  const rows = new Map();
  run.snapshot.steps.forEach((step, index) => {
    if (step.snapshot.category !== "MAIN") return;
    const key = [step.exerciseCode, step.variantCode, step.snapshot.measurement].join("/");
    const entry = rows.get(key) ?? { key, name: step.snapshot.exerciseName, variant: step.snapshot.name,
      unit: step.snapshot.measurement, target: step.target, measured: null };
    const analysis = run.state.results[index]?.analysis;
    if (analysis) {
      const value = entry.unit === "REPS" ? analysis.count : analysis.qualified;
      entry.measured = Math.max(entry.measured ?? 0, value);
    }
    rows.set(key, entry);
  });
  return [...rows.values()];
}
