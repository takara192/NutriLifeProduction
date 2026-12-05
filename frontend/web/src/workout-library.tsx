import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import type { FormEvent } from "react";
import { productRequest } from "./product-api";
import "./workout-library.css";

const api = "/api/workout/library";
const button = "nm-button nm-button-outline";
const primary = "nm-button nm-button-primary";
const categories = { WARMUP: "Khởi động", MAIN: "Bài chính", COOLDOWN: "Giãn cơ" };
const levels = { BEGINNER: "Beginner", MEDIUM: "Medium", ADVANCED: "Advanced" };
const goals = { FAT_LOSS: "Giảm mỡ", STRENGTH: "Tăng sức mạnh", FLEXIBILITY: "Dẻo dai" };
type Media = { source: string; publisher: string; clip?: string; video?: string; start?: number; end?: number };
type Variant = {
  code: string; name: string; active: boolean; difficulty: number; measurement: "REPS" | "SECONDS";
  counting: "TOTAL" | "PER_SIDE"; equipment: string; instructions: string; commonMistakes: string; tempoSeconds: number | null;
  met: number | null; aiPlanned: boolean; cameraAngle: "SIDE" | "FRONT" | null; media: Media[];
};
type Exercise = { code: string; name: string; category: keyof typeof categories; muscles: string; active: boolean; revision?: number; variants: Variant[] };
type Item = { exerciseCode: string; variantCode: string; sets: number; target: number; restSeconds: number; snapshot?: Variant & { exerciseName: string } };
type Session = { title: string; minutes: number; full: Item[]; short: Item[] };
type Track = "fullBody" | "split";
type Week = Record<Track, Session[]>;
type Content = { title: string; weeks: Week[]; assessment: Session | null };
type Version = { id: string; version: number; revision: number; publishedAt: string | null; content: Content };
type Program = { id: string; level: keyof typeof levels; goal: keyof typeof goals; title: string; currentVersion: number | null; draftVersion: number | null; assignable: boolean };

async function request<T>(path: string, options?: RequestInit) {
  const endpoint = path.startsWith("/admin/") ? "/api/admin/workout" + path.slice("/admin".length) : api + path;
  return (await productRequest<{ data: T }>(endpoint, options)).data;
}
function write(method: string, data: unknown): RequestInit {
  return { method, body: JSON.stringify(data) };
}
function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : "Không thể tải dữ liệu.";
}
const newVariant = (difficulty = 1): Variant => ({
  code: "", name: "", active: true, difficulty, measurement: "REPS", counting: "TOTAL",
  equipment: "", instructions: "", commonMistakes: "", tempoSeconds: 3, met: null,
  aiPlanned: false, cameraAngle: null, media: [{ source: "", publisher: "", clip: "" }],
});
const newExercise = (): Exercise => ({ code: "", name: "", category: "MAIN", muscles: "", active: true, variants: [newVariant()] });
const newSession = (): Session => ({ title: "Buổi mới", minutes: 15, full: [], short: [] });

function DemoVideo({ media, title }: { media: Media; title: string }) {
  const [failed, setFailed] = useState(false);
  const next = media.clip ? "/workout-media/" + encodeURIComponent(media.clip) : media.video;
  const directVideo = next && (media.clip || /\.(mp4|webm)(?:$|\?)/i.test(next));
  let embed: string | undefined;
  if (next && !directVideo) {
    const url = new URL(next);
    const id = url.hostname === "youtu.be" ? url.pathname.slice(1) :
      ["www.youtube.com", "youtube.com"].includes(url.hostname) ? url.searchParams.get("v") ?? url.pathname.split("/")[2] : null;
    if (id && /^[\w-]{11}$/.test(id)) embed = "https://www.youtube-nocookie.com/embed/" + id +
      "?start=" + media.start + "&end=" + media.end + "&rel=0";
  }
  return <figure className="workout-library-media">
    {directVideo && !failed && <video aria-label={title} controls playsInline preload="metadata"
      src={media.clip ? next : next + "#t=" + media.start + "," + media.end}
      onError={() => setFailed(true)}
      onTimeUpdate={event => {
        if (!media.clip && media.end !== undefined && event.currentTarget.currentTime >= media.end) event.currentTarget.pause();
      }} />}
    {embed && <iframe src={embed} title={title} allowFullScreen loading="lazy" referrerPolicy="strict-origin-when-cross-origin" />}
    {failed && <p role="status">Không tải được đoạn minh họa.</p>}
    <figcaption><a href={media.source} target="_blank" rel="noreferrer">Nguồn video · {media.publisher}</a></figcaption>
  </figure>;
}

