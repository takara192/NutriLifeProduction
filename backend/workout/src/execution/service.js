import { createHash, randomUUID } from "node:crypto";
import { ApiError, invalid } from "../errors.js";
import { workoutLibraryRepository } from "../library/repository.js";
import { copySelection, dateInVietnam, selectedItems, snapshotLookup, validateItems, addDays, monday } from "../planning/rules.js";
import { workoutPlanningService } from "../planning/service.js";
import { buildSteps, energy, measure, outcome, runConflict, testResult, visibleStatuses } from "./rules.js";
import { adjust, undo, summarize, suggest } from "./progress.js";

export const decode = value => typeof value === "string" ? JSON.parse(value) : value;
const digest = data => createHash("sha256").update(JSON.stringify(data)).digest("hex");
const missing = () => new ApiError(404, "WORKOUT_NOT_FOUND", "Không tìm thấy buổi tập.");
export function runView(row) {
  return row ? { id: row.id, source: row.source, planSessionId: row.plan_session_id, startedOn: String(row.started_on).slice(0, 10),
    status: row.status, startedMs: Number(row.started_ms), updatedMs: Number(row.updated_ms), device: row.device, epoch: row.epoch,
    revision: row.revision, activeSeconds: row.active_seconds, weightKg: row.weight_kg == null ? null : Number(row.weight_kg),
    snapshot: decode(row.snapshot), state: decode(row.state) } : null;
}

