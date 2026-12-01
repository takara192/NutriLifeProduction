import { useEffect, useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, displayNumber } from "../recipes/api";
import type { ApiError } from "../recipes/api";
import { useRecipeData } from "../recipes/shared";
import { formatDate, mealName } from "./types";
import type { AiStatus, Choice, Dish, DishIdea, Options, Slot, Suggestions, Warning } from "./types";

export function PlanError({ error, reload }: { error: ApiError; reload?: () => void }) {
  return <div className="plan-error" role="alert">
    <p>{error.message}</p>
    {error.errors.map(({ message, field, code }) => <p key={`${field}-${code}`}>{message}</p>)}
    {error.status === 409 && reload && <button className="button secondary compact" onClick={reload}>Tải thực đơn mới</button>}
  </div>;
}

export function WarningList({ warnings }: { warnings: Warning[] }) {
  return warnings.length > 0 && <ul className="plan-warnings">
    {warnings.map((warning) => <li key={`${warning.date}-${warning.mealType}-${warning.code}`}>
      <strong>{formatDate(warning.date)}{warning.mealType && ` · ${mealName(warning.mealType)}`}</strong>
      <span>{warning.message}</span>
    </li>)}
  </ul>;
}

export function AiNote({ ai }: { ai?: AiStatus }) {
  if (ai?.status !== "USED") return null;
  return <p className="muted ai-note">AI cục bộ ({ai.model}) chọn trong các món đã qua kiểm tra ràng buộc. Số liệu dinh dưỡng do hệ thống tính.
    Đây là hỗ trợ lập kế hoạch, không phải tư vấn y khoa.</p>;
}

export function AiReason({ selectedBy, reason }: { selectedBy?: "AI" | "RULE"; reason?: string | null }) {
  if (selectedBy !== "AI") return null;
  return <span className="ai-reason"><span className="pill ai">AI</span>{reason && <small>{reason}</small>}</span>;
}

export function IdeaList({ ideas }: { ideas?: DishIdea[] }) {
  if (!ideas?.length) return null;
  return <section className="ai-ideas" aria-label="Ý tưởng món mới">
    <h2>Ý tưởng món mới từ AI</h2>
    <p className="muted">Chưa có công thức nên chưa có số liệu dinh dưỡng và chưa được kiểm tra thành phần cần tránh. Tạo công thức để hệ thống tính và kiểm tra.</p>
    <ul>{ideas.map((idea) => <li key={`${idea.mealType}-${idea.name}`}>
      <strong>{idea.name}</strong> <span className="muted">· {mealName(idea.mealType)}</span>
      <small>{idea.reason}</small>
    </li>)}</ul>
    <Link className="button secondary compact" to="/recipes/new">Tạo công thức</Link>
  </section>;
}

