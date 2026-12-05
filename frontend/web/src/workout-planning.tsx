import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { shiftDate as addDays, productRequest } from "./product-api";
import "./workout-planning.css";

const path = "/api/workout/planning";
const action = "nm-button nm-button-outline";
const primary = "nm-button nm-button-primary";
const levels = { BEGINNER: "Beginner · Mới tập", MEDIUM: "Medium · Đã tập một thời gian", ADVANCED: "Advanced · Tập thường xuyên" };
const goals = { FAT_LOSS: "Giảm mỡ", STRENGTH: "Tăng sức mạnh", FLEXIBILITY: "Dẻo dai" };
const lengths = { SHORT: "Ngắn", FULL: "Vừa", LONG: "Dài" };
const days = { MON: "Thứ Hai", TUE: "Thứ Ba", WED: "Thứ Tư", THU: "Thứ Năm", FRI: "Thứ Sáu", SAT: "Thứ Bảy", SUN: "Chủ nhật" };
type Settings = { level: keyof typeof levels; goal: keyof typeof goals; sessionsPerWeek: number; trainingDays: Array<keyof typeof days>;
  length: keyof typeof lengths; reminderTime: string | null; weightKg: number | null; healthAccepted: boolean; version?: number };
type Snapshot = { name: string; exerciseName: string; category: "WARMUP" | "MAIN" | "COOLDOWN"; measurement: "REPS" | "SECONDS" };
type Selection = { exerciseCode: string; variantCode: string; sets: number; target: number; restSeconds: number };
type Item = Selection & { itemKey: string; snapshot: Snapshot };
type Format = "full" | "short";
type Session = { id?: string; sequence: number; week: number; testKind: string | null; title: string; status: string; full: Item[]; short: Item[]; items?: Item[];
  deletedResult?: boolean };
type Ref = { id: string; version: number };
type Plan = Ref & { explanation: string; nextSequence: number; total: number; status: string; track: "FULL_BODY" | "SPLIT" };
type Edit = { type: string; sequence?: number; format?: Format; itemKey?: string; scope?: "ONE" | "REMAINING"; to?: number } & Partial<Selection>;
type Draft = { program: Ref; profileVersion: number | null; replacing: Ref | null; explanation: string; sessions: Session[]; consecutive: boolean };
type SetData = { id?: string; version?: number; copiedFrom?: string | null; name: string; items: Array<Selection & { snapshot?: Snapshot }>; dates: string[] };
type Catalog = { code: string; name: string; category: Snapshot["category"]; variants: Array<Pick<Snapshot, "name" | "measurement"> & { code: string }> };
type Option = { value: string; exerciseCode: string; variantCode: string; snapshot: Snapshot };
type Overview = { profile: Settings | null; plan: Plan | null; sessions: Session[]; history: Plan[]; weekStart: string;
  days: Array<{ date: string; planned: Session | null; completed: Session[]; sets: SetData[] }>;
  today: { date: string; kind: string; next: Session | null; sets: SetData[] }; sets: SetData[];
  account: { weightKg: number | null; goal: { calories_target?: number } | null } };
const initial: Settings = { level: "BEGINNER", goal: "STRENGTH", length: "FULL", sessionsPerWeek: 3,
  trainingDays: ["MON", "WED", "FRI"], reminderTime: null, weightKg: null, healthAccepted: false };
