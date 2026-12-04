import { COACH_ALGORITHM } from './motion-analysis.js';

const method = 'adult-compendium-2024-active-v1';
const activityCode = '02056'; // General bodyweight resistance: squat and push-up.
const met = 3;

export function hasCoachSets(items) {
  return items.some((item) => item.sets.some((set) => set.analysis?.algorithmVersion === COACH_ALGORITHM));
}

export function estimateCoachEnergy(items, profileWeight, previous = null) {
  const captures = items.flatMap((item) => item.sets)
    .map((set) => set.analysis).filter((analysis) => analysis?.algorithmVersion === COACH_ALGORITHM);
  if (!captures.length) return null;

  const observedMovementMs = captures.reduce((total, analysis) => total + analysis.repetitions.reduce((ms, rep) =>
    ms + (rep.status === 'INSUFFICIENT_DATA' ? 0 : rep.endedOffsetMs - rep.startedOffsetMs), 0), 0);
  const weight = previous?.weightKg ?? profileWeight;
  const weightKg = typeof weight === 'number' && Number.isFinite(weight) && weight > 0 && weight <= 700 ? weight : null;
  const status = observedMovementMs === 0 ? 'INSUFFICIENT_OBSERVATION' : weightKg === null ? 'MISSING_WEIGHT' : 'ESTIMATED';
  const activeKcal = status === 'ESTIMATED'
    ? Math.round((met - 1) * weightKg * observedMovementMs / 3_600_000 * 10) / 10
    : null;
  return { method, activityCode, met, status, observedMovementMs, weightKg, activeKcal };
}
