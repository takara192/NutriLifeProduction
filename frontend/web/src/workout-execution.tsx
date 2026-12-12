import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { productRequest } from "./product-api";
import { WorkoutCamera } from "./workout-camera";
import "./workout-execution.css";

type Snapshot = { category: string; exerciseName: string; name: string; measurement: string; cameraAngle: string;
  tempoSeconds: number | null; instructions: string; commonMistakes: string; media: { clip?: string; source: string; publisher: string }[] };
export type Step = { exerciseCode: string; variantCode: string; index: number; set: number; sets: number; side: string; target: number;
  rest: number; ai: boolean; snapshot: Snapshot };
export type Analysis = { version: string; count: number; qualified: number; adjust: number; unknown: number; repetitions: object[];
  platform?: "WEB" | "ANDROID"; model?: "pose-landmarker-lite"; averageFps?: number };
type Result = { mode: "NORMAL" | "AI" | "SKIPPED"; value: number; seconds: number; analysis: Analysis | null };
type PainArea = "WRIST" | "SHOULDER" | "BACK" | "KNEE" | "OTHER";
type Feedback = { effort?: "EASY" | "MEDIUM" | "HARD"; pain: boolean; painArea?: PainArea; note: string };
type Run = { id: string; startedOn: string; source: string; status: string; device: string; revision: number; epoch: number; activeSeconds: number;
  snapshot: { title: string; testKind?: string; steps: Step[] };
  state: { cursor: number; paused: boolean; results: Result[]; feedback: Feedback | null; kcalEstimate: number | null;
    previous?: { id: string; startedOn: string; activeSeconds: number };
    adjustment?: { undone?: boolean; suggestLower?: boolean; reason: string; direction: string; changes: { name: string; before: number; after: number }[] } } };
type Choice = { exerciseCode: string; variantCode: string; sets: number; target: number; restSeconds: number };
type Source = { kind: "PLAN" | "TEST_RETAKE"; planId: string; id: string; length?: string } |
  { kind: "CUSTOM_SET"; id: string } | { kind: "FREE"; warmup: boolean; items: Choice[] };
type Catalog = { code: string; name: string; category: string; variants: { code: string; name: string; measurement: string }[] };
const api = "/api/workout/execution";
const btn = "nm-button";
const dateVN = () => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" }).format(new Date());
const ask = <T,>(path = "", body?: object, method = "POST") => productRequest<{ data: T }>(api + path, body ? { method, body: JSON.stringify(body) } : {}).then(row => row.data);
const runName = (status: string) => ({ COMPLETED: "Hoàn thành", PARTIAL: "Một phần", CANCELLED: "Đã hủy" }[status] ?? "Đang tập");
const unitName = (unit: string) => unit === "SECONDS" ? "giây" : "lần";
const sourceName = { PLAN: "Theo kế hoạch", CUSTOM_SET: "Set tự tạo", FREE: "Tự do", TEST_RETAKE: "Kiểm tra lại", EXTRA: "Buổi thêm" };
const painNames = { WRIST: "Cổ tay", SHOULDER: "Vai", BACK: "Lưng", KNEE: "Gối", OTHER: "Khác" };
const browserDevice = () => {
  const current = localStorage.getItem("workout-control-device") ?? crypto.randomUUID();
  localStorage.setItem("workout-control-device", current);
  return current;
};
const phaseLabels = { intro: "Giới thiệu bài", ready: "Sẵn sàng", active: "Đang tập", rest: "Nghỉ", review: "Xác nhận hiệp AI", summary: "Tổng kết", paused: "Tạm dừng" };
type Phase = keyof typeof phaseLabels;

