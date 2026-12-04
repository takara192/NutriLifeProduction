import { createHash, randomUUID } from 'node:crypto';
import { normalizeTimer } from './activity-timers.js';
import { ApiError, invalid } from './errors.js';
import { COACH_ALGORITHM, normalizeAnalysis } from './motion-analysis.js';
import { chooseTrainingPlan, goalLabels, trainingLibrary } from './training-plans.js';
import { normalizeWorkout, onlyKeys, weekQuery } from './validation.js';

const dayMs = 86400000;
const isoDay = (date) => new Date(date).toISOString().slice(0, 10);
const localDay = (now) => isoDay(now + 7 * 3600000);
const dateStart = (date) => Date.parse(date + 'T00:00:00Z');
const addDays = (date, days) => isoDay(dateStart(date) + days * dayMs);
const weekday = (date) => new Date(dateStart(date)).getUTCDay() || 7;
const monday = (date) => addDays(date, 1 - weekday(date));
const conflict = (message) => new ApiError(409, 'TRAINING_STATE', message);
const coachingNotes = {
  SHALLOW_RANGE: 'Chú ý biên độ ở pha xuống trong buổi tới.',
  INCOMPLETE_EXTENSION: 'Trở về tư thế trên ổn định sau mỗi lần tập.',
  HIP_DROPPED: 'Giữ hông cùng đường với vai và cổ chân ở pha đẩy lên.',
  HIP_RAISED: 'Đưa hông về cùng đường với vai và cổ chân ở pha đẩy lên.',
};

function dateValue(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      !Number.isFinite(dateStart(value)) || isoDay(dateStart(value)) !== value) {
    throw invalid('date', 'Chọn ngày hợp lệ.');
  }
  return value;
}

function whole(value, min, max, field) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw invalid(field, 'Giá trị nằm ngoài khoảng cho phép.');
  }
  return value;
}

function goalInput(body) {
  onlyKeys(body, ['goal', 'level', 'minutes', 'days']);
  if (!Object.hasOwn(goalLabels, body.goal) || !['NEW', 'RETURNING'].includes(body.level)) {
    throw invalid('goal', 'Chọn mục tiêu và trình độ tập.');
  }
  const minutes = whole(body.minutes, 10, 45, 'minutes');
  if (!Array.isArray(body.days) || !body.days.length || body.days.length > 7 ||
      new Set(body.days).size !== body.days.length) throw invalid('days', 'Chọn ngày bạn có thể tập trong tuần.');
  const days = body.days.map((value) => whole(value, 1, 7, 'days')).sort((a, b) => a - b);
  return { goal: body.goal, level: body.level, minutes, days };
}

function resultInput(raw, step) {
  onlyKeys(raw, ['mode', 'reps', 'seconds', 'analysis', 'timer']);
  if (raw.mode === 'SKIPPED' && Object.keys(raw).length === 1) return { mode: 'SKIPPED' };
  if (step.mode === 'CAMERA' && ['CAMERA', 'MANUAL'].includes(raw.mode)) {
    const reps = whole(raw.reps, 0, 500, 'reps');
    if (raw.mode === 'MANUAL') {
      onlyKeys(raw, ['mode', 'reps', 'seconds']);
      return { mode: raw.mode, reps, seconds: whole(raw.seconds, 1, 3600, 'seconds') };
    }
    onlyKeys(raw, ['mode', 'reps', 'analysis']);
    const analysis = normalizeAnalysis(raw.analysis, step.exerciseCode);
    if (!analysis || analysis.algorithmVersion !== COACH_ALGORITHM || analysis.captureId !== step.captureId) {
      throw invalid('analysis', 'Kết quả camera cần thuộc đúng hiệp được giao.');
    }
    return { mode: raw.mode, reps, seconds: Math.ceil(analysis.activeDurationMs / 1000), analysis };
  }
  if (step.mode === 'TIMER' && ['TIMER', 'MANUAL', 'WEB_TIMER'].includes(raw.mode)) {
    const seconds = whole(raw.seconds, 1, 3600, 'seconds');
    if (raw.mode === 'MANUAL') {
      onlyKeys(raw, ['mode', 'seconds']);
      return { mode: raw.mode, seconds };
    }
    if (raw.mode === 'WEB_TIMER') {
      onlyKeys(raw, ['mode', 'seconds']);
      if (seconds !== step.targetSeconds) throw invalid('seconds', 'Đồng hồ web cần hoàn tất thời lượng được giao.');
      return { mode: raw.mode, seconds };
    }
    onlyKeys(raw, ['mode', 'seconds', 'timer']);
    const timer = normalizeTimer(raw.timer, step.exerciseCode);
    if (!timer || timer.captureId !== step.captureId) throw invalid('timer', 'Đồng hồ cần thuộc đúng bước được giao.');
    return { mode: raw.mode, seconds, timer };
  }
  throw invalid('mode', 'Cách ghi không phù hợp bài được giao.');
}