function Catalog({ entries }: { entries: Exercise[] }) {
  const [group, setGroup] = useState<"" | keyof typeof categories>("");
  const [selected, setSelected] = useState("");
  const entry = entries.find(item => item.code === selected);
  const [variantCode, setVariantCode] = useState("");
  const variant = entry?.variants.find(item => item.code === variantCode) ?? entry?.variants[0];
  return <div className="workout-library-columns">
    <section className="nm-card workout-library-list">
      <label>Nhóm bài<select value={group} onChange={event => { setGroup(event.target.value as typeof group); setSelected(""); }}>
        <option value="">Tất cả</option>{Object.entries(categories).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
      </select></label>
      {entries.filter(item => !group || item.category === group).map(item =>
        <button key={item.code} className={button} aria-pressed={selected === item.code} onClick={() => { setSelected(item.code); setVariantCode(""); }}>
          {item.name}
        </button>)}
      {entries.length === 0 && <p>Thư viện chưa có bài tập.</p>}
    </section>
    {entry && variant && <section className="nm-card workout-library-content">
      <p className="workout-library-category">{categories[entry.category]} · {entry.muscles}</p><h2>{entry.name}</h2>
      {entry.variants.length > 1 && <label>Biến thể<select value={variant.code} onChange={event => setVariantCode(event.target.value)}>
        {entry.variants.map(item => <option key={item.code} value={item.code}>{item.name}</option>)}
      </select></label>}
      {variant.equipment && <p>Vật hỗ trợ · {variant.equipment}</p>}
      <p>{variant.instructions}</p>
      {variant.commonMistakes && <p>Lỗi thường gặp · {variant.commonMistakes}</p>}
      <p>{variant.measurement === "SECONDS" ? "Tính theo giây" : "Tính theo lần"}{variant.cameraAngle && " · Góc máy " + (variant.cameraAngle === "SIDE" ? "ngang" : "chính diện")}</p>
      {variant.media.map((media, index) => <DemoVideo key={variant.code + ":" + index} title={variant.name + " – minh họa " + (index + 1)} media={media} />)}
    </section>}
  </div>;
}

function SessionItems({ items, options, readOnly, change }: {
  items: Item[]; options: { key: string; exercise: Exercise; variant: Variant }[]; readOnly: boolean; change: (items: Item[]) => void;
}) {
  const update = (index: number, patch: Partial<Item>) => change(items.map((item, i) => i === index ? { ...item, ...patch } : item));
  function move(index: number, direction: number) {
    const next = items.slice();
    const [item] = next.splice(index, 1);
    next.splice(index + direction, 0, item);
    change(next);
  }
  return <div className="workout-library-items">
    {items.map((item, index) => {
      const key = item.exerciseCode + "/" + item.variantCode;
      const option = options.find(row => row.key === key);
      const unit = (item.snapshot ?? option?.variant)?.measurement === "SECONDS" ? "giây" : "lần";
      return <fieldset key={index} className="workout-library-item" disabled={readOnly}>
        <legend>Bài {index + 1}</legend>
        {readOnly ? <p>{item.snapshot ? item.snapshot.exerciseName + " · " + item.snapshot.name : key}</p> :
          <label>Biến thể<select aria-label={"Biến thể bài " + (index + 1)} value={key} onChange={event => {
            const chosen = options.find(row => row.key === event.target.value);
            if (chosen) update(index, { exerciseCode: chosen.exercise.code, variantCode: chosen.variant.code });
          }}>
            {!option && <option value={key}>{key} · Ngừng dùng</option>}
            {Object.entries(categories).map(([category, label]) => <optgroup key={category} label={label}>
              {options.filter(row => row.exercise.category === category).map(row => <option key={row.key} value={row.key}>{row.exercise.name} · {row.variant.name}</option>)}
            </optgroup>)}
          </select></label>}
        <div className="workout-library-fields">
          <label>Hiệp<input type="number" min="1" max="20" value={item.sets} onChange={event => update(index, { sets: event.target.valueAsNumber })} /></label>
          <label>Mục tiêu ({unit})<input type="number" min="1" max={unit === "lần" ? 300 : 1800} value={item.target} onChange={event => update(index, { target: event.target.valueAsNumber })} /></label>
          <label>Nghỉ (giây)<input type="number" min="0" max="600" value={item.restSeconds} onChange={event => update(index, { restSeconds: event.target.valueAsNumber })} /></label>
        </div>
        {!readOnly && <div className="workout-library-actions">
          <button className={button} type="button" disabled={index === 0} onClick={() => move(index, -1)}>Lên</button>
          <button className={button} type="button" disabled={index === items.length - 1} onClick={() => move(index, 1)}>Xuống</button>
          <button className={button} type="button" onClick={() => change(items.filter((_, i) => i !== index))}>Bỏ bài</button>
        </div>}
      </fieldset>;
    })}
    {!readOnly && options.length > 0 && items.length < 32 && <button className={button} type="button" onClick={() =>
      change([...items, { exerciseCode: options[0].exercise.code, variantCode: options[0].variant.code, sets: 1, target: 15, restSeconds: 0 }])}>Thêm bài</button>}
  </div>;
}

function ProgramAdmin({ entries }: { entries: Exercise[] }) {
  const [programs, setPrograms] = useState<Program[]>([]);
  const [level, setLevel] = useState<keyof typeof levels>("BEGINNER");
  const [goal, setGoal] = useState<keyof typeof goals>("FAT_LOSS");
  const [version, setVersion] = useState<Version | null>(null);
  const [weekNo, setWeekNo] = useState(0);
  const [track, setTrack] = useState<Track>("fullBody");
  const [index, setIndex] = useState(0);
  const [format, setFormat] = useState<"full" | "short">("full");
  const [busy, setBusy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [reason, setReason] = useState("");
  useEffect(() => {
    const controller = new AbortController();
    request<Program[]>("/admin/programs", { signal: controller.signal }).then(setPrograms)
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    return () => controller.abort();
  }, []);

  const selectedProgram = programs.find(item => item.level === level && item.goal === goal);
  const options = entries.filter(e => e.active).flatMap(exercise => exercise.variants.filter(v => v.active)
    .map(variant => ({ key: exercise.code + "/" + variant.code, exercise, variant })));
  const editingAssessment = weekNo === 4;
  const sessions = version?.content.weeks[weekNo]?.[track] ?? [];
  const session = editingAssessment ? version?.content.assessment : sessions[index];
  const readOnly = !!version?.publishedAt;
  const canLeave = () => !dirty || window.confirm("Bỏ thay đổi chưa lưu?");
  const versionPath = (id: string, number: number) => "/admin/programs/" + id + "/versions/" + number;
  async function run(action: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await action(); } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  function opened(result: Version) {
    setVersion(result); setDirty(false);
  }
  function setContent(content: Content) {
    setVersion(current => current && { ...current, content }); setDirty(true);
  }
  function changeSession(value: Session) {
    if (!version) return;
    const content = version.content;
    if (editingAssessment) setContent({ ...content, assessment: value });
    else setContent({ ...content, weeks: content.weeks.map((week, i) => i !== weekNo ? week : {
      ...week, [track]: sessions.map((row, position) => position === index ? value : row),
    }) });
  }
  function changeSessions(next: Session[]) {
    if (!version) return;
    setContent({ ...version.content, weeks: version.content.weeks.map((week, i) => i === weekNo ? { ...week, [track]: next } : week) });
  }
  async function save(publish: boolean) {
    if (!version) return;
    if (publish && !window.confirm("Công bố phiên bản này cho các lượt gán mới?")) return;
    await run(async () => {
      const path = versionPath(version.id, version.version);
      const saved = dirty ? await request<Version>(path, write("PUT", { content: version.content, revision: version.revision, reason })) : version;
      opened(saved);
      if (publish) opened(await request<Version>(path + "/publish", write("POST", { revision: saved.revision, reason })));
      setPrograms(await request<Program[]>("/admin/programs"));
      setMessage(publish ? "Đã công bố phiên bản." : "Đã lưu bản nháp.");
    });
  }
  return <section className="nm-card workout-library-content workout-library-form">
    <fieldset disabled={busy}>
      <div className="workout-library-fields">
        <label>Mốc<select value={level} onChange={event => {
          if (canLeave()) { setLevel(event.target.value as typeof level); setVersion(null); setDirty(false); }
        }}>{Object.entries(levels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
        <label>Mục tiêu<select value={goal} onChange={event => {
          if (canLeave()) { setGoal(event.target.value as typeof goal); setVersion(null); setDirty(false); }
        }}>{Object.entries(goals).map(([key, value]) => <option key={key} value={key}>{value}</option>)}</select></label>
      </div>
      <label>Lý do thay đổi<input value={reason} minLength={5} maxLength={500} onChange={event => setReason(event.target.value)} /></label>
      <div className="workout-library-actions">
        <button className={primary} type="button" disabled={!selectedProgram?.draftVersion && reason.trim().length < 5} onClick={() => canLeave() && void run(async () => {
          const present = selectedProgram?.draftVersion;
          opened(present
            ? await request<Version>(versionPath(selectedProgram.id, present))
            : await request<Version>("/admin/programs/draft", write("POST", { level, goal, reason })));
          setPrograms(await request<Program[]>("/admin/programs"));
        })}>{selectedProgram?.draftVersion ? "Mở bản nháp" : "Tạo bản nháp"}</button>
        {selectedProgram?.currentVersion && <button className={button} type="button" onClick={() => canLeave() && void run(async () => {
          opened(await request<Version>(versionPath(selectedProgram.id, selectedProgram.currentVersion!)));
        })}>Xem bản hiện hành</button>}
      </div>
      {selectedProgram?.currentVersion && <p>{selectedProgram.assignable ? "Đủ điều kiện gán mới" : "Tạm dừng gán mới · Có biến thể đã ngừng dùng"}</p>}
      {version && <>
        <p>Phiên bản {version.version} · {readOnly ? "Đã công bố" : dirty ? "Chưa lưu thay đổi" : "Bản nháp"}</p>
        {readOnly && (selectedProgram?.currentVersion ?? version.version) > 1 && <label>Đọc lại phiên bản<select value={version.version}
          onChange={event => { const number = Number(event.target.value); void run(async () => opened(await request<Version>(versionPath(version.id, number)))); }}>
          {Array.from({ length: selectedProgram?.currentVersion ?? version.version }, (_, i) => <option key={i} value={i + 1}>{i + 1}</option>)}
        </select></label>}
        <label>Tên chương trình<input disabled={readOnly} value={version.content.title} onChange={event => setContent({ ...version.content, title: event.target.value })} /></label>
        <div className="workout-library-fields">
          <label>Tuần<select value={weekNo} onChange={event => { setWeekNo(Number(event.target.value)); setIndex(0); }}>
            {[1, 2, 3, 4].map((week, i) => <option key={week} value={i}>Tuần {week}</option>)}<option value={4}>Buổi kiểm tra cuối tuần 4</option>
          </select></label>
          {!editingAssessment && <label>Nhóm lịch<select value={track} onChange={event => { setTrack(event.target.value as Track); setIndex(0); }}>
            <option value="fullBody">Toàn thân · 2–3 buổi</option><option value="split">Trên/dưới · 4–5 buổi</option>
          </select></label>}
          {!editingAssessment && sessions.length > 0 && <label>Buổi<select value={index} onChange={event => setIndex(Number(event.target.value))}>
            {sessions.map((value, i) => <option key={i} value={i}>{i + 1}. {value.title}</option>)}
          </select></label>}
        </div>
        {!readOnly && <div className="workout-library-actions">
          {!editingAssessment && sessions.length < ((track === "fullBody" ? 3 : 5) - (weekNo === 3 ? 1 : 0)) &&
            <button className={button} type="button" onClick={() => { changeSessions([...sessions, newSession()]); setIndex(sessions.length); }}>Thêm buổi</button>}
          {!editingAssessment && session && <button className={button} type="button" onClick={() => {
            changeSessions(sessions.filter((_, i) => i !== index)); setIndex(Math.max(0, index - 1));
          }}>Bỏ buổi</button>}
          {!editingAssessment && session && index > 0 && <button className={button} type="button" onClick={() => {
            const next = sessions.slice();
            [next[index - 1], next[index]] = [next[index], next[index - 1]];
            changeSessions(next); setIndex(index - 1);
          }}>Dời buổi lên</button>}
          {editingAssessment && !session && <button className={button} type="button" onClick={() => changeSession({ ...newSession(), title: "Buổi kiểm tra" })}>Tạo buổi kiểm tra</button>}
        </div>}
        {session && <>
          <label>Tên buổi<input disabled={readOnly} value={session.title} onChange={event => changeSession({ ...session, title: event.target.value })} /></label>
          <label>Phút dự kiến bản đầy đủ<input disabled={readOnly} type="number" min="1" max="120" value={session.minutes} onChange={event => changeSession({ ...session, minutes: event.target.valueAsNumber })} /></label>
          {!editingAssessment && <label>Bản tập<select value={format} onChange={event => setFormat(event.target.value as typeof format)}>
            <option value="full">Đầy đủ</option><option value="short">Ngắn · khoảng 10 phút</option>
          </select></label>}
          <SessionItems items={session[editingAssessment ? "full" : format]} options={options} readOnly={readOnly}
            change={items => changeSession({ ...session, [editingAssessment ? "full" : format]: items })} />
        </>}
        {!readOnly && <div className="workout-library-actions">
          <button className={button} type="button" disabled={!dirty || reason.trim().length < 5} onClick={() => void save(false)}>Lưu nháp</button>
          <button className={primary} type="button" disabled={reason.trim().length < 5} onClick={() => void save(true)}>Công bố</button>
        </div>}
      </>}
    </fieldset>
    {message && <p role="status">{message}</p>}
  </section>;
}

function ExerciseAdmin({ entries, onChange }: { entries: Exercise[]; onChange: () => void }) {
  const [form, setForm] = useState<Exercise | null>(null);
  const [reason, setReason] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  function open(exercise: Exercise) {
    setForm(exercise); setReason(""); setMessage("");
  }
  function editVariant(index: number, patch: Partial<Variant>) {
    setForm(current => current && ({
      ...current, variants: current.variants.map((entry, i) => i === index ? { ...entry, ...patch } : entry),
    }));
  }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    const exercise = { ...form, variants: form.variants.map(variant => ({
      ...variant, media: variant.media.map(media => ({ ...media, clip: media.clip || undefined, video: media.video || undefined })),
    })) };
    setBusy(true); setMessage("");
    try {
      const saved = await request<Exercise>(form.revision ? "/admin/exercises/" + form.code : "/admin/exercises",
        form.revision ? write("PUT", { exercise, revision: form.revision, reason }) : write("POST", { exercise, reason }));
      setForm(saved); setReason(""); setMessage("Đã lưu bài tập."); onChange();
    } catch (error) { setMessage(errorMessage(error)); } finally { setBusy(false); }
  }
  return <div className="workout-library-columns">
    <section className="nm-card workout-library-list">
      <button className={primary} onClick={() => open(newExercise())}>Thêm bài</button>
      {entries.map(entry => <button key={entry.code} className={button} aria-pressed={form?.code === entry.code}
        onClick={() => open(entry)}>{entry.name}{!entry.active && " · Ngừng dùng"}</button>)}
    </section>
    {form && <form className="nm-card workout-library-content workout-library-form" onSubmit={save}>
      <h2>{form.revision ? form.name : "Thêm bài"}</h2>
      <fieldset disabled={busy}>
        <label>Mã bài<input required readOnly={!!form.revision} pattern="[a-z][a-z0-9_]*" value={form.code} onChange={event => setForm({ ...form, code: event.target.value })} /></label>
        <label>Tên bài<input required value={form.name} onChange={event => setForm({ ...form, name: event.target.value })} /></label>
        <label>Nhóm<select value={form.category} onChange={event => {
          const category = event.target.value as Exercise["category"];
          setForm({ ...form, category, variants: form.variants.map(v => category === "MAIN" ? v : { ...v, aiPlanned: false, cameraAngle: null }) });
        }}>{Object.entries(categories).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</select></label>
        <label>Nhóm cơ<input required value={form.muscles} onChange={event => setForm({ ...form, muscles: event.target.value })} /></label>
        <label className="workout-library-check"><input type="checkbox" checked={form.active} onChange={event => setForm({ ...form, active: event.target.checked })} />Đang sử dụng</label>
        <h3>Biến thể</h3>
        {form.variants.map((item, index) => <details key={index} open={form.variants.length === 1 || !item.code}>
          <summary>{item.name || "Biến thể mới"}</summary>
          <label>Mã biến thể<input required readOnly={!!entries.find(e => e.code === form.code)?.variants.some(v => v.code === item.code)}
            pattern="[a-z][a-z0-9_]*" value={item.code} onChange={event => editVariant(index, { code: event.target.value })} /></label>
          <label>Tên biến thể<input required value={item.name} onChange={event => editVariant(index, { name: event.target.value })} /></label>
          <label>Bậc độ khó<input required type="number" min="1" max="50" value={item.difficulty} onChange={event => editVariant(index, { difficulty: event.target.valueAsNumber })} /></label>
          <label>Đơn vị<select value={item.measurement} onChange={event => editVariant(index, { measurement: event.target.value as Variant["measurement"] })}><option value="REPS">Lần</option><option value="SECONDS">Giây</option></select></label>
          <label>Quy ước đếm<select value={item.counting} onChange={event => editVariant(index, { counting: event.target.value as Variant["counting"] })}><option value="TOTAL">Tổng cộng</option><option value="PER_SIDE">Mỗi bên</option></select></label>
          <label>Giây mỗi nhịp<input type="number" min="1" max="30" value={item.tempoSeconds ?? ""} onChange={event => editVariant(index, { tempoSeconds: event.target.valueAsNumber || null })} /></label>
          <label>MET tham chiếu<input type="number" min="0.1" max="25" step="0.1" value={item.met ?? ""} onChange={event => editVariant(index, { met: event.target.valueAsNumber || null })} /></label>
          <label>Vật hỗ trợ<input value={item.equipment} onChange={event => editVariant(index, { equipment: event.target.value })} /></label>
          <label>Hướng dẫn<textarea required value={item.instructions} onChange={event => editVariant(index, { instructions: event.target.value })} /></label>
          <label>Lỗi thường gặp<textarea value={item.commonMistakes} onChange={event => editVariant(index, { commonMistakes: event.target.value })} /></label>
          {form.category === "MAIN" && <>
            <label className="workout-library-check"><input type="checkbox" checked={item.aiPlanned} onChange={event => editVariant(index, { aiPlanned: event.target.checked })} />Dự kiến hỗ trợ AI</label>
            <label>Góc máy<select value={item.cameraAngle ?? ""} onChange={event => editVariant(index, { cameraAngle: (event.target.value || null) as Variant["cameraAngle"] })}>
              <option value="">Chưa đặt</option><option value="SIDE">Ngang</option><option value="FRONT">Chính diện</option>
            </select></label>
          </>}
          <label className="workout-library-check"><input type="checkbox" checked={item.active} onChange={event => editVariant(index, { active: event.target.checked })} />Biến thể đang sử dụng</label>
          {item.media.map((media, mi) => {
            const change = (patch: Partial<Media>) => editVariant(index, { media: item.media.map((row, i) => mi === i ? { ...row, ...patch } : row) });
            return <fieldset className="workout-library-media-fields" key={mi}><legend>Video {mi + 1}</legend>
              <label>Nhà phát hành<input required value={media.publisher} onChange={event => change({ publisher: event.target.value })} /></label>
              <label>Trang nguồn<input required type="url" value={media.source} onChange={event => change({ source: event.target.value })} /></label>
              <label>Tên clip MP4 đã chuẩn bị<input value={media.clip ?? ""} onChange={event => change({ clip: event.target.value })} /></label>
              <label>Hoặc URL video<input type="url" value={media.video ?? ""} onChange={event => change({ video: event.target.value })} /></label>
              {!media.clip && <div className="workout-library-fields">
                <label>Bắt đầu (giây)<input type="number" min="0" value={media.start ?? ""} onChange={event => change({ start: event.target.value === "" ? undefined : event.target.valueAsNumber })} /></label>
                <label>Kết thúc (giây)<input type="number" min="1" value={media.end ?? ""} onChange={event => change({ end: event.target.valueAsNumber || undefined })} /></label>
              </div>}
              {item.media.length > 1 && <button className={button} type="button" onClick={() => editVariant(index, { media: item.media.filter((_, i) => i !== mi) })}>Bỏ video</button>}
            </fieldset>;
          })}
          {item.media.length < 4 && <button type="button" className={button} onClick={() => editVariant(index, { media: [...item.media, { source: "", publisher: "" }] })}>Thêm video</button>}
        </details>)}
        <button className={button} type="button" onClick={() => setForm({ ...form, variants: [...form.variants, newVariant(Math.max(...form.variants.map(v => v.difficulty)) + 1)] })}>Thêm biến thể</button>
        <label>Lý do thay đổi<input required minLength={5} maxLength={500} value={reason} onChange={event => setReason(event.target.value)} /></label>
        <button className={primary} type="submit">Lưu bài</button>
      </fieldset>
      {message && <p role="status">{message}</p>}
    </form>}
  </div>;
}


export function WorkoutLibrary() {
  const [entries, setEntries] = useState<Exercise[]>([]);
  const [message, setMessage] = useState("");
  const [loading, setLoading] = useState(true);
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setMessage("");
    request<Exercise[]>("/exercises", { signal: controller.signal }).then(setEntries)
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); })
      .finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [refresh]);
  return <div className="workout-library">
    <div className="nm-title"><div><h1>Thư viện bài tập</h1></div><Link className={button} to="/workout">Về Vận động</Link></div>
    {message && <p role="alert">{message} <button className={button} onClick={() => setRefresh(value => value + 1)}>Thử lại</button></p>}
    {loading && <p role="status">Đang tải thư viện…</p>}
    {!loading && !message && <Catalog entries={entries} />}
  </div>;
}

export function WorkoutContentAdmin({ view }: { view: "exercises" | "programs" }) {
  const [entries, setEntries] = useState<Exercise[] | null>(null);
  const [message, setMessage] = useState("");
  const [refresh, setRefresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    setMessage("");
    request<Exercise[]>("/admin/exercises", { signal: controller.signal }).then(setEntries)
      .catch(error => { if (!controller.signal.aborted) setMessage(errorMessage(error)); });
    return () => controller.abort();
  }, [refresh]);
  return <div className="workout-library">
    <div className="nm-title"><div><h1>{view === "exercises" ? "Thư viện bài tập" : "Chương trình mẫu"}</h1></div></div>
    {message && <p role="alert">{message} <button className={button} onClick={() => setRefresh(value => value + 1)}>Thử lại</button></p>}
    {!entries && !message && <p role="status">Đang tải thư viện…</p>}
    {entries && (view === "exercises"
      ? <ExerciseAdmin entries={entries} onChange={() => setRefresh(value => value + 1)} />
      : <ProgramAdmin entries={entries} />)}
  </div>;
}