const optionsOf = (catalog: Catalog[]): Option[] => catalog.flatMap(exercise => exercise.variants.map(variant => ({
  value: exercise.code + "/" + variant.code, exerciseCode: exercise.code, variantCode: variant.code,
  snapshot: { exerciseName: exercise.name, name: variant.name, measurement: variant.measurement, category: exercise.category },
})));
const labels = { WARMUP: "Khởi động", MAIN: "Bài chính", COOLDOWN: "Giãn cơ" };
const errorText = (error: unknown) => error instanceof Error ? error.message : "Chưa thể xử lý yêu cầu.";
async function request<T>(suffix: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  return (await productRequest<{ data: T }>(path + suffix, { method, signal, body: body === undefined ? undefined : JSON.stringify(body) }))?.data;
}
function OptionField({ options, value, onChange, label = "Bài và biến thể" }: {
  options: Option[]; value: string; onChange: (option: Option) => void; label?: string;
}) {
  return <label>{label}<select value={value} onChange={event => { const row = options.find(item => item.value === event.target.value); if (row) onChange(row); }}>
    <option value="" disabled>Chọn bài</option>{Object.entries(labels).map(([key, group]) =>
      <optgroup key={key} label={group}>{options.filter(row => row.snapshot.category === key).map(row =>
        <option key={row.value} value={row.value}>{row.snapshot.exerciseName} · {row.snapshot.name}</option>)}</optgroup>)}
  </select></label>;
}
function ItemList({ items }: { items: Item[] }) {
  return <ol>{items.map(item => <li key={item.itemKey}>
    {item.snapshot.exerciseName} · {item.snapshot.name} — {item.sets} hiệp × {item.target} {item.snapshot.measurement === "REPS" ? "lần" : "giây"}, nghỉ {item.restSeconds} giây
  </li>)}</ol>;
}
function SettingsForm({ value, set, overview, next, busy }: {
  value: Settings; set: (next: Settings) => void; overview: Overview; next: () => void; busy: boolean;
}) {
  function update<T extends keyof Settings>(key: T, newValue: Settings[T]) { set({ ...value, [key]: newValue }); }
  const dayKeys = Object.keys(days) as Settings["trainingDays"];
  const consecutive = value.trainingDays.some(day => value.trainingDays.includes(dayKeys[(dayKeys.indexOf(day) + 1) % 7]));
  return <form className="nm-card workout-plan-card workout-plan-form" onSubmit={event => { event.preventDefault(); next(); }}>
    <h2>Cài đặt tập luyện</h2>
    {!overview.profile?.healthAccepted && <>
      <p>Dừng lại nếu thấy đau. Người có bệnh lý nên hỏi ý kiến bác sĩ trước khi tập.</p>
      <label className="workout-plan-check"><input type="checkbox" required checked={value.healthAccepted}
        onChange={event => update("healthAccepted", event.target.checked)} />Tôi đã đọc lưu ý sức khỏe</label>
    </>}
    <div className="workout-plan-grid">
      <label>Mốc<select value={value.level} onChange={event => {
        const level = event.target.value as Settings["level"];
        set({ ...value, level, sessionsPerWeek: level === "BEGINNER" ? Math.min(4, value.sessionsPerWeek) : value.sessionsPerWeek });
      }}>{Object.entries(levels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Mục tiêu<select value={value.goal} onChange={event => update("goal", event.target.value as Settings["goal"])}>
        {Object.entries(goals).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Số buổi mỗi tuần<input type="number" required min={2} max={value.level === "BEGINNER" ? 4 : 5} value={value.sessionsPerWeek}
        onChange={event => update("sessionsPerWeek", Number(event.target.value))} /></label>
      <label>Độ dài buổi<select value={value.length} onChange={event => update("length", event.target.value as Settings["length"])}>
        {Object.entries(lengths).map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label>
      <label>Giờ nhắc<input type="time" value={value.reminderTime ?? ""} onChange={event => update("reminderTime", event.target.value || null)} /></label>
      {overview.account.weightKg == null ? <label>Cân nặng (kg, có thể bỏ qua)<input type="number" min="0.1" max="700" step="0.1"
        value={value.weightKg ?? ""} onChange={event => update("weightKg", event.target.value ? Number(event.target.value) : null)} /></label> :
        <p>Cân nặng từ hồ sơ tài khoản · {overview.account.weightKg} kg</p>}
    </div>
    {overview.account.goal?.calories_target && <p>Mục tiêu năng lượng từ hồ sơ tài khoản · {overview.account.goal.calories_target} kcal/ngày</p>}
    <fieldset><legend>Ngày tập · {value.trainingDays.length}/{value.sessionsPerWeek}</legend><div className="workout-plan-actions">
      {dayKeys.map(day => <label className="workout-plan-check" key={day}><input type="checkbox" checked={value.trainingDays.includes(day)}
        onChange={event => update("trainingDays", event.target.checked ? dayKeys.filter(key => key === day || value.trainingDays.includes(key)) :
          value.trainingDays.filter(key => key !== day))} />{days[day]}</label>)}
    </div></fieldset>
    {consecutive && <p role="status">Bạn đã chọn ngày tập liền nhau. Hãy dành thời gian nghỉ phù hợp.</p>}
    <button className={primary} disabled={busy || value.trainingDays.length !== value.sessionsPerWeek}>{overview.plan?.status === "ACTIVE" ? "Tiếp tục" : "Xem đề xuất"}</button>
  </form>;
}

function SetEditor({ value, set, options, save, cancel, busy }: {
  value: SetData; set: (value: SetData) => void; options: Option[]; save: () => void; cancel: () => void; busy: boolean;
}) {
  const [date, setDate] = useState("");
  const ranks = Object.keys(labels);
  function update(index: number, field: "sets" | "target" | "restSeconds", count: number) {
    set({ ...value, items: value.items.map((item, i) => i === index ? { ...item, [field]: count } : item) });
  }
  function move(index: number, direction: number) {
    const items = value.items.slice();
    [items[index], items[index + direction]] = [items[index + direction], items[index]];
    set({ ...value, items });
  }
  return <form className="nm-card workout-plan-card workout-plan-form" onSubmit={(event: FormEvent) => { event.preventDefault(); save(); }}>
    <h3>{value.id ? "Chỉnh set tập" : "Tạo set tập"}</h3>
    <label>Tên set<input required maxLength={120} value={value.name} onChange={event => set({ ...value, name: event.target.value })} /></label>
    <OptionField value="" options={options} label="Thêm bài vào set" onChange={option => {
      const item = { exerciseCode: option.exerciseCode, variantCode: option.variantCode, sets: 1,
        target: option.snapshot.measurement === "REPS" ? 8 : 20, restSeconds: 20, snapshot: option.snapshot };
      set({ ...value, items: [...value.items, item].sort((a, b) => ranks.indexOf(a.snapshot!.category) - ranks.indexOf(b.snapshot!.category)) });
    }} />
    {value.items.map((item, index) => <fieldset key={index}>
      <legend>{item.snapshot?.exerciseName} · {item.snapshot?.name}</legend>
      <OptionField label="Đổi bài hoặc biến thể" options={options.filter(option => option.snapshot.category === item.snapshot?.category)}
        value="" onChange={option => {
          const replacement = { ...item, exerciseCode: option.exerciseCode, variantCode: option.variantCode, snapshot: option.snapshot,
            target: option.snapshot.measurement === item.snapshot?.measurement ? item.target : option.snapshot.measurement === "REPS" ? 8 : 20 };
          set({ ...value, items: value.items.map((entry, i) => i === index ? replacement : entry) });
        }} />
      <div className="workout-plan-grid">
        <label>Hiệp<input type="number" required min="1" max="10" value={item.sets} onChange={event => update(index, "sets", event.target.valueAsNumber)} /></label>
        <label>{item.snapshot?.measurement === "SECONDS" ? "Giây" : "Lần"}<input type="number" required value={item.target}
          min={item.snapshot?.measurement === "SECONDS" ? 5 : 1} max={item.snapshot?.measurement === "SECONDS" ? 300 : 100}
          onChange={event => update(index, "target", event.target.valueAsNumber)} /></label>
        <label>Nghỉ (giây)<input type="number" required min="0" max="300" value={item.restSeconds}
          onChange={event => update(index, "restSeconds", event.target.valueAsNumber)} /></label>
      </div>
      <div className="workout-plan-actions">
        <button type="button" className={action} disabled={index === 0 || value.items[index - 1].snapshot?.category !== item.snapshot?.category}
          onClick={() => move(index, -1)}>Dời lên</button>
        <button type="button" className={action} disabled={index === value.items.length - 1 || value.items[index + 1].snapshot?.category !== item.snapshot?.category}
          onClick={() => move(index, 1)}>Dời xuống</button>
        <button type="button" className={action} onClick={() => set({ ...value, items: value.items.filter((_, i) => i !== index) })}>Bỏ bài</button>
      </div>
    </fieldset>)}
    <label>Ngày xếp set<input type="date" value={date} onChange={event => setDate(event.target.value)} /></label>
    <button type="button" className={action} disabled={!date || value.dates.includes(date)}
      onClick={() => { set({ ...value, dates: [...value.dates, date].sort() }); setDate(""); }}>Thêm ngày</button>
    {value.dates.map(day => <button key={day} type="button" className={action} onClick={() => set({ ...value, dates: value.dates.filter(value => value !== day) })}>
      Bỏ ngày {day}</button>)}
    <div className="workout-plan-actions"><button className={primary} disabled={busy || !value.items.some(item => item.snapshot?.category === "MAIN")}>Lưu set</button>
      <button type="button" className={action} onClick={cancel}>Hủy</button></div>
  </form>;
}

export function WorkoutPlanning() {
  const [query] = useSearchParams();
  const suggestedLevel = query.get("level");
  const [week, setWeek] = useState("");
  const [view, setView] = useState<"home" | "settings" | "preview" | "sets" | "history">("home");
  const [overview, setOverview] = useState<Overview>();
  const [draft, setDraft] = useState<Draft>();
  const [edits, setEdits] = useState<Edit[]>([]);
  const [settings, setSettings] = useState<Settings>(initial);
  const [options, setOptions] = useState<Option[]>([]);
  const [selected, setSelected] = useState(1);
  const [setForm, setSetForm] = useState<SetData>();
  const [historic, setHistoric] = useState<{ plan: Plan; sessions: Session[] }>();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const requestId = useRef<string | null>(null);
  const weekQuery = week ? "?week=" + week : "";
  const refresh = async () => setOverview(await request<Overview>(weekQuery));

  useEffect(() => {
    const controller = new AbortController();
    request<Overview>(weekQuery, "GET", undefined, controller.signal)
      .then(setOverview).catch(error => { if (!controller.signal.aborted) setMessage(errorText(error)); });
    return () => controller.abort();
  }, [weekQuery]);
  useEffect(() => {
    const controller = new AbortController();
    productRequest<{ data: Catalog[] }>("/api/workout/library/exercises", { signal: controller.signal })
      .then(result => setOptions(optionsOf(result.data))).catch(error => { if (!controller.signal.aborted) setMessage(errorText(error)); });
    return () => controller.abort();
  }, []);

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setMessage(""); setBusy(true);
    try { await work(); } catch (error) { setMessage(errorText(error)); } finally { setBusy(false); }
  }
  function openSettings() {
    const preset = overview?.profile ?? initial;
    setSettings(suggestedLevel && Object.hasOwn(levels, suggestedLevel) ? { ...preset, level: suggestedLevel as Settings["level"] } : preset);
    setView("settings"); setEdits([]); setMessage(""); requestId.current = null;
  }
  function proceed() {
    if (!overview) return;
    const previous = overview.profile;
    const active = overview.plan?.status === "ACTIVE";
    const next = { ...settings, weightKg: overview.account.weightKg == null ? settings.weightKg : null };
    const sameTrack = (previous && previous.sessionsPerWeek <= 3) === (settings.sessionsPerWeek <= 3);
    void run(async () => {
      if (active && previous?.level === settings.level && previous.goal === settings.goal && sameTrack) {
        await request("/profile", "PUT", { settings: next, version: previous.version });
        await refresh(); setView("home"); return;
      }
      setSettings(next);
      setDraft(await request<Draft>("/preview", "POST", { settings: next }));
      setSelected(1); setEdits([]); requestId.current = null; setView("preview");
    });
  }
  function apply(edit: Edit) {
    if (!overview) return;
    void run(async () => {
      if (view === "preview" && draft) {
        const next = [...edits, edit];
        setDraft(await request<Draft>("/preview", "POST", { settings, edits: next, program: draft.program }));
        setEdits(next); requestId.current = null;
      } else if (overview.plan) {
        await request("/plans/" + overview.plan.id, "PATCH", { version: overview.plan.version, edits: [edit] });
        await refresh();
      }
    });
  }
  function confirmStart() {
    if (!draft) return;
    if (draft.replacing && !window.confirm("Bắt đầu kế hoạch mới từ buổi 1? Kế hoạch hiện tại chuyển vào lịch sử.")) return;
    requestId.current ??= crypto.randomUUID();
    void run(async () => {
      await request("/plans", "POST", { settings, edits, program: draft.program, profileVersion: draft.profileVersion,
        replacing: draft.replacing, confirmReplace: !!draft.replacing, requestId: requestId.current });
      await refresh(); setDraft(undefined); setView("home"); setSelected(1);
    });
  }
  function copySet(session: Session, items: Item[]) {
    setSetForm({ name: session.title, copiedFrom: session.id, items, dates: [] });
    setView("sets");
  }
  if (!overview) return <section><h1>Lập kế hoạch tập luyện</h1>{message ? <p role="alert">{message}</p> :
    <p role="status">Đang tải kế hoạch…</p>}{message && <button className={action} onClick={() => void run(refresh)}>Thử lại</button>}</section>;
  const chosen = (view === "preview" ? draft?.sessions : view === "history" ? historic?.sessions : overview.sessions)
    ?.find(session => session.sequence === selected);
  const selectable = view === "preview" ? draft?.sessions ?? [] : view === "history" ? historic?.sessions ?? [] : overview.sessions;
  const current = overview;
  function renderSessions() {
    if (selectable.length === 0) return null;
    return <section className="nm-card workout-plan-card workout-plan-form">
      <label>Buổi trong kế hoạch<select value={selected} onChange={event => setSelected(Number(event.target.value))}>
        {selectable.map(session => <option key={session.sequence} value={session.sequence}>
          Tuần {session.week} · Buổi {session.sequence} · {session.testKind ? "Kiểm tra" : session.title}
        </option>)}
      </select></label>
      {chosen && <SessionEditor key={(view === "history" ? historic?.plan.id : current.plan?.id ?? "draft") + ":" + chosen.sequence}
        session={chosen} options={options} editable={view === "preview" || view === "home" && current.plan?.status === "ACTIVE"}
        apply={apply} copy={view !== "preview" ? items => copySet(chosen, items) : undefined}
        initialFormat={(view === "preview" ? settings.length : current.profile?.length) === "SHORT" ? "short" : "full"} />}
    </section>;
  }
  return <div className="workout-planning">
    <div className="nm-title"><div><h1>Lập kế hoạch tập luyện</h1></div></div>
    <nav aria-label="Kế hoạch tập luyện" className="workout-plan-actions">
      <button className={view === "home" ? primary : action} onClick={() => setView("home")}>Lịch tập</button>
      <button className={view === "settings" ? primary : action} onClick={openSettings}>Cài đặt tập luyện</button>
      <button className={view === "sets" ? primary : action} onClick={() => setView("sets")}>Set của tôi</button>
      <button className={view === "history" ? primary : action} onClick={() => { setHistoric(undefined); setView("history"); }}>Lịch sử kế hoạch</button>
    </nav>
    {message && <p role="alert">{message} <button className={action} onClick={() => void run(refresh)}>Tải lại</button></p>}
    <fieldset className="workout-plan-layout" disabled={busy}>
      {view === "settings" && <SettingsForm value={settings} set={setSettings} overview={overview} next={proceed} busy={busy} />}
      {view === "preview" && draft && <>
        <section className="nm-card workout-plan-card workout-plan-form"><h2>Đề xuất kế hoạch</h2><p>{draft.explanation}</p>
          {draft.replacing && <p>Kế hoạch hiện tại vẫn hiệu lực đến khi bạn xác nhận.</p>}
          <div className="workout-plan-actions"><button className={primary} onClick={confirmStart}>Bắt đầu kế hoạch</button>
            <button className={action} onClick={() => apply({ type: "restore" })}>Khôi phục theo đề xuất</button>
            <button className={action} onClick={() => setView("settings")}>Sửa lựa chọn</button></div>
        </section>{renderSessions()}
      </>}
      {view === "home" && <>
        <section className="nm-card workout-plan-card workout-plan-form"><h2>Buổi hôm nay</h2>
          {overview.today.kind === "REST" && <p>Hôm nay nghỉ. Bạn có thể xem buổi kế tiếp để tập sớm.</p>}
          {overview.today.kind === "TRAINED" && <p>Đã tập một buổi kế hoạch hôm nay.</p>}
          {overview.today.kind === "COMPLETED" && <p>Đã hoàn thành kế hoạch.</p>}
          {overview.today.next && <>
            <h3>Buổi {overview.today.next.sequence} · {overview.today.next.title}</h3>
            <ItemList items={overview.today.next.items ?? []} />
            {overview.plan?.status === "ACTIVE" && overview.today.kind !== "TRAINED" &&
              <Link className={primary} to={"/workout?view=run&plan=" + overview.plan.id + "&slot=" + overview.today.next.id}>
                {overview.today.kind === "REST" ? "Tập sớm" : "Tập buổi này"}
              </Link>}
            <button className={action} onClick={() => setSelected(overview.today.next!.sequence)}>
              {overview.today.kind === "REST" ? "Xem buổi tập sớm" : "Xem chi tiết buổi"}
            </button>
          </>}
          {overview.today.sets.map(set => <Link className={action} key={set.id} to={"/workout?view=run&set=" + set.id}>Tập thêm · {set.name}</Link>)}
          {!overview.plan && <button className={primary} onClick={openSettings}>Lập kế hoạch</button>}
          {overview.plan?.status === "COMPLETED" && <button className={primary} onClick={openSettings}>Lập kế hoạch mới</button>}
        </section>
        {overview.plan && <p>Lịch hiện tại {overview.profile?.sessionsPerWeek} buổi/tuần · {overview.plan.total} buổi {overview.plan.track === "FULL_BODY"
          ? "toàn thân" : "luân phiên trên/dưới"} · Tiến độ {Math.min(overview.plan.total, overview.plan.nextSequence - 1)}/{overview.plan.total}</p>}
        <section className="nm-card workout-plan-card workout-plan-form"><h2>Lịch tuần</h2>
          <div className="workout-plan-actions">
            <button className={action} onClick={() => setWeek(addDays(overview.weekStart, -7))}>Tuần trước</button>
            <button className={action} onClick={() => setWeek("")}>Tuần này</button>
            <button className={action} onClick={() => setWeek(addDays(overview.weekStart, 7))}>Tuần sau</button>
          </div>
          <div className="workout-plan-calendar">{overview.days.map(day => <article key={day.date}><strong>{day.date}</strong>
            {day.completed.map(session => <p key={session.sequence}>Buổi {session.sequence} · {session.deletedResult ? "Kết quả đã xóa" :
              session.status === "PARTIAL" ? "Một phần" : "Đã xong"}</p>)}
            {day.planned && <button className={action} onClick={() => setSelected(day.planned!.sequence)}>Buổi {day.planned.sequence} · {day.planned.title}</button>}
            {day.sets.map(set => <p key={set.id}>Set · {set.name}</p>)}
            {!day.planned && !day.completed.length && !day.sets.length && <p>—</p>}
          </article>)}</div>
        </section>
        {overview.plan?.status === "ACTIVE" && <button className={action} onClick={() => {
          if (window.confirm("Khôi phục các buổi chưa tập theo đề xuất ban đầu?")) apply({ type: "restore" });
        }}>Khôi phục kế hoạch theo đề xuất</button>}
        {renderSessions()}
      </>}
      {view === "sets" && <>
        <button className={primary} onClick={() => setSetForm({ name: "", items: [], dates: [] })}>Tạo set</button>
        {overview.sets.length === 0 && <p>Chưa có set tập tự tạo.</p>}
        {overview.sets.map(set => <section className="nm-card workout-plan-card" key={set.id}>
          <h3>{set.name}</h3><p>{set.items.length} bài{set.dates.length > 0 && " · " + set.dates.join(", ")}</p>
          <details><summary>Xem bài trong set</summary><ol>{set.items.map((item, index) => <li key={index}>
            {item.snapshot?.exerciseName} · {item.snapshot?.name} — {item.sets} hiệp × {item.target} {item.snapshot?.measurement === "SECONDS" ? "giây" : "lần"}
          </li>)}</ol></details>
          <div className="workout-plan-actions"><Link className={primary} to={"/workout?view=run&set=" + set.id}>Tập set này</Link>
            <button className={action} onClick={() => setSetForm(set)}>Sửa hoặc xếp ngày</button>
            <button className={action} onClick={() => { if (window.confirm("Xóa set này?")) void run(async () => {
              await request("/sets/" + set.id + "?version=" + set.version, "DELETE"); setSetForm(undefined); await refresh();
            }); }}>Xóa set</button></div>
        </section>)}
        {setForm && <SetEditor key={setForm.id ?? "new"} value={setForm} set={setSetForm} options={options} busy={busy}
          cancel={() => setSetForm(undefined)} save={() => void run(async () => {
            await request("/sets" + (setForm.id ? "/" + setForm.id : ""), setForm.id ? "PUT" : "POST", setForm);
            setSetForm(undefined); await refresh();
          })} />}
      </>}
      {view === "history" && <>
        {overview.history.length === 0 && <p>Chưa có kế hoạch đã lưu.</p>}
        {overview.history.map(plan => <button className={action} key={plan.id} onClick={() => void run(async () => {
          setHistoric(await request("/plans/" + plan.id)); setSelected(1);
        })}>{plan.explanation} · {plan.status === "ACTIVE" ? "Đang hiệu lực" : plan.status === "COMPLETED" ? "Hoàn thành" : "Đã thay"}</button>)}
        {renderSessions()}
      </>}
    </fieldset>
  </div>;
}

function SessionEditor({ session, options, editable, apply, copy, initialFormat }: {
  session: Session; options: Option[]; editable: boolean; apply: (edit: Edit) => void; copy?: (items: Item[]) => void; initialFormat: Format;
}) {
  const [format, setFormat] = useState<Format>(session.testKind ? "full" : initialFormat);
  const [selected, setSelected] = useState("");
  const [scope, setScope] = useState<"ONE" | "REMAINING">("ONE");
  const [values, setValues] = useState({ sets: 1, target: 8, restSeconds: 20 });
  const items = session[format];
  const item = items.find(row => row.itemKey === selected);
  const base = { sequence: session.sequence, format, itemKey: selected, scope };
  const index = item ? items.indexOf(item) : -1;
  return <div className="workout-plan-form">
    <h3>Buổi {session.sequence} · {session.title}</h3>
    {session.testKind ? <p>Buổi kiểm tra · dùng bản đầy đủ</p> : <label>Bản tập<select value={format}
      onChange={event => { setFormat(event.target.value as Format); setSelected(""); }}>
      <option value="full">Đầy đủ</option><option value="short">Ngắn</option>
    </select></label>}
    <ItemList items={items} />
    {copy && <button className={action} onClick={() => copy(items)}>Sao chép thành set</button>}
    {editable && !session.testKind && session.status === "PENDING" && <>
      <div className="workout-plan-grid">
        <label>Chọn bài cần sửa<select value={selected} onChange={event => {
          const row = items.find(entry => entry.itemKey === event.target.value);
          if (row) { setSelected(row.itemKey); setValues({ sets: row.sets, target: row.target, restSeconds: row.restSeconds }); }
        }}><option value="">Chọn bài</option>{items.map((entry, i) => <option key={entry.itemKey} value={entry.itemKey}>{i + 1}. {entry.snapshot.name}</option>)}</select></label>
        <label>Phạm vi<select value={scope} onChange={event => setScope(event.target.value as typeof scope)}>
          <option value="ONE">Chỉ buổi này</option><option value="REMAINING">Tất cả buổi còn lại có bài này</option></select></label>
      </div>
      {item && <>
        <OptionField label="Đổi bài hoặc biến thể cùng nhóm" options={options.filter(option => option.snapshot.category === item.snapshot.category)}
          value="" onChange={option => apply({ ...base, type: "replace", exerciseCode: option.exerciseCode, variantCode: option.variantCode })} />
        <form onSubmit={event => { event.preventDefault(); apply({ ...base, ...values, type: "values" }); }}>
          <div className="workout-plan-grid">
            <label>Hiệp<input required type="number" min="1" max="10" value={values.sets} onChange={event => setValues({ ...values, sets: event.target.valueAsNumber })} /></label>
            <label>Mục tiêu ({item.snapshot.measurement === "REPS" ? "lần" : "giây"})<input required type="number"
              min={item.snapshot.measurement === "REPS" ? 1 : 5} max={item.snapshot.measurement === "REPS" ? 100 : 300}
              value={values.target} onChange={event => setValues({ ...values, target: event.target.valueAsNumber })} /></label>
            <label>Nghỉ (giây)<input required type="number" min="0" max="300" value={values.restSeconds}
              onChange={event => setValues({ ...values, restSeconds: event.target.valueAsNumber })} /></label>
          </div>
          <button className={action}>Áp dụng chỉ tiêu</button>
        </form>
        <div className="workout-plan-actions">
          <button className={action} onClick={() => { apply({ ...base, type: "remove" }); setSelected(""); }}>Bỏ bài</button>
          <button className={action} disabled={index <= 0 || items[index - 1].snapshot.category !== item.snapshot.category}
            onClick={() => apply({ ...base, type: "move", to: index - 1 })}>Dời lên</button>
          <button className={action} disabled={index >= items.length - 1 || items[index + 1].snapshot.category !== item.snapshot.category}
            onClick={() => apply({ ...base, type: "move", to: index + 1 })}>Dời xuống</button>
        </div>
      </>}
      <OptionField label="Thêm bài" options={options} value="" onChange={option => apply({ ...base, type: "add",
        itemKey: crypto.randomUUID(), exerciseCode: option.exerciseCode, variantCode: option.variantCode, sets: 1,
        target: option.snapshot.measurement === "REPS" ? 8 : 20, restSeconds: 20 })} />
      <button className={action} onClick={() => { apply({ type: "restore", sequence: session.sequence }); setSelected(""); }}>Khôi phục buổi theo đề xuất</button>
    </>}
  </div>;
}
