import { DateField, TimeField, ChoiceField, confirmAction } from "./nutri-controls";
import { useEffect, useState } from "react";
import { dateInVietnam, formatNumber, ProductError, productRequest } from "./product-api";
import { Icon } from "./today";

type Goal = { id?: string; effective_date: string; calories_target: number; protein_g: number | null; carbs_g: number | null; fat_g: number | null };
type Schedule = { sessions_per_week: number; free_days: string[]; reminder_times: string[] };
const weekdayLabels: Record<string, string> = { mon: "T2", tue: "T3", wed: "T4", thu: "T5", fri: "T6", sat: "T7", sun: "CN" };
const fields = [["calories_target", "Năng lượng (kcal)"], ["protein_g", "Đạm (g)"], ["carbs_g", "Carbohydrate (g)"], ["fat_g", "Chất béo (g)"]] as const;

export function GoalsPage() {
  const [date, setDate] = useState(dateInVietnam);
  const [values, setValues] = useState({ calories_target: "", protein_g: "", carbs_g: "", fat_g: "" });
  const [history, setHistory] = useState<Goal[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [scheduleText, setScheduleText] = useState("");
  const [suggesting, setSuggesting] = useState(false);
  const [suggestion, setSuggestion] = useState("");
  const [schedule, setSchedule] = useState<{ id: string; values: Schedule } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    productRequest<Goal[]>("/api/goals/history", { signal: controller.signal }).then(setHistory).catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, []);
  return <>
    <div className="nm-title"><div><h1>Mục tiêu dinh dưỡng</h1><p>Chọn ngày bắt đầu áp dụng mục tiêu mới.</p></div></div>
    {error && <p role="alert" className="nm-feedback nm-feedback-error">{error}</p>}{notice && <p role="status" className="nm-feedback">{notice}</p>}
    <details className="nm-card nm-summary-card nm-goal-helper"><summary>Thiết lập lịch tập từ mô tả</summary><form className="nm-form nm-form-inset" onSubmit={async (event) => {
      event.preventDefault(); setSuggesting(true); setSuggestion(""); setSchedule(null);
      try {
        const result = await productRequest<{ draft_id?: string; draft?: Schedule; question?: string; message?: string }>("/api/goals/ai/draft", { method: "POST", body: JSON.stringify({ text: scheduleText.trim() }) });
        if (result.draft_id && result.draft) setSchedule({ id: result.draft_id, values: result.draft });
        else setSuggestion(result.question || result.message || "Bạn có thể tạo lịch tập ở mục Thông báo.");
      } catch (failure) { setSuggestion(failure instanceof Error ? failure.message : "Chưa tạo được bản nháp lịch tập."); }
      finally { setSuggesting(false); }
    }}><label>Mô tả lịch tập<textarea rows={2} value={scheduleText} maxLength={500} onChange={(event) => setScheduleText(event.target.value)} placeholder="Tôi muốn tập 3 buổi, thứ Hai, thứ Tư và thứ Sáu lúc 18:00" /></label><button className="nm-button nm-button-secondary" disabled={suggesting || !scheduleText.trim()}>{suggesting ? "Đang đọc lịch…" : "Tạo bản nháp lịch tập"}</button>
      {suggestion && <p role="status">{suggestion}</p>}
      {schedule && <div className="nm-feedback" role="status"><strong>{schedule.values.sessions_per_week} buổi/tuần</strong> · {schedule.values.free_days.map((day) => weekdayLabels[day] || day).join(", ")} · {schedule.values.reminder_times.join(", ")} <button type="button" className="nm-text-button" onClick={() => setSchedule(null)}>Bỏ bản nháp</button></div>}
    </form></details>
    <div className="nm-account-grid">
      <form className="nm-card nm-form" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true); setError(""); setNotice("");
        try {
          const goal = { effective_date: date,
            calories_target: Number(values.calories_target), protein_g: values.protein_g ? Number(values.protein_g) : null,
            carbs_g: values.carbs_g ? Number(values.carbs_g) : null, fat_g: values.fat_g ? Number(values.fat_g) : null };
          const saved = schedule ? (await productRequest<{ goal: Goal }>("/api/goals/ai/confirm", { method: "POST", body: JSON.stringify({ ...goal, draft_id: schedule.id, schedule: schedule.values }) })).goal
            : await productRequest<Goal>("/api/goals", { method: "POST", body: JSON.stringify(goal) });
          setHistory((previous) => [saved, ...previous.filter((goal) => goal.effective_date !== saved.effective_date)].sort((a, b) => b.effective_date.localeCompare(a.effective_date)));
          setNotice(schedule ? "Đã lưu mục tiêu và lịch tập." : "Đã lưu mục tiêu."); setSchedule(null);
        } catch (err) { setError(err instanceof Error ? err.message : "Chưa lưu được mục tiêu."); }
        finally { setBusy(false); }
      }}><h2>Đặt mục tiêu</h2><label>Ngày hiệu lực<DateField required aria-label="Ngày hiệu lực" value={date} onChange={(event) => setDate(event.target.value)} /></label>
        {fields.map(([key, text]) => <label key={key}>{text}<input type="number" required={key === "calories_target"} min={key === "calories_target" ? 1 : 0} max={key === "calories_target" ? 20000 : 100000} step={key === "calories_target" ? 1 : 0.1} value={values[key]} onChange={(event) => setValues({ ...values, [key]: event.target.value })} /></label>)}
        <button className="nm-button nm-button-primary" disabled={busy}>{schedule ? "Xác nhận mục tiêu và lịch tập" : "Lưu mục tiêu"}</button>
      </form>
      <section className="nm-card nm-form"><h2>Lịch sử mục tiêu</h2>{history.length ? <ul className="nm-clean-list">{history.map((goal) => <li key={goal.effective_date}><div><strong>{formatNumber(goal.calories_target)} kcal</strong><small>Từ {goal.effective_date}</small></div></li>)}</ul> : <p>Chưa có mục tiêu đã lưu.</p>}</section>
    </div>
  </>;
}

