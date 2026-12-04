import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, displayNumber } from "../recipes/api";
import type { ApiError } from "../recipes/api";
import { LoadError, useRecipeData } from "../recipes/shared";
import { PlanError } from "./item-editor";
import { formatDate, mealName } from "./types";
import type { Dish } from "./types";

export function DemoMealDraft() {
  const { id } = useParams();
  const path = `/dev/meal-drafts/${id}`;
  const { data, error, loading, retry } = useRecipeData<{ source: Dish; confirmed: boolean }>(path);
  const [portions, setPortions] = useState("");
  const [confirmed, setConfirmed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ApiError | null>(null);

  if (loading) return <p role="status">Đang tải bản nháp…</p>;
  if (error) return <LoadError error={error} retry={retry} subject="nhật ký" />;
  if (!data) return null;
  const { source } = data;
  async function confirm() {
    setFailure(null);
    setSaving(true);
    try {
      await api(`${path}/confirm`, { method: "POST", data: { portions: portions.trim().replace(",", ".") || source.portions } });
      setConfirmed(true);
    } catch (problem) {
      setFailure(problem as ApiError);
    } finally {
      setSaving(false);
    }
  }
  return <>
    <Link className="back-link" to={`/weekly-plans?week=${source.date}`}>Quay lại thực đơn</Link>
    <section className="panel notice">
      <h1>Bản nháp nhật ký demo</h1>
      <p>{formatDate(source.date)} · {mealName(source.mealType)} · {source.title}</p>
      <p>Kế hoạch {displayNumber(source.portions)} phần · {displayNumber(source.nutrients.energyKcal)} kcal</p>
      {data.confirmed || confirmed ? <p role="status">Đã xác nhận vào nhật ký demo.</p> : <form className="actions"
        onSubmit={(event) => { event.preventDefault(); void confirm(); }}>
        <label>Số phần thực tế<input inputMode="decimal" value={portions} placeholder={source.portions} onChange={(event) => setPortions(event.target.value)} /></label>
        <button className="button primary" disabled={saving}>Xác nhận đã ăn</button>
      </form>}
      {failure && <PlanError error={failure} />}
    </section>
  </>;
}
