import { confirmAction } from "../nutri-controls";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, displayNumber, mealTypes, stateLabels } from "./api";
import type { RecipeDetail, RecipeVersion } from "./api";
import { LoadError, Nutrition, useRecipeData } from "./shared";

export function RecipeDetailPage() {
  const { id } = useParams();
  const { data, error, loading, retry } = useRecipeData<RecipeDetail>(`/recipes/${id}`);
  if (loading) return <p role="status" className="muted">Đang tải công thức…</p>;
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return null;
  return <RecipeDetails key={data.id} recipe={data} reload={retry} />;
}

function RecipeDetails({ recipe, reload }: { recipe: RecipeDetail; reload: () => void }) {
  const [showDraft, setShowDraft] = useState(!recipe.published);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<ApiError | null>(null);
  const selected = (showDraft ? recipe.draft : recipe.published) ?? recipe.published ?? recipe.draft;

  async function archive() {
    setPending(true);
    setError(null);
    try {
      await api<RecipeDetail>(`/recipes/${recipe.id}`, {
        method: "PATCH", data: { state: "ARCHIVED", expectedRevision: recipe.revision },
      });
      reload();
    } catch (error) {
      if (error instanceof ApiError) setError(error);
    } finally {
      setPending(false);
    }
  }

  return <>
    <Link className="back-link" to="/recipes">← Công thức</Link>
    <div className="page-heading">
      <div>
        <div className="card-labels"><span className={`pill ${recipe.state.toLowerCase()}`}>{stateLabels[recipe.state]}</span>
          {recipe.isSystem && <span className="pill">Món mẫu</span>}</div>
        <h1>{selected?.title || "Công thức chưa đặt tên"}</h1>
      </div>
      {recipe.canEdit && <div className="actions">
        <Link className="button primary" to={`/recipes/${recipe.id}/edit`}>Chỉnh sửa</Link>
        <button className="button secondary" disabled={pending} onClick={async () => {
          if (await confirmAction("Lưu trữ công thức này? Công thức sẽ không còn được chọn cho thực đơn mới.", { action: "Lưu trữ" })) void archive();
        }}>Lưu trữ</button>
      </div>}
    </div>
    {error && <p className="form-error" role="alert">{error.message}{error.status === 409 && <button className="button secondary compact" onClick={reload}>Tải bản mới</button>}</p>}
    {recipe.published && recipe.draft && <div className="actions version-picker" aria-label="Phiên bản công thức">
      <button type="button" className={`button ${!showDraft ? "primary" : "secondary"}`} aria-pressed={!showDraft} onClick={() => setShowDraft(false)}>Bản công bố</button>
      <button type="button" className={`button ${showDraft ? "primary" : "secondary"}`} aria-pressed={showDraft} onClick={() => setShowDraft(true)}>Bản nháp</button>
    </div>}
    {selected ? <VersionDetails version={selected} />
      : <div className="panel notice">Công thức đã được lưu trữ.</div>}
  </>;
}

function VersionDetails({ version }: { version: RecipeVersion }) {
  const labels = mealTypes.filter(({ id }) => version.mealTypes.includes(id)).map(({ label }) => label);
  return <>
    <p className="muted version-meta">Phiên bản {version.version} · {version.servings ? `${displayNumber(version.servings)} phần` : "Chưa có số phần"}{labels.length ? ` · ${labels.join(", ")}` : ""}</p>
    <div className="detail-grid">
      <section className="panel detail-panel">
        <h2>Nguyên liệu</h2>
        {version.ingredients.length ? <ul className="ingredient-list">{version.ingredients.map((line) => <li key={line.id}>
          <span>{line.displayName}</span><strong>{displayNumber(line.amount)} {line.unit}</strong>
        </li>)}</ul> : <p className="muted">Chưa có nguyên liệu.</p>}
        {version.instructions && <><h2>Cách làm</h2><p className="instructions">{version.instructions}</p></>}
      </section>
      <section className="panel detail-panel">
        <h2>Dinh dưỡng</h2>
        <Nutrition preview={version.preview} />
        {version.preview.issues.length > 0 && <ul className="issue-list">{version.preview.issues.map((issue, index) => <li key={`${issue.field}-${index}`}>{issue.message}</li>)}</ul>}
      </section>
    </div>
  </>;
}
