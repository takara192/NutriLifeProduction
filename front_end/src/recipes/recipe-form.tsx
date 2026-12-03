import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { ChoiceField } from "../nutri-controls";
import { api, ApiError, mealTypes } from "./api";
import type { FoodOption, Issue, Preview, RecipeDetail } from "./api";
import { LoadError, Nutrition, useRecipeData } from "./shared";

interface FormLine {
  key: string;
  foodId: string;
  foodName: string;
  displayName: string;
  amount: string;
  unit: string;
  units: string[];
}

interface FormState {
  title: string;
  servings: string;
  instructions: string;
  mealTypes: string[];
  ingredients: FormLine[];
}

function initialForm(recipe: RecipeDetail | null): FormState {
  const version = recipe?.draft ?? recipe?.published;
  return {
    title: version?.title ?? "", servings: version?.servings ?? "", instructions: version?.instructions ?? "",
    mealTypes: version?.mealTypes ?? [],
    ingredients: version?.ingredients.map((line) => ({
      key: line.id, foodId: line.foodId, foodName: line.foodSnapshot.foodName, displayName: line.displayName,
      amount: line.amount, unit: line.unit, units: [...new Set([line.unit, ...(line.foodSnapshot.baseUnit ? [line.foodSnapshot.baseUnit] : [])])],
    })) ?? [],
  };
}

function apiBody(form: FormState) {
  const decimal = (value: string) => value.trim().replace(",", ".");
  return {
    title: form.title, servings: decimal(form.servings) || null, instructions: form.instructions, mealTypes: form.mealTypes,
    ingredients: form.ingredients.map(({ foodId, displayName, amount, unit }) => ({ foodId, displayName, amount: decimal(amount), unit })),
  };
}

export function EditRecipePage() {
  const { id } = useParams();
  const { data, error, loading, retry } = useRecipeData<RecipeDetail>(`/recipes/${id}`);
  if (loading) return <p role="status" className="muted">Đang tải công thức…</p>;
  if (error) return <LoadError error={error} retry={retry} />;
  if (!data) return null;
  if (!data.canEdit) return <div className="panel notice"><h1>Công thức chỉ đọc</h1><Link to={`/recipes/${id}`}>Quay lại chi tiết</Link></div>;
  return <RecipeForm key={`${data.id}:${data.revision}`} recipe={data} />;
}