export function workoutExecution(db, now, syncReminder) {
  const planning = workoutPlanningService(db, now, syncReminder);
  const library = workoutLibraryRepository(db);
  const today = () => dateInVietnam(now());
  const find = db.prepare("SELECT * FROM workout_runs WHERE user_id=? AND id=? AND deleted_at IS NULL");
  const live = db.prepare("SELECT * FROM workout_runs WHERE active_user_id=?");
  const finished = db.prepare("SELECT * FROM workout_runs WHERE user_id=? AND status IN ('COMPLETED','PARTIAL') AND deleted_at IS NULL ORDER BY started_ms DESC,id DESC");
  async function owned(user, id) {
    const row = await find.get(user, id);
    if (!row) throw missing();
    return row;
  }
  async function content(user, source, day) {
    if (source.kind === "CUSTOM_SET") {
      const row = (await planning.sets(user)).find(set => set.id === source.id);
      if (!row) throw missing();
      return { title: row.name, reference: row.id, items: row.items };
    }
    if (source.kind === "PLAN" || source.kind === "TEST_RETAKE") {
      const { plan, sessions } = await planning.readPlan(user, source.planId);
      const session = sessions.find(row => row.id === source.id);
      if (!session) throw missing();
      if (source.kind === "PLAN") {
        if (plan.status !== "ACTIVE" || plan.nextSequence !== session.sequence || session.status !== "PENDING") throw runConflict("Buổi này không còn là buổi tiếp theo.");
        if (await db.prepare("SELECT 1 FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id WHERE p.user_id=? AND s.done_on=?").get(user, day))
          throw runConflict("Bạn đã tập buổi kế hoạch trong ngày này.");
      } else {
        const prior = await db.prepare("SELECT started_on FROM workout_runs WHERE plan_session_id=? AND source IN ('PLAN','TEST_RETAKE') AND status<>'CANCELLED' ORDER BY started_on DESC").all(session.id);
        if (plan.status !== "COMPLETED" || session.testKind !== "FINAL" || prior.length >= 3 || prior.some(row => row.started_on >= day))
          throw runConflict("Chưa thể làm lại buổi kiểm tra. Mỗi lần cách ít nhất một ngày, tối đa hai lần.");
      }
      return { title: session.title, reference: session.sourceId, planId: plan.id, planSessionId: session.id, testKind: session.testKind,
        sequence: session.sequence, items: selectedItems(session, source.length ?? (await planning.profile(user))?.length ?? "FULL") };
    }
    const lookup = snapshotLookup(await library.exercises(false));
    const items = source.items.map(entry => copySelection(entry, lookup));
    if (source.warmup) {
      const extras = [...lookup.values()];
      for (const category of ["WARMUP", "COOLDOWN"]) {
        const snapshot = extras.find(entry => entry.category === category && entry.measurement === "SECONDS");
        if (!snapshot) continue;
        const item = { exerciseCode: snapshot.exerciseCode, variantCode: snapshot.code, target: 20, restSeconds: 5, sets: 1, snapshot };
        if (category === "WARMUP") items.unshift(item); else items.push(item);
      }
    }
    validateItems(items);
    return { title: "Tập tự do", items };
  }

  function freeze(snapshot) {
    const { items, ...rest } = snapshot;
    return { ...rest, steps: buildSteps(items) };
  }

  async function start(user, input, weight) {
    return db.write(user, async () => {
      const { id, device, source } = input;
      const started = now();
      const hash = digest(input);
      const existing = await find.get(user, id);
      if (existing) {
        if (existing.start_hash !== hash) throw runConflict("Mã buổi đã được sử dụng.");
        return runView(existing);
      }
      if (await live.get(user)) throw runConflict("Hãy xử lý buổi tập đang dở trước.");
      const day = dateInVietnam(started);
      const snapshot = freeze(await content(user, source, day));
      const profile = await planning.profile(user);
      if (profile?.sessionsPerWeek) await db.prepare("INSERT IGNORE INTO workout_week_targets VALUES (?,?,?)").run(user, monday(day), profile.sessionsPerWeek);
      const state = { cursor: 0, results: [], paused: false, feedback: null };
      await db.prepare("INSERT INTO workout_runs (id,user_id,source,plan_session_id,started_on,started_ms,updated_ms,status,device,epoch,revision,active_seconds,weight_kg,snapshot,state,start_hash) VALUES (?,?,?,?,?,?,?,'IN_PROGRESS',?,1,1,0,?,?,?,?)")
        .run(id, user, source.kind, snapshot.planSessionId ?? null, day, started, started, device,
          Number(weight ?? profile?.weightKg) > 0 && Number(weight ?? profile?.weightKg) <= 700 ? Number(weight ?? profile?.weightKg) : null,
          JSON.stringify(snapshot), JSON.stringify(state), hash);
      return runView(await owned(user, id));
    });
  }

  async function command(user, id, input, offlineBatch = false) {
    return db.write(user, async () => {
      const run = runView(await owned(user, id));
      const { commandId, action, revision, epoch, device, cursor, activeSeconds } = input;
      const hash = digest(input);
      const replay = await db.prepare("SELECT hash FROM workout_run_commands WHERE run_id=? AND command_id=?").get(id, commandId);
      if (replay) {
        if (replay.hash !== hash) throw runConflict("Nội dung gửi lại đã thay đổi.");
        return run;
      }
      if (run.revision !== revision) throw runConflict("Buổi tập đã thay đổi. Hãy tải lại.");
      if (run.status !== "IN_PROGRESS" && !(offlineBatch && run.status === "SYNCING")) throw runConflict("Buổi tập đã kết thúc.");
      if (action !== "TAKE_OVER" && (run.device !== device || run.epoch !== epoch)) throw runConflict("Buổi đã chuyển sang thiết bị khác.");
      if (action === "TAKE_OVER") {
        run.device = device;
        run.epoch++;
        run.state.paused = true;
      } else {
        const closing = action === "FINISH" || action === "CANCEL";
        const offlineBeforeMidnight = input.recordedMs >= run.startedMs && input.recordedMs <= now() &&
          dateInVietnam(input.recordedMs) === run.startedOn && input.recordedMs >= (run.state.recordedMs ?? run.startedMs);
        if (!closing && run.startedOn !== today() && !offlineBeforeMidnight) throw runConflict("Buổi đã sang ngày. Chỉ có thể lưu phần đã tập hoặc hủy.");
        if (cursor !== run.state.cursor) throw runConflict("Vị trí hiệp đã thay đổi.");
        if (activeSeconds < run.activeSeconds || activeSeconds > Math.ceil(((offlineBeforeMidnight ? input.recordedMs : now()) - run.startedMs) / 1000) ||
            activeSeconds - run.activeSeconds > Math.ceil((now() - run.updatedMs) / 1000) + 1 && !offlineBeforeMidnight)
          throw invalid("activeSeconds", "Thời gian hoạt động không hợp lệ.");
        run.activeSeconds = activeSeconds;
        if (input.recordedMs != null) run.state.recordedMs = input.recordedMs;
        if (action === "SET" || action === "SKIP") {
          const step = run.snapshot.steps[cursor];
          if (!step || run.state.paused) throw runConflict("Hiệp không thể ghi ở trạng thái này.");
          const movement = run.state.results.reduce((sum, result) => sum + (result.seconds ?? 0), 0);
          if (action === "SET" && (!input.result || movement + input.result.seconds > activeSeconds))
            throw invalid("result", "Thiếu kết quả hoặc thời lượng các hiệp vượt thời gian buổi.");
          run.state.results.push(action === "SKIP" ? { mode: "SKIPPED" } : measure(step, input.result));
          run.state.cursor++;
        }
        if (action === "CONFIRM_LAST") {
          const index = cursor - 1;
          const last = run.state.results[index];
          if (last?.mode !== "NORMAL" || input.value == null || input.value > last.value)
            throw invalid("value", "Chỉ có thể giảm số đã ghi cho hiệp Thông thường vừa thực hiện.");
          run.state.results[index] = { ...last, value: input.value };
        }
        if (action === "PAUSE" || action === "RESUME") run.state.paused = action === "PAUSE";
        if (closing) {
          run.status = outcome(run.snapshot.steps, run.state, action);
          if (run.source === "PLAN" && visibleStatuses.includes(run.status) && !input.feedback?.effort) throw invalid("effort", "Chọn cảm nhận của bạn trước khi lưu.");
          run.state.feedback = input.feedback ?? null;
          run.state.kcalEstimate = energy(run.snapshot.steps, run.state.results, run.weightKg);
          if (visibleStatuses.includes(run.status) && run.snapshot.reference) {
            const previous = (await history(user)).find(row => row.source === run.source && row.snapshot.reference === run.snapshot.reference);
            if (previous) run.state.previous = { id: previous.id, startedOn: previous.startedOn, activeSeconds: previous.activeSeconds };
          }
          if (run.source === "PLAN" && visibleStatuses.includes(run.status)) {
            const { planId, planSessionId } = run.snapshot;
            await planning.advance(user, { planId, sessionId: planSessionId, outcome: run.status === "COMPLETED" ? "DONE" : "PARTIAL",
              workoutId: id, startedOn: run.startedOn });
            run.state.adjustment = await adjust(db, user, run, library);
          }
        }
      }
      await db.prepare("UPDATE workout_runs SET status=?,device=?,epoch=?,revision=revision+1,updated_ms=?,active_seconds=?,state=? WHERE id=?")
        .run(run.status, run.device, run.epoch, now(), run.activeSeconds, JSON.stringify(run.state), id);
      await db.prepare("INSERT INTO workout_run_commands VALUES (?,?,?)").run(id, commandId, hash);
      return runView(await owned(user, id));
    });
  }

  async function prepareOffline(user, device, weight) {
    return db.write(user, async () => {
      const time = now();
      const overview = await planning.overview(user);
      const profile = overview.profile;
      const plan = overview.plan;
      const entries = [];
      if (plan?.status === "ACTIVE") {
        for (const session of overview.sessions.filter(row => row.status === "PENDING").slice(0, 3)) {
          entries.push({ kind: "PLAN", snapshot: freeze({
            reference: session.sourceId, planId: plan.id, planSessionId: session.id, title: session.title, sequence: session.sequence,
            testKind: session.testKind, items: selectedItems(session, profile.length),
          }) });
        }
      }
      for (const set of overview.sets.slice(0, 20)) {
        entries.push({ kind: "CUSTOM_SET", snapshot: freeze({ reference: set.id, title: set.name, items: set.items }) });
      }
      await db.prepare("DELETE FROM workout_offline_preparations WHERE user_id=? AND device=? AND created_ms<?")
        .run(user, device, time - 14 * 86400000);
      const preparations = [];
      for (const { kind, snapshot } of entries) {
        const id = randomUUID();
        await db.prepare("INSERT INTO workout_offline_preparations (id,user_id,device,source,snapshot,weight_kg,created_ms) VALUES (?,?,?,?,?,?,?)")
          .run(id, user, device, kind, JSON.stringify(snapshot), weight ?? profile?.weightKg ?? null, time);
        preparations.push({ id, source: kind, snapshot, expiresAt: time + 7 * 86400000 });
      }
      return preparations;
    });
  }

  async function syncPrepared(user, input) {
    return db.write(user, async () => {
      const { runId, preparationId, startedMs, device, commands } = input;
      const row = await db.prepare("SELECT * FROM workout_offline_preparations WHERE id=? AND user_id=? AND device=?").get(preparationId, user, device);
      if (!row) throw missing();
      const hash = digest(input);
      if (row.used_run) {
        if (row.used_run !== runId || row.request_hash !== hash) throw runConflict("Gói đồng bộ đã được sử dụng.");
        return runView(await owned(user, runId));
      }
      if (startedMs > now() || startedMs < Number(row.created_ms) || startedMs > Number(row.created_ms) + 7 * 86400000 ||
          now() - startedMs > 7 * 86400000) throw invalid("startedMs", "Gói tập offline đã hết hạn đồng bộ.");
      const finalAction = commands.at(-1)?.action;
      const closing = finalAction === "FINISH" || finalAction === "CANCEL";
      if (!closing && await live.get(user)) throw runConflict("Có buổi đang dở trên thiết bị khác.");
      const snapshot = decode(row.snapshot);
      const day = dateInVietnam(startedMs);
      let kind = row.source;
      if (kind === "PLAN") {
        const { plan, sessions } = await planning.readPlan(user, snapshot.planId);
        const current = sessions.find(session => session.id === snapshot.planSessionId);
        const daily = await db.prepare("SELECT 1 FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id WHERE p.user_id=? AND s.done_on=?").get(user, day);
        const otherLive = await live.get(user);
        if (plan.status !== "ACTIVE" || current?.sequence !== plan.nextSequence || current.status !== "PENDING" || daily ||
            otherLive?.plan_session_id === snapshot.planSessionId) {
          kind = "EXTRA";
          snapshot.testKind = null;
          snapshot.convertedFromPlan = true;
        }
      }
      const state = { cursor: 0, results: [], paused: false, feedback: null };
      await db.prepare("INSERT INTO workout_runs (id,user_id,source,plan_session_id,started_on,started_ms,updated_ms,status,device,epoch,revision,active_seconds,weight_kg,snapshot,state,start_hash) VALUES (?,?,?,?,?,?,?,'SYNCING',?,1,1,0,?,?,?,?)")
        .run(runId, user, kind, snapshot.planSessionId ?? null, day, startedMs, startedMs, device, row.weight_kg, JSON.stringify(snapshot), JSON.stringify(state), hash);
      for (const entry of commands) {
        if (entry.device !== device || entry.epoch !== 1 || entry.action === "TAKE_OVER" ||
            (entry.action !== "FINISH" && entry.action !== "CANCEL" && dateInVietnam(entry.recordedMs) !== day))
          throw invalid("commands", "Tiến độ offline không thuộc thiết bị hoặc ngày tập.");
        await command(user, runId, entry, true);
      }
      await db.prepare("UPDATE workout_runs SET status='IN_PROGRESS' WHERE id=? AND status='SYNCING'").run(runId);
      await db.prepare("UPDATE workout_offline_preparations SET used_run=?,request_hash=? WHERE id=?").run(runId, hash, preparationId);
      return runView(await owned(user, runId));
    });
  }

  async function journal(user, id, input) {
    return db.write(user, async () => {
      const run = runView(await owned(user, id));
      if (!visibleStatuses.includes(run.status)) throw missing();
      if (run.revision !== input.revision) throw runConflict("Nhật ký đã thay đổi.");
      if (input.remove) {
        await db.prepare("UPDATE workout_runs SET deleted_at=UTC_TIMESTAMP(3),revision=revision+1 WHERE id=?").run(id);
        return null;
      }
      if (input.undo === true) await undo(db, user, run);
      const fields = ["note", "effort", "pain", "painArea"];
      const feedback = fields.filter(field => input[field] !== undefined);
      if ((feedback.length || input.values?.length) && today() > addDays(run.startedOn, 7))
        throw runConflict("Chỉ sửa nhật ký trong vòng 7 ngày kể từ ngày tập.");
      if (feedback.length) {
        run.state.feedback = { ...run.state.feedback, ...Object.fromEntries(feedback.map(field => [field, input[field]])) };
        if (run.state.feedback.pain === false) delete run.state.feedback.painArea;
      }
      for (const { index, value } of input.values ?? []) {
        const result = run.state.results[index];
        const step = run.snapshot.steps[index];
        if (!result || result.mode === "SKIPPED") throw invalid("values", "Không thể sửa hiệp chưa ghi.");
        if (result.mode === "NORMAL" && value > Math.min(step.target, step.snapshot.measurement === "SECONDS" ? result.seconds : Infinity))
          throw invalid("values", "Số xác nhận vượt giới hạn của hiệp.");
        result.value = value;
      }
      await db.prepare("UPDATE workout_runs SET state=?,revision=revision+1 WHERE id=?").run(JSON.stringify(run.state), id);
      return runView(await owned(user, id));
    });
  }

  const history = async (user, filter = {}) => {
    const rows = await finished.all(user);
    return rows.filter(row => (!filter.date || row.started_on === filter.date) &&
      (!filter.source || row.source === filter.source) && (!filter.status || row.status === filter.status)).map(runView);
  };
  async function progress(user, period, date) {
    return db.read(async () => {
      const [runs, targets, overview] = await Promise.all([history(user),
        db.prepare("SELECT week_start,target FROM workout_week_targets WHERE user_id=?").all(user), planning.overview(user)]);
      const deletes = overview.plan?.status === "COMPLETED" ? await db.prepare(
        "SELECT r.* FROM workout_runs r JOIN workout_plan_sessions s ON r.plan_session_id=s.id WHERE r.user_id=? AND s.plan_id=? AND s.test_kind='FINAL' " +
        "AND r.source IN ('PLAN','TEST_RETAKE') AND r.status IN ('COMPLETED','PARTIAL') AND r.deleted_at IS NOT NULL",
      ).all(user, overview.plan.id) : [];
      const attempts = deletes.map(row => {
        const run = runView(row);
        return { ...run, state: { results: [] } };
      });
      let suggestion = suggest(runs, overview.history, today(), attempts);
      if (overview.plan?.status === "ACTIVE" && overview.plan.level !== "BEGINNER") {
        const lower = await db.prepare("SELECT COUNT(*) AS total FROM workout_adjustments WHERE plan_id=? AND direction='LOWER' AND undone_at IS NULL")
          .get(overview.plan.id);
        if (Number(lower.total) >= 3) suggestion = { type: "LOWER", nextLevel: overview.plan.level === "ADVANCED" ? "MEDIUM" : "BEGINNER",
          canRetake: false, items: [] };
      }
      return { ...summarize(runs, targets, period, date, today(), overview.profile?.sessionsPerWeek),
        plan: overview.plan, today: overview.today, suggestion };
    });
  }
  async function home(user) {
    return db.read(async () => {
      const [current, stats, latest] = await Promise.all([
        live.get(user), progress(user, "WEEK", today()),
        db.prepare("SELECT id,started_on,snapshot FROM workout_runs WHERE user_id=? AND status IN ('COMPLETED','PARTIAL') AND deleted_at IS NULL ORDER BY started_ms DESC LIMIT 1").get(user),
      ]);
      const next = stats.today.next;
      return {
        today: current ? { kind: "IN_PROGRESS", title: decode(current.snapshot).title } : {
          kind: stats.today.kind, title: next?.title ?? null, items: next?.items?.length ?? null,
          minutes: next?.minutes ?? null, planId: next ? stats.plan?.id : null, sessionId: next?.id ?? null,
        },
        week: stats.week, plan: stats.plan ? { total: stats.plan.total, done: Math.min(stats.plan.total, stats.plan.nextSequence - 1) } : null,
        latest: latest ? { id: latest.id, title: decode(latest.snapshot).title, date: latest.started_on } : null,
      };
    });
  }

  async function calories(user, from, to) {
    if (to < from || to > addDays(from, 366)) throw invalid("to", "Chọn khoảng tối đa một năm.");
    const rows = (await history(user)).filter(run => run.startedOn >= from && run.startedOn <= to && run.state.kcalEstimate != null);
    return [...Map.groupBy(rows, row => row.startedOn)].sort(([a], [b]) => a.localeCompare(b)).map(([date, runs]) => ({
      date, estimated: true, method: "met-weight-duration", kcal: Math.round(runs.reduce((sum, run) => sum + run.state.kcalEstimate, 0) * 10) / 10,
    }));
  }
  return { start, command, prepareOffline, syncPrepared, journal, progress, home, calories, active: async user => runView(await live.get(user)), history,
    get: async (user, id) => runView(await owned(user, id)), testResult };
}
