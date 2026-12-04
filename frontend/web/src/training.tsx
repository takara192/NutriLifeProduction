import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ChoiceField, DateField, confirmAction } from "./nutri-controls";
import { formatNumber, productRequest, shiftDate } from "./product-api";
import "./training.css";

type GoalCode = "CONSISTENCY" | "TECHNIQUE" | "ENDURANCE";
type Goal = { goal: GoalCode; level: "NEW" | "RETURNING"; minutes: number; days: number[] };
type Step = { title: string; exerciseCode: string; mode: "CAMERA" | "TIMER"; instruction: string; targetReps?: number;
  targetSeconds?: number; restSeconds: number; captureId?: string };
type Plan = { id: string; title: string; goal: GoalCode; description: string; minutes: number; equipment: string; steps: Step[] };
type Slot = { date: string; scheduledOn: string; id: string | null; title: string; minutes: number;
  status: "PLANNED" | "ACTIVE" | "COMPLETED" | "PARTIAL" | "ABANDONED" | "MISSED" | "VOID" };
type Energy = { status: string; activeKcal: number | null; observedMovementMs: number; measuredSteps: number; recordedSteps: number };
type Summary = { achievedSteps: number; recordedSteps: number; totalSteps: number; takeaway: string; energy: Energy };
type Training = { today: string; week: string; goal: Goal | null; schedule: Slot[]; library: Plan[];
  recommendation: (Summary & { workoutId: string | null }) | null; completed: number; partial: number; activeSession: Slot | null };
type StepResult = { mode: "CAMERA" | "TIMER" | "WEB_TIMER" | "MANUAL" | "SKIPPED"; reps?: number; seconds?: number };
type Session = { id: string; scheduledOn: string; status: Slot["status"]; revision: number; goal: Goal; plan: Plan; results: StepResult[];
  restUntil: number | null; serverNow: number; summary: Summary | null; workoutId: string | null };

const goals: Record<GoalCode, string> = { CONSISTENCY: "Tập đều", TECHNIQUE: "Cải thiện kỹ thuật", ENDURANCE: "Tăng thể lực" };
const statuses: Record<Slot["status"], string> = {
  PLANNED: "Được giao", ACTIVE: "Đang tập", COMPLETED: "Đã hoàn thành", PARTIAL: "Hoàn thành một phần",
  ABANDONED: "Đã dừng", MISSED: "Chưa tập", VOID: "Đã xóa",
};
const weekdays = ["Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy", "Chủ nhật"];
const initial: Goal = { goal: "CONSISTENCY", level: "NEW", minutes: 15, days: [1, 3, 5] };
const endpoint = "/api/workout/training";
const sessionPath = (id: string) => "/workout?session=" + encodeURIComponent(id);
const detailPath = (id: string) => "/workout#/workouts/" + encodeURIComponent(id);
const localDate = (date: string) => date.split("-").reverse().join("/");
const target = (step: Step) => step.mode === "CAMERA" ? step.targetReps + " lần" : step.targetSeconds + " giây";
const message = (error: unknown) => error instanceof Error ? error.message : "Chưa xử lý được. Hãy thử lại.";
const hButton = "nm-button nm-button-secondary";
const mainButton = "nm-button nm-button-primary";

async function trainingRequest<T>(path = "", method = "GET", body?: unknown, signal?: AbortSignal) {
  const response = await productRequest<{ data: T }>(endpoint + path, { method, signal,
    body: body === undefined ? undefined : JSON.stringify(body) });
  return response.data;
}

function Failure({ text }: { text: string }) {
  return text ? <p className="nm-feedback nm-feedback-error" role="alert">{text}</p> : null;
}

function useTraining(week?: string) {
  const [data, setData] = useState<Training>();
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setError("");
    setData(undefined);
    void trainingRequest<Training>(week ? "?weekStart=" + encodeURIComponent(week) : "", "GET", undefined, controller.signal)
      .then(setData).catch((failure) => { if (!controller.signal.aborted) setError(message(failure)); });
    return () => controller.abort();
  }, [week, version]);
  return { data, error, reload: () => setVersion((previous) => previous + 1) };
}