export function RecipeForm({ recipe = null }: { recipe?: RecipeDetail | null }) {
  const navigate = useNavigate();
  const [form, setForm] = useState(() => initialForm(recipe));
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [pending, setPending] = useState<"preview" | "draft" | "publish" | null>(null);
  const [unitLookupFailed, setUnitLookupFailed] = useState(false);
  const [unitLookupAttempt, setUnitLookupAttempt] = useState(0);
  const request = useRef<{ payload: string; id: string } | null>(null);
  const issues = error?.errors.length ? error.errors : preview?.issues ?? [];

  useEffect(() => {
    const version = recipe?.draft ?? recipe?.published;
    if (!version?.ingredients.length) return;
    const controller = new AbortController();
    const ids = [...new Set(version.ingredients.map(({ foodId }) => foodId))];
    void Promise.allSettled(ids.map((id) => api<FoodOption>(`/recipe-foods/${encodeURIComponent(id)}`, { signal: controller.signal })))
      .then((results) => {
        if (controller.signal.aborted) return;
        const catalog = new Map(results.flatMap((result) => result.status === "fulfilled" ? [[result.value.id, result.value.units] as const] : []));
        setForm((current) => ({ ...current, ingredients: current.ingredients.map((line) => {
          const units = catalog.get(line.foodId);
          return units ? { ...line, units: [...new Set([...units, ...line.units])] } : line;
        }) }));
        setUnitLookupFailed(results.some((result) => result.status === "rejected"
          && !(result.reason instanceof ApiError && result.reason.status === 404)));
      });
    return () => controller.abort();
  }, [recipe, unitLookupAttempt]);

  function change(update: (current: FormState) => FormState) {
    setForm(update);
    setPreview(null);
    setError(null);
  }
  function setLine(key: string, patch: Partial<FormLine>) {
    change((current) => ({ ...current, ingredients: current.ingredients.map((line) => line.key === key ? { ...line, ...patch } : line) }));
  }
  function addFood(food: FoodOption) {
    change((current) => ({ ...current, ingredients: [...current.ingredients, {
      key: crypto.randomUUID(), foodId: food.id, foodName: food.name, displayName: "", amount: "",
      unit: food.baseUnit ?? food.units[0] ?? "", units: food.units,
    }] }));
  }

  async function calculate() {
    setError(null);
    setPreview(null);
    setPending("preview");
    try {
      setPreview(await api<Preview>("/recipe-previews", { method: "POST", data: apiBody(form) }));
    } catch (error) {
      if (error instanceof ApiError) setError(error);
    } finally {
      setPending(null);
    }
  }

  async function save(state: "DRAFT" | "ACTIVE") {
    setError(null);
    setPending(state === "ACTIVE" ? "publish" : "draft");
    const body = { ...apiBody(form), state, sourceToken: state === "ACTIVE" ? preview?.sourceToken : undefined };
    try {
      const payload = JSON.stringify(body);
      if (!recipe && request.current?.payload !== payload) request.current = { payload, id: crypto.randomUUID() };
      const result = await api<RecipeDetail>(recipe ? `/recipes/${recipe.id}` : "/recipes", {
        method: recipe ? "PATCH" : "POST",
        data: { ...body, ...(recipe ? { expectedRevision: recipe.revision } : { requestId: request.current?.id }) },
      });
      navigate(`/recipes/${result.id}`);
    } catch (error) {
      if (error instanceof ApiError) {
        setError(error);
        if (error.code === "RECIPE_SOURCE_STALE") setPreview(null);
      }
    } finally {
      setPending(null);
    }
  }

  return <>
    <Link className="back-link" to={recipe ? `/recipes/${recipe.id}` : "/recipes"}>← {recipe ? "Chi tiết công thức" : "Công thức"}</Link>
    <div className="page-heading"><h1>{recipe ? "Chỉnh sửa công thức" : "Tạo công thức"}</h1></div>
    {recipe?.published && <p className="muted">Lưu nháp giữ nguyên bản công bố hiện tại trong bộ chọn thực đơn.</p>}
    <form className="recipe-editor" noValidate onSubmit={(event) => { event.preventDefault(); void calculate(); }}>
      <fieldset disabled={pending !== null} className="editor-fields">
        <section className="panel detail-panel">
          <h2>Thông tin công thức</h2>
          <div className="form-row">
            <label>Tên công thức<input value={form.title} maxLength={150} aria-invalid={hasIssue(issues, "title")} onChange={(event) => change((current) => ({ ...current, title: event.target.value }))} />
              <FieldErrors issues={issues} field="title" /></label>
            <label>Số phần<input value={form.servings} inputMode="decimal" aria-invalid={hasIssue(issues, "servings")} onChange={(event) => change((current) => ({ ...current, servings: event.target.value }))} />
              <FieldErrors issues={issues} field="servings" /></label>
          </div>
          <label>Cách làm<textarea value={form.instructions} rows={3} maxLength={4000} onChange={(event) => change((current) => ({ ...current, instructions: event.target.value }))} />
            <FieldErrors issues={issues} field="instructions" /></label>
          <fieldset className="meal-types"><legend>Bữa phù hợp</legend>
            {mealTypes.map(({ id, label }) => <label key={id}><input type="checkbox" checked={form.mealTypes.includes(id)} onChange={(event) => change((current) => ({
              ...current, mealTypes: event.target.checked ? [...current.mealTypes, id] : current.mealTypes.filter((type) => type !== id),
            }))} />{label}</label>)}
          </fieldset>
        </section>
        <section className="panel detail-panel">
          <h2>Nguyên liệu</h2>
          <FieldErrors issues={issues} field="ingredients" />
          {unitLookupFailed && <div className="actions">
            <span role="status">Chưa tải được đầy đủ đơn vị từ danh mục.</span>
            <button type="button" className="button secondary compact" onClick={() => {
              setUnitLookupFailed(false);
              setUnitLookupAttempt((attempt) => attempt + 1);
            }}>Tải lại đơn vị</button>
          </div>}
          {form.ingredients.map((line, index) => <div className="ingredient-editor" key={line.key}>
            <div className="ingredient-heading"><strong>{line.foodName}</strong>
              <button className="button secondary compact" type="button" aria-label={`Xóa ${line.foodName}`} onClick={() => change((current) => ({ ...current, ingredients: current.ingredients.filter(({ key }) => key !== line.key) }))}>Xóa</button></div>
            <FieldErrors issues={issues} field={`ingredients[${index}].foodId`} />
            <div className="ingredient-fields">
              <label>Tên hiển thị<input value={line.displayName} placeholder={line.foodName} maxLength={150} onChange={(event) => setLine(line.key, { displayName: event.target.value })} />
                <FieldErrors issues={issues} field={`ingredients[${index}].displayName`} /></label>
              <label>Lượng<input value={line.amount} inputMode="decimal" aria-invalid={hasIssue(issues, `ingredients[${index}].amount`)} onChange={(event) => setLine(line.key, { amount: event.target.value })} />
                <FieldErrors issues={issues} field={`ingredients[${index}].amount`} /></label>
              <label>Đơn vị<ChoiceField value={line.unit} aria-label={`Đơn vị của ${line.foodName}`}
                aria-invalid={hasIssue(issues, `ingredients[${index}].unit`)} onChange={(event) => setLine(line.key, { unit: event.target.value })}>
                {line.units.map((unit) => <option key={unit} value={unit}>{unit}</option>)}
              </ChoiceField>
                <FieldErrors issues={issues} field={`ingredients[${index}].unit`} /></label>
            </div>
          </div>)}
          {form.ingredients.length < 50 && <FoodPicker addFood={addFood} />}
        </section>
      </fieldset>
      <aside className="panel nutrition-editor">
        <h2>Xem trước dinh dưỡng</h2>
        {preview ? <Nutrition preview={preview} /> : <p className="muted">Xem tổng và mỗi phần trước khi công bố.</p>}
        {error && <div role="alert" className="form-error">
          <p>{error.message}</p>
          {error.status === 409 && error.currentRevision && recipe && <a href={`/recipes/${recipe.id}`} target="_blank" rel="noreferrer">Xem bản mới (revision {error.currentRevision})</a>}
          {error.status === 401 && <Link to="/recipes" target="_blank">Mở Công thức để đăng nhập lại</Link>}
        </div>}
        <FieldErrors issues={issues} field="body" />
        <div className="editor-actions">
          <button className="button secondary" type="submit" disabled={pending !== null}>{pending === "preview" ? "Đang tính…" : "Xem trước"}</button>
          <button className="button secondary" type="button" disabled={pending !== null} onClick={() => void save("DRAFT")}>{pending === "draft" ? "Đang lưu…" : "Lưu nháp"}</button>
          <button className="button primary" type="button" disabled={pending !== null || !preview?.canPublish} onClick={() => void save("ACTIVE")}>{pending === "publish" ? "Đang lưu…" : "Công bố"}</button>
        </div>
      </aside>
    </form>
  </>;
}

