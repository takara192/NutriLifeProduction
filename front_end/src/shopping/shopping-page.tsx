import { ChoiceField } from "../nutri-controls";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../recipes/api";
import { ApiError } from "../recipes/api";
import { LoadError } from "../recipes/shared";
import { formatDate, shiftDate } from "../weekly-plans/types";

type Contribution = { planItemId: string; recipeVersionId: string; ingredientId: string; recipeTitle: string; quantity: string; unit: string };
type ShoppingItem = { id: string; foodId: string; name: string; unit: string; computedQty: string; overrideQty: string | null;
  previousComputedQty: string | null; status: "PENDING" | "PURCHASED" | "NEEDS_REVIEW" | "ARCHIVED"; contributions: Contribution[];
  archivedSnapshot?: {status: "PENDING" | "PURCHASED" | "NEEDS_REVIEW"; computedQty: string; overrideQty: string | null; purchaseQty: string; contributions: Contribution[]} | null };
type ShoppingList = { id: string | null; planId: string; sourceRevision: number | null; planRevision: number; revision: number;
  state: "STALE" | "CURRENT"; items: ShoppingItem[] };
type Week = { plan: { id: string; revision: number } | null; weekStart: string };
const labels = { PENDING: "Cần mua", PURCHASED: "Đã mua", NEEDS_REVIEW: "Cần xem lại", ARCHIVED: "Đã lưu trữ" };
const quantityFormatter = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 6 });
const displayNumber = (value: string) => quantityFormatter.format(Number(value));

export function ShoppingPage() {
  const [params, setParams] = useSearchParams();
  const week = params.get("week") ?? "";
  return <ShoppingWeek key={week} week={week} onNavigate={(nextWeek) => setParams(nextWeek ? { week: nextWeek } : {})} />;
}

function ShoppingWeek({ week, onNavigate }: { week: string; onNavigate: (week: string) => void }) {
  const [weekStart, setWeekStart] = useState<string | null>(null);
  const [data, setData] = useState<ShoppingList | null>(null);
  const [plan, setPlan] = useState<Week["plan"]>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<ApiError | null>(null);
  const requestVersion = useRef(0);
  const mounted = useRef(false);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("ACTIVE");
  const load = useCallback(async (signal?: AbortSignal) => {
    const version = ++requestVersion.current;
    const current = () => mounted.current && version === requestVersion.current && !signal?.aborted;
    setLoading(true); setLoadError(null);
    try {
      const snapshot = await api<Week>(`/weekly-plans${week ? `?week=${encodeURIComponent(week)}` : ""}`, { signal });
      if (!current()) return;
      setWeekStart(snapshot.weekStart);
      const list = snapshot.plan ? await api<ShoppingList>(`/weekly-plans/${snapshot.plan.id}/shopping-list`, { signal }) : null;
      if (current()) { setPlan(snapshot.plan); setData(list); }
    } catch (reason) {
      if (current()) { setPlan(null); setData(null); setLoadError(reason instanceof ApiError ? reason : new ApiError(0)); }
    } finally { if (current()) setLoading(false); }
  }, [week]);
  useEffect(() => {
    mounted.current = true;
    const request = new AbortController();
    setError("");
    void load(request.signal);
    return () => { mounted.current = false; request.abort(); requestVersion.current++; };
  }, [load]);

  async function refresh() {
    if (!plan) return;
    setBusy(true); setError("");
    try {
      const list = await api<ShoppingList>(`/weekly-plans/${plan.id}/shopping-list/refresh`, { method: "POST", data: { expectedPlanRevision: plan.revision } });
      if (mounted.current) setData(list);
    }
    catch (reason) { if (mounted.current) { setError(reason instanceof ApiError ? reason.message : "Không thể làm mới danh sách."); await load(); } }
    finally { if (mounted.current) setBusy(false); }
  }
  async function update(item: ShoppingItem, values: { overrideQty?: string | null; status?: "PENDING" | "PURCHASED" }) {
    if (!data || data.state !== "CURRENT") return;
    setBusy(true); setError("");
    try {
      await api(`/shopping-items/${item.id}`, { method: "PATCH", data: { expectedListRevision: data.revision, ...values } });
      if (!mounted.current) return;
      if (values.overrideQty !== undefined) setDrafts((previous) => { const next = { ...previous }; delete next[item.id]; return next; });
      await load();
    }
    catch (reason) {
      if (!mounted.current) return;
      setError(reason instanceof ApiError ? reason.message : "Không thể cập nhật nguyên liệu.");
      if (!(reason instanceof ApiError) || reason.status !== 422) await load();
    }
    finally { if (mounted.current) setBusy(false); }
  }
  const rows = data?.items.filter((item) => filter === "ACTIVE" ? item.status !== "ARCHIVED" : item.status === filter) ?? [];
  const archivedCount = data?.items.filter((item) => item.status === "ARCHIVED").length ?? 0;
  return <>
    <div className="page-heading"><div><p className="card-labels"><span className="pill">Mua sắm</span></p><h1>Danh sách mua sắm</h1>
      {weekStart && <p className="muted plan-period">{formatDate(weekStart)} – {formatDate(shiftDate(weekStart, 6))}
        {data && ` · Nguồn ${data.sourceRevision ?? "chưa làm mới"} / thực đơn ${data.planRevision}`}</p>}</div>
      <button className="button primary" disabled={!plan || busy || loading} onClick={() => void refresh()}>{busy ? "Đang xử lý…" : "Làm mới từ thực đơn"}</button></div>
    <nav className="panel shopping-toolbar" aria-label="Chọn tuần mua sắm">
      <div className="actions">
        <button type="button" className="button secondary compact" disabled={busy || !weekStart}
          onClick={() => { if (weekStart) onNavigate(shiftDate(weekStart, -7)); }}>Tuần trước</button>
        <button type="button" className="button secondary compact" disabled={busy || !week}
          onClick={() => onNavigate("")}>Tuần hiện tại</button>
        <button type="button" className="button secondary compact" disabled={busy || !weekStart}
          onClick={() => { if (weekStart) onNavigate(shiftDate(weekStart, 7)); }}>Tuần sau</button>
      </div>
    </nav>
    {error && <p className="plan-error" role="alert">{error}</p>}
    {loading ? <p role="status">Đang tải danh sách mua sắm…</p> : loadError ? <LoadError error={loadError} retry={() => void load()} subject="danh sách mua sắm" /> : !plan ? <section className="panel notice">
      <h2>Chưa có thực đơn tuần</h2><p>Tạo thực đơn trước để tính nguyên liệu cần mua.</p>
      {weekStart && <Link className="button secondary" to={`/weekly-plans?week=${encodeURIComponent(weekStart)}`}>Mở thực đơn tuần này</Link>}
    </section> : <>
      {data?.state === "STALE" && <p className="plan-error" role="status">Thực đơn đã thay đổi. Làm mới danh sách trước khi đánh dấu đã mua.</p>}
      {archivedCount > 0 && <p className="panel notice" role="status">Có {archivedCount} nguyên liệu không còn trong thực đơn. Chọn “Đã lưu trữ” để kiểm tra lượng đã chỉnh hoặc đã mua trước đó.</p>}
      <section className="panel shopping-toolbar"><label>Lọc danh sách<ChoiceField aria-label="Lọc danh sách mua sắm" value={filter} onChange={(event) => setFilter(event.target.value)}>
        <option value="ACTIVE">Đang cần xử lý</option><option value="PENDING">Cần mua</option><option value="PURCHASED">Đã mua</option>
        <option value="NEEDS_REVIEW">Cần xem lại</option><option value="ARCHIVED">Đã lưu trữ</option></ChoiceField></label>
        <span className="muted">Revision danh sách: {data?.revision ?? 0}</span></section>
      {!rows.length ? <section className="panel notice"><h2>Không có nguyên liệu</h2><p>Danh sách sẽ được tính từ các món đang có trong thực đơn.</p></section> :
        <div className="shopping-list">{rows.map((item) => <ShoppingRow key={item.id} item={item} disabled={busy || data?.state !== "CURRENT"}
          quantity={drafts[item.id] ?? item.overrideQty ?? ""} onQuantityChange={(value) => setDrafts((previous) => ({ ...previous, [item.id]: value }))}
          onUpdate={(values) => void update(item, values)} />)}</div>}
    </>}
  </>;
}

