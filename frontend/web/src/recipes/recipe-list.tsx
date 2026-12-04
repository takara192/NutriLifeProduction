import { ChoiceField } from "../nutri-controls";
import { Link, useSearchParams } from "react-router-dom";
import { displayNumber, stateLabels } from "./api";
import type { RecipeSummary } from "./api";
import { LoadError, useRecipeData } from "./shared";

const pageSize = 12;

export function RecipeList() {
  const [filters, setFilters] = useSearchParams();
  const query = new URLSearchParams(filters);
  query.set("pageSize", String(pageSize));
  const { data, error, loading, retry } = useRecipeData<{ items: RecipeSummary[]; total: number }>(`/recipes?${query}`);
  const page = Number(filters.get("page")) || 1;

  function updateFilters(data: FormData) {
    const next = new URLSearchParams();
    for (const [key, value] of data.entries()) {
      if (typeof value === "string" && value.trim()) next.set(key, value.trim());
    }
    setFilters(next);
  }

  function goToPage(value: number) {
    const next = new URLSearchParams(filters);
    next.set("page", String(value));
    setFilters(next);
  }

  return <>
    <div className="page-heading">
      <h1>Công thức món ăn</h1>
      <Link className="button primary" to="/recipes/new">+ Tạo công thức</Link>
    </div>
    <form className="panel filters" key={filters.toString()} onSubmit={(event) => {
      event.preventDefault();
      updateFilters(new FormData(event.currentTarget));
    }}>
      <label>Tìm theo tên<input name="q" type="search" defaultValue={filters.get("q") ?? ""} maxLength={150} placeholder="Ví dụ: cơm, trứng" /></label>
      <label>Phạm vi<ChoiceField aria-label="Phạm vi" name="scope" defaultValue={filters.get("scope") ?? ""}>
        <option value="">Tất cả</option><option value="mine">Của tôi</option><option value="system">Món mẫu</option>
      </ChoiceField></label>
      <label>Trạng thái<ChoiceField aria-label="Trạng thái" name="status" defaultValue={filters.get("status") ?? ""}>
        <option value="">Tất cả</option>{Object.entries(stateLabels).map(([key, value]) => <option key={key} value={key}>{value}</option>)}
      </ChoiceField></label>
      <button className="button secondary" type="submit">Lọc công thức</button>
    </form>
    {loading ? <p role="status" className="muted">Đang tải công thức…</p>
      : error ? <LoadError error={error} retry={retry} />
        : data && data.items.length > 0 ? <>
          <div className="result-count" role="status">{data.total} công thức</div>
          <div className="recipe-grid">{data.items.map((recipe) => <article key={recipe.id} className="panel recipe-card">
            <div className="card-labels">
              <span className={`pill ${recipe.state.toLowerCase()}`}>{stateLabels[recipe.state]}</span>
              {recipe.isSystem && <span className="pill">Món mẫu</span>}
              {recipe.hasDraft && recipe.state === "ACTIVE" && <span className="pill">Có bản nháp</span>}
            </div>
            <h2><Link to={`/recipes/${recipe.id}`}>{recipe.title || "Công thức chưa đặt tên"}</Link></h2>
            <p className="recipe-metrics">{recipe.servings ? `${displayNumber(recipe.servings)} phần` : "Chưa có số phần"}
              {recipe.energyKcalPerServing !== null && <> · {displayNumber(recipe.energyKcalPerServing)} kcal/phần</>}</p>
            <Link className="text-link" to={`/recipes/${recipe.id}`}>Xem chi tiết <span aria-hidden="true">→</span></Link>
          </article>)}</div>
          {data.total > pageSize && <nav className="pagination" aria-label="Phân trang công thức">
            <button className="button secondary compact" disabled={page <= 1} onClick={() => goToPage(page - 1)}>Trước</button>
            <span>Trang {page} / {Math.ceil(data.total / pageSize)}</span>
            <button className="button secondary compact" disabled={page * pageSize >= data.total} onClick={() => goToPage(page + 1)}>Tiếp</button>
          </nav>}
        </> : <div className="panel notice">
          <h2>{data?.total ? "Trang này chưa có kết quả" : "Chưa tìm thấy công thức"}</h2>
          {filters.size > 0 ? <button className="button secondary" onClick={() => setFilters({})}>Bỏ bộ lọc</button>
            : <Link className="button secondary" to="/recipes/new">Tạo công thức đầu tiên</Link>}
        </div>}
  </>;
}