export function WorkoutExecution() {
  const [query] = useSearchParams();
  const planId = query.get("plan");
  const sessionId = query.get("slot");
  const setId = query.get("set");
  const requested: Source | null = planId && sessionId ? { kind: query.has("retake") ? "TEST_RETAKE" : "PLAN", planId, id: sessionId } :
    setId ? { kind: "CUSTOM_SET", id: setId } : null;
  const [device] = useState(browserDevice);
  const [run, setRun] = useState<Run | null>();
  const [phase, setPhase] = useState<Phase>("intro");
  const [remaining, setRemaining] = useState(0);
  const [ai, setAI] = useState(true);
  const [mute, setMute] = useState(false);
  const [normal, setNormal] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>({ pain: false, note: "" });
  const [analysis, setAnalysis] = useState<{ data: Analysis; seconds: number; value: number }>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [catalog, setCatalog] = useState<Catalog[]>([]);
  const [items, setItems] = useState<Choice[]>([]);
  const [warmup, setWarmup] = useState(true);
  const startId = useRef(crypto.randomUUID());
  const [lastResult, setLastResult] = useState("");
  const [restExtra, setRestExtra] = useState(0);
  const step = run?.snapshot.steps[run.state.cursor];
  const inControl = run?.device === device;
  const old = !!run && run.startedOn !== dateVN();
  const camera = !!step?.ai && ai && !normal;
  const audio = useRef<AudioContext | null>(null);
  const tracked = useRef({ total: 0, since: null as number | null });
  const lock = useRef(false);
  const pending = useRef<{ action: string; payload: object; revision: number; details: object } | null>(null);
  function fullTime() {
    const { total, since } = tracked.current;
    return total + (since === null ? 0 : (performance.now() - since) / 1000);
  }
  function announce(message: string) {
    if (mute || document.hidden) return;
    if ("speechSynthesis" in window) {
      const phrase = new SpeechSynthesisUtterance(message);
      phrase.lang = "vi-VN";
      const voice = speechSynthesis.getVoices().find(item => item.lang.toLowerCase().startsWith("vi"));
      if (voice) {
        speechSynthesis.cancel();
        phrase.voice = voice;
        speechSynthesis.speak(phrase);
        return;
      }
    }
    const context = audio.current;
    if (context?.state !== "running") return;
    const tone = context.createOscillator();
    const gain = context.createGain();
    gain.gain.value = 0.07;
    tone.frequency.value = 600;
    tone.connect(gain).connect(context.destination);
    tone.start();
    tone.stop(context.currentTime + 0.12);
  }
  function enableAudio() {
    if (window.AudioContext) {
      audio.current ??= new AudioContext();
      void audio.current.resume().catch(() => undefined);
    }
  }
  function stopClock() {
    tracked.current = { total: fullTime(), since: null };
  }
  function hear(next: Phase, seconds: number) {
    setPhase(next);
    setRemaining(seconds);
  }
  function reload() {
    setError("");
    return ask<Run | null>().then(value => {
      setRun(value);
      tracked.current = { total: value?.activeSeconds ?? 0, since: null };
      setStarted(false);
    }).catch(cause => setError(cause.message));
  }
  useEffect(() => { void reload(); return () => { window.speechSynthesis?.cancel(); void audio.current?.close(); }; }, []);
  useEffect(() => {
    if (requested || run !== null) return;
    const controller = new AbortController();
    productRequest<{ data: Catalog[] }>("/api/workout/library/exercises", { signal: controller.signal })
      .then(row => setCatalog(row.data.filter(item => item.category === "MAIN"))).catch(cause => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [run, planId, sessionId, setId]);

  async function start(source: Source) {
    if (lock.current) return;
    enableAudio();
    lock.current = true;
    setBusy(true);
    setError("");
    try {
      const data = await ask<Run>("", { source, id: startId.current, device });
      setRun(data);
      tracked.current = { total: data.activeSeconds, since: null };
    } catch (cause) { setError((cause as Error).message); }
    finally { lock.current = false; setBusy(false); }
  }
  async function send(action: string, details: object = {}) {
    if (!run || lock.current) return null;
    lock.current = true;
    setBusy(true);
    setError("");
    const entry = pending.current;
    const payload = entry?.revision === run.revision && entry.action === action && JSON.stringify(entry.details) === JSON.stringify(details) ? entry.payload :
      { action, commandId: crypto.randomUUID(), revision: run.revision, epoch: run.epoch, device, cursor: run.state.cursor,
        activeSeconds: Math.floor(fullTime()), ...details };
    pending.current = { action, payload, revision: run.revision, details };
    try {
      const value = await ask<Run>("/" + run.id + "/commands", payload);
      setRun(value);
      pending.current = null;
      return value;
    } catch (cause) {
      setError((cause as Error).message);
      const fresh = await ask<Run>("/" + run.id).catch(() => null);
      if (fresh && fresh.revision !== run.revision) {
        tracked.current = { total: fresh.activeSeconds, since: null };
        setRun(fresh);
        setStarted(false);
      }
      return null;
    } finally { lock.current = false; setBusy(false); }
  }
  async function resume() {
    if (!run) return;
    enableAudio();
    if (run.state.paused && !await send("RESUME")) return;
    tracked.current.since = performance.now();
    setStarted(true);
    hear(step ? "intro" : "summary", 10);
  }
  async function checkpoint(result?: object) {
    const value = await send(result ? "SET" : "SKIP", result ? { result } : {});
    if (!value) return;
    setLastResult(String(value.state.results.at(-1)?.value ?? ""));
    setNormal(false);
    setAnalysis(undefined);
    setRestExtra(0);
    if (value.state.cursor >= value.snapshot.steps.length) {
      stopClock();
      hear("summary", 0);
    } else hear("rest", step?.rest ?? 0);
  }
  function normalStart(reason?: string) {
    setNormal(true);
    if (reason) setError(reason + " Đã chuyển sang Thông thường.");
    hear("ready", 3);
  }
  function ready() {
    if (camera) hear("active", 0);
    else hear("ready", 3);
  }
  function normalSeconds() { return step?.snapshot.measurement === "REPS" ? step.target * (step.snapshot.tempoSeconds ?? 3) : step?.target ?? 0; }
  async function pause() {
    stopClock();
    hear("paused", 0);
    setStarted(false);
    await send("PAUSE");
  }
  const timing = useRef<() => void>(() => {});
  timing.current = () => {
    if (!started || !step || lock.current || document.hidden) return;
    if (phase === "intro" && remaining <= 1) ready();
    else if (phase === "ready" && remaining <= 1) hear("active", normalSeconds());
    else if (phase === "rest" && remaining <= 1) hear("intro", 10);
    else if (phase === "active" && !camera && remaining <= 1) {
      hear("review", 0);
      setAnalysis(undefined);
      setLastResult(String(step.target));
      void checkpoint({ value: step.target, seconds: normalSeconds() });
    } else setRemaining(previous => Math.max(0, previous - 1));
  };
  useEffect(() => {
    if (!started || !["intro", "ready", "rest", "active"].includes(phase) || phase === "active" && camera) return;
    const timer = window.setInterval(() => timing.current(), 1000);
    return () => clearInterval(timer);
  }, [started, phase, camera]);
  useEffect(() => {
    if (!started || !remaining || !step) return;
    if (phase === "ready" || phase === "active" && !camera && step.snapshot.measurement === "SECONDS" && [10, 3, 2, 1].includes(remaining)) announce(String(remaining));
    if (phase === "active" && !camera && step.snapshot.measurement === "REPS") {
      const elapsed = normalSeconds() - remaining;
      const tempo = step.snapshot.tempoSeconds ?? 3;
      if (elapsed > 0 && elapsed % tempo === 0) announce(String(elapsed / tempo));
    }
  }, [phase, remaining, started, step, camera]);
  const handleHidden = useRef(pause);
  handleHidden.current = pause;
  useEffect(() => {
    const hide = () => { if (document.hidden && started && agentCanPause) void handleHidden.current(); };
    const agentCanPause = phase !== "summary" && phase !== "paused";
    document.addEventListener("visibilitychange", hide);
    return () => document.removeEventListener("visibilitychange", hide);
  }, [started, phase]);

  if (run === undefined) return <section className="nm-card workout-panel"><p>{error || "Đang tải buổi tập…"}</p>{error && <button className={btn} onClick={() => void reload()}>Tải lại</button>}</section>;
  if (run === null) return <section className="nm-card workout-panel"><h2>{requested ? "Chuẩn bị buổi tập" : "Tập tự do"}</h2>
    {error && <p role="alert">{error}</p>}
    {requested ? <button className={btn} disabled={busy} onClick={() => void start(requested)}>Mở buổi tập</button> : <>
      <label><input type="checkbox" checked={warmup} onChange={event => setWarmup(event.target.checked)} /> Thêm khởi động và giãn cơ</label>
      {catalog.map(exercise => <div key={exercise.code}><strong>{exercise.name}</strong> {exercise.variants.map(variant => <button className={btn}
        key={variant.code} disabled={items.length >= 10} onClick={() => setItems([...items, { exerciseCode: exercise.code, variantCode: variant.code,
          sets: 1, target: variant.measurement === "SECONDS" ? 20 : 8, restSeconds: 20 }])}>{variant.name}</button>)}</div>)}
      <ol>{items.map((item, index) => <li key={index}>{catalog.find(row => row.code === item.exerciseCode)?.name} · {catalog.find(row => row.code === item.exerciseCode)?.variants.find(row => row.code === item.variantCode)?.name}
        <label> Hiệp <input type="number" min="1" max="10" value={item.sets} onChange={event => setItems(items.map((row, offset) => offset === index ? { ...row, sets: +event.target.value } : row))} /></label>
        <label> Mục tiêu <input type="number" min="1" max="300" value={item.target} onChange={event => setItems(items.map((row, offset) => offset === index ? { ...row, target: +event.target.value } : row))} /></label>
        <button className={btn} onClick={() => setItems(items.filter((_, offset) => offset !== index))}>Bỏ</button></li>)}</ol>
      <button className={btn} disabled={busy || !items.length} onClick={() => void start({ kind: "FREE", items, warmup })}>Mở buổi tập</button>
    </>}
  </section>;

  if (run.status !== "IN_PROGRESS") return <><RunJournalEntry run={run} onChange={value => {
    if (!value) startId.current = crypto.randomUUID();
    setRun(value);
  }} /><Link to="/workout">Về lịch tập</Link></>;
  const media = step?.snapshot.media[0];
  const finishing = phase === "summary" || old;
  return <section className="nm-card workout-panel">
    <h2>{run.snapshot.title}</h2><p>{run.startedOn} · Tiến độ {run.state.cursor}/{run.snapshot.steps.length} lượt</p>
    {error && <p role="alert">{error}</p>}
    {!inControl ? <>
      <p>Buổi đang do thiết bị khác điều khiển.</p>
      <button className={btn} disabled={busy} onClick={() => void send("TAKE_OVER")}>Tiếp tục tại đây</button>
      <button className={btn} onClick={() => void reload()}>Tải lại</button>
    </> : finishing ? <>
      <h3>Tổng kết</h3>
      <FeedbackFields feedback={feedback} change={setFeedback} />
      <button className={btn} disabled={busy} onClick={() => { stopClock(); void send("FINISH", { feedback }); }}>Lưu phần đã tập</button>
      <button className={btn} disabled={busy} onClick={() => { if (confirm("Hủy buổi tập này?")) void send("CANCEL"); }}>Hủy buổi</button>
    </> : !started ? <>
      <h3>{run.state.cursor || run.state.paused ? "Bạn đang tập dở" : "Chuẩn bị"}</h3>
      {run.snapshot.testKind && <p>Kết quả cần đo bởi AI để xét gợi ý lên mốc.</p>}
      <label><input type="checkbox" checked={ai} onChange={event => setAI(event.target.checked)} /> Dùng AI cho buổi này</label>
      <label><input type="checkbox" checked={mute} onChange={event => setMute(event.target.checked)} /> Tắt âm hướng dẫn</label>
      <ol>{run.snapshot.steps.filter((item, index, list) => index === 0 || list[index - 1].index !== item.index).map(item =>
        <li key={item.index}>{item.snapshot.exerciseName} · {item.snapshot.name} · {item.sets} hiệp × {item.target} {unitName(item.snapshot.measurement)}</li>)}</ol>
      <button className={btn} onClick={() => void resume()} disabled={busy}>Tiếp tục tập</button>
      <button className={btn} onClick={() => hear("summary", 0)} disabled={busy}>Kết thúc buổi</button>
    </> : step && <>
      <h3>{phaseLabels[phase]} · {step.snapshot.exerciseName}</h3>
      <p>{step.snapshot.name} · Hiệp {step.set}/{step.sets} · {step.target} {unitName(step.snapshot.measurement)}
        {step.side !== "TOTAL" && (step.side === "LEFT" ? " · Bên trái" : " · Bên phải")}</p>
      {phase === "active" && camera ? <WorkoutCamera key={run.state.cursor} step={step} announce={announce}
        finish={(data, seconds) => { setAnalysis({ data, seconds, value: step.snapshot.measurement === "SECONDS" ? data.qualified : data.count }); hear("review", 0); }}
        fallback={normalStart} /> : media?.clip && phase !== "rest" && <video className="workout-clip" key={media.clip}
        autoPlay muted loop playsInline src={"/workout-media/" + media.clip} aria-label={"Minh họa " + step.snapshot.exerciseName} />}
      {phase === "intro" && <><p>{step.snapshot.instructions}</p><p>{step.snapshot.commonMistakes}</p><button className={btn} onClick={ready}>Sẵn sàng</button></>}
      {phase === "ready" && <strong className="workout-timer">{remaining}</strong>}
      {phase === "active" && !camera && <strong className="workout-timer">{step.snapshot.measurement === "REPS" ?
        `${Math.floor((normalSeconds() - remaining) / (step.snapshot.tempoSeconds ?? 3))}/${step.target}` : remaining}</strong>}
      {phase === "review" && analysis && <>
        <p>Máy đo {analysis.data.count} · {analysis.data.qualified} đạt chuẩn · {analysis.data.adjust} cần chỉnh · {analysis.data.unknown} chưa đánh giá</p>
        <label>Số xác nhận <input type="number" min="0" max="3600" value={analysis.value} onChange={event => setAnalysis({ ...analysis, value: +event.target.value })} /></label>
        <button className={btn} disabled={busy} onClick={() => void checkpoint({ analysis: analysis.data, seconds: analysis.seconds, value: analysis.value })}>Lưu hiệp</button>
      </>}
      {phase === "review" && !analysis && !busy && <button className={btn} onClick={() => void checkpoint({ value: step.target, seconds: normalSeconds() })}>Gửi lại kết quả hiệp</button>}
      {phase === "rest" && <><strong className="workout-timer">{remaining}</strong>
        <p>Tiếp theo · {step.snapshot.exerciseName}</p>
        <button className={btn} onClick={() => hear("intro", 10)}>Bỏ nghỉ</button>
        <button className={btn} disabled={restExtra >= 60} onClick={() => { setRestExtra(restExtra + 15); setRemaining(remaining + 15); }}>+15 giây</button>
        {run.state.results.at(-1)?.mode === "NORMAL" && <>
          <label>Số vừa ghi · Theo kế hoạch <input type="number" min="0" max={run.state.results.at(-1)?.value}
            value={lastResult} onChange={event => setLastResult(event.target.value)} /></label>
          <button className={btn} disabled={busy || lastResult === ""} onClick={() => void send("CONFIRM_LAST", { value: +lastResult })}>Lưu số vừa tập</button>
        </>}
      </>}
      <div className="workout-controls">
        {camera && <button className={btn} onClick={() => normalStart()}>Chuyển Thông thường</button>}
        <button className={btn} disabled={busy} onClick={() => void pause()}>Tạm dừng</button>
        {phase !== "rest" && <button className={btn} disabled={busy} onClick={() => void checkpoint()}>Bỏ lượt</button>}
        <button className={btn} disabled={busy} onClick={() => { stopClock(); hear("summary", 0); }}>Kết thúc sớm</button>
      </div>
    </>}
  </section>;
}

export function RunJournalEntry({ run, onChange }: { run: Run; onChange: (value: Run | null) => void }) {
  const [edit, setEdit] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(run.state.feedback ?? { note: "", pain: false });
  const [values, setValues] = useState<Record<number, number>>({});
  const [error, setError] = useState("");
  async function save(payload: object) {
    try {
      const data = await ask<Run | null>("/" + run.id, { revision: run.revision, ...payload }, "PATCH");
      onChange(data);
      setEdit(false);
      setError("");
    } catch (cause) { setError((cause as Error).message); }
  }
  return <article className="nm-card workout-panel">
    <h3>{run.snapshot.title} · {runName(run.status)}</h3>
    <p>{run.startedOn} · {Math.floor(run.activeSeconds / 60)} phút {run.activeSeconds % 60} giây{run.state.kcalEstimate == null ? "" : ` · ${run.state.kcalEstimate} kcal ước tính`}</p>
    {run.state.previous && <p>Lần trước ngày {run.state.previous.startedOn} · {run.state.previous.activeSeconds} giây hoạt động</p>}
    {error && <p role="alert">{error}</p>}
    <details open={edit || undefined}><summary>Kết quả từng hiệp</summary>
      <ol>{run.state.results.map((result, index) => {
        const step = run.snapshot.steps[index];
        return <li key={index}>{step.snapshot.exerciseName} · Hiệp {step.set} · {result.mode === "SKIPPED" ? "Đã bỏ" : <>
          {edit ? <input type="number" aria-label={"Số xác nhận hiệp " + (index + 1)} min="0" max={result.mode === "AI" ? 3600 : step.target}
            value={values[index] ?? result.value} onChange={event => setValues({ ...values, [index]: +event.target.value })} /> : result.value}
          {" " + unitName(step.snapshot.measurement)} · {result.mode === "AI" ? "Đo bởi AI" : "Theo kế hoạch"}
          {result.analysis && ` · Gốc: ${result.analysis.qualified}/${result.analysis.qualified + result.analysis.adjust} đạt chuẩn`}
        </>}</li>;
      })}</ol>
      {edit ? <FeedbackFields feedback={feedback} change={setFeedback} /> : run.state.feedback?.note && <p>{run.state.feedback.note}</p>}
    </details>
    {run.state.adjustment && <div><p>{run.state.adjustment.undone ? "Đã hoàn tác mức điều chỉnh" :
      run.state.adjustment.direction === "RAISE" ? "Đã tăng khối lượng các buổi sau" : "Đã giảm khối lượng các buổi sau"}</p>
      {run.state.adjustment.reason === "PAIN" && <p>Hãy nghỉ ngơi. Nếu cơn đau kéo dài, hãy hỏi ý kiến bác sĩ.</p>}
      {run.state.adjustment.suggestLower && <Link to="/workout">Xem lại mốc tập luyện</Link>}
      {run.state.adjustment.changes.map((item, index) => <p key={index}>{item.name} · {item.before} → {item.after}</p>)}
      {!run.state.adjustment.undone && <button className={btn} onClick={() => void save({ undo: true })}>Hoàn tác</button>}
    </div>}
    {run.status !== "CANCELLED" && <div className="workout-controls">
      {edit ? <button className={btn} onClick={() => void save({ ...feedback, painArea: feedback.painArea ?? null,
        values: Object.entries(values).map(([index, value]) => ({ index: +index, value })) })}>Lưu chỉnh sửa</button> :
        <button className={btn} onClick={() => setEdit(true)}>Sửa nhật ký</button>}
      <button className={btn} onClick={() => { if (confirm("Xóa buổi khỏi nhật ký và thống kê?")) void save({ remove: true }); }}>Xóa buổi</button>
    </div>}
  </article>;
}

function FeedbackFields({ feedback, change }: { feedback: Feedback; change: (value: Feedback) => void }) {
  return <>
    <label>Cảm nhận <select value={feedback.effort ?? ""} onChange={event => change({ ...feedback, effort: (event.target.value || undefined) as Feedback["effort"] })}>
      <option value="">Chọn cảm nhận</option><option value="EASY">Dễ</option><option value="MEDIUM">Vừa</option><option value="HARD">Khó</option>
    </select></label>
    <label><input type="checkbox" checked={feedback.pain} onChange={event => change({ ...feedback, pain: event.target.checked,
      painArea: event.target.checked ? feedback.painArea : undefined })} /> Tôi bị đau khi tập</label>
    {feedback.pain && <label>Vị trí đau <select value={feedback.painArea ?? ""} onChange={event => change({ ...feedback, painArea: (event.target.value || undefined) as PainArea | undefined })}>
      <option value="">Chọn vị trí</option>{Object.entries(painNames).map(([code, label]) => <option value={code} key={code}>{label}</option>)}
    </select></label>}
    <label>Ghi chú <textarea value={feedback.note} maxLength={1000} onChange={event => change({ ...feedback, note: event.target.value })} /></label>
  </>;
}

export function WorkoutJournal({ entry }: { entry?: string | null }) {
  const [runs, setRuns] = useState<Run[]>();
  const [error, setError] = useState("");
  const [filter, setFilter] = useState({ date: "", source: "", status: "" });
  useEffect(() => {
    let gone = false;
    setRuns(undefined); setError("");
    const query = new URLSearchParams(Object.entries(filter).filter(([, value]) => value !== ""));
    const request = entry ? ask<Run>("/" + encodeURIComponent(entry)).then(value => [value]) : ask<Run[]>("/journal?" + query);
    request.then(value => { if (!gone) setRuns(value); }).catch(cause => { if (!gone) setError(cause.message); });
    return () => { gone = true; };
  }, [entry, filter]);
  return <div className="workout-stack"><h2>Nhật ký tập luyện</h2>
    {entry ? <Link to="/workout?view=journal">Xem toàn bộ nhật ký</Link> : <section className="nm-card workout-panel" aria-label="Bộ lọc nhật ký">
      <label>Ngày tập <input type="date" value={filter.date} onChange={event => setFilter({ ...filter, date: event.target.value })} /></label>
      <label>Nguồn buổi <select value={filter.source} onChange={event => setFilter({ ...filter, source: event.target.value })}>
        <option value="">Mọi nguồn</option>{Object.entries(sourceName).map(([source, label]) => <option value={source} key={source}>{label}</option>)}
      </select></label>
      <label>Trạng thái <select value={filter.status} onChange={event => setFilter({ ...filter, status: event.target.value })}>
        <option value="">Mọi trạng thái đã lưu</option><option value="COMPLETED">Hoàn thành</option><option value="PARTIAL">Một phần</option>
      </select></label>
    </section>}
    {error ? <p role="alert">{error}</p> : !runs ? <p>Đang tải nhật ký…</p> : !runs.length ? <p>Chưa có dữ liệu.</p> : null}
    {runs?.map(run => <RunJournalEntry key={run.id} run={run} onChange={value => setRuns(runs.flatMap(row => row.id === run.id ? value ? [value] : [] : [row]))} />)}
  </div>;
}

type TestItem = { key: string; name: string; variant: string; unit: string; measured: number | null; target: number; previousMeasured?: number | null };
type Progress = { first: string; last: string; count: number; complete: number; planned: number; activeSeconds: number; kcalEstimate: number | null;
  week: { days: number; target: number | null; streak: number }; chart: [string, number][];
  plan: { total: number; nextSequence: number } | null;
  exercises: { key: string; name: string; variant: string; unit: string; confirmed: number; best: number; faults: Record<string, number>;
    quality: { week: string; version: string; qualified: number; observed: number }[] }[];
  tests: { id: string; date: string; title: string; items: TestItem[] }[];
  suggestion: { type: string; nextLevel: string | null; canRetake: boolean; planId: string; sessionId: string; items: TestItem[] } | null };
export function WorkoutProgress() {
  const [data, setData] = useState<Progress>();
  const [period, setPeriod] = useState("WEEK");
  const [date, setDate] = useState(dateVN());
  const [error, setError] = useState("");
  useEffect(() => {
    let stale = false;
    setError("");
    setData(undefined);
    ask<Progress>("/progress?" + new URLSearchParams({ period, date })).then(value => { if (!stale) setData(value); })
      .catch(cause => { if (!stale) setError(cause.message); });
    return () => { stale = true; };
  }, [period, date]);
  const suggestion = data?.suggestion;
  return <div className="workout-stack">
    <section className="nm-card workout-panel"><h2>Thống kê và tiến bộ</h2>
      <label>Kỳ xem <select value={period} onChange={event => setPeriod(event.target.value)}><option value="WEEK">Tuần</option><option value="MONTH">Tháng</option><option value="YEAR">Năm</option></select></label>
      <label>Ngày trong kỳ <input type="date" value={date} onChange={event => { if (event.target.value) setDate(event.target.value); }} /></label>
      {error ? <p role="alert">{error}</p> : !data ? <p>Đang tải…</p> : <>
        <p>Tuần này · {data.week.target ? `${data.week.days}/${data.week.target} ngày tập` : "Chưa có mục tiêu tuần"} · Chuỗi {data.week.streak} tuần</p>
        {data.plan && <p>Kế hoạch · {Math.min(data.plan.nextSequence - 1, data.plan.total)}/{data.plan.total} buổi</p>}
        <p>{data.first} đến {data.last}</p>
        {!data.count ? <p>Chưa có dữ liệu.</p> : <>
          <p>{data.count} buổi · {data.complete} hoàn thành · {data.count - data.complete} một phần · {data.planned} theo kế hoạch</p>
          <p>{Math.round(data.activeSeconds / 60)} phút hoạt động{data.kcalEstimate == null ? "" : ` · ${data.kcalEstimate} kcal ước tính`}</p>
          <ul className="workout-bars">{data.chart.map(([dateKey, count]) => <li key={dateKey}><span>{dateKey}</span><meter min={0} max={Math.max(...data.chart.map(row => row[1]))} value={count} />{count}</li>)}</ul>
        </>}
      </>}
    </section>
    {data?.exercises.map(row => <article className="nm-card workout-panel" key={row.key}><h3>{row.name} · {row.variant}</h3>
      <p>Tổng xác nhận {row.confirmed} {unitName(row.unit)} · Hiệp tốt nhất {row.best}</p>
      {row.quality.length ? <ul>{row.quality.slice().sort((a, b) => a.week.localeCompare(b.week)).map((point, index, sorted) =>
        <li key={point.week + point.version}>{point.week} · {point.qualified}/{point.observed} {unitName(row.unit)} đạt chuẩn {index > 0 && point.version !== sorted[index - 1].version ? "· Đổi cách chấm" : ""}</li>)}</ul> :
        <p>Chưa có dữ liệu chất lượng tư thế.</p>}
      {Object.keys(row.faults).length > 0 && <ul>{Object.entries(row.faults).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([fault, count]) =>
        <li key={fault}>{({ RANGE: "Biên độ", ALIGNMENT: "Tư thế", VISIBILITY: "Thiếu quan sát" } as Record<string, string>)[fault] ?? fault} · {count} lần</li>)}</ul>}
    </article>)}
    {data?.tests.map(test => <article className="nm-card workout-panel" key={test.id}><h3>{test.title} · {test.date}</h3><TestItems items={test.items} /></article>)}
    {suggestion && <article className="nm-card workout-panel"><h3>{suggestion.type === "LEVEL_UP" ? "Gợi ý lên " + suggestion.nextLevel :
      suggestion.type === "RETAKE" ? "Làm lại bài kiểm tra bằng AI" : suggestion.type === "LOWER" ? "Gợi ý chuyển về " + suggestion.nextLevel :
        "Gợi ý lặp lại chương trình"}</h3>
      <TestItems items={suggestion.items} />
      {suggestion.canRetake && <Link className={btn} to={`/workout?view=run&plan=${suggestion.planId}&slot=${suggestion.sessionId}&retake`}>Làm lại bài kiểm tra</Link>}
      <Link className={btn} to={suggestion.nextLevel ? "/workout?level=" + suggestion.nextLevel : "/workout"}>Xem đề xuất kế hoạch</Link>
    </article>}
  </div>;
}
function TestItems({ items }: { items: TestItem[] }) {
  return <ul>{items.map(row => <li key={row.key}>{row.name} · {row.variant} · Chỉ tiêu {row.target} {unitName(row.unit)} ·
    {row.measured == null ? " Không đo bởi AI" : ` ${row.measured} đo bởi AI (${row.measured >= row.target ? "Đạt" : "Chưa đạt"})`}
    {row.previousMeasured != null && ` · Lần trước ${row.previousMeasured} ${unitName(row.unit)}`}</li>)}</ul>;
}
