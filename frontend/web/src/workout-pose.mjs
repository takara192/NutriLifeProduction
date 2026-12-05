const sides = [[11, 13, 15, 23, 25, 27], [12, 14, 16, 24, 26, 28]];
const separation = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const center = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
function angle(a, b, c) {
  const dot = (a.x - b.x) * (c.x - b.x) + (a.y - b.y) * (c.y - b.y);
  const length = separation(a, b) * separation(b, c);
  return length ? Math.acos(Math.max(-1, Math.min(1, dot / length))) * 180 / Math.PI : NaN;
}
const above = (value, ready, down, good, alignment = true) => ({
  ready: value >= ready, down: value <= down, good: value <= good, alignment,
});
const below = (value, ready, down, good, alignment = true) => ({
  ready: value <= ready, down: value >= down, good: value >= good, alignment,
});
const horizontal = (a, b) => Math.abs(a.y - b.y) < Math.abs(a.x - b.x) * 0.8;

export function poseSignals(step, landmarks, aspect = 1) {
  if (landmarks?.length !== 1 || landmarks[0]?.length < 29) return null;
  const original = landmarks[0];
  const points = original.map(point => ({ ...point, x: point.x * aspect }));
  const confidence = ids => Math.min(...ids.map(id => Math.min(original[id].visibility ?? 0, original[id].presence ?? 1)));
  const side = confidence(sides[0]) >= confidence(sides[1]) ? sides[0] : sides[1];
  const front = step.snapshot.cameraAngle === "FRONT";
  const ids = front || step.exerciseCode === "mountain_climber" ? sides.flat() : side;
  if (confidence(ids) < 0.55 || ids.some(id => {
    const { x, y } = original[id];
    return !Number.isFinite(x) || !Number.isFinite(y) || x < 0.02 || x > 0.98 || y < 0.02 || y > 0.98;
  })) return null;
  const [shoulder, elbow, wrist, hip, knee, ankle] = side.map(id => points[id]);
  const torso = separation(shoulder, hip);
  if (torso < 0.035) return null;
  const shoulderWidth = separation(points[11], points[12]) / torso;
  if (front ? shoulderWidth < 0.42 : shoulderWidth > 0.63) return null;
  const variant = step.variantCode;
  const kneeAngle = angle(hip, knee, ankle);
  const hipAngle = angle(shoulder, hip, knee);
  switch (step.exerciseCode) {
    case "squat":
      return { ...above(kneeAngle, 154, variant === "chair" ? 126 : 120, 110, hipAngle > 50 && shoulder.y < hip.y),
        foot: ankle.y, scale: torso };
    case "push_up": {
      const anchor = variant === "knees" ? knee : ankle;
      if (variant !== "wall" && !horizontal(shoulder, anchor)) return null;
      return above(angle(shoulder, elbow, wrist), 150, variant === "wall" ? 125 : 115, 100, angle(shoulder, hip, anchor) >= 150);
    }
    case "plank": {
      const anchor = variant === "knees" ? knee : ankle;
      if (!horizontal(shoulder, anchor)) return null;
      const alignment = angle(shoulder, hip, anchor) >= 155 && Math.abs(shoulder.x - elbow.x) <= torso * 0.55;
      return { ready: alignment, alignment };
    }
    case "lunge": {
      const other = side === sides[0] ? sides[1] : sides[0];
      const otherKnee = confidence(other) >= 0.55 ? angle(points[other[3]], points[other[4]], points[other[5]]) : 180;
      return above(Math.min(kneeAngle, otherKnee), 151, variant === "supported" ? 128 : 115, 105, shoulder.y < hip.y && hipAngle >= 60);
    }
    case "glute_bridge":
      if (shoulder.y < knee.y - torso * 0.7) return null;
      return below(hipAngle, 135, 150, 164, variant !== "single" || separation(points[27], points[28]) > torso * 0.2);
    case "jumping_jack": {
      const left = points[15], right = points[16];
      const shoulderLine = center(points[11], points[12]);
      const spread = separation(points[27], points[28]) / (shoulderWidth * torso);
      const raised = Math.max(left.y, right.y) <= shoulderLine.y + torso * 0.1;
      return { ready: spread <= 1.1 && left.y > shoulderLine.y && right.y > shoulderLine.y,
        down: raised && spread >= (variant === "step" ? 1.2 : 1.45), good: spread >= 1.5, alignment: true };
    }
    case "mountain_climber": {
      if (!horizontal(shoulder, ankle) && !horizontal(points[11], points[27]) && !horizontal(points[12], points[28])) return null;
      const left = angle(points[11], points[23], points[25]), right = angle(points[12], points[24], points[26]);
      const folded = Math.min(left, right);
      return { ...above(folded, 143, 111, 96, Math.max(left, right) >= 145),
        alternate: left < right ? "LEFT" : "RIGHT" };
    }
    case "crunch":
      if (kneeAngle >= 150) return null;
      return above(hipAngle, 133, variant === "sit_up" ? 113 : 124, variant === "sit_up" ? 94 : 116,
        kneeAngle >= 48 && (variant !== "crunch" || original[0].visibility < 0.55 || Math.abs(points[0].y - shoulder.y) <= torso));
    default: return null;
  }
}

export const poseInstructions = {
  VIEW: "Đặt máy đúng góc, đứng cách máy đủ xa để thấy toàn thân và chỉ có một người trong khung hình.",
  READY: "Về tư thế bắt đầu và giữ yên một giây.",
  RANGE: "Hãy thực hiện đủ biên độ và trở về tư thế bắt đầu.",
  ALIGNMENT: "Điều chỉnh tư thế theo video minh họa.",
  VISIBILITY: "Điều chỉnh ánh sáng và giữ toàn thân trong khung.",
};

