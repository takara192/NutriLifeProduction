import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { DateField, TimeField, ChoiceField, NutriModal, confirmAction } from "../nutri-controls";
import { dateInVietnam, shiftDate, productRequest } from "../product-api";
import { reminderNames, dayNames, readWeekly, weeklyCron, exceptionFor } from "./models";
import type { Reminder, Occurrence, Exception, ExceptionData } from "./models";
type Entry = { id: string; reminder_type: string | null; scheduled_at: string; sent_at: string | null; read_at: string | null };
type Inbox = { items: Entry[]; total: number; page: number; page_size: number };
type Proposal = ExceptionData & { ruleId?: string | null };
const when = (value: string) => new Intl.DateTimeFormat("vi-VN", { timeZone: "Asia/Ho_Chi_Minh", dateStyle: "short", timeStyle: "short" }).format(new Date(value));
const json = (value: unknown) => JSON.stringify(value);
const destination = (type: string | null) => type === "workout" ? "/workout" : type === "meal_plan" ? "/weekly-plans" : "/diary";
export function NotificationsPage() {
  const [query, setQuery] = useSearchParams();
  const selected = query.get("notification");
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [filter, setFilter] = useState("all"); const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<Entry | null>(null);
  const [rules, setRules] = useState<Reminder[]>([]);
  const [items, setItems] = useState<Occurrence[]>([]); const [exceptions, setExceptions] = useState<Exception[]>([]);
  const [start, setStart] = useState(dateInVietnam); const [version, setVersion] = useState(0);
  const [loading, setLoading] = useState(true); const [inboxLoading, setInboxLoading] = useState(true);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(""); const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<Reminder | "new" | null>(null);
  const [kind, setKind] = useState("meal_log"); const [clock, setClock] = useState("18:00"); const [days, setDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [advanced, setAdvanced] = useState(false); const [cron, setCron] = useState(""); const [enabled, setEnabled] = useState(true);
  const [from, setFrom] = useState(""); const [until, setUntil] = useState("");
  const [move, setMove] = useState<Occurrence | null>(null); const [newDate, setNewDate] = useState(dateInVietnam); const [newTime, setNewTime] = useState("19:00");
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [text, setText] = useState(""); const [transcript, setTranscript] = useState(""); const [question, setQuestion] = useState("");
  const working = useRef(false);
  function refresh() { setVersion(v => v + 1); window.dispatchEvent(new Event("nutrimate:inbox-updated")); }
  async function run(work: () => Promise<void>) {
    if (working.current) return; working.current = true; setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (e) { setError(e instanceof Error ? e.message : "Chưa cập nhật được lịch nhắc."); }
    finally { working.current = false; setBusy(false); }
  }
  useEffect(() => {
    const controller = new AbortController(); setInboxLoading(true);
    productRequest<Inbox>(`/api/notifications?page=${page}&page_size=20&status=${filter}`, { signal: controller.signal })
      .then(result => { const last = Math.max(1, Math.ceil(result.total / 20)); if (page > last) setPage(last); else setInbox(result); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setInboxLoading(false); });
    return () => controller.abort();
  }, [page, filter, version]);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true);
    const range = `from=${start}&to=${shiftDate(start || dateInVietnam(), 6)}`;
    Promise.all([productRequest<Reminder[]>("/api/reminders", { signal: controller.signal }), productRequest<Occurrence[]>(`/api/reminders/occurrences?${range}`, { signal: controller.signal }), productRequest<Exception[]>(`/api/reminders/exceptions?${range}`, { signal: controller.signal })])
      .then(([r, o, e]) => { setRules(r); setItems(o); setExceptions(e); })
      .catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [start, version]);
  useEffect(() => {
    if (!selected) { setDetail(null); return; }
    const controller = new AbortController(); setDetail(null);
    productRequest<Entry>(`/api/notifications/${encodeURIComponent(selected)}/read`, { method: "PATCH", signal: controller.signal })
      .then(entry => { setDetail(entry); refresh(); }).catch(e => { if (!controller.signal.aborted) setError(e.message); });
    return () => controller.abort();
  }, [selected]);
  useEffect(() => {
    const visible = () => { if (document.visibilityState === "visible") refresh(); };
    const timer = setInterval(visible, 60000); document.addEventListener("visibilitychange", visible);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", visible); };
  }, []);
  function edit(rule: Reminder | null) {
    const weekly = rule && readWeekly(rule.cron_pattern);
    setEditing(rule ?? "new"); setKind(rule?.type ?? "meal_log"); setClock(weekly?.clock ?? "18:00"); setDays(weekly?.days ?? [0, 1, 2, 3, 4, 5, 6]);
    setCron(rule?.cron_pattern ?? ""); setAdvanced(!!rule && !weekly); setEnabled(rule?.is_active ?? true); setFrom(rule?.active_from ?? ""); setUntil(rule?.active_until ?? ""); setError("");
  }
  async function applyProposal() {
    if (!proposal) return;
    await run(async () => {
      const { ruleId, ...body } = proposal;
      await productRequest(ruleId ? `/api/reminders/${ruleId}/exceptions` : "/api/reminders/exceptions", { method: "POST", body: json(body) });
      setProposal(null); setMove(null); setNotice("Đã thay đổi đúng lần nhắc đã chọn; các tuần khác giữ lịch cũ."); refresh();
    });
  }
  return <>
    <div className="nm-title"><div><h1>Thông báo</h1><p>Xem lời nhắc và các thông báo của bạn.</p></div><button className="nm-button nm-button-secondary" onClick={refresh} disabled={busy}>Làm mới</button></div>
    {error && <p className="nm-feedback nm-feedback-error" role="alert">{error}</p>}{notice && <p className="nm-feedback" role="status">{notice}</p>}
    {navigator.userAgent.includes("NutriMateAndroid/") && <a className="nm-button nm-button-secondary" href="/android/push">Thông báo trên Android</a>}
    <div className="nm-account-grid">
      <section className="nm-card nm-form"><h2>Hộp thư</h2><label>Lọc thông báo<ChoiceField aria-label="Lọc thông báo" value={filter} onChange={e => { setFilter(e.target.value); setPage(1); setInbox(null); }}><option value="all">Tất cả</option><option value="unread">Chưa đọc</option><option value="read">Đã đọc</option></ChoiceField></label>
      {inboxLoading ? <p role="status">Đang tải hộp thư…</p> : !inbox?.items.length ? <p>{filter === "unread" ? "Bạn đã đọc hết thông báo." : "Chưa có thông báo."}</p> : <ul className="nm-clean-list">{inbox.items.map(entry => <li key={entry.id}><div><strong>{reminderNames[entry.reminder_type ?? ""] ?? "Lịch nhắc"}{!entry.read_at && " · Chưa đọc"}</strong><small>{when(entry.scheduled_at)}</small></div><button className="nm-text-button" onClick={() => setQuery({ notification: entry.id })}>Mở thông báo</button></li>)}</ul>}
      <div className="nm-text-actions"><button disabled={inboxLoading || page <= 1} onClick={() => setPage(p => p - 1)}>Trang trước</button><span>Trang {page}/{Math.max(1, Math.ceil((inbox?.total ?? 0) / 20))} · {inbox?.total ?? 0} thông báo</span><button disabled={inboxLoading || page * 20 >= (inbox?.total ?? 0)} onClick={() => setPage(p => p + 1)}>Trang sau</button></div>
      </section>
      <section className="nm-card nm-form"><div className="nm-title"><h2>Lịch nhắc</h2><button className="nm-button nm-button-primary" disabled={busy} onClick={() => edit(null)}>Tạo lịch nhắc</button></div>
      {loading ? <p>Đang tải lịch…</p> : !rules.length ? <p>Chưa có lịch nhắc.</p> : <ul className="nm-clean-list">{rules.map(rule => {
        const weekly = readWeekly(rule.cron_pattern);
        return <li key={rule.id}><div><strong>{reminderNames[rule.type]} · {rule.is_active ? "Đang bật" : "Đã tắt"}</strong><small>{weekly ? `${weekly.clock} · ${weekly.days.length === 7 ? "Hằng ngày" : weekly.days.map(d => dayNames[d]).join(", ")}` : rule.cron_pattern}</small>{rule.active_from && <small>Từ {rule.active_from}{rule.active_until ? ` đến trước ${rule.active_until}` : ""}</small>}</div>
          <div className="nm-text-actions"><button className="nm-text-button" disabled={busy} onClick={() => edit(rule)}>Sửa</button><button className="nm-text-button" disabled={busy} onClick={() => void run(async () => { await productRequest(`/api/reminders/${rule.id}`, { method: "PATCH", body: json({ is_active: !rule.is_active }) }); refresh(); })}>{rule.is_active ? "Tắt" : "Bật"}</button><button className="nm-text-button" disabled={busy} onClick={async () => { if (await confirmAction("Xóa lịch lặp này? Các thông báo đã gửi vẫn được giữ.", { action: "Xóa lịch nhắc", danger: true })) void run(async () => { await productRequest(`/api/reminders/${rule.id}`, { method: "DELETE" }); refresh(); }); }}>Xóa</button></div></li>;
      })}</ul>}
      </section>
    </div>
    <section className="nm-card nm-form nm-a-block"><h2>Lịch sắp tới và thay đổi một lần</h2><label>Xem 7 ngày từ<DateField required aria-label="Xem lịch từ ngày" value={start} onChange={e => { if (e.target.value) setStart(e.target.value); }} /></label>
      <details><summary>Đổi lịch bằng trợ lý tiếng Việt</summary><div className="nm-form nm-form-inset"><p>Luồng từ nhánh A: phân tích → hỏi bổ sung → xem đề xuất → xác nhận.</p><label>{question || "Yêu cầu đổi lịch"}<textarea maxLength={500} rows={2} value={text} disabled={busy} onChange={e => setText(e.target.value)} placeholder="Dời buổi thứ Năm tuần này sang thứ Sáu lúc 19:30" /></label><div className="nm-text-actions"><button className="nm-button nm-button-secondary" disabled={busy || !text.trim()} onClick={() => void run(async () => {
        const combined = question ? `${transcript}\nTrả lời: ${text.trim()}` : text.trim(); if (combined.length > 500) throw new Error("Yêu cầu quá dài. Hãy rút gọn hoặc bắt đầu yêu cầu khác.");
        const response = await productRequest<{ status: string; question?: string; proposal?: ExceptionData }>("/api/reminders/exceptions/ai/draft", { method: "POST", body: json({ text: combined }), signal: AbortSignal.timeout(135000) });
        setTranscript(combined); setText("");
        if (response.status === "ok" && response.proposal) { setProposal(response.proposal); setQuestion(""); }
        else if (response.status === "needs_clarification") setQuestion(response.question ?? "Hãy chỉ rõ ngày và giờ cần thay đổi.");
        else setNotice("Chưa phân tích được. Hãy chọn một lần nhắc bên dưới để sửa thủ công.");
      })}>{busy ? "Đang xử lý…" : question ? "Gửi câu trả lời" : "Xem đề xuất"}</button><button disabled={busy} onClick={() => { setQuestion(""); setTranscript(""); setText(""); }}>Yêu cầu mới</button></div></div></details>
      {loading ? <p role="status">Đang tải lịch…</p> : !items.length ? <p>Chưa có lần nhắc trong 7 ngày này.</p> : <ul className="nm-clean-list">{items.map((item, i) => <li key={`${item.rule_id}-${item.date}-${item.time}-${i}`}><div><strong>{reminderNames[item.kind]} · {item.date} {item.time}</strong>{item.moved_from && <small>Đã dời từ {item.moved_from.date} {item.moved_from.time}</small>}</div><div className="nm-text-actions"><button className="nm-text-button" disabled={busy || !item.rule_id} onClick={() => { setMove(item); setNewDate(item.date); setNewTime(item.time); }}>Dời một lần</button><button className="nm-text-button" disabled={busy || !item.rule_id} onClick={() => setProposal({ ...exceptionFor(item, "skip"), ruleId: item.rule_id })}>Bỏ một lần</button></div></li>)}</ul>}
      {!!exceptions.length && <><h3>Thay đổi đã lưu trong khoảng này</h3><ul className="nm-clean-list">{exceptions.map(item => <li key={item.id}><div><strong>{item.action === "skip" ? "Bỏ" : "Dời"} · {item.occurrence_date} {item.original_time || "mọi giờ"}</strong>{item.action === "move" && <small>Sang {item.new_date} {item.new_time}</small>}</div><button className="nm-text-button" disabled={busy} onClick={async () => { if (await confirmAction("Khôi phục lần nhắc về lịch gốc?", { action: "Khôi phục" })) void run(async () => { await productRequest(`/api/reminders/exceptions/${item.id}`, { method: "DELETE" }); refresh(); }); }}>Khôi phục lịch gốc</button></li>)}</ul></>}
    </section>
    {editing && <NutriModal title={editing === "new" ? "Tạo lịch nhắc" : "Sửa lịch nhắc"} close={() => setEditing(null)} busy={busy}><form className="nm-form" onSubmit={e => { e.preventDefault(); void run(async () => {
      const original = editing === "new" ? null : editing;
      const body = { type: kind, cron_pattern: advanced ? cron.trim() : weeklyCron(clock, days), is_active: enabled, device_tokens: original?.device_tokens ?? [], active_from: from || null, active_until: until || null };
      await productRequest(original ? `/api/reminders/${original.id}` : "/api/reminders", { method: original ? "PUT" : "POST", body: json(body) }); setEditing(null); refresh(); setNotice("Đã lưu lịch nhắc.");
    }); }}><label>Loại nhắc<ChoiceField aria-label="Loại nhắc" value={kind} onChange={e => setKind(e.target.value)}>{Object.entries(reminderNames).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</ChoiceField></label>
    <label className="nm-a-check"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />Bật lịch nhắc</label><label className="nm-a-check"><input type="checkbox" checked={advanced} onChange={e => setAdvanced(e.target.checked)} />Biểu thức nâng cao</label>
    {advanced ? <label>Biểu thức cron<input required value={cron} maxLength={120} onChange={e => setCron(e.target.value)} /><small>Giữ nguyên biểu thức khi chỉnh các lịch có nhiều giờ hoặc quy tắc đặc biệt.</small></label> : <><label>Giờ Việt Nam<TimeField required aria-label="Giờ nhắc" value={clock} onChange={e => setClock(e.target.value)} /></label><div className="nm-a-days" role="group" aria-label="Ngày nhắc">{dayNames.map((label, d) => <label key={d}><input type="checkbox" checked={days.includes(d)} onChange={() => setDays(days.includes(d) ? days.filter(x => x !== d) : [...days, d])} />{label}</label>)}</div></>}
    <label>Ngày bắt đầu (tùy chọn)<DateField aria-label="Bắt đầu lịch nhắc" value={from} onChange={e => setFrom(e.target.value)} /></label><label>Kết thúc trước ngày (tùy chọn)<DateField aria-label="Kết thúc lịch nhắc" min={from || undefined} value={until} onChange={e => setUntil(e.target.value)} /></label>
    {error && <p role="alert" className="nm-feedback nm-feedback-error">{error}</p>}<button className="nm-button nm-button-primary" disabled={busy}>Lưu lịch nhắc</button></form></NutriModal>}
    {move && !proposal && <NutriModal title="Dời một lần nhắc" close={() => setMove(null)} busy={busy}><form className="nm-form" onSubmit={e => { e.preventDefault(); setProposal({ ...exceptionFor(move, "move", newDate, newTime), ruleId: move.rule_id }); }}><p>{move.date} {move.time} · {reminderNames[move.kind]}</p><label>Ngày mới<DateField required min={dateInVietnam()} aria-label="Ngày mới" value={newDate} onChange={e => setNewDate(e.target.value)} /></label><label>Giờ mới<TimeField required aria-label="Giờ mới" value={newTime} onChange={e => setNewTime(e.target.value)} /></label><button className="nm-button nm-button-primary">Xem thay đổi</button></form></NutriModal>}
    {proposal && <NutriModal title="Xác nhận thay đổi một lần" close={() => setProposal(null)} busy={busy}><div className="nm-form"><p>{proposal.action === "skip" ? "Bỏ" : "Dời"} lần nhắc {proposal.occurrence_date} {proposal.original_time || "tất cả giờ tập"}.</p>{proposal.action === "move" && <p>Sang {proposal.new_date} lúc {proposal.new_time}.</p>}<p>Các tuần khác không bị thay đổi.</p>{error && <p role="alert" className="nm-feedback nm-feedback-error">{error}</p>}<button className="nm-button nm-button-primary" disabled={busy} onClick={() => void applyProposal()}>Xác nhận thay đổi</button></div></NutriModal>}
    {selected && <NutriModal title="Chi tiết thông báo" close={() => setQuery({})}><div className="nm-form">{detail ? <><h3>{reminderNames[detail.reminder_type ?? ""] ?? "Lịch nhắc"}</h3><p>Lần nhắc: {when(detail.scheduled_at)}</p><p>Đã đọc: {detail.read_at ? when(detail.read_at) : "—"}</p><Link className="nm-button nm-button-primary" to={destination(detail.reminder_type)}>Mở chức năng tương ứng</Link></> : <p role="status">{error || "Đang mở thông báo…"}</p>}</div></NutriModal>}
  </>;
}
