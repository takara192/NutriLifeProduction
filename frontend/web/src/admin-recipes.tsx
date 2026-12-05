import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { NutriModal, confirmAction } from "./nutri-controls";
import { productRequest } from "./product-api";

type Ingredient = { foodId: string; displayName: string | null; amount: string; unit: string };
type Food = { id: string; name: string; units: string[] };
type Recipe = { id: string; revision: number; title: string | null; ownerId: string | null; archivedAt: string | null; publishedVersionId: string | null; updatedAt: string };
type Version = { id: string; version: number; title: string | null; instructions: string | null; servings: string | null; state: "ACTIVE" | "DRAFT"; mealTypesJson: string | string[]; ingredients: Ingredient[]; energyKcal: string | null; proteinG: string | null; carbG: string | null; fatG: string | null };
type Editor = { id?: string; revision?: number; title: string; instructions: string; servings: string; state: "ACTIVE" | "DRAFT"; mealTypes: string[]; ingredients: Ingredient[]; readOnly?: boolean; nutrition?: Version; versions?: Version[] };
type Decision = { row: Recipe; restore: boolean };
const request = <T,>(path: string, method = "GET", body?: unknown, signal?: AbortSignal) => productRequest<T>(`/api/admin/${path}`, { method, signal, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const meals = [["BREAKFAST", "Sáng"], ["LUNCH", "Trưa"], ["DINNER", "Tối"], ["SNACK", "Phụ"]];
const empty = (): Editor => ({ title: "", instructions: "", servings: "1", state: "ACTIVE", mealTypes: ["LUNCH"], ingredients: [{ foodId: "", displayName: null, amount: "100", unit: "g" }] });

export function AdminRecipes() {
  const [items, setItems] = useState<Recipe[]>([]), [total, setTotal] = useState(0), [page, setPage] = useState(1), [query, setQuery] = useState(""), [search, setSearch] = useState(""), [status, setStatus] = useState("all"), [tick, setTick] = useState(0);
  const [loading, setLoading] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState(""), [message, setMessage] = useState("");
  const [editor, setEditor] = useState<Editor | null>(null), [decision, setDecision] = useState<Decision | null>(null), [reason, setReason] = useState("");
  const [foods, setFoods] = useState<Food[]>([]), [foodQuery, setFoodQuery] = useState(""), [foodSearch, setFoodSearch] = useState(""), [foodPage, setFoodPage] = useState(1), [moreFoods, setMoreFoods] = useState(false), [foodLoading, setFoodLoading] = useState(false);
  useEffect(() => {
    const controller = new AbortController(); setLoading(true); setError("");
    request<{ items: Recipe[]; total: number }>(`recipes?${new URLSearchParams({ q: search, status, page: String(page) })}`, "GET", undefined, controller.signal)
      .then(result => { setItems(result.items); setTotal(result.total); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
  }, [search, status, page, tick]);
  useEffect(() => {
    if (!editor || editor.readOnly) return;
    const controller = new AbortController(); setFoodLoading(true);
    request<{ items: Food[]; has_more: boolean }>(`recipe-foods?${new URLSearchParams({ q: foodSearch, page: String(foodPage) })}`, "GET", undefined, controller.signal)
      .then(result => { setFoods(result.items); setMoreFoods(result.has_more); }).catch(e => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setFoodLoading(false); });
    return () => controller.abort();
  }, [!!editor, editor?.readOnly, foodSearch, foodPage]);
  function begin(value: Editor) { setEditor(value); setReason(""); setError(""); setFoodQuery(""); setFoodSearch(""); setFoodPage(1); }
  async function inspect(row: Recipe, readOnly: boolean) {
    setBusy(true); setError("");
    try {
      const result = await request<{ recipe: Recipe; versions: Version[] }>(`recipes/${row.id}`);
      const version = result.versions[0];
      begin({ ...empty(), id: row.id, revision: result.recipe.revision, ...(version ? { title: version.title || "", instructions: version.instructions || "", servings: version.servings || "1", state: version.state,
        mealTypes: typeof version.mealTypesJson === "string" ? JSON.parse(version.mealTypesJson) : version.mealTypesJson,
        ingredients: version.ingredients.map(item => ({ ...item, amount: String(item.amount) })), nutrition: version } : {}), readOnly, versions: result.versions });
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  function change<K extends keyof Editor>(key: K, value: Editor[K]) { setEditor(current => current ? { ...current, [key]: value } : null); }
  function ingredient(index: number, values: Partial<Ingredient>) { if (editor) change("ingredients", editor.ingredients.map((item, i) => i === index ? { ...item, ...values } : item)); }
  async function save(event: FormEvent) {
    event.preventDefault(); if (!editor || busy || editor.readOnly) return;
    setBusy(true); setError(""); setMessage("");
    try {
      await request(`recipes${editor.id ? `/${editor.id}` : ""}`, editor.id ? "PUT" : "POST", {
        title: editor.title, instructions: editor.instructions, servings: editor.servings, state: editor.state, mealTypes: editor.mealTypes,
        ingredients: editor.ingredients.map(({ foodId, displayName, amount, unit }) => ({ foodId, displayName, amount, unit })),
        ...(editor.id ? { revision: editor.revision } : {}), reason,
      }); setEditor(null); setMessage("Đã lưu công thức. Dinh dưỡng do backend tính từ nguyên liệu."); setTick(t => t + 1);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  async function decide(event: FormEvent) {
    event.preventDefault(); if (!decision || busy) return;
    if (!await confirmAction(decision.restore ? "Công thức sẽ trở lại danh sách sử dụng." : "Lưu trữ công thức và giữ nguyên phiên bản đã dùng trong thực đơn.", { action: decision.restore ? "Khôi phục" : "Xóa mềm", danger: !decision.restore })) return;
    setBusy(true); setError("");
    try {
      const { row, restore } = decision;
      await request(`recipes/${row.id}${restore ? "/restore" : ""}`, restore ? "POST" : "DELETE", { revision: row.revision, reason });
      setDecision(null); setMessage(restore ? "Đã khôi phục công thức." : "Đã xóa mềm công thức."); setTick(t => t + 1);
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return <><form className="nm-admin-toolbar" onSubmit={e => { e.preventDefault(); setSearch(query); setPage(1); }}><label className="nm-admin-search">Tìm công thức<input value={query} maxLength={100} onChange={e => setQuery(e.target.value)} /></label><label>Trạng thái<select value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}><option value="all">Tất cả</option><option value="active">Chưa lưu trữ</option><option value="inactive">Đã lưu trữ</option></select></label><button className="nm-button" disabled={loading}>Tìm kiếm</button><button type="button" className="nm-button" disabled={loading} onClick={() => setTick(t => t + 1)}>Làm mới</button><button type="button" className="nm-button nm-button-primary" disabled={busy} onClick={() => begin(empty())}>Thêm công thức</button></form>
    {error && !editor && !decision && <p role="alert" className="nm-admin-error">{error}</p>}{message && <p role="status" className="nm-admin-success">{message}</p>}{loading ? <p role="status">Đang tải…</p> : <section className="nm-card"><div className="nm-admin-table-wrap"><table className="nm-admin-table"><thead><tr>{["Công thức", "Phạm vi", "Trạng thái", "Cập nhật", "Thao tác"].map(label => <th key={label}>{label}</th>)}</tr></thead><tbody>{items.map(row => <tr key={row.id}><td><strong>{row.title || "Chưa đặt tên"}</strong><small>{row.id}</small></td><td>{row.ownerId ? "Cá nhân" : "Hệ thống"}</td><td>{row.archivedAt ? "Đã lưu trữ" : row.publishedVersionId ? "Đã công bố" : "Bản nháp"}</td><td>{new Date(row.updatedAt).toLocaleString("vi-VN")}</td><td><button className="nm-text-button" disabled={busy} onClick={() => void inspect(row, true)}>Xem</button><button className="nm-text-button" disabled={busy || !!row.archivedAt} onClick={() => void inspect(row, false)}>Sửa</button><button className="nm-text-button" disabled={busy} onClick={() => { setDecision({ row, restore: !!row.archivedAt }); setReason(""); setError(""); }}>{row.archivedAt ? "Khôi phục" : "Xóa"}</button></td></tr>)}{!items.length && <tr><td colSpan={5}>Không có công thức phù hợp.</td></tr>}</tbody></table></div><div className="nm-admin-pagination"><span>{total} bản ghi · Trang {page}/{Math.max(1, Math.ceil(total / 20))}</span><button className="nm-button" disabled={page === 1} onClick={() => setPage(p => p - 1)}>Trước</button><button className="nm-button" disabled={page * 20 >= total} onClick={() => setPage(p => p + 1)}>Sau</button></div></section>}
    <p className="nm-admin-note">Công thức mới là nội dung hệ thống. Sửa tạo phiên bản mới, giữ quyền sở hữu và bản công bố cũ khi lưu nháp. Xóa mềm giữ nguyên thực đơn và snapshot lịch sử.</p>
    {decision && <NutriModal title={decision.restore ? "Khôi phục công thức" : "Xóa mềm công thức"} close={() => setDecision(null)} busy={busy}><form className="nm-form" onSubmit={event => void decide(event)}>{error && <p role="alert" className="nm-admin-error">{error}</p>}<p>{decision.row.title || "Công thức chưa đặt tên"}</p><label>Lý do<textarea required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label><button className="nm-button nm-button-primary" disabled={busy}>Xác nhận</button></form></NutriModal>}
    {editor && <NutriModal title={editor.readOnly ? "Nội dung công thức" : editor.id ? "Sửa công thức" : "Thêm công thức hệ thống"} close={() => setEditor(null)} busy={busy}><form className="nm-form nm-admin-form" onSubmit={event => void save(event)}>
      {error && <p role="alert" className="nm-admin-error">{error}</p>}{editor.readOnly && !!editor.versions?.length && <label>Phiên bản<select value={editor.nutrition?.id || ""} onChange={event => {
        const version = editor.versions?.find(item => item.id === event.target.value); if (!version) return;
        setEditor({ ...editor, title: version.title || "", instructions: version.instructions || "", servings: version.servings || "1", state: version.state,
          mealTypes: typeof version.mealTypesJson === "string" ? JSON.parse(version.mealTypesJson) : version.mealTypesJson,
          ingredients: version.ingredients.map(item => ({ ...item, amount: String(item.amount) })), nutrition: version });
      }}>{editor.versions.map(version => <option key={version.id} value={version.id}>Phiên bản {version.version} · {version.state === "ACTIVE" ? "Đã công bố" : "Bản nháp"}</option>)}</select></label>}<label>Tên công thức<input required maxLength={150} readOnly={editor.readOnly} value={editor.title} onChange={e => change("title", e.target.value)} /></label><label>Số phần<input required type="number" min="0.000001" step="0.000001" readOnly={editor.readOnly} value={editor.servings} onChange={e => change("servings", e.target.value)} /></label><fieldset disabled={editor.readOnly}><legend>Loại bữa</legend><div className="nm-admin-recipe-meals">{meals.map(([code, label]) => <label className="nm-admin-checkbox" key={code}><input type="checkbox" checked={editor.mealTypes.includes(code)} onChange={e => change("mealTypes", e.target.checked ? [...editor.mealTypes, code] : editor.mealTypes.filter(item => item !== code))} />{label}</label>)}</div></fieldset>
      {!editor.readOnly && <section><label>Tìm nguyên liệu dùng chung<input value={foodQuery} maxLength={100} onChange={e => setFoodQuery(e.target.value)} /></label><div className="nm-admin-actions"><button type="button" className="nm-button" onClick={() => { setFoodSearch(foodQuery); setFoodPage(1); }}>Tìm nguyên liệu</button><button type="button" className="nm-text-button" disabled={foodPage <= 1 || foodLoading} onClick={() => setFoodPage(p => p - 1)}>Trước</button><button type="button" className="nm-text-button" disabled={!moreFoods || foodLoading} onClick={() => setFoodPage(p => p + 1)}>Sau</button></div>{foodLoading && <p role="status">Đang tải nguyên liệu…</p>}</section>}
      <fieldset disabled={editor.readOnly}><legend>Nguyên liệu</legend>{editor.ingredients.map((item, index) => {
        const selected = foods.find(food => food.id === item.foodId), units = [...new Set([item.unit, ...(selected?.units ?? ["g"])])];
        return <div className="nm-admin-recipe-ingredient" key={index}><label>Thực phẩm<select required value={item.foodId} onChange={e => { const food = foods.find(value => value.id === e.target.value); ingredient(index, { foodId: e.target.value, displayName: food?.name ?? null, unit: "g" }); }}><option value="">Chọn thực phẩm</option>{item.foodId && !selected && <option value={item.foodId}>{item.displayName || item.foodId}</option>}{foods.map(food => <option key={food.id} value={food.id}>{food.name}</option>)}</select></label><div className="nm-admin-grid"><label>Định lượng<input type="number" required min="0.000001" step="0.000001" value={item.amount} onChange={e => ingredient(index, { amount: e.target.value })} /></label><label>Đơn vị<select value={item.unit} onChange={e => ingredient(index, { unit: e.target.value })}>{units.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select></label></div>{!editor.readOnly && <button type="button" className="nm-text-button" disabled={editor.ingredients.length <= 1} onClick={() => change("ingredients", editor.ingredients.filter((_, i) => index !== i))}>Bỏ nguyên liệu</button>}</div>;
      })}{!editor.readOnly && <button type="button" className="nm-text-button" disabled={editor.ingredients.length >= 50} onClick={() => change("ingredients", [...editor.ingredients, { foodId: "", displayName: null, amount: "100", unit: "g" }])}>Thêm nguyên liệu</button>}</fieldset>
      <label>Hướng dẫn<textarea rows={4} maxLength={4000} readOnly={editor.readOnly} value={editor.instructions} onChange={e => change("instructions", e.target.value)} /></label>
      {editor.readOnly ? <p>Dinh dưỡng toàn công thức: {editor.nutrition?.energyKcal ?? "—"} kcal · Đạm {editor.nutrition?.proteinG ?? "—"} g · Carb {editor.nutrition?.carbG ?? "—"} g · Béo {editor.nutrition?.fatG ?? "—"} g</p> : <><label>Trạng thái lưu<select value={editor.state} onChange={e => change("state", e.target.value as "ACTIVE" | "DRAFT")}><option value="ACTIVE">Công bố</option><option value="DRAFT">Lưu nháp</option></select></label><label>Lý do thay đổi<textarea required minLength={5} maxLength={500} value={reason} onChange={e => setReason(e.target.value)} /></label><p className="nm-admin-note">Dinh dưỡng được backend tính lại từ thực phẩm và đơn vị; không nhập tổng kcal bằng tay.</p><button className="nm-button nm-button-primary" disabled={busy}>{busy ? "Đang lưu…" : "Lưu công thức"}</button></>}
    </form></NutriModal>}
  </>;
}
