import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { formatNumber, productRequest } from "./product-api";

type Draft = { id: string; title: string; date: string; mealType: string; portions: string; energyPerPortion: string | null; ingredients: string[]; confirmed: boolean; deleted?: boolean };

export function PlanMeal() {
  const { id } = useParams();
  const [draft, setDraft] = useState<Draft>();
  const [portions, setPortions] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    productRequest<Draft>(`/api/v1/nutrition-plan-drafts/${encodeURIComponent(id ?? "")}`, { signal: controller.signal }).then((result) => {
      setDraft(result); setPortions(result.portions);
    }).catch((error: Error) => { if (!controller.signal.aborted) setError(error.message); });
    return () => controller.abort();
  }, [id]);

  return <><div className="nm-title"><div><h1>Ghi bữa từ thực đơn</h1><p>{draft ? `${draft.mealType} · ${draft.date}` : "Kiểm tra khẩu phần trước khi ghi nhật ký."}</p></div></div>
    {error && <p role="alert" className="nm-feedback nm-feedback-error">{error}</p>}
    {draft?.deleted ? <p role="status">Bữa đã bị xóa. Hãy mở thực đơn và tạo bản nháp mới.</p> : draft ? <form className="nm-card nm-form nm-sign-in" onSubmit={async (event) => {
      event.preventDefault(); setBusy(true); setError("");
      try {
        await productRequest(`/api/v1/nutrition-plan-drafts/${encodeURIComponent(draft.id)}/confirm`, { method: "POST", body: JSON.stringify({ portions }) });
        setDraft({ ...draft, confirmed: true });
      } catch (failure) { setError(failure instanceof Error ? failure.message : "Chưa ghi được bữa ăn."); }
      finally { setBusy(false); }
    }}><h2>{draft.title}</h2><p>{draft.ingredients.join(" · ")}</p><label>Số phần<input type="number" required min="0.000001" max="100" step="0.000001" disabled={draft.confirmed} value={portions} onChange={(event) => setPortions(event.target.value)} /></label>
      {draft.energyPerPortion !== null && <p><strong>{formatNumber(Number(draft.energyPerPortion) * Number(portions), 1)} kcal</strong> theo khẩu phần đã chọn.</p>}
      {draft.confirmed ? <><p role="status">Đã ghi bữa vào nhật ký.</p><Link className="nm-button nm-button-primary" to={`/nutrition?date=${draft.date}`}>Mở nhật ký ăn uống</Link></> : <button className="nm-button nm-button-primary" disabled={busy}>{busy ? "Đang ghi…" : "Xác nhận ghi bữa"}</button>}
    </form> : !error && <p role="status">Đang tải bản nháp…</p>}
    <p><Link to="/weekly-plans">Quay về thực đơn tuần</Link></p>
  </>;
}
