import { DateField } from "../nutri-controls";
import { useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, displayNumber } from "../recipes/api";
import type { ApiError } from "../recipes/api";
import { LoadError, useRecipeData } from "../recipes/shared";
import { AiNote, AiReason, Dialog, IdeaList, ItemEditor, PlanError, searchSuggestions, WarningList } from "./item-editor";
import { asInput, formatDate, formatDay, mealName, meals, shiftDate } from "./types";
import type { AiSelection, Dish, ItemInput, Preview, SavedDish, Slot, Week } from "./types";

type LocalDish = ItemInput & Partial<AiSelection> & { key: string; title: string };
type Edit = { slot: Slot; item?: Dish; key?: string; id?: string };
type Selection = Pick<Dish, "recipeVersionId" | "portions" | "title"> & { sourceToken?: string };
type PendingAction = { type: "delete" | "draft"; item: SavedDish };

export function WeeklyPlansPage() {
  const [parameters, setParameters] = useSearchParams();
  const anchor = parameters.get("week") ?? "";
  const revision = parameters.get("revision");
  const query = new URLSearchParams();
  if (anchor) query.set("week", anchor);
  if (revision) query.set("revision", revision);
  return <WeeklyPlanView key={query.toString()} path={`/weekly-plans?${query}`} onNavigate={(week, older) => {
    setParameters(older ? { week, revision: older } : week ? { week } : {});
  }} />;
}

function WeeklyPlanView({ path, onNavigate }: { path: string; onNavigate: (week: string, revision?: string) => void }) {
  const resource = useRecipeData<Week>(path);
  if (resource.loading && !resource.data) return <><h1>Thực đơn tuần</h1><p role="status">Đang tải thực đơn…</p></>;
  if (resource.error && (!resource.data || resource.error.status === 401 || resource.error.status === 404)) return <><h1>Thực đơn tuần</h1><LoadError error={resource.error} retry={resource.retry} subject="thực đơn" />
    <button className="button secondary" onClick={() => onNavigate("")}>Về tuần hiện tại</button></>;
  if (!resource.data) return null;
  return <>
    {resource.error && <LoadError error={resource.error} retry={resource.retry} subject="thực đơn" />}
    <WeekCalendar week={resource.data} onNavigate={onNavigate} reload={resource.retry}
      refreshing={resource.loading} loadFailed={Boolean(resource.error)} />
  </>;
}