type Entry = { id: string; reminder_type: string | null; scheduled_at: string; read_at: string | null };
type Reminder = { id: string; type: string; is_active: boolean; cron_pattern: string };
const reminderNames: Record<string, string> = { meal_log: "Ghi bữa ăn", workout: "Vận động", meal_plan: "Lập thực đơn" };
const reminderDate = new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" });
export function NotificationsPage() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const [reminderType, setReminderType] = useState("meal_log");
  const [clock, setClock] = useState("18:00");
  const [day, setDay] = useState("*");
  const [editing, setEditing] = useState<string | null>(null);
  const [changing, setChanging] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    void Promise.all([
      productRequest<{ items: Entry[] }>("/api/notifications", { signal }),
      productRequest<Reminder[]>("/api/reminders", { signal }),
    ]).then(([inbox, rules]) => { setEntries(inbox.items); setReminders(rules); }).catch((error) => {
      if (!signal.aborted) setError(error instanceof ProductError ? error.message : "Chưa tải được thông báo.");
    }).finally(() => { if (!signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, []);
  async function update(work: () => Promise<void>) {
    setChanging(true); setError("");
    try { await work(); }
    catch (err) { setError(err instanceof Error ? err.message : "Chưa cập nhật được lịch nhắc."); }
    finally { setChanging(false); }
  }
  return <><div className="nm-title"><div><h1>Thông báo</h1><p>Xem lời nhắc và các thông báo của bạn.</p></div>
    {navigator.userAgent.includes("NutriMateAndroid/") && <a className="nm-button nm-button-secondary" href="/android/push"><Icon name="bell" /> Thông báo trên Android</a>}
  </div>
    {error && <p className="nm-feedback nm-feedback-error" role="alert">{error}</p>}
    <div className="nm-account-grid" aria-busy={busy}>
      <section className="nm-card nm-form"><h2>Hộp thư</h2>{entries?.length ? <ul className="nm-clean-list">{entries.map((entry) => <li key={entry.id}><span className="nm-icon nm-mint"><Icon name="bell" /></span><div><strong>{reminderNames[entry.reminder_type ?? ""] ?? "Lịch nhắc NutriMate"}</strong><small>{reminderDate.format(new Date(entry.scheduled_at))}</small></div>{!entry.read_at && <button type="button" className="nm-text-button" onClick={async () => {
        try { const updated = await productRequest<Entry>(`/api/notifications/${encodeURIComponent(entry.id)}/read`, { method: "PATCH" }); setEntries((previous) => previous.map((item) => item.id === entry.id ? updated : item)); }
        catch (err) { setError(err instanceof Error ? err.message : "Chưa cập nhật được thông báo."); }
      }}>Đánh dấu đã đọc</button>}</li>)}</ul> : <p>{busy ? "Đang tải…" : "Chưa có thông báo."}</p>}</section>
      <section className="nm-card nm-form"><h2>Lịch nhắc</h2>{reminders.length ? <ul className="nm-clean-list">{reminders.map((rule) => {
        const [minute, hour, dayOfMonth, month, weekday] = rule.cron_pattern.split(" ");
        const simple = /^\d+$/.test(hour) && /^\d+$/.test(minute) && dayOfMonth === "*" && month === "*" && /^([0-6]|\*)$/.test(weekday);
        const time = `${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
        return <li key={rule.id}><div><strong>{reminderNames[rule.type] ?? "Lịch nhắc"}</strong><small>{simple ? `${time} · ` : ""}{rule.is_active ? "Đang bật" : "Đã tắt"}</small></div>
          {simple && <button type="button" className="nm-text-button" onClick={() => { setEditing(rule.id); setClock(time); setDay(weekday); setReminderType(rule.type); }}>Sửa</button>}
          <button type="button" disabled={changing} className="nm-text-button" onClick={() => void update(async () => {
            const saved = await productRequest<Reminder>(`/api/reminders/${encodeURIComponent(rule.id)}`, { method: "PATCH", body: JSON.stringify({ is_active: !rule.is_active }) });
            setReminders((current) => current.map((item) => item.id === rule.id ? saved : item));
          })}>{rule.is_active ? "Tắt" : "Bật"}</button>
          <button type="button" disabled={changing} className="nm-text-button" onClick={async () => {
            if (!await confirmAction("Xóa lịch nhắc này?", { action: "Xóa lịch nhắc", danger: true })) return;
            void update(async () => { await productRequest(`/api/reminders/${encodeURIComponent(rule.id)}`, { method: "DELETE" }); setReminders((current) => current.filter((item) => item.id !== rule.id)); if (editing === rule.id) setEditing(null); });
          }}>Xóa</button>
        </li>;
      })}</ul> : <p>{busy ? "Đang tải…" : "Chưa có lịch nhắc."}</p>}
        <form className="nm-form nm-form-inset" onSubmit={(event) => {
          event.preventDefault();
          void update(async () => {
            const [hour, minute] = clock.split(":");
            const body = JSON.stringify({ type: reminderType, cron_pattern: `${Number(minute)} ${Number(hour)} * * ${day}` });
            const saved = await productRequest<Reminder>(editing ? `/api/reminders/${encodeURIComponent(editing)}` : "/api/reminders", { method: editing ? "PATCH" : "POST", body });
            setReminders((current) => [saved, ...current.filter((item) => item.id !== saved.id)]); setEditing(null);
          });
        }}><h2>{editing ? "Sửa lịch nhắc" : "Tạo lịch nhắc"}</h2><label>Loại nhắc<ChoiceField aria-label="Loại nhắc" value={reminderType} onChange={(event) => setReminderType(event.target.value)}>{Object.entries(reminderNames).map(([code, label]) => <option key={code} value={code}>{label}</option>)}</ChoiceField></label>
          <div className="nm-fields-row"><label>Giờ (Việt Nam)<TimeField required aria-label="Giờ nhắc" value={clock} onChange={(event) => setClock(event.target.value)} /></label><label>Lặp lại<ChoiceField aria-label="Ngày lặp lại" value={day} onChange={(event) => setDay(event.target.value)}><option value="*">Hằng ngày</option>{["Chủ nhật", "Thứ Hai", "Thứ Ba", "Thứ Tư", "Thứ Năm", "Thứ Sáu", "Thứ Bảy"].map((label, index) => <option key={label} value={index}>{label}</option>)}</ChoiceField></label></div>
          <div className="nm-text-actions"><button className="nm-button nm-button-primary" disabled={changing}>Lưu lịch nhắc</button>{editing && <button type="button" onClick={() => setEditing(null)}>Hủy sửa</button>}</div>
        </form>
      </section>
    </div></>;
}