export function Dialog({ title, children, close, busy = false }: {
  title: string; children: ReactNode; close: () => void; busy?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="panel plan-dialog" aria-labelledby="plan-dialog-title"
    onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
    <div className="plan-dialog-heading"><h2 id="plan-dialog-title">{title}</h2>
      <button className="button secondary compact" type="button" onClick={close} disabled={busy} aria-label="Đóng">×</button>
    </div>
    {children}
  </dialog>;
}

interface Selection extends Choice { title: string; perServingKcal: string | null; sourceToken?: string }

export function ItemEditor({ slot, current, onClose, save, lookup, onConflict, busy, error }: {
  slot: Slot; current?: Dish; onClose: () => void; save: (selection: Selection) => void;
  lookup?: () => Promise<Suggestions>; onConflict: () => void; busy: boolean; error: ApiError | null;
}) {
  const [choice, setChoice] = useState<Selection | null>(current ? {
    recipeVersionId: current.recipeVersionId, title: current.title, portions: current.portions,
    perServingKcal: null,
  } : null);
  const [portions, setPortions] = useState(current?.portions ?? "1");
  const [q, setQuery] = useState("");
  const [page, setPage] = useState(1);
  const [suggestions, setSuggestions] = useState<Suggestions | null>(null);
  const [lookupError, setLookupError] = useState<ApiError | null>(null);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const parameters = new URLSearchParams({ date: slot.date, mealType: slot.mealType, q, page: String(page) });
  const options = useRecipeData<Options>(`/weekly-plan-recipes?${parameters}`);
  const normalized = portions.trim().replace(",", ".");
  const valid = /^\d{1,12}(\.\d{1,6})?$/.test(normalized) && /[1-9]/.test(normalized);

  async function suggest() {
    if (!lookup) return;
    setLoadingSuggestions(true);
    setLookupError(null);
    try { setSuggestions(await lookup()); }
    catch (failure) { setLookupError(failure as ApiError); }
    finally { setLoadingSuggestions(false); }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (choice && valid) save({ ...choice, portions: normalized });
  }

  return <Dialog title={`${current ? "Điều chỉnh món" : "Thêm món"} · ${mealName(slot.mealType)}`} close={onClose} busy={busy}>
    <p className="muted">{formatDate(slot.date)}{current && ` · ${current.title} · ${displayNumber(current.nutrients.energyKcal)} kcal`}</p>
    {lookup && <section className="plan-suggest">
      <button type="button" className="button secondary" disabled={busy || loadingSuggestions} onClick={() => void suggest()}>
        {loadingSuggestions ? "AI đang xếp hạng…" : "Gợi ý theo mục tiêu"}
      </button>
      {loadingSuggestions && <p role="status" className="muted">Mô hình chạy trên máy cục bộ, có thể mất vài chục giây.</p>}
      {lookupError && <PlanError error={lookupError} reload={onConflict} />}
      {suggestions && <>
        <p>Mục tiêu {displayNumber(suggestions.day.targetKcal)} kcal · Đã ghi {displayNumber(suggestions.day.actualKcal)} kcal ·
          Ngân sách cho món {displayNumber(suggestions.remainingKcal)} kcal</p>
        <WarningList warnings={suggestions.warnings} />
        <AiNote ai={suggestions.ai} />
        <ul className="plan-options">{suggestions.candidates.map((item) =>
          <li key={`${item.recipeVersionId}-${item.portions}`}>
            <button className="button secondary" type="button" disabled={busy} onClick={() => {
              setChoice({ ...item, perServingKcal: null, sourceToken: suggestions.sourceToken });
              setPortions(item.portions);
            }}>Chọn {item.title} · {displayNumber(item.portions)} phần</button>
            <AiReason selectedBy={item.selectedBy} reason={item.reason} />
            <span>{displayNumber(item.nutrients.energyKcal)} kcal · Cả ngày {displayNumber(item.projectedKcal)} kcal
              {item.changeKcal && ` · Thay đổi ${displayNumber(item.changeKcal)} kcal`}
              {item.differenceKcal && ` · Lệch mục tiêu ${displayNumber(item.differenceKcal)} kcal`}</span>
            {item.ingredients.length > 0 && <details><summary>Thay đổi nguyên liệu</summary>
              <ul>{item.ingredients.map((line) => <li key={`${line.foodId}/${line.unit}`}>
                {line.name} {line.delta.startsWith("-") ? "" : "+"}{displayNumber(line.delta)} {line.unit}
              </li>)}</ul>
            </details>}
          </li>)}
        </ul>
        <IdeaList ideas={suggestions.ideas} />
      </>}
    </section>}
    <form onSubmit={submit} className="plan-pick-form">
      <label>Tìm công thức<input value={q} onChange={(event) => { setQuery(event.target.value); setPage(1); }} /></label>
      {options.loading ? <p role="status">Đang tải công thức…</p> : options.error ? <>
        <PlanError error={options.error} /><button type="button" className="button secondary" onClick={options.retry}>Thử lại</button>
      </> : <>
        {options.data?.total === 0 && <p>Không có công thức phù hợp. <Link to="/recipes/new">Tạo công thức</Link></p>}
        <ul className="plan-options recipe-options">
          {options.data?.items.map((item) => <li key={item.recipeVersionId}>
            <button type="button" className="button secondary" disabled={busy} aria-pressed={choice?.recipeVersionId === item.recipeVersionId}
              onClick={() => setChoice({ ...item, portions: normalized, perServingKcal: item.perServing.energyKcal })}>
              <strong>{item.title}</strong><span>{displayNumber(item.perServing.energyKcal)} kcal/phần</span>
            </button>
          </li>)}
        </ul>
        {options.data && options.data.total > options.data.pageSize && <div className="actions">
          <button type="button" className="button secondary compact" disabled={page === 1} onClick={() => setPage(page - 1)}>Trang trước</button>
          <button type="button" className="button secondary compact" disabled={page * options.data.pageSize >= options.data.total}
            onClick={() => setPage(page + 1)}>Trang sau</button>
        </div>}
      </>}
      <div className="plan-choice">
        <span>{choice ? <strong>{choice.title}</strong> : "Chưa chọn công thức"}
          {choice?.perServingKcal && <small>{displayNumber(choice.perServingKcal)} kcal/phần</small>}
        </span>
        <label>Số phần<input inputMode="decimal" value={portions} onChange={(event) => {
          setPortions(event.target.value);
          setChoice((previous) => previous ? { ...previous, sourceToken: undefined } : null);
        }} /></label>
      </div>
      {portions && !valid && <span className="field-error">Nhập số phần dương với tối đa 6 chữ số thập phân.</span>}
      {error && <PlanError error={error} reload={onConflict} />}
      <div className="actions">
        <button type="submit" className="button primary" disabled={!choice || !valid || busy}>Xác nhận món</button>
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>Hủy</button>
      </div>
    </form>
  </Dialog>;
}

export function searchSuggestions(planId: string, revision: number, slot: Slot, itemId?: string) {
  return api<Suggestions>(`/weekly-plans/${planId}/suggestions`, {
    method: "POST", data: { expectedPlanRevision: revision, ...(itemId ? { planItemId: itemId } : slot) },
  });
}