function summarize(plan, results, profileWeight) {
  const weightKg = typeof profileWeight === 'number' && Number.isFinite(profileWeight) && profileWeight > 0 &&
    profileWeight <= 700 ? profileWeight : null;
  let observedMovementMs = 0, weightedMs = 0, measuredSteps = 0, recordedSteps = 0, achievedSteps = 0;
  const errors = new Map();
  const codes = new Map();
  results.forEach((result, index) => {
    const step = plan.steps[index];
    if (result.mode === 'SKIPPED') return;
    recordedSteps++;
    if (step.mode === 'CAMERA' ? result.reps >= step.targetReps : result.seconds >= step.targetSeconds) achievedSteps++;
    let movement = 0;
    if (result.analysis) {
      result.analysis.repetitions.forEach((rep) => {
        if (rep.status === 'INSUFFICIENT_DATA') return;
        movement += rep.endedOffsetMs - rep.startedOffsetMs;
        for (const code of rep.feedbackCodes) if (Object.hasOwn(coachingNotes, code)) {
          const key = step.exerciseCode + '/' + code;
          errors.set(key, (errors.get(key) ?? 0) + 1);
          codes.set(key, { title: step.title, code });
        }
      });
    } else if (result.timer) movement = result.timer.activeDurationMs;
    else if (result.mode === 'WEB_TIMER') movement = result.seconds * 1000;
    if (movement > 0) measuredSteps++;
    observedMovementMs += movement;
    weightedMs += movement * (step.met - 1);
  });
  const recurring = [...errors].sort((a, b) => b[1] - a[1]).find(([, count]) => count >= 2);
  const focus = recurring ? codes.get(recurring[0]) : null;
  const captured = results.filter((item) => item.analysis).map((item) => item.analysis);
  const poorObservation = captured.some((analysis) => analysis.observedFrames * 2 < analysis.totalFrames ||
    analysis.unassessedReps > analysis.meetsCriteriaReps + analysis.needsAdjustmentReps);
  const takeaway = focus ? focus.title + ' · ' + coachingNotes[focus.code] :
    poorObservation ? 'Lần tới hãy đặt máy xa hơn để nhìn rõ các khớp trước khi bắt đầu.' :
    achievedSteps === plan.steps.length ? 'Bạn đã đạt mục tiêu của buổi. Tiếp tục buổi được giao theo lịch.' :
    'Buổi sau, chọn bản ngắn nếu hôm nay bạn chưa có đủ thời gian hoàn thành.';
  const status = observedMovementMs === 0 ? 'INSUFFICIENT_OBSERVATION' : weightKg === null ? 'MISSING_WEIGHT' : 'ESTIMATED';
  const energy = { method: 'adult-compendium-2024-guided-v1', status, observedMovementMs, measuredSteps, recordedSteps, weightKg,
    activeKcal: status === 'ESTIMATED' ? Math.round(weightedMs * weightKg / 3_600_000 * 10) / 10 : null };
  return { achievedSteps, recordedSteps, totalSteps: plan.steps.length, takeaway, keepEasy: Boolean(focus || poorObservation), energy };
}