function GoalEditor({ goal, saved, close }: { goal?: Goal | null; saved: () => void; close?: () => void }) {
  const [form, setForm] = useState(goal ?? initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try { await trainingRequest("/goal", "PUT", form); saved(); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  return <form className="nm-card training-card training-goal" onSubmit={(event) => void save(event)}>
    <h2>{goal ? "Chỉnh mục tiêu tập" : "Thiết lập mục tiêu tập"}</h2>
    <div className="training-choice" role="group" aria-label="Mục tiêu tập">
      {Object.entries(goals).map(([code, title]) => <button type="button" key={code} aria-pressed={form.goal === code}
        className={form.goal === code ? mainButton : hButton} onClick={() => setForm({ ...form, goal: code as GoalCode })}>{title}</button>)}
    </div>
    <div className="training-fields">
      <label>Trình độ<ChoiceField value={form.level} onChange={(event) => setForm({ ...form, level: event.target.value as Goal["level"] })}>
        <option value="NEW">Mới bắt đầu</option><option value="RETURNING">Đã quen tập</option>
      </ChoiceField></label>
      <label>Thời gian mỗi buổi<ChoiceField value={form.minutes} onChange={(event) => setForm({ ...form, minutes: Number(event.target.value) })}>
        {[10, 15, 20, 30].map((value) => <option key={value} value={value}>{value} phút</option>)}
      </ChoiceField></label>
    </div>
    <fieldset className="training-fieldset">
      <legend>Ngày có thể tập</legend>
      <div className="training-choice">
        {weekdays.map((name, index) => {
          const day = index + 1;
          const chosen = form.days.includes(day);
          return <button type="button" key={name} aria-pressed={chosen} aria-label={name} className={chosen ? mainButton : hButton}
            onClick={() => setForm({ ...form, days: chosen ? form.days.filter((value) => value !== day) : [...form.days, day] })}>
            {index === 6 ? "CN" : "T" + (day + 1)}
          </button>;
        })}
      </div>
    </fieldset>
    <Failure text={error} />
    <div className="training-actions">
      <button type="submit" className={mainButton} disabled={busy || form.days.length === 0}>Lưu mục tiêu</button>
      {close && <button type="button" className={hButton} onClick={close} disabled={busy}>Đóng</button>}
    </div>
  </form>;
}

function PlanSteps({ steps, results = [] }: { steps: Step[]; results?: StepResult[] }) {
  return <ol className="training-steps">{steps.map((step, index) => {
    const result = results[index];
    const label = result?.mode === "SKIPPED" ? "Đã bỏ qua" : result ? step.mode === "CAMERA" ?
      result.reps + " lần đã ghi" : result.seconds + " giây đã ghi" : target(step);
    return <li key={step.captureId ?? index}><div><strong>{step.title}</strong>
      <span>{label}{!result && step.restSeconds > 0 && " · nghỉ " + step.restSeconds + " giây"}</span></div>
      <p>{step.instruction}</p>
    </li>;
  })}</ol>;
}

function Recommended({ data }: { data: Training }) {
  const recent = data.recommendation;
  if (!recent) return null;
  return <section className="nm-card training-card">
    <h2>Cho buổi tiếp theo</h2>
    <p>{recent.takeaway}</p>
    {recent.workoutId && <Link className={hButton} to={detailPath(recent.workoutId)}>Xem buổi làm căn cứ</Link>}
  </section>;
}

export function TrainingHome({ library = false }: { library?: boolean }) {
  const [week, setWeek] = useState<string>();
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState("");
  const navigate = useNavigate();
  const { data, error, reload } = useTraining(week);
  const today = data?.activeSession ??
    data?.schedule.find((slot) => slot.scheduledOn === data.today && slot.status !== "VOID");
  const next = data?.schedule.find((slot) => slot.status === "PLANNED" && slot.scheduledOn > data.today);

  async function open(slot: Slot, short = false, begin = false) {
    if (busy) return;
    if (slot.id && !short && !begin) { navigate(sessionPath(slot.id)); return; }
    setBusy(true);
    setActionError("");
    try {
      const result = slot.id && !short ? await trainingRequest<Session>("/sessions/" + encodeURIComponent(slot.id)) :
        await trainingRequest<Session>("/sessions", "POST", { date: slot.date, short });
      if (begin && result.status === "PLANNED") {
        await trainingRequest("/sessions/" + encodeURIComponent(result.id) + "/start", "POST", { revision: result.revision });
      }
      navigate(sessionPath(result.id));
    } catch (failure) { setActionError(message(failure)); }
    finally { setBusy(false); }
  }

  return <div className="training-page">
    <div className="nm-title"><div><h1>{library ? "Thư viện buổi tập" : "Vận động"}</h1><p>{library ? "Xem trước những buổi HLV có thể giao." : "Biết hôm nay tập gì và buổi sau cần cải thiện gì."}</p></div></div>
    <Failure text={error || actionError} />
    {!data && (error ? <button className={hButton} onClick={reload}>Thử lại</button> : <p role="status">Đang tải buổi tập…</p>)}
    {data && (library ? <div className="training-library">{data.library.map((plan) =>
      <details className="nm-card training-card" key={plan.id}>
        <summary><strong>{plan.title}</strong><span>{goals[plan.goal]} · khoảng {plan.minutes} phút</span></summary>
        <p>{plan.description} {plan.equipment}.</p>
        <PlanSteps steps={plan.steps} />
      </details>)}</div> : <>
      {(!data.goal || editing) && <GoalEditor goal={data.goal} close={data.goal ? () => setEditing(false) : undefined}
        saved={() => { setEditing(false); setWeek(undefined); reload(); }} />}
      {data.goal && <>
        <div className="training-grid">
          <section className="nm-card training-card training-today">
            <span>Mục tiêu · {goals[data.goal.goal]}</span>
            <h2>{today?.title ?? "Hôm nay không có buổi được giao"}</h2>
            {today && <p>{statuses[today.status]} · khoảng {today.minutes} phút · không cần dụng cụ</p>}
            {!today && <p>{next ? "Buổi tiếp theo · " + localDate(next.scheduledOn) + " · " + next.title :
              "Xem ngày tập tiếp theo hoặc dời một buổi trong lịch tuần."}</p>}
            {today && <div className="training-actions">
              <button className={mainButton} disabled={busy} onClick={() => void open(today, false, today.status === "PLANNED")}>
                {today.status === "ACTIVE" ? "Tiếp tục buổi tập" : today.id && ["COMPLETED", "PARTIAL", "ABANDONED"].includes(today.status) ? "Xem tổng kết" : "Bắt đầu buổi tập"}
              </button>
              {today.status === "PLANNED" && today.minutes > 10 &&
                <button className={hButton} disabled={busy} onClick={() => void open(today, true)}>Tôi chỉ có 10 phút</button>}
            </div>}
            {!today && next && <button className={hButton} disabled={busy} onClick={() => void open(next)}>Xem buổi tiếp theo</button>}
          </section>
          <section className="nm-card training-card">
            <h2>Tiến độ theo mục tiêu</h2>
            <strong className="training-metric">{data.completed}/{data.schedule.length} buổi</strong>
            <p>{data.partial > 0 ? data.partial + " buổi hoàn thành một phần" : "Theo lịch tuần đang xem"}</p>
            <div className="training-actions"><Link className={hButton} to="/progress">Xem tiến độ</Link>
              <button type="button" className={hButton} onClick={() => setEditing(!editing)}>Chỉnh mục tiêu</button></div>
          </section>
        </div>
        <section className="nm-card training-card">
          <div className="training-row"><div><h2>Lịch tập tuần</h2><p>{localDate(data.week)} – {localDate(shiftDate(data.week, 6))}</p></div>
            <div className="training-actions">
              <button type="button" className={hButton} onClick={() => setWeek(shiftDate(data.week, -7))}>Tuần trước</button>
              <button type="button" className={hButton} onClick={() => setWeek(undefined)}>Tuần này</button>
              <button type="button" className={hButton} onClick={() => setWeek(shiftDate(data.week, 7))}>Tuần sau</button>
            </div>
          </div>
          <ul className="training-list">
            {data.schedule.map((slot) => <li key={slot.date}>
              <div><strong>{localDate(slot.scheduledOn)} · {slot.title}</strong>
                <span>{statuses[slot.status]} · khoảng {slot.minutes} phút{slot.date !== slot.scheduledOn && " · đã dời lịch"}</span></div>
              {slot.status !== "VOID" && (slot.id || slot.date >= shiftDate(data.today, -6) && slot.date <= shiftDate(data.today, 13)) &&
                <button className={hButton} disabled={busy} onClick={() => void open(slot)}>Xem buổi</button>}
            </li>)}
          </ul>
        </section>
        <Recommended data={data} />
      </>}
    </>)}
  </div>;
}

function formatClock(seconds: number) {
  return Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
}

function useSeconds(until: number | null, offset = 0) {
  const remaining = () => until === null ? 0 : Math.max(0, Math.ceil((until - Date.now() - offset) / 1000));
  const [seconds, setSeconds] = useState(remaining);
  useEffect(() => {
    setSeconds(remaining());
    if (until === null || remaining() === 0) return;
    const timer = window.setInterval(() => {
      const next = remaining();
      setSeconds(next);
      if (next === 0) window.clearInterval(timer);
    }, 250);
    return () => window.clearInterval(timer);
  }, [until, offset]);
  return seconds;
}

function ActiveStep({ step, busy, record }: { step: Step; busy: boolean;
  record: (data: { mode: string; reps?: number; seconds?: number }) => Promise<void> }) {
  const [reps, setReps] = useState("");
  const [seconds, setSeconds] = useState("");
  const [until, setUntil] = useState<number | null>(null);
  const clock = useSeconds(until);
  const running = until !== null && clock > 0;
  const timed = step.mode === "TIMER" && until !== null && clock === 0;
  const actualSeconds = timed ? step.targetSeconds : seconds ? Number(seconds) : undefined;
  const valid = actualSeconds !== undefined && actualSeconds >= 1 && actualSeconds <= 3600 && Number.isInteger(actualSeconds) &&
    (step.mode === "TIMER" || reps !== "" && Number.isInteger(Number(reps)) && Number(reps) >= 0 && Number(reps) <= 500);

  return <section className="nm-card training-card">
    <h2>{step.title}</h2><strong className="training-metric">{target(step)}</strong><p>{step.instruction}</p>
    <div className="training-actions">
      {step.mode === "CAMERA" ? <p className="nm-subtle">Mở buổi này trên Android để HLV đếm và góp ý qua camera.</p> :
        <button type="button" className={mainButton} disabled={running || busy}
          onClick={() => setUntil(Date.now() + (step.targetSeconds ?? 1) * 1000)}>Bắt đầu đồng hồ</button>}
      <button type="button" className={hButton} disabled={busy || running} onClick={() => void record({ mode: "SKIPPED" })}>Bỏ qua bước này</button>
    </div>
    {until !== null && <p className="training-clock" role="timer">{running ? formatClock(clock) : "Đã hết giờ"}</p>}
    <details className="training-manual">
      <summary>Ghi kết quả bằng tay</summary>
      <form onSubmit={(event) => {
        event.preventDefault();
        if (valid && !running && !busy) void record({ mode: "MANUAL", seconds: actualSeconds,
          ...(step.mode === "CAMERA" ? { reps: Number(reps) } : {}) });
      }}>
        <div className="training-fields">
          {step.mode === "CAMERA" && <label>Số lần đã tập<input type="number" min={0} max={500} required value={reps}
            onChange={(event) => setReps(event.target.value)} /></label>}
          <label>Thời gian đã tập (giây)<input type="number" min={1} max={3600} required value={actualSeconds ?? ""}
            onChange={(event) => { setUntil(null); setSeconds(event.target.value); }} /></label>
        </div>
        <p className="nm-subtle">Kết quả nhập tay được lưu vào nhật ký của buổi.</p>
        <button className={hButton} type="submit" disabled={!valid || busy || running}>Xác nhận bước</button>
      </form>
    </details>
    {timed && <button type="button" className={mainButton} disabled={busy} onClick={() => void record({ mode: "WEB_TIMER", seconds: step.targetSeconds })}>
      Xác nhận thời lượng
    </button>}
  </section>;
}

function SessionSummary({ session }: { session: Session }) {
  const summary = session.summary;
  if (!summary) return null;
  return <section className="nm-card training-card">
    <h2>Tổng kết buổi tập</h2>
    <div className="training-metrics">
      <div><strong>{summary.achievedSteps}/{summary.totalSteps}</strong><span>Bước đạt mục tiêu</span></div>
      <div><strong>{summary.energy.activeKcal === null ? "—" : formatNumber(summary.energy.activeKcal, 1)}</strong><span>Kcal vận động ước tính</span></div>
    </div>
    <p>{summary.energy.status === "MISSING_WEIGHT" ? "Cần cân nặng trong hồ sơ để ước tính kcal." :
      summary.energy.status === "INSUFFICIENT_OBSERVATION" ? "Chưa đủ dữ liệu camera hoặc đồng hồ để ước tính kcal." :
      formatNumber(summary.energy.observedMovementMs / 60000, 1) + " phút có dữ liệu từ camera hoặc đồng hồ · " +
      summary.energy.measuredSteps + "/" + summary.energy.recordedSteps + " bước đã ghi có số liệu tính kcal."}</p>
    <p><strong>Buổi tiếp theo</strong> · {summary.takeaway}</p>
    <div className="training-actions">
      <Link className={mainButton} to="/workout">Về lịch tập</Link>
      {session.workoutId && <Link className={hButton} to={detailPath(session.workoutId)}>Xem chi tiết trong nhật ký</Link>}
    </div>
  </section>;
}

export function TrainingSession({ id }: { id: string }) {
  const [session, setSession] = useState<Session>();
  const [clockOffset, setClockOffset] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [date, setDate] = useState("");
  const [reload, setReload] = useState(0);
  const [today] = useState(() => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date()));
  const path = "/sessions/" + encodeURIComponent(id);
  const seconds = useSeconds(session?.restUntil ?? null, clockOffset);

  useEffect(() => {
    const controller = new AbortController();
    setError("");
    void trainingRequest<Session>(path, "GET", undefined, controller.signal).then(apply)
      .catch((failure) => { if (!controller.signal.aborted) setError(message(failure)); });
    return () => controller.abort();
  }, [path, reload]);

  function apply(data: Session) {
    setSession(data);
    setClockOffset(data.serverNow - Date.now());
  }

  async function update(part: string, method: string, body: unknown) {
    if (busy) return;
    setBusy(true);
    setError("");
    try { apply(await trainingRequest<Session>(path + part, method, body)); }
    catch (failure) { setError(message(failure)); }
    finally { setBusy(false); }
  }

  if (!session) return <div className="training-page"><Link to="/workout">Về Vận động</Link><Failure text={error} />
    {error ? <button className={hButton} onClick={() => setReload(reload + 1)}>Thử lại</button> : <p role="status">Đang mở buổi tập…</p>}</div>;
  const index = session.results.length;
  const step = session.plan.steps[index];
  const active = session.status === "ACTIVE";

  return <div className="training-page">
    <Link to="/workout">← Về lịch tập</Link>
    <div className="nm-title"><div><h1>{session.plan.title}</h1>
      <p>{goals[session.goal.goal]} · {localDate(session.scheduledOn)} · {statuses[session.status]}</p>
    </div></div>
    <Failure text={error} />
    {error && <button className={hButton} onClick={() => setReload(reload + 1)} disabled={busy}>Tải lại buổi</button>}
    {session.status === "PLANNED" && <section className="nm-card training-card">
      <h2>Buổi HLV giao</h2><p>{session.plan.description} Khoảng {session.plan.minutes} phút.</p>
      <div className="training-actions">
        <button className={mainButton} disabled={busy || session.scheduledOn > today}
          onClick={() => void update("/start", "POST", { revision: session.revision })}>Bắt đầu buổi tập</button>
      </div>
      <details className="training-manual"><summary>Dời lịch trong tuần</summary>
        <div className="training-fields"><DateField value={date} min={today} onChange={(event) => setDate(event.target.value)} />
          <button className={hButton} type="button" disabled={!date || busy} onClick={() => void update("/schedule", "PUT", { revision: session.revision, date })}>Dời buổi tập</button></div>
      </details>
    </section>}
    {active && <div className="training-row training-active"><strong>Bước {Math.min(index + 1, session.plan.steps.length)}/{session.plan.steps.length}</strong>
      <progress max={session.plan.steps.length} value={index} aria-label="Tiến độ buổi tập" /></div>}
    {active && step && (seconds > 0 ? <section className="nm-card training-card" aria-live="polite">
      <h2>Nghỉ giữa hiệp</h2><strong className="training-clock" role="timer">{formatClock(seconds)}</strong>
      <p>Tiếp theo · {step.title} · {target(step)}</p>
    </section> : <ActiveStep key={step.captureId} step={step} busy={busy}
      record={(body) => update("/steps/" + index, "PUT", body)} />)}
    {active && <button className={step ? hButton : mainButton} disabled={busy} onClick={async () => {
      if (!step || await confirmAction("Lưu các bước đã ghi và kết thúc buổi này?", { action: "Tổng kết buổi" })) {
        await update("/finish", "POST", { revision: session.revision });
      }
    }}>{step ? "Kết thúc và lưu phần đã tập" : "Xem tổng kết và lưu"}</button>}
    <SessionSummary session={session} />
    <section className="nm-card training-card"><h2>Các bước trong buổi</h2><PlanSteps steps={session.plan.steps} results={session.results} /></section>
  </div>;
}

export function TrainingProgress({ week }: { week: string }) {
  const { data, error } = useTraining(week);
  if (!data?.goal) return error ? <Failure text={error} /> : null;
  const next = data.activeSession ??
    data.schedule.find((slot) => slot.status === "PLANNED" && slot.scheduledOn >= data.today);
  return <section className="nm-card training-card training-progress">
    <h2>Mục tiêu tập · {goals[data.goal.goal]}</h2>
    <strong className="training-metric">{data.completed}/{data.schedule.length} buổi được giao đã hoàn thành</strong>
    {data.partial > 0 && <p>{data.partial} buổi hoàn thành một phần.</p>}
    {data.recommendation && <p>{data.recommendation.takeaway}</p>}
    {next && <p>Buổi tiếp theo · {localDate(next.scheduledOn)} · {next.title}</p>}
    <div className="training-actions">
      <Link className={mainButton} to={next?.id ? sessionPath(next.id) : "/workout"}>Mở lịch tập</Link>
      {data.recommendation?.workoutId && <Link className={hButton} to={detailPath(data.recommendation.workoutId)}>Xem buổi làm căn cứ</Link>}
    </div>
  </section>;
}