function ShoppingRow({ item, disabled, onUpdate, quantity, onQuantityChange }: { item: ShoppingItem; disabled: boolean; quantity: string; onQuantityChange: (value: string) => void;
  onUpdate: (values: { overrideQty?: string | null; status?: "PENDING" | "PURCHASED" }) => void }) {
  const archive = item.status === "ARCHIVED" ? item.archivedSnapshot : null;
  const contributions = archive?.contributions ?? item.contributions;
  return <article className="panel shopping-row">
    <div className="shopping-item-heading"><div><h2>{item.name}</h2><span className={`pill ${item.status === "PURCHASED" ? "active" : item.status === "NEEDS_REVIEW" ? "draft" : ""}`}>{labels[item.status]}</span></div>
      {item.previousComputedQty !== null && item.status === "NEEDS_REVIEW" && <small>Trước đây: {displayNumber(item.previousComputedQty)} {item.unit}</small>}</div>
    {item.status === "ARCHIVED" && <p>{archive
      ? `Trước lưu trữ: ${labels[archive.status]} · Lượng mua ${displayNumber(archive.purchaseQty)} ${item.unit}`
      : "Không có snapshot trạng thái mua trước khi lưu trữ."}</p>}
    <dl className="shopping-quantities"><div><dt>Tính từ thực đơn</dt><dd>{displayNumber(item.computedQty)} {item.unit}</dd></div>
      <div><dt>Lượng mua</dt><dd>{displayNumber(item.overrideQty ?? item.computedQty)} {item.unit}</dd></div></dl>
    <details><summary>Đóng góp từ {new Set(contributions.map(({ planItemId }) => planItemId)).size} món</summary><ul>{contributions.map((source) => <li key={`${source.planItemId}/${source.ingredientId}`}>{source.recipeTitle}: {displayNumber(source.quantity)} {source.unit}</li>)}</ul></details>
    {item.status !== "ARCHIVED" && <div className="shopping-actions"><label>Lượng chỉnh<input inputMode="decimal" type="number" min="0" step="0.000001" value={quantity} disabled={disabled}
      placeholder={item.computedQty} onChange={(event) => onQuantityChange(event.target.value)} /></label>
      <button className="button secondary compact" disabled={disabled} onClick={() => onUpdate({ overrideQty: quantity === "" ? null : quantity, ...(item.status === "NEEDS_REVIEW" ? { status: "PENDING" as const } : {}) })}>Lưu lượng</button>
      <button className="button secondary compact" disabled={disabled} onClick={() => onUpdate({ status: item.status === "PURCHASED" ? "PENDING" : "PURCHASED" })}>{item.status === "PURCHASED" ? "Bỏ đánh dấu" : "Đánh dấu đã mua"}</button>
    </div>}
  </article>;
}