function hasIssue(issues: Issue[], field: string) {
  return issues.some((issue) => issue.field === field);
}

function FieldErrors({ issues, field }: { issues: Issue[]; field: string }) {
  const matching = issues.filter((issue) => issue.field === field);
  return matching.length > 0 && <span className="field-error">{matching.map((issue) => issue.message).join(" ")}</span>;
}

function FoodPicker({ addFood }: { addFood: (food: FoodOption) => void }) {
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<FoodOption[]>([]);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");
  const [attempt, retry] = useState(0);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const timeout = setTimeout(() => void api<{ items: FoodOption[] }>(`/recipe-foods?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal })
      .then((result) => {
        if (!controller.signal.aborted) { setItems(result.items); setStatus("ready"); }
      }).catch(() => {
        if (!controller.signal.aborted) setStatus("error");
      }), 180);
    return () => { clearTimeout(timeout); controller.abort(); };
  }, [open, query, attempt]);

  return <div className="food-picker">
    {!open ? <button className="button secondary" type="button" onClick={() => { setStatus("loading"); setOpen(true); }}>+ Thêm nguyên liệu</button>
      : <>
        <label>Tìm nguyên liệu<input type="search" value={query} maxLength={150} onChange={(event) => { setStatus("loading"); setQuery(event.target.value); }} autoFocus /></label>
        {status === "loading" && <p role="status" className="muted">Đang tìm…</p>}
        {status === "error" && <button className="button secondary compact" type="button" onClick={() => { setStatus("loading"); retry((value) => value + 1); }}>Tải lại danh mục</button>}
        {status === "ready" && (items.length ? <ul className="food-results">{items.map((food) => <li key={food.id}>
          <button type="button" onClick={() => { addFood(food); setQuery(""); setOpen(false); }}>{food.name}</button>
        </li>)}</ul> : <p className="muted">Không tìm thấy nguyên liệu.</p>)}
        <button className="button secondary compact" type="button" onClick={() => setOpen(false)}>Đóng danh mục</button>
      </>}
  </div>;
}
