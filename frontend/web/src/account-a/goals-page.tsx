import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { DateField } from "../nutri-controls";
import { dateInVietnam, formatNumber, ProductError, productRequest } from "../product-api";
import { weekdays, scheduleValues } from "./models";
import type { Draft, Goal, Interpreter } from "./models";

const fields = [["calories_target", "Năng lượng (kcal)"], ["protein_g", "Đạm (g)"], ["carbs_g", "Carbohydrate (g)"], ["fat_g", "Chất béo (g)"]] as const;
const blank = () => ({ effective_date: dateInVietnam(), calories_target: "", protein_g: "", carbs_g: "", fat_g: "" });
const json = (body: unknown) => JSON.stringify(body);
export function GoalsPage() {
  const [goal, setGoal] = useState(blank);
  const [history, setHistory] = useState<Goal[]>([]);
  const [pending, setPending] = useState<Draft[]>([]);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [schedule, setSchedule] = useState(false);
  const [count, setCount] = useState("3");
  const [days, setDays] = useState<string[]>(["mon", "wed", "fri"]);
  const [clocks, setClocks] = useState("");
  const [prompt, setPrompt] = useState("");
  const [answer, setAnswer] = useState("");
  const [interpreter, setInterpreter] = useState<Interpreter | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const working = useRef(false);
  // Keep the prepared revision after a lost confirmation response, as in GoalsPanel on the A branch.
  const prepared = useRef<{ id: string; revision: number; fingerprint: string } | null>(null);
  const historySorted = [...history].sort((a, b) => b.effective_date.localeCompare(a.effective_date));
  const active = historySorted.find(g => g.effective_date <= dateInVietnam());
  async function refresh() {
    const [goals, drafts] = await Promise.all([productRequest<Goal[]>("/api/goals/history"), productRequest<Draft[]>("/api/setup-drafts")]);
    setHistory(goals); setPending(drafts);
  }
  useEffect(() => {
    const controller = new AbortController();
    Promise.all([productRequest<Goal[]>("/api/goals/history", { signal: controller.signal }), productRequest<Draft[]>("/api/setup-drafts", { signal: controller.signal }), productRequest<Interpreter>("/api/assistant/config", { signal: controller.signal })])
      .then(([goals, drafts, config]) => { setHistory(goals); setPending(drafts); setInterpreter(config); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, []);
  async function run(name: string, work: () => Promise<void>) {
    if (working.current) return;
    working.current = true; setBusy(name); setError(""); setNotice("");
    try { await work(); } catch (e) {
      setError(e instanceof Error ? e.message : "Chưa cập nhật được mục tiêu.");
      if (e instanceof ProductError && [409, 410].includes(e.status)) setNotice("Mở lại bản nháp hoặc tải lại danh sách để xem phiên bản mới nhất; các ô đang nhập vẫn được giữ.");
    } finally { working.current = false; setBusy(""); }
  }
  function open(item: Draft) {
    setDraft(item); setSchedule(true); setPrompt(item.source_text); setAnswer(""); prepared.current = null;
    setCount(String(item.schedule?.sessions_per_week ?? 3)); setDays(item.schedule?.free_days ?? []); setClocks(item.schedule?.reminder_times?.join(", ") ?? "");
    if (item.goal) setGoal({ effective_date: item.goal.effective_date, calories_target: String(item.goal.calories_target), protein_g: item.goal.protein_g == null ? "" : String(item.goal.protein_g), carbs_g: item.goal.carbs_g == null ? "" : String(item.goal.carbs_g), fat_g: item.goal.fat_g == null ? "" : String(item.goal.fat_g) });
    else if (item.suggested_effective_date) setGoal(g => ({ ...g, effective_date: item.suggested_effective_date! }));
    if (item.interpreter) setInterpreter(item.interpreter);
    if (item.ai_status === "manual") setNotice("Chưa phân tích được bằng AI. Hãy điền và kiểm tra lịch thủ công bên dưới.");
  }
  async function generate(reply = false) {
    await run("ai", async () => {
      const result = await productRequest<Draft>(reply && draft ? `/api/setup-drafts/${draft.id}` : "/api/setup-drafts", {
        method: reply && draft ? "PATCH" : "POST", body: json(reply && draft ? { revision: draft.revision, answer: answer.trim() } : { text: prompt.trim() }), signal: AbortSignal.timeout(135000),
      });
      open(result); await refresh();
    });
  }
  async function save(previewOnly: boolean) {
    await run(previewOnly ? "draft" : "save", async () => {
      const values: Goal = { effective_date: goal.effective_date, calories_target: Number(goal.calories_target), protein_g: goal.protein_g.trim() ? Number(goal.protein_g) : null, carbs_g: goal.carbs_g.trim() ? Number(goal.carbs_g) : null, fat_g: goal.fat_g.trim() ? Number(goal.fat_g) : null };
      if (!Number.isInteger(values.calories_target) || values.calories_target < 1 || values.calories_target > 20000) throw new Error("Nhập số nguyên từ 1 đến 20.000 kcal.");
      for (const n of [values.protein_g, values.carbs_g, values.fat_g]) if (n !== null && (!Number.isFinite(n) || n < 0 || n > 100000)) throw new Error("Số gam phải từ 0 đến 100.000.");
      if (!schedule) {
        await productRequest("/api/goals", { method: "POST", body: json(values) });
      } else {
        const plan = scheduleValues(count, days, clocks);
        const fingerprint = json({ goal: values, schedule: plan });
        let ready = prepared.current;
        if (!ready || ready.fingerprint !== fingerprint) {
          const current = draft ?? await productRequest<Draft>("/api/setup-drafts", { method: "POST", body: json({ text: "" }) });
          const edited = await productRequest<Draft>(`/api/setup-drafts/${current.id}`, { method: "PATCH", body: json({ revision: current.revision, goal: values, schedule: plan }) });
          setDraft(edited); ready = { id: edited.id, revision: edited.revision, fingerprint }; prepared.current = ready;
        }
        if (previewOnly) { await refresh(); setNotice("Đã lưu nháp trên máy chủ; mục tiêu và lịch đang dùng chưa thay đổi."); return; }
        await productRequest(`/api/setup-drafts/${ready.id}/confirm`, { method: "POST", body: json({ revision: ready.revision }) });
      }
      prepared.current = null; setDraft(null); setSchedule(false); setAnswer(""); setPrompt(""); await refresh();
      setNotice(schedule ? "Đã xác nhận mục tiêu và lịch tập theo ngày hiệu lực." : "Đã lưu mục tiêu.");
    });
  }
  return <>
    <div className="nm-title"><div><h1>Mục tiêu dinh dưỡng</h1><p>Chọn ngày bắt đầu áp dụng mục tiêu mới.</p></div></div>
    {error && <p className="nm-feedback nm-feedback-error" role="alert">{error}</p>}{notice && <p className="nm-feedback" role="status">{notice}</p>}
    <details className="nm-card nm-summary-card nm-goal-helper"><summary>Thiết lập lịch tập từ mô tả</summary><div className="nm-form nm-form-inset"><p>{interpreter?.name ?? "Đang kiểm tra bộ xử lý…"}</p><small>{interpreter?.description}</small>
      <label>Yêu cầu bằng tiếng Việt<textarea rows={3} maxLength={1500} value={prompt} disabled={!!busy} onChange={e => setPrompt(e.target.value)} placeholder="Tập hai buổi thứ Ba và thứ Năm, rảnh sau 19 giờ" /></label>
      <div className="nm-text-actions"><button className="nm-button nm-button-primary" disabled={!!busy || !prompt.trim()} onClick={() => void generate()}>{busy === "ai" ? "Đang phân tích…" : "Tạo bản nháp AI"}</button><button className="nm-button nm-button-secondary" disabled={!!busy} onClick={() => { setSchedule(true); setDraft(null); prepared.current = null; setNotice("Bạn có thể nhập mục tiêu và lịch thủ công."); }}>Thiết lập thủ công</button></div>
      {draft?.question && <div className="nm-feedback"><p>{draft.question}</p><label>Câu trả lời bổ sung<textarea maxLength={1500} rows={2} disabled={!!busy} value={answer} onChange={e => setAnswer(e.target.value)} /></label><button className="nm-button nm-button-secondary" disabled={!!busy || !answer.trim()} onClick={() => void generate(true)}>Gửi câu trả lời</button></div>}
      {!!pending.length && <details><summary>Tiếp tục bản nháp đang lưu ({pending.length})</summary><ul className="nm-clean-list">{pending.map(item => <li key={item.id}><div><strong>{item.goal?.effective_date ?? "Chưa chọn ngày"}</strong><small>{item.source_text.slice(0, 100) || "Nhập thủ công"} · Phiên bản {item.revision}</small></div><button disabled={!!busy} className="nm-text-button" onClick={() => void run("open", async () => open(await productRequest<Draft>(`/api/setup-drafts/${item.id}`)))}>Mở lại</button></li>)}</ul></details>}
      <button className="nm-text-button" disabled={!!busy} onClick={() => void run("refresh", refresh)}>Làm mới nháp và lịch sử</button>
    </div></details>
    <div className="nm-account-grid"><form className="nm-card nm-form" onSubmit={e => { e.preventDefault(); void save(false); }}>
      <h2>Đặt mục tiêu</h2><fieldset disabled={!!busy} className="nm-a-fieldset">
      <label>Ngày hiệu lực<DateField required min="2000-01-01" max="2100-01-01" aria-label="Ngày hiệu lực" value={goal.effective_date} onChange={e => setGoal({ ...goal, effective_date: e.target.value })} /></label>
      {fields.map(([key, label]) => <label key={key}>{label}<input type="number" required={key === "calories_target"} min={key === "calories_target" ? 1 : 0} max={key === "calories_target" ? 20000 : 100000} step={key === "calories_target" ? 1 : 0.1} value={goal[key]} onChange={e => setGoal({ ...goal, [key]: e.target.value })} /></label>)}
      <label className="nm-a-check"><input type="checkbox" checked={schedule} onChange={e => setSchedule(e.target.checked)} /> Áp dụng cả lịch tập</label>
      {schedule && <><label>Số buổi mỗi tuần<input type="number" min={1} max={7} required value={count} onChange={e => setCount(e.target.value)} /></label><div role="group" aria-label="Ngày tập" className="nm-a-days">{Object.entries(weekdays).map(([key, label]) => <label key={key}><input type="checkbox" checked={days.includes(key)} onChange={() => setDays(days.includes(key) ? days.filter(d => d !== key) : [...days, key])} />{label}</label>)}</div><label>Giờ nhắc (HH:MM, phân cách bằng dấu phẩy)<input value={clocks} onChange={e => setClocks(e.target.value)} placeholder="19:30" /></label><small>Để trống giờ nếu không cần nhắc. Nếu có giờ nhắc, số ngày × số giờ phải bằng số buổi.</small>{draft && <p>Nháp phiên bản {draft.revision}; chưa thay đổi lịch đang hoạt động.</p>}</>}
      <div className="nm-text-actions">{schedule && <button type="button" className="nm-button nm-button-secondary" onClick={() => void save(true)}>Lưu bản nháp</button>}<button className="nm-button nm-button-primary">{busy === "save" ? "Đang lưu…" : schedule ? "Xác nhận mục tiêu và lịch tập" : "Lưu mục tiêu"}</button></div>
      </fieldset></form>
      <section className="nm-card nm-form"><h2>Lịch sử mục tiêu</h2>{!historySorted.length ? <p>Chưa có mục tiêu đã lưu.</p> : <ul className="nm-clean-list">{historySorted.map(item => <li key={item.id ?? item.effective_date}><div><strong>{formatNumber(item.calories_target)} kcal · {item.id === active?.id ? "Đang áp dụng" : item.effective_date > dateInVietnam() ? "Sắp áp dụng" : "Lịch sử"}</strong><small>Từ {item.effective_date} · P {item.protein_g ?? "—"} / C {item.carbs_g ?? "—"} / F {item.fat_g ?? "—"} g</small></div><button className="nm-text-button" disabled={!!busy} onClick={() => { setGoal({ effective_date: dateInVietnam(), calories_target: String(item.calories_target), protein_g: item.protein_g == null ? "" : String(item.protein_g), carbs_g: item.carbs_g == null ? "" : String(item.carbs_g), fat_g: item.fat_g == null ? "" : String(item.fat_g) }); setNotice("Đã sao chép giá trị. Chọn ngày và lưu để tạo mục tiêu mới."); }}>Dùng giá trị</button></li>)}</ul>}<Link className="nm-setting" to="/notifications">Xem lịch nhắc đã áp dụng</Link></section>
    </div>
  </>;
}