function WeekCalendar({ week, onNavigate, reload, refreshing, loadFailed }: {
  week: Week; onNavigate: (week: string, revision?: string) => void; reload: () => void; refreshing: boolean; loadFailed: boolean;
}) {
  const navigate = useNavigate();
  const [local, setLocal] = useState<LocalDish[]>([]);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [editing, setEditing] = useState<Edit | null>(null);
  const [action, setAction] = useState<PendingAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const [notice, setNotice] = useState("");
  const [revisionInput, setRevisionInput] = useState<string | null>(null);
  const shownRevision = revisionInput ?? String(week.revision ?? "");
  const [dateInput, setDateInput] = useState(week.weekStart);
  const requests = useRef(new Map<string, string>());
  const { plan, weekStart, historical } = week;

  function requestId(data: unknown) {
    const key = JSON.stringify(data);
    const existing = requests.current.get(key);
    if (existing) return existing;
    const id = crypto.randomUUID();
    requests.current.set(key, id);
    return id;
  }

  async function run(task: () => Promise<void>) {
    setBusy(true); setError(null); setNotice("");
    try { await task(); }
    catch (failure) { setError(failure as ApiError); }
    finally { setBusy(false); }
  }

  function reloadLatest() {
    setEditing(null); setAction(null); setError(null);
    reload();
  }

  async function previewWeek(generate: boolean) {
    setGenerating(generate);
    await run(async () => {
      const result = await api<Preview>("/weekly-plan-previews", {
        method: "POST", data: { weekStart, ...(generate ? {} : { items: local.map(asInput) }) },
      });
      setPreview(generate ? result : { ...result, sourceToken: preview?.sourceToken, ideas: preview?.ideas, ai: preview?.ai });
      if (generate) setLocal(result.items.map((item) => ({ ...item, key: crypto.randomUUID() })));
    });
    setGenerating(false);
  }

  async function createWeek() {
    await run(async () => {
      const data = { weekStart, items: local.map(asInput), sourceToken: preview?.sourceToken };
      await api("/weekly-plans", { method: "POST", data: { ...data, requestId: requestId(data) } });
      setLocal([]); setPreview(null);
      setNotice("Đã lưu thực đơn tuần.");
      reload();
    });
  }

  function removeLocal(key: string) {
    setLocal((items) => items.filter((item) => item.key !== key));
    setPreview(null);
  }

  function choose(selection: Selection) {
    if (!editing) return;
    const { slot, key, id } = editing;
    if (!plan) {
      setLocal((items) => {
        const next = { ...slot, ...selection, key: key ?? crypto.randomUUID() };
        return key ? items.map((item) => item.key === key ? next : item) : [...items, next];
      });
      setPreview(null);
      setEditing(null);
      return;
    }
    void run(async () => {
      const data = {
        recipeVersionId: selection.recipeVersionId, portions: selection.portions, sourceToken: selection.sourceToken,
        expectedPlanRevision: plan.revision,
      };
      const add = { ...data, ...slot };
      await api(id ? `/plan-items/${id}` : `/weekly-plans/${plan.id}/items`, {
        method: id ? "PATCH" : "POST", data: id ? data : { ...add, requestId: requestId({ plan: plan.id, add }) },
      });
      setEditing(null);
      setNotice("Đã cập nhật thực đơn.");
      reload();
    });
  }

  async function confirmAction() {
    if (!action || !plan) return;
    const id = action.item.id;
    await run(async () => {
      if (action.type === "delete") {
        await api(`/plan-items/${id}?expectedPlanRevision=${plan.revision}`, { method: "DELETE" });
        setAction(null);
        setNotice("Đã bỏ món khỏi thực đơn.");
        reload();
      } else {
        const data = { expectedPlanRevision: plan.revision };
        const result = await api<{ draftId: string; url?: string }>(`/plan-items/${id}/meal-draft`, {
          method: "POST", data: { ...data, requestId: requestId({ ...data, draftFrom: id }) },
        });
        setAction(null);
        if (result.url?.startsWith("/") && !result.url.startsWith("//")) navigate(result.url);
        else setNotice(`Đã chuyển món sang nhật ký. Mã bản nháp ${result.draftId}.`);
      }
    });
  }

  const localPreviewValid = preview && preview.items.length === local.length && preview.items.every(
    (item, index) => item.recipeVersionId === local[index].recipeVersionId && item.date === local[index].date && item.mealType === local[index].mealType,
  );
  const days = !plan && localPreviewValid ? preview.days : week.days;
  const disabled = busy || refreshing;
  const writesDisabled = disabled || loadFailed;

  return <>
    <div className="page-heading"><div>
      <h1>Thực đơn tuần</h1>
      <p className="muted plan-period">{formatDate(weekStart)} – {formatDate(shiftDate(weekStart, 6))}</p>
    </div>
    {!plan && <div className="actions">
      <button className="button secondary" disabled={writesDisabled || (local.length > 0 && !preview?.sourceToken)}
        onClick={() => void previewWeek(true)}>{generating ? "AI đang gợi ý…" : preview?.sourceToken ? "Tạo lại gợi ý" : "Gợi ý cả tuần"}</button>
      <button className="button secondary" disabled={writesDisabled || !local.length} onClick={() => void previewWeek(false)}>Xem tổng dự kiến</button>
      <button className="button primary" disabled={writesDisabled || !local.length} onClick={() => void createWeek()}>Lưu thực đơn</button>
    </div>}
    {plan && !historical && <button className="button secondary" onClick={() => navigate(`/shopping?week=${weekStart}`)}>Danh sách mua sắm</button>}
    </div>
    <div className="panel plan-toolbar">
      <div className="actions">
        <button className="button secondary compact" disabled={disabled} onClick={() => onNavigate(shiftDate(weekStart, -7))}>Tuần trước</button>
        <button className="button secondary compact" disabled={disabled} onClick={() => onNavigate("")}>Tuần hiện tại</button>
        <button className="button secondary compact" disabled={disabled} onClick={() => onNavigate(shiftDate(weekStart, 7))}>Tuần sau</button>
      </div>
      <form className="actions" onSubmit={(event) => { event.preventDefault(); if (dateInput) onNavigate(dateInput); }}>
        <label>Chọn ngày<DateField value={dateInput} onChange={(event) => setDateInput(event.target.value)} required /></label>
        <button className="button secondary compact" disabled={disabled}>Mở tuần</button>
      </form>
      {plan && <form className="actions plan-revisions" onSubmit={(event) => {
        event.preventDefault();
        onNavigate(weekStart, shownRevision);
      }}>
        <label>Lịch sử phiên bản<input type="number" min="1" max={plan.revision} value={shownRevision}
          onChange={(event) => setRevisionInput(event.target.value)} required /></label>
        <button className="button secondary compact" disabled={disabled}>Xem</button>
        {historical && <button type="button" className="button secondary compact" onClick={() => onNavigate(weekStart)}>Bản hiện tại</button>}
      </form>}
    </div>

    <div className="actions plan-status">
      <span className={`pill ${plan && !historical ? "active" : "draft"}`}>
        {plan ? `Phiên bản ${week.revision}${historical ? " · Lịch sử" : ""}` : "Chưa lưu"}
      </span>
      {!plan && local.length > 0 && <button className="button secondary compact" disabled={disabled} onClick={() => {
        setLocal([]); setPreview(null); setError(null);
      }}>Xóa các món đang soạn</button>}
      {notice && <span role="status">{notice}</span>}
      {generating && <span role="status">AI đang chọn món trên máy cục bộ, có thể mất một đến hai phút…</span>}
      {refreshing && <span role="status">Đang tải lại…</span>}
    </div>
    {!plan && !local.length && <p>Thêm món vào từng bữa hoặc tạo gợi ý cho cả tuần.</p>}
    {historical && <p className="muted">Món theo phiên bản đã chọn. Mục tiêu và nhật ký hiển thị theo dữ liệu hiện tại.</p>}
    {error && !editing && !action && <PlanError error={error} reload={reloadLatest} />}
    {preview && <WarningList warnings={preview.warnings} />}
    {!plan && preview && <AiNote ai={preview.ai} />}

    <div className="week-calendar" aria-label="Lịch thực đơn bảy ngày">
      {days.map((day) => {
        const items: (SavedDish | LocalDish)[] = plan ? week.items.filter((item) => item.date === day.date) : local.filter((item) => item.date === day.date);
        return <section key={day.date} className="panel week-day" aria-label={`${formatDay(day.date)} ${formatDate(day.date)}`}>
          <header><h2>{formatDay(day.date)}</h2><time dateTime={day.date}>{formatDate(day.date)}</time></header>
          {meals.map((meal) => {
            const slot = { date: day.date, mealType: meal.id };
            const dishes = items.filter((item) => item.mealType === meal.id);
            return <section className="week-meal" key={meal.id}>
              <h3>{meal.name}</h3>
              {dishes.map((item) => {
                const id = "id" in item ? item.id : undefined;
                const snapshot = "nutrients" in item ? item : preview?.items[local.findIndex((localItem) => localItem.key === item.key)];
                return <div className="week-dish" key={"key" in item ? item.key : item.id}>
                  <strong>{item.title}</strong>
                  <small>{displayNumber(item.portions)} phần{snapshot && ` · ${displayNumber(snapshot.nutrients.energyKcal)} kcal`}</small>
                  {"key" in item && <AiReason selectedBy={item.selectedBy} reason={item.reason} />}
                  {"logged" in item && item.logged ? <span className="pill active">Đã ghi</span> : !historical &&
                    <div className="actions dish-actions">
                      <button type="button" disabled={writesDisabled} onClick={() => {
                        setError(null);
                        setEditing({ slot, item: snapshot ?? { ...item, recipeId: "", nutrients: {
                          energyKcal: null, proteinG: null, carbG: null, fatG: null,
                        } }, id, key: "key" in item ? item.key : undefined });
                      }}>Sửa</button>
                      <button type="button" disabled={writesDisabled} onClick={() => {
                        setError(null);
                        if ("key" in item) removeLocal(item.key); else setAction({ type: "delete", item });
                      }}>Bỏ</button>
                      {"id" in item && <button type="button" disabled={writesDisabled} onClick={() => {
                        setError(null); setAction({ type: "draft", item });
                      }}>Ghi đã ăn</button>}
                    </div>}
                </div>;
              })}
              {!historical && <button type="button" className="button secondary compact week-add" disabled={writesDisabled}
                aria-label={`Thêm món ${meal.name.toLowerCase()} ${formatDate(day.date)}`} onClick={() => {
                  setError(null); setEditing({ slot });
                }}>+ Thêm món</button>}
              {historical && !dishes.length && <span className="muted">Trống</span>}
            </section>;
          })}
          <footer>
            {(!plan && items.length && !localPreviewValid) ? <span>Xem tổng dự kiến để cập nhật.</span> : <>
              <strong>Dự kiến {displayNumber(day.planned.energyKcal)} kcal</strong>
              <span>P {displayNumber(day.planned.proteinG)} · C {displayNumber(day.planned.carbG)} · F {displayNumber(day.planned.fatG)} g</span>
              {day.actualKcal !== "0.000000" && <span>Đã ghi {displayNumber(day.actualKcal)} kcal</span>}
              {day.actualKcal !== "0.000000" && <span>Cả ngày {displayNumber(day.projectedKcal)} kcal</span>}
              {day.differenceKcal !== null && <span>Lệch mục tiêu {displayNumber(day.differenceKcal)} kcal</span>}
            </>}
            <span>{day.targetKcal === null ? "Chưa có mục tiêu" : `Mục tiêu ${displayNumber(day.targetKcal)} kcal`}</span>
          </footer>
        </section>;
      })}
    </div>
    {!plan && <IdeaList ideas={preview?.ideas} />}
    {editing && <ItemEditor slot={editing.slot} current={editing.item} busy={busy} error={error}
      onClose={() => { setEditing(null); setError(null); }} onConflict={reloadLatest}
      lookup={plan && (editing.id || !week.items.some((item) => item.date === editing.slot.date && item.mealType === editing.slot.mealType))
        ? () => searchSuggestions(plan.id, plan.revision, editing.slot, editing.id) : undefined} save={choose} />}
    {action && <Dialog title={action.type === "delete" ? "Bỏ món khỏi thực đơn" : "Chuyển món sang nhật ký"}
      busy={busy} close={() => { setAction(null); setError(null); }}>
      <p>{action.item.title} · {displayNumber(action.item.portions)} phần</p>
      {action.type === "draft" && <p>Bạn sẽ kiểm tra và xác nhận món trong nhật ký ăn uống.</p>}
      {error && <PlanError error={error} reload={reloadLatest} />}
      <div className="actions">
        <button className="button primary" disabled={busy} onClick={() => void confirmAction()}>
          {action.type === "delete" ? "Xác nhận bỏ món" : "Tạo bản nháp nhật ký"}
        </button>
        <button className="button secondary" disabled={busy} onClick={() => { setAction(null); setError(null); }}>Hủy</button>
      </div>
    </Dialog>}
  </>;
}
