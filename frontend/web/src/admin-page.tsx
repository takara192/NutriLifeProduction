import { useEffect, useState } from "react";
import { Route, Routes, Navigate, useLocation } from "react-router-dom";
import { productRequest } from "./product-api";
import type { Account } from "./product-api";
import { NutriModal, confirmAction } from "./nutri-controls";
import { AdminRecipes } from "./admin-recipes";
import { adminSections } from "./admin-navigation";
import "./admin.css";

const workoutAuditLabels: Record<string, string> = {
  "workout.exercise.create": "Thêm bài tập",
  "workout.exercise.update": "Cập nhật bài tập",
  "workout.program.open_draft": "Tạo bản nháp chương trình",
  "workout.program.update": "Cập nhật bản nháp chương trình",
  "workout.program.publish": "Công bố chương trình",
};

type Row = Record<string, any>;
type Result = { items: Row[]; total: number; page: number; page_size: number };
type FoodSafety = { tags: string[]; complete: boolean };
type FoodSafetyEditor = { id: number; name: string; tags: string; complete: boolean; reason: string };
const tabs = adminSections.map(({ path, label }) => [path, label]);
const when = (value: string) => value ? new Date(value).toLocaleString("vi-VN") : "—";
const active = (row: Row) => !!row.is_active;
const api = <T,>(path: string, method = "GET", body?: unknown) => productRequest<T>(`/api/admin/${path}`, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const stateLabel = (row: Row) => row.archivedAt ? "Đã lưu trữ" : row.publishedVersionId ? "Đã công bố" : "Bản nháp";

export function AdminPage({ account }: { account: Account | null }) {
  const location = useLocation();
  const current = adminSections.find(item => location.pathname === `/admin/${item.path}`) ?? adminSections[0];
  if (account?.role !== "admin") return <section className="nm-card nm-form"><h1>Không có quyền truy cập</h1><p>Khu vực này chỉ dành cho tài khoản đã được cấp quyền quản trị.</p></section>;
  return <div className="nm-admin"><div className="nm-title"><div><h1>{current.label}</h1><p>{current.description}</p></div><span className="nm-admin-badge">Quản trị viên</span></div>
    <Routes><Route index element={<Navigate to="overview" replace />} /><Route path="overview" element={<Overview />} />
      <Route path="recipes" element={<AdminRecipes />} />{tabs.slice(1).filter(([path]) => path !== "recipes").map(([path]) => <Route key={path} path={path} element={<AdminList key={path} kind={path} />} />)}<Route path="*" element={<Navigate to="overview" replace />} /></Routes></div>;
}
function Overview() {
  const [data, setData] = useState<Row | null>(null), [error, setError] = useState("");
  const load = () => { setError(""); api<Row>("overview").then(setData).catch(e => setError(e.message)); };
  useEffect(load, []);
  const labels: Record<string, string> = { users: "Tài khoản", foods: "Thực phẩm", Recipes: "Công thức", WeeklyPlans: "Thực đơn tuần", meals: "Bữa đã ghi", water_entries: "Lần uống nước", workouts: "Buổi tập", reminderrules: "Lịch nhắc" };
  return <><div className="nm-admin-toolbar"><p>Dữ liệu tổng hợp toàn hệ thống</p><button className="nm-button" onClick={load}>Làm mới</button></div>{error && <p role="alert" className="nm-admin-error">{error}</p>}{!data && !error && <p role="status">Đang tải thống kê…</p>}{data && <><div className="nm-admin-stats">{Object.entries(labels).map(([key, label]) => <section className="nm-card" key={key}><span>{label}</span><strong>{Number(data.counts[key]).toLocaleString("vi-VN")}</strong></section>)}</div><section className="nm-card nm-form"><h2>Vận hành</h2><dl className="nm-admin-info"><div><dt>Cơ sở dữ liệu</dt><dd>Đã kết nối</dd></div><div><dt>Phiên còn hiệu lực</dt><dd>{data.active_sessions}</dd></div><div><dt>Tài khoản bị khóa</dt><dd>{data.disabled_users}</dd></div><div><dt>Push đang chờ hoặc lỗi</dt><dd>{data.pending_push}</dd></div><div><dt>Cập nhật</dt><dd>{when(data.checked_at)}</dd></div></dl><p className="nm-admin-note">Số liệu chỉ phản ánh bản ghi trong cơ sở dữ liệu. Trạng thái kết nối không xác nhận Google, email hay dịch vụ AI đang hoạt động.</p></section></>}</>;
}
function AdminList({ kind }: { kind: string }) {
  const location = useLocation();
  const [data, setData] = useState<Result | null>(null), [q, setQ] = useState(""), [search, setSearch] = useState(""), [status, setStatus] = useState("all"), [role, setRole] = useState("all"), [page, setPage] = useState(1);
  const [error, setError] = useState(""), [message, setMessage] = useState(""), [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [tick, setTick] = useState(0);
  const [edit, setEdit] = useState<Row | null>(null), [detail, setDetail] = useState<Row | null>(null), [recipeDetail, setRecipeDetail] = useState<Row | null>(null), [why, setWhy] = useState("");
  const [foodSafety, setFoodSafety] = useState<FoodSafetyEditor | null>(null);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    productRequest<Result>(`/api/admin/${kind}?${new URLSearchParams({ q: search, status, role, page: String(page) })}`, { signal: controller.signal })
      .then(setData).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [kind, search, status, role, page, tick, location.key]);
  const reload = () => setTick(t => t + 1);
  async function run(work: () => Promise<unknown>, success = "Đã lưu thay đổi.") {
    if (busy) return; setBusy(true); setError(""); setMessage("");
    try { await work(); setEdit(null); setDetail(null); setWhy(""); setMessage(success); reload(); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function open(row: Row) { setEdit(structuredClone(row)); setWhy(""); setError(""); }
  async function inspect(row: Row) {
    setBusy(true); setError(""); setWhy("");
    try { setDetail(await api<Row>(`users/${row.id}`)); } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function openFoodSafety(row: Row) {
    setBusy(true);
    setError("");
    try {
      const current = await api<FoodSafety>(`foods/${row.id}/safety`);
      setFoodSafety({ id: row.id, name: row.name, tags: current.tags.join("\n"), complete: current.complete, reason: "" });
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  async function saveFoodSafety(event: React.FormEvent) {
    event.preventDefault();
    if (!foodSafety) return;
    const { id, tags, complete, reason } = foodSafety;
    const labels = [...new Set(tags.split("\n").map(tag => tag.trim()).filter(Boolean))];
    if (labels.length > 100 || labels.some(tag => tag.length > 120)) {
      setError("Nhập tối đa 100 nhãn, mỗi nhãn tối đa 120 ký tự.");
      return;
    }
    await run(async () => {
      await api(`foods/${id}/safety`, "PUT", { tags: labels, complete, reason });
      setFoodSafety(null);
    }, "Đã cập nhật thông tin thành phần.");
  }
  async function save(event: React.FormEvent) {
    event.preventDefault(); if (!edit) return;
    if (edit._action === "delete") {
      if (!await confirmAction("Bản ghi sẽ ngừng hoạt động, dữ liệu lịch sử được giữ lại. Có thể khôi phục từ bộ lọc Ngừng hoạt động.", { action: "Xóa mềm", danger: true })) return;
      return run(() => api(`${kind}/${edit.id}`, "DELETE", { reason: why, ...(kind === "exercises" ? { previous: edit.previous } : { revision: edit.revision }) }), "Đã xóa mềm bản ghi.");
    }
    if (kind === "users") {
      if (!edit.id) {
        if (edit.password !== edit.confirmation) { setError("Hai mật khẩu phải giống nhau."); return; }
        return run(() => api("users", "POST", { email: edit.email, name: edit.name, password: edit.password, role: edit.role, is_active: active(edit), reason: why }), "Đã tạo tài khoản chờ xác thực. Chủ Gmail cần nhập mã đã gửi để đăng nhập.");
      }
      if (!await confirmAction("Thay đổi quyền hoặc khóa tài khoản sẽ thu hồi các phiên đăng nhập của tài khoản đó.", { action: "Lưu thay đổi" })) return;
      return run(() => api(`users/${edit.id}`, "PATCH", { role: edit.role, is_active: active(edit), revision: edit.revision, email: edit.email, ...(edit.name?.trim() ? { name: edit.name } : {}), reason: why }));
    }
    if (kind === "foods") return run(() => api(`foods${edit.id ? `/${edit.id}` : ""}`, edit.id ? "PUT" : "POST", {
      name: edit.name, category: edit.category, calories: Number(edit.calories), protein: Number(edit.protein), carbs: Number(edit.carbs), fat: Number(edit.fat),
      servings: edit.servings.map((s: Row) => ({ name: s.name, grams: Number(s.grams) })), is_active: active(edit), ...(edit.id ? { revision: edit.revision } : {}), reason: why,
    }));
    if (kind === "exercises") return run(() => api(`exercises${edit.id ? `/${edit.id}` : ""}`, edit.id ? "PUT" : "POST", { name: edit.name, instructions: edit.instructions,
      is_active: active(edit), display_order: Number(edit.display_order), ...(edit.id ? { previous: edit.previous } : { code: edit.code, measurement_mode: edit.measurement_mode }), reason: why }));
    if (kind === "recipes" && await confirmAction("Công thức sẽ không còn được chọn cho thực đơn mới. Các phiên bản và thực đơn đã lưu được giữ lại.", { action: "Lưu trữ", danger: true }))
      return run(() => api(`recipes/${edit.id}/archive`, "POST", { revision: edit.revision, reason: why }));
  }
  const field = (key: string, value: unknown) => setEdit(row => ({ ...row, [key]: value }));
  const text = (key: string, label: string, max: number, type = "text") => <label key={key}>{label}<input required type={type} maxLength={max} min={0} step={type === "number" ? "0.1" : undefined} value={edit?.[key] ?? ""} onChange={e => field(key, e.target.value)} /></label>;
  return <><form className="nm-admin-toolbar" onSubmit={e => { e.preventDefault(); setSearch(q); setPage(1); }}><label className="nm-admin-search">Tìm kiếm<input aria-label="Tìm kiếm quản trị" maxLength={100} value={q} onChange={e => setQ(e.target.value)} placeholder={kind === "users" ? "Email tài khoản" : kind === "audit" ? "Người thực hiện, thao tác hoặc mã đối tượng" : "Tên…"} /></label>
    {kind !== "audit" && <label>Trạng thái<select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="all">Tất cả</option><option value="active">{kind === "recipes" ? "Chưa lưu trữ" : "Hoạt động"}</option><option value="inactive">{kind === "recipes" ? "Đã lưu trữ" : "Ngừng hoạt động"}</option></select></label>}
    {kind === "users" && <label>Vai trò<select value={role} onChange={e => { setRole(e.target.value); setPage(1); }}><option value="all">Tất cả</option><option value="member">Thành viên</option><option value="admin">Quản trị viên</option></select></label>}
    {kind === "users" && <button type="button" className="nm-button nm-button-primary" onClick={() => open({ name: "", email: "", password: "", confirmation: "", role: "member", is_active: true })}>Thêm tài khoản</button>}
    {kind === "exercises" && <button type="button" className="nm-button nm-button-primary" onClick={() => open({ name: "", code: "", instructions: "", measurement_mode: "REPS", display_order: 100, is_active: true })}>Thêm bài tập</button>}
    <button className="nm-button" type="submit" disabled={loading}>Tìm kiếm</button><button className="nm-button" type="button" disabled={loading} onClick={reload}>Làm mới</button>{kind === "foods" && <button type="button" className="nm-button nm-button-primary" onClick={() => open({ name: "", category: "", calories: 0, protein: 0, carbs: 0, fat: 0, is_active: true, servings: [{ name: "1 phần", grams: 100 }] })}>Thêm thực phẩm</button>}</form>
    {message && <p role="status" className="nm-admin-success">{message}</p>}{error && !edit && !foodSafety && <p role="alert" className="nm-admin-error">{error}</p>}{loading && <p role="status">Đang tải…</p>}
    {data && !loading && <section className="nm-card"><div className="nm-admin-table-wrap"><table className="nm-admin-table"><thead><tr>{(kind === "users" ? ["Tài khoản", "Vai trò", "Trạng thái", "Ngày tạo", "Thao tác"] : kind === "foods" ? ["Thực phẩm", "Nhóm", "Kcal / 100 g", "Trạng thái", "Thao tác"] : kind === "recipes" ? ["Công thức", "Phạm vi", "Trạng thái", "Cập nhật", "Thao tác"] : kind === "exercises" ? ["Bài tập", "Mã", "Cách đo", "Trạng thái", "Thao tác"] : ["Thời gian", "Người thực hiện", "Thao tác", "Đối tượng", "Chi tiết"]).map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>
    {data.items.map(row => <tr key={row.id}>{kind === "users" ? <><td><strong>{row.email}</strong><small>{row.name || "Chưa có tên"}</small></td><td>{row.role === "admin" ? "Quản trị viên" : "Thành viên"}</td><td><Status value={active(row)} />{!!row.email_verification_required && <small>Chờ xác thực Gmail</small>}</td><td>{when(row.created)}</td><td><button className="nm-text-button" disabled={busy} onClick={() => void inspect(row)}>Xem phiên</button><button className="nm-text-button" onClick={() => open(row)}>Chỉnh sửa</button>{active(row) ? <button className="nm-text-button" onClick={() => open({ ...row, _action: "delete" })}>Xóa</button> : <button className="nm-text-button" onClick={() => open({ ...row, is_active: true })}>Khôi phục</button>}</td></> : kind === "foods" ? <><td><strong>{row.name}</strong><small>{row.servings.length} khẩu phần</small></td><td>{row.category}</td><td>{row.calories}</td><td><Status value={active(row)} /></td><td><button className="nm-text-button" onClick={() => open(row)}>Chỉnh sửa</button><button className="nm-text-button" disabled={busy} onClick={() => void openFoodSafety(row)}>Thành phần</button>{active(row) ? <button className="nm-text-button" onClick={() => open({ ...row, _action: "delete" })}>Xóa</button> : <button className="nm-text-button" onClick={() => open({ ...row, is_active: true })}>Khôi phục</button>}</td></> : kind === "recipes" ? <><td><strong>{row.title || "Chưa đặt tên"}</strong><small>{row.id}</small></td><td>{row.ownerId ? "Cá nhân" : "Hệ thống"}</td><td>{stateLabel(row)}</td><td>{when(row.updatedAt)}</td><td><button className="nm-text-button" disabled={busy} onClick={() => { setBusy(true); setError(""); api<Row>(`recipes/${row.id}`).then(setRecipeDetail).catch(e => setError(e.message)).finally(() => setBusy(false)); }}>Xem nội dung</button><button className="nm-text-button" disabled={!!row.archivedAt} onClick={() => open(row)}>Lưu trữ</button></td></> : kind === "exercises" ? <><td>{row.name}</td><td>{row.code}</td><td>{row.measurement_mode}</td><td><Status value={active(row)} /></td><td><button className="nm-text-button" onClick={() => open({ ...row, previous: JSON.stringify([row.name, row.instructions, active(row), row.display_order]) })}>Chỉnh sửa</button>{active(row) ? <button className="nm-text-button" onClick={() => open({ ...row, previous: JSON.stringify([row.name, row.instructions, active(row), row.display_order]), _action: "delete" })}>Xóa</button> : <button className="nm-text-button" onClick={() => open({ ...row, previous: JSON.stringify([row.name, row.instructions, active(row), row.display_order]), is_active: true })}>Khôi phục</button>}</td></> : <><td>{when(row.created)}</td><td>{row.email || row.actor_id}</td><td>{workoutAuditLabels[row.action] ?? row.action}</td><td className="nm-admin-id">{row.target_id}</td><td><details><summary>Xem chi tiết</summary><pre>{JSON.stringify(row.details, null, 2)}</pre></details></td></>}</tr>)}
    {!data.items.length && <tr><td colSpan={5}>Không có dữ liệu phù hợp.</td></tr>}</tbody></table></div><div className="nm-admin-pagination"><span>{data.total.toLocaleString("vi-VN")} bản ghi · Trang {page}/{Math.max(1, Math.ceil(data.total / 20))}</span><button className="nm-button" disabled={page <= 1} onClick={() => setPage(p => p - 1)}>Trước</button><button className="nm-button" disabled={page * 20 >= data.total} onClick={() => setPage(p => p + 1)}>Sau</button></div></section>}
    <p className="nm-admin-note">{kind === "foods" ? "Chỉ quản lý danh mục dùng chung. Giá trị dinh dưỡng tính trên 100 g; thay đổi không ghi đè snapshot trong công thức và nhật ký cũ." : kind === "recipes" ? "Quản trị viên có thể lưu trữ công thức không phù hợp; dữ liệu lịch sử và quyền sở hữu được giữ lại." : kind === "exercises" ? "Giữ nguyên mã và cách đo để bảo toàn hợp đồng camera, giáo án và lịch sử tập." : kind === "users" ? "Không xóa vĩnh viễn tài khoản. Khóa tài khoản thu hồi phiên, mở khóa yêu cầu đăng nhập lại." : "Nhật ký chỉ đọc, được ghi cùng giao dịch với thao tác quản trị."}</p>
    {foodSafety && <NutriModal title={`Thành phần của ${foodSafety.name}`} busy={busy} close={() => setFoodSafety(null)}>
      <form className="nm-form nm-admin-form" onSubmit={event => void saveFoodSafety(event)}>
        {error && <p role="alert" className="nm-admin-error">{error}</p>}
        <label>Nhãn thành phần, mỗi dòng một nhãn<textarea rows={5} value={foodSafety.tags}
          onChange={event => setFoodSafety({ ...foodSafety, tags: event.target.value })} /></label>
        <label className="nm-admin-checkbox"><input type="checkbox" checked={foodSafety.complete}
          onChange={event => setFoodSafety({ ...foodSafety, complete: event.target.checked })} />Đã kiểm tra đầy đủ các nhãn liên quan đến ràng buộc dinh dưỡng</label>
        <label>Lý do thay đổi<textarea required minLength={5} maxLength={500} value={foodSafety.reason}
          onChange={event => setFoodSafety({ ...foodSafety, reason: event.target.value })} /></label>
        <div className="nm-admin-actions"><button type="button" className="nm-button" disabled={busy}
          onClick={() => setFoodSafety(null)}>Hủy</button><button className="nm-button nm-button-primary" disabled={busy}>Lưu thông tin thành phần</button></div>
      </form>
    </NutriModal>}
    {edit && <NutriModal title={edit._action === "delete" ? "Xóa mềm bản ghi" : kind === "users" ? edit.id ? `Chỉnh sửa ${edit.email}` : "Thêm tài khoản" : kind === "recipes" ? "Lưu trữ công thức" : kind === "foods" ? edit.id ? "Chỉnh sửa thực phẩm" : "Thêm thực phẩm" : edit.id ? "Chỉnh sửa bài tập" : "Thêm bài tập"} close={() => setEdit(null)} busy={busy}><form className="nm-form nm-admin-form" onSubmit={e => void save(e)}>
      {error && <p role="alert" className="nm-admin-error">{error}</p>}{edit._action === "delete" ? <p>Xóa mềm <strong>{edit.email || edit.name}</strong>. Lịch sử vẫn được giữ lại.</p> : kind === "users" ? <>
        <label>Tên hiển thị<input required={!edit.id} maxLength={100} value={edit.name || ""} onChange={e => field("name", e.target.value)} /></label>
        <label>Email<input required type="email" maxLength={254} value={edit.email || ""} onChange={e => field("email", e.target.value)} /></label>
        {!edit.id && <><label>Mật khẩu ban đầu<input required type="password" autoComplete="new-password" minLength={10} maxLength={128} value={edit.password} onChange={e => field("password", e.target.value)} /></label><label>Nhập lại mật khẩu<input required type="password" autoComplete="new-password" minLength={10} maxLength={128} value={edit.confirmation} onChange={e => field("confirmation", e.target.value)} /></label></>}
      <label>Vai trò<select value={edit.role} onChange={e => field("role", e.target.value)}><option value="member">Thành viên</option><option value="admin">Quản trị viên</option></select></label><p>Đổi vai trò hoặc email sẽ thu hồi phiên đăng nhập. Email đang liên kết Google không thể đổi trực tiếp.</p></> : kind === "recipes" ? <p>{edit.title || "Công thức chưa đặt tên"}</p> : <>{text("name", "Tên", 120)}{kind === "exercises" && !edit.id && <>{text("code", "Mã bài (chữ thường, số, gạch dưới)", 64)}<label>Cách đo<select value={edit.measurement_mode} onChange={e => field("measurement_mode", e.target.value)}><option value="REPS">Số lần</option><option value="DURATION">Thời gian mỗi hiệp</option><option value="CONTINUOUS_DURATION">Thời gian liên tục</option></select></label><p className="nm-admin-note">Bài mới hỗ trợ ghi tay. Camera và đồng hồ chỉ có ở các mã bài đã được tích hợp.</p></>}{kind === "foods" ? <>{text("category", "Nhóm thực phẩm", 40)}<div className="nm-admin-grid">{[["calories", "Kcal / 100 g"], ["protein", "Đạm (g) / 100 g"], ["carbs", "Carb (g) / 100 g"], ["fat", "Chất béo (g) / 100 g"]].map(([key, label]) => text(key, label, 15, "number"))}</div><fieldset><legend>Khẩu phần</legend>{edit.servings.map((s: Row, i: number) => <div className="nm-admin-serving" key={i}><label>Tên<input required maxLength={80} value={s.name} onChange={e => field("servings", edit.servings.map((row: Row, index: number) => index === i ? { ...row, name: e.target.value } : row))} /></label><label>Gam<input type="number" required min="0.1" max="999999.9" step="0.1" value={s.grams} onChange={e => field("servings", edit.servings.map((row: Row, index: number) => index === i ? { ...row, grams: e.target.value } : row))} /></label><button type="button" className="nm-text-button" disabled={edit.servings.length <= 1} onClick={() => field("servings", edit.servings.filter((_: Row, index: number) => index !== i))}>Bỏ</button></div>)}<button type="button" className="nm-text-button" disabled={edit.servings.length >= 30} onClick={() => field("servings", [...edit.servings, { name: "", grams: 100 }])}>Thêm khẩu phần</button></fieldset></> : <><label>Hướng dẫn<textarea required maxLength={5000} rows={5} value={edit.instructions} onChange={e => field("instructions", e.target.value)} /></label>{text("display_order", "Thứ tự hiển thị", 6, "number")}</>}</>}
      {kind !== "recipes" && edit._action !== "delete" && <label className="nm-admin-checkbox"><input type="checkbox" checked={active(edit)} onChange={e => field("is_active", e.target.checked)} />Cho phép hoạt động</label>}
      <label>Lý do thay đổi<textarea required minLength={5} maxLength={500} value={why} onChange={e => setWhy(e.target.value)} placeholder="Tối thiểu 5 ký tự, được lưu vào nhật ký quản trị" /></label><div className="nm-admin-actions"><button type="button" className="nm-button" disabled={busy} onClick={() => setEdit(null)}>Hủy</button><button className="nm-button nm-button-primary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu thay đổi"}</button></div></form></NutriModal>}
    {recipeDetail && <NutriModal title="Nội dung công thức" close={() => setRecipeDetail(null)}><div className="nm-form">{recipeDetail.versions.length ? recipeDetail.versions.map((version: Row) => <article key={version.id}><h2>{version.title || "Chưa đặt tên"}</h2><p>Phiên bản {version.version} · {version.state === "ACTIVE" ? "Đã công bố" : "Bản nháp"} · {version.servings ?? "—"} phần</p><p>Kcal: {version.energyKcal ?? "—"} · Đạm: {version.proteinG ?? "—"} g · Carb: {version.carbG ?? "—"} g · Béo: {version.fatG ?? "—"} g (toàn công thức)</p><ul>{version.ingredients.map((item: Row, index: number) => <li key={index}>{item.displayName}: {item.amount} {item.unit}</li>)}</ul><p style={{ whiteSpace: "pre-wrap" }}>{version.instructions || "Chưa có hướng dẫn"}</p></article>) : <p>Chưa có phiên bản nội dung.</p>}</div></NutriModal>}
    {detail && <NutriModal title={`Phiên của ${detail.user.email}`} busy={busy} close={() => setDetail(null)}><div className="nm-form"><p>Liên kết Google: {detail.google_linked ? "Có" : "Chưa có"}</p>{detail.sessions.length ? detail.sessions.map((session: Row) => <article className="nm-admin-session" key={session.id}><strong>{session.device}</strong><p>Tạo: {when(session.created)} · Gần nhất: {when(session.last_seen)}</p></article>) : <p>Không có phiên còn hiệu lực.</p>}<form onSubmit={async e => { e.preventDefault(); if (await confirmAction("Tài khoản sẽ phải đăng nhập lại trên mọi thiết bị.", { action: "Thu hồi phiên", danger: true })) void run(() => api(`users/${detail.user.id}/revoke-sessions`, "POST", { reason: why }), "Đã thu hồi phiên."); }}><label>Lý do thu hồi<textarea required minLength={5} maxLength={500} value={why} onChange={e => setWhy(e.target.value)} /></label><button className="nm-button" disabled={busy || !detail.sessions.length || !detail.can_revoke_sessions}>Thu hồi tất cả phiên</button></form></div></NutriModal>}
  </>;
}
function Status({ value }: { value: boolean }) { return <span className={`nm-admin-status ${value ? "active" : "inactive"}`}>{value ? "Hoạt động" : "Đã khóa / ngừng"}</span>; }