export function registerTraining(app, store, now, resolveProfileWeight) {
  const db = store.db;
  const readGoal = db.prepare('SELECT data_json FROM training_goals WHERE user_id=? AND effective_on<=? ORDER BY effective_on DESC LIMIT 1');
  const find = db.prepare('SELECT * FROM training_sessions WHERE id=? AND user_id=?');
  const byDay = db.prepare('SELECT * FROM training_sessions WHERE user_id=? AND planned_on=?');
  const byScheduled = db.prepare('SELECT id FROM training_sessions WHERE user_id=? AND scheduled_on=?');
  const byWeek = db.prepare('SELECT * FROM training_sessions WHERE user_id=? AND planned_on BETWEEN ? AND ? ORDER BY scheduled_on');
  const active = db.prepare("SELECT * FROM training_sessions WHERE user_id=? AND status='ACTIVE'");
  const latest = db.prepare("SELECT workout_id,summary_json FROM training_sessions WHERE user_id=? AND summary_json IS NOT NULL AND status IN ('COMPLETED','PARTIAL') AND finished_at<=? ORDER BY finished_at DESC LIMIT 1");

  async function own(req) {
    const row = await find.get(req.params.id, req.userId);
    if (!row || row.status === 'VOID') throw new ApiError(404, 'TRAINING_NOT_FOUND', 'Không tìm thấy buổi tập theo lịch.');
    return row;
  }

  function present(row) {
    const plan = JSON.parse(row.plan_json);
    const results = JSON.parse(row.results_json);
    return { id: row.id, plannedOn: row.planned_on, scheduledOn: row.scheduled_on, status: row.status, revision: row.revision,
      goal: JSON.parse(row.goal_json), plan, results, workoutId: row.workout_id, summary: row.summary_json ? JSON.parse(row.summary_json) : null,
      restUntil: row.rest_until == null ? null : Number(row.rest_until), serverNow: now() };
  }

  function transact(req, action) {
    return db.write(req.userId, action);
  }

  function checkRevision(req, row) {
    if (req.body.revision !== row.revision) throw conflict('Buổi tập đã thay đổi. Tải lại trước khi tiếp tục.');
  }

  async function recent(user, cutoff = new Date(now()).toISOString()) {
    const row = await latest.get(user, cutoff);
    return row ? { workoutId: row.workout_id, ...JSON.parse(row.summary_json) } : null;
  }

  async function planFor(user, goal, availableMinutes) {
    return chooseTrainingPlan(goal, availableMinutes, (await recent(user))?.keepEasy === true);
  }

  app.get('/api/v1/training', async (req, res) => {
    onlyKeys(req.query, ['weekStart'], 'query');
    const today = localDay(now());
    const week = req.query.weekStart ? weekQuery(req.query) : monday(today);
    const end = addDays(week, 6);
    const raw = await readGoal.get(req.userId, end);
    const goal = raw ? JSON.parse(raw.data_json) : null;
    const recommendation = await recent(req.userId, new Date(dateStart(addDays(end, 1)) - 7 * 3600000).toISOString());
    const rows = await byWeek.all(req.userId, week, end);
    const slots = goal ? goal.days.map((day) => addDays(week, day - 1)) : [];
    const lastPlan = goal ? chooseTrainingPlan(goal, goal.minutes, recommendation?.keepEasy === true) : null;
    const schedule = [...new Set([...slots, ...rows.map((row) => row.planned_on)])].map((date) => {
      const row = rows.find((item) => item.planned_on === date);
      return row ? { date, scheduledOn: row.scheduled_on, id: row.status === 'VOID' ? null : row.id,
        status: row.status, title: JSON.parse(row.plan_json).title, minutes: JSON.parse(row.plan_json).minutes } :
        { date, scheduledOn: date, id: null, status: date < today ? 'MISSED' : 'PLANNED', title: lastPlan.title, minutes: lastPlan.minutes };
    }).sort((a, b) => a.scheduledOn.localeCompare(b.scheduledOn));
    const inProgress = await active.get(req.userId);
    const activeSession = inProgress ? { date: inProgress.planned_on, scheduledOn: inProgress.scheduled_on, id: inProgress.id,
      status: inProgress.status, title: JSON.parse(inProgress.plan_json).title, minutes: JSON.parse(inProgress.plan_json).minutes } : null;
    res.json({ data: { today, week, goal, schedule, library: trainingLibrary, recommendation, activeSession,
      completed: schedule.filter((slot) => slot.status === 'COMPLETED').length,
      partial: schedule.filter((slot) => slot.status === 'PARTIAL').length,
    } });
  });

  app.put('/api/v1/training/goal', async (req, res) => {
    const goal = goalInput(req.body);
    await db.prepare('INSERT INTO training_goals VALUES (?,?,?) ON DUPLICATE KEY UPDATE data_json=VALUES(data_json)')
      .run(req.userId, localDay(now()), JSON.stringify(goal));
    res.json({ data: goal });
  });

  app.post('/api/v1/training/sessions', async (req, res) => {
    onlyKeys(req.body, ['date', 'short']);
    const date = dateValue(req.body.date);
    if (req.body.short != null && typeof req.body.short !== 'boolean') throw invalid('short', 'Chọn bản ngắn hợp lệ.');
    const raw = await readGoal.get(req.userId, localDay(now()));
    if (!raw) throw invalid('goal', 'Đặt mục tiêu tập trước.');
    const goal = JSON.parse(raw.data_json);
    const currentWeek = monday(localDay(now()));
    if (!goal.days.includes(weekday(date)) || date < currentWeek || date > addDays(currentWeek, 13)) {
      throw invalid('date', 'Chọn một buổi được giao trong tuần này hoặc tuần tới.');
    }
    const result = await transact(req, async () => {
      const existing = await byDay.get(req.userId, date);
      if (existing && existing.status !== 'PLANNED') {
        if (existing.status === 'VOID') throw conflict('Buổi đã xóa khỏi nhật ký.');
        return existing;
      }
      const scheduled = existing?.scheduled_on ?? date;
      if (!existing && await byScheduled.get(req.userId, scheduled)) throw conflict('Ngày đó đã có buổi khác.');
      if (existing && !req.body.short) return existing;
      const assignedGoal = existing ? JSON.parse(existing.goal_json) : goal;
      const plan = await planFor(req.userId, assignedGoal, req.body.short ? 10 : assignedGoal.minutes);
      const snapshot = { ...plan, steps: plan.steps.map((step) => ({ ...step, captureId: randomUUID() })) };
      const id = existing?.id ?? randomUUID();
      if (existing) await db.prepare('UPDATE training_sessions SET plan_json=?,revision=revision+1 WHERE id=?').run(JSON.stringify(snapshot), id);
      else await db.prepare("INSERT INTO training_sessions(id,user_id,planned_on,scheduled_on,status,revision,goal_json,plan_json) VALUES (?,?,?,?,'PLANNED',1,?,?)")
        .run(id, req.userId, date, scheduled, JSON.stringify(goal), JSON.stringify(snapshot));
      return await find.get(id, req.userId);
    });
    res.json({ data: present(result) });
  });

  app.get('/api/v1/training/sessions/:id', async (req, res) => res.json({ data: present(await own(req)) }));

  app.put('/api/v1/training/sessions/:id/schedule', async (req, res) => {
    onlyKeys(req.body, ['revision', 'date']);
    const date = dateValue(req.body.date);
    const result = await transact(req, async () => {
      const row = await own(req);
      checkRevision(req, row);
      const goal = JSON.parse(row.goal_json);
      const occupied = await byScheduled.get(req.userId, date);
      if (row.status !== 'PLANNED') throw conflict('Chỉ dời lịch cho buổi chưa bắt đầu.');
      if (date === row.scheduled_on) return row;
      if (date < localDay(now()) || monday(date) !== monday(row.planned_on) || occupied || goal.days.includes(weekday(date))) {
        throw invalid('date', 'Chọn một ngày còn trống trong tuần của buổi tập.');
      }
      await db.prepare('UPDATE training_sessions SET scheduled_on=?,revision=revision+1 WHERE id=?').run(date, row.id);
      return await find.get(row.id, row.user_id);
    });
    res.json({ data: present(result) });
  });

  app.post('/api/v1/training/sessions/:id/start', async (req, res) => {
    onlyKeys(req.body, ['revision']);
    const result = await transact(req, async () => {
      const row = await own(req);
      if (row.status === 'ACTIVE') return row;
      checkRevision(req, row);
      if (row.status !== 'PLANNED' || row.scheduled_on > localDay(now())) throw conflict('Buổi chưa đến ngày hoặc đã kết thúc.');
      if (await active.get(req.userId)) throw conflict('Hoàn tất buổi đang tập trước khi bắt đầu buổi khác.');
      await db.prepare("UPDATE training_sessions SET status='ACTIVE',started_at=?,revision=revision+1 WHERE id=?")
        .run(new Date(now()).toISOString(), row.id);
      return await find.get(row.id, row.user_id);
    });
    res.json({ data: present(result) });
  });

  app.get('/api/v1/training/sessions/:id/capture', async (req, res) => {
    const session = present(await own(req));
    const index = session.results.length;
    const step = session.plan.steps[index];
    if (session.status !== 'ACTIVE' || !step || (session.restUntil ?? 0) > now()) throw conflict('Bước tập hiện tại chưa thể mở.');
    res.json({ data: { index, ...step } });
  });

  app.put('/api/v1/training/sessions/:id/steps/:index', async (req, res) => {
    const result = await transact(req, async () => {
      const row = await own(req);
      const session = present(row);
      const index = whole(Number(req.params.index), 0, session.plan.steps.length - 1, 'index');
      if (String(index) !== req.params.index) throw invalid('index', 'Chỉ số bước không hợp lệ.');
      const step = session.plan.steps[index];
      const entry = resultInput(req.body, step);
      if (index < session.results.length) {
        const { completedAt, ...previous } = session.results[index];
        if (JSON.stringify(entry) === JSON.stringify(previous)) return row;
      }
      if (session.status !== 'ACTIVE' || index !== session.results.length || (session.restUntil ?? 0) > now()) {
        throw conflict('Bước đã đổi hoặc còn thời gian nghỉ. Tải lại buổi tập.');
      }
      const availableSince = Math.max(Date.parse(row.started_at), Number(row.rest_until ?? 0),
        session.results.at(-1)?.completedAt ?? 0);
      if (entry.mode === 'WEB_TIMER' && now() - availableSince + 1500 < entry.seconds * 1000) {
        throw conflict('Đồng hồ chưa đủ thời gian. Chờ kết thúc bước rồi xác nhận lại.');
      }
      const rest = entry.mode !== 'SKIPPED' && index + 1 < session.plan.steps.length && step.restSeconds > 0
        ? now() + step.restSeconds * 1000 : null;
      await db.prepare('UPDATE training_sessions SET results_json=?,rest_until=?,revision=revision+1 WHERE id=?')
        .run(JSON.stringify([...session.results, { ...entry, completedAt: now() }]), rest, row.id);
      return await find.get(row.id, row.user_id);
    });
    res.json({ data: present(result) });
  });

  app.post('/api/v1/training/sessions/:id/finish', async (req, res) => {
    onlyKeys(req.body, ['revision']);
    const before = await own(req);
    if (before.status === 'COMPLETED' || before.status === 'PARTIAL') return res.json({ data: present(before) });
    checkRevision(req, before);
    if (before.status !== 'ACTIVE') throw conflict('Bắt đầu buổi trước khi kết thúc.');
    const weight = await resolveProfileWeight(req);
    const result = await transact(req, async () => {
      const row = await own(req);
      if (row.status === 'COMPLETED' || row.status === 'PARTIAL') return row;
      checkRevision(req, row);
      const session = present(row);
      const summary = summarize(session.plan, session.results, weight);
      const duration = session.results.reduce((seconds, entry) => seconds + (entry.seconds ?? 0), 0);
      const items = session.results.flatMap((entry, index) => {
        if (entry.mode === 'SKIPPED') return [];
        const step = session.plan.steps[index];
        return [step.mode === 'CAMERA' ? { exerciseTypeId: step.exerciseCode, sets: [{ confirmedReps: entry.reps,
          recordedDurationSeconds: entry.seconds, ...(entry.analysis ? { analysis: entry.analysis } : {}) }] } :
          { exerciseTypeId: step.exerciseCode, continuousDurationSeconds: entry.seconds, ...(entry.timer ? { timer: entry.timer } : {}), sets: [] }];
      });
      const created = items.length ? await store.create(req.userId, 'guided-' + row.id,
        createHash('sha256').update(row.results_json).digest('hex'),
        normalizeWorkout({ name: session.plan.title, startedAt: row.started_at, recordedDurationSeconds: duration, items }, await store.catalog(), now()), weight, summary.energy) : null;
      const status = summary.achievedSteps === summary.totalSteps ? 'COMPLETED' : summary.recordedSteps ? 'PARTIAL' : 'ABANDONED';
      await db.prepare('UPDATE training_sessions SET status=?,finished_at=?,rest_until=NULL,workout_id=?,summary_json=?,revision=revision+1 WHERE id=?')
        .run(status, new Date(now()).toISOString(), created?.data.id ?? null, JSON.stringify(summary), row.id);
      return await find.get(row.id, row.user_id);
    });
    res.json({ data: present(result) });
  });
}