export class WorkoutPoseCounter {
  constructor(step) {
    this.step = step;
    this.start = null;
    this.readySince = null;
    this.last = null;
    this.previousVisible = false;
    this.rearmed = false;
    this.cycle = null;
    this.issue = null;
    this.lastSide = null;
    this.lastActivity = null;
    this.footBaseline = null;
    this.lostSince = null;
    this.frames = 0;
    this.firstFrame = null;
    this.repetitions = [];
    this.hold = { qualified: 0, adjust: 0, unknown: 0 };
  }
  update(landmarks, time, aspect) {
    const signal = poseSignals(this.step, landmarks, aspect);
    const qualityObserved = signal && landmarks[0].slice(11, 29).filter(point => (point.visibility ?? 0) >= 0.65).length >= 8;
    return this.sample(signal ? { ...signal, qualityObserved } : null, time);
  }
  sample(signal, time) {
    this.issue = signal ? null : "VIEW";
    if (this.last != null && time <= this.last) return this.status(time);
    const delta = this.last == null ? 0 : time - this.last;
    this.last = time;
    this.firstFrame ??= time;
    this.frames++;
    if (!signal) this.lostSince ??= time;
    else this.lostSince = null;
    if (this.start === null) {
      if (!signal?.ready || delta > 350) this.readySince = null;
      if (signal?.ready) this.readySince ??= time;
      if (this.readySince !== null && time - this.readySince >= 4000) {
        this.start = time;
        this.lastActivity = time;
        this.rearmed = true;
        this.footBaseline = signal?.foot ?? null;
      } else if (signal && !signal.ready) this.issue = "READY";
      this.previousVisible = !!signal;
      return this.status(time);
    }
    if (this.step.snapshot.measurement === "SECONDS") {
      const label = !signal || signal.qualityObserved === false || !this.previousVisible || delta > 350 ? "unknown" : signal.alignment ? "qualified" : "adjust";
      this.hold[label] += delta;
      if (label === "adjust") this.issue = "ALIGNMENT";
      if (label === "qualified") this.lastActivity = time;
    } else if (!signal || delta > 350) {
      this.rearmed = false;
      this.cycle = null;
    } else if (signal.ready && !(this.cycle?.down && this.needsJump() && this.inAir(signal))) {
      const cycle = this.cycle;
      const minCycle = this.needsJump() ? 400 : this.step.variantCode === "fast" ? 350 : 600;
      if (cycle && cycle.down && (!this.needsJump() || cycle.airborne) && time - cycle.at >= minCycle && this.repetitions.length < 300) {
        const issues = [];
        const unknown = cycle.uncertain / cycle.frames > 0.3;
        if (unknown) issues.push("VISIBILITY");
        else {
          if (!cycle.good) issues.push("RANGE");
          if (!cycle.alignment) issues.push("ALIGNMENT");
        }
        if (!cycle.side || cycle.side !== this.lastSide) {
          this.repetitions.push({ startMs: Math.round(cycle.at - this.start), endMs: Math.round(time - this.start),
            quality: unknown ? "unknown" : issues.length ? "adjust" : "qualified", issues });
          if (cycle.side) this.lastSide = cycle.side;
          this.lastActivity = time;
          this.issue = issues[0] ?? null;
        }
      }
      this.rearmed = true;
      this.cycle = null;
      if (signal.foot != null) this.footBaseline = signal.foot;
    } else if (this.rearmed) {
      this.cycle ??= { at: time, down: false, good: false, alignment: true, side: null, airborne: false, frames: 0, uncertain: 0 };
      this.cycle.frames++;
      if (signal.qualityObserved === false) this.cycle.uncertain++;
      this.cycle.alignment &&= signal.alignment;
      if (this.cycle.down && this.inAir(signal)) this.cycle.airborne = true;
      if (signal.down) {
        this.cycle.down = true;
        this.cycle.good ||= signal.good;
        this.cycle.side ??= signal.alternate;
      }
    }
    this.previousVisible = !!signal;
    return this.status(time);
  }
  needsJump() { return this.step.exerciseCode === "squat" && this.step.variantCode === "jump"; }
  inAir(signal) { return signal.airborne === true || this.footBaseline !== null && signal.foot != null &&
    this.footBaseline - signal.foot >= signal.scale * 0.13; }
  status(time) {
    const result = this.result();
    const hold = this.step.snapshot.measurement === "SECONDS";
    const value = hold ? result.qualified : result.count;
    return { running: this.start !== null, ready: this.readySince === null ? null : Math.min(3, Math.ceil((this.readySince + 4000 - time) / 1000)),
      value, issue: this.issue, stalled: this.start !== null && (this.lostSince != null && time - this.lostSince >= 20000 ||
        this.lastActivity != null && time - this.lastActivity >= 20000),
      complete: value >= this.step.target && (hold || this.cycle === null && this.previousVisible && time - this.lastActivity >= 3000) };
  }
  result() {
    if (this.step.snapshot.measurement === "SECONDS") {
      const qualified = Math.floor(this.hold.qualified / 1000);
      const adjust = Math.floor(this.hold.adjust / 1000);
      const count = Math.floor((this.hold.qualified + this.hold.adjust + this.hold.unknown) / 1000);
      return { version: "pose-rules-1", count, qualified, adjust, unknown: count - qualified - adjust, repetitions: [] };
    }
    const repetitions = this.repetitions;
    return { version: "pose-rules-1", count: repetitions.length, qualified: repetitions.filter(rep => rep.quality === "qualified").length,
      adjust: repetitions.filter(rep => rep.quality === "adjust").length, unknown: repetitions.filter(rep => rep.quality === "unknown").length,
      repetitions: repetitions.slice() };
  }
}
