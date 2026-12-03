import { ChoiceField, NutriModal } from "../../web/src/nutri-controls";
import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { createManualFood, getFoods } from './services/foodService';

const categories = ['Tất cả', 'Tinh bột', 'Đạm', 'Rau củ', 'Trái cây', 'Sữa', 'Khác'];
const initialForm = {
  name: '', category: 'Khác', servingName: '1 phần', servingGrams: '100',
  calories: '', protein: '', carbs: '', fat: '',
};

const foodEmoji = (food) => {
  if (food.name.toLowerCase().includes('trứng')) return '🥚';
  if (food.name.toLowerCase().includes('cơm')) return '🍚';
  if (food.name.toLowerCase().includes('gà')) return '🍗';
  if (food.category === 'Trái cây') return '🍌';
  if (food.category === 'Rau củ') return '🥦';
  if (food.category === 'Sữa') return '🥛';
  if (food.category === 'Tinh bột') return '🍠';
  return '🥗';
};

const formatNumber = (number) => Number(number).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const servingOptionName = (name) => name.replace(/^1\s+/, '');

function App({ embedded = false } = {}) {
  const navigate = useNavigate();
  const Root = embedded ? 'div' : 'main';
  const [foods, setFoods] = useState([]);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('Tất cả');
  const [selectedFood, setSelectedFood] = useState(null);
  const [servings, setServings] = useState([]);
  const [servingIndex, setServingIndex] = useState(0);
  const [portionCount, setPortionCount] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState(initialForm);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError('');
      try {
        const result = await getFoods({ query, category });
        if (!active) return;
        setFoods(result);
        setSelectedFood((current) => current && result.some((food) => food.id === current.id)
          ? result.find((food) => food.id === current.id) : null);
      } catch (requestError) {
        if (active) setError(requestError.response?.data?.message || 'Không thể tải danh mục món ăn. Hãy kiểm tra backend rồi thử lại.');
      } finally {
        if (active) setLoading(false);
      }
    }, 180);
    return () => { active = false; window.clearTimeout(timer); };
  }, [query, category]);

  useEffect(() => {
    if (!toast) return undefined;
    const timer = window.setTimeout(() => setToast(''), 2600);
    return () => window.clearTimeout(timer);
  }, [toast]);

  const chosenServing = servings[servingIndex];
  const totalGrams = chosenServing ? chosenServing.grams * portionCount : 0;
  const selectedServingLabel = chosenServing
    ? /^1\s+/.test(chosenServing.name)
      ? `${portionCount} ${servingOptionName(chosenServing.name)}`
      : `${portionCount} × ${chosenServing.name}`
    : `${portionCount} phần`;
  const totals = useMemo(() => selectedFood ? ({
    calories: selectedFood.calories * totalGrams / 100,
    protein: selectedFood.protein * totalGrams / 100,
    carbs: selectedFood.carbs * totalGrams / 100,
    fat: selectedFood.fat * totalGrams / 100,
  }) : null, [selectedFood, totalGrams]);

  function chooseFood(food) {
    setSelectedFood(food);
    setServings(food.servings || []);
    setServingIndex(0);
    setPortionCount(1);
    setError('');
  }

  async function handleCreateFood(event) {
    event.preventDefault();
    setSaving(true);
    setFormError('');
    try {
      const food = await createManualFood({
        ...form,
        servingGrams: Number(form.servingGrams),
        calories: Number(form.calories),
        protein: Number(form.protein),
        carbs: Number(form.carbs),
        fat: Number(form.fat),
      });
      setForm(initialForm);
      setShowForm(false);
      setCategory('Tất cả');
      setQuery('');
      setToast(`Đã thêm “${food.name}” vào danh mục của bạn`);
      setSelectedFood(food);
      setServings(food.servings || []);
      setServingIndex(0);
      setPortionCount(1);
      setFoods((current) => [food, ...current.filter((item) => item.id !== food.id)]);
    } catch (requestError) {
      setFormError(requestError.response?.data?.message || 'Chưa lưu được món ăn. Vui lòng thử lại.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Root className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" aria-label="NutriMate trang chủ">
          <span className="brand-mark"><i className="bi bi-leaf-fill" /></span>
          <span>nutri<span className="brand-accent">mate</span><small>Ăn lành, sống vui</small></span>
        </a>
        <nav className="top-links" aria-label="Điều hướng chính">
          <a className="top-link active" href="#foods">Thực phẩm</a>
          <a className="top-link" href="/meal-ai">AI nhận diện</a>
          <a className="top-link" href="/diary">Nhật ký</a>
          <a className="top-link" href="#plans">Thực đơn</a>
        </nav>
        <button className="profile-button" type="button" aria-label="Tài khoản demo"><span className="avatar">M</span><span className="profile-name">Minh Anh</span><i className="bi bi-chevron-down" /></button>
      </header>

      <section className="page-content" id="foods">
        <div className="breadcrumb"><span>Thư viện</span><i className="bi bi-chevron-right" /><strong>Danh mục món</strong></div>
        <div className="page-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-dot" /> THƯ VIỆN DINH DƯỠNG</div>
            <h1>Chọn món ăn <span>thông minh hơn.</span></h1>
            <p className="heading-copy">Tra cứu thực phẩm, xem khẩu phần và thêm món riêng với thông tin dinh dưỡng của bạn.</p>
          </div>
          <button className="primary-button add-food-button" type="button" onClick={() => { setFormError(''); setShowForm(true); }}>
            <i className="bi bi-plus-lg" /> Thêm món thủ công
          </button>
        </div>

        <section className="search-panel" aria-label="Tìm kiếm thực phẩm">
          <label className="search-box">
            <i className="bi bi-search" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Tìm món ăn, nguyên liệu..." aria-label="Tìm món ăn" />
            {query && <button className="clear-search" type="button" onClick={() => setQuery('')} aria-label="Xóa tìm kiếm"><i className="bi bi-x-lg" /></button>}
          </label>
          <span className="search-shortcut"><kbd>⌘</kbd><kbd>K</kbd></span>
        </section>

        <div className="content-grid">
          <section className="catalog-column">
            <div className="filter-row">
              <div className="category-tabs" role="tablist" aria-label="Lọc theo nhóm món">
                {categories.map((item) => <button className={`category-tab ${category === item ? 'selected' : ''}`} key={item} type="button" onClick={() => setCategory(item)}>{item}</button>)}
              </div>
              <span className="result-count">{foods.length} món</span>
            </div>

            {error && <div className="inline-error"><i className="bi bi-exclamation-circle" /> {error}</div>}
            {loading ? <div className="loading-state"><span className="spinner" /> Đang tải thực phẩm...</div> : foods.length === 0 ? (
              <div className="empty-state"><span className="empty-icon">🍽️</span><h3>Chưa tìm thấy món phù hợp</h3><p>Thử từ khóa khác hoặc thêm món này vào danh mục riêng của bạn.</p><button className="text-button" type="button" onClick={() => { setForm((current) => ({ ...current, name: query })); setShowForm(true); }}>+ Thêm món mới</button></div>
            ) : (
              <div className="food-list">
                {foods.map((food) => (
                  <button className={`food-card ${selectedFood?.id === food.id ? 'food-card-active' : ''}`} key={food.id} type="button" onClick={() => chooseFood(food)}>
                    <span className={`food-illustration tone-${food.category.replaceAll(' ', '-').toLowerCase()}`}>{foodEmoji(food)}</span>
                    <span className="food-info"><span className="food-name">{food.name}{food.source === 'manual' && <span className="private-tag">Của bạn</span>}</span><span className="food-meta">{food.category} <span>·</span> {food.servings?.[0]?.name || '100 g'}</span></span>
                    <span className="food-calories"><strong>{formatNumber(food.calories)}</strong><small>kcal / 100 g</small></span>
                    <i className="bi bi-chevron-right food-chevron" />
                  </button>
                ))}
              </div>
            )}
            <div className="catalog-note"><i className="bi bi-info-circle" /><span>Giá trị dinh dưỡng mang tính tham khảo. Bạn có thể chỉnh lượng ăn trước khi ghi nhật ký.</span></div>
          </section>

          <aside className="detail-panel">
            {selectedFood ? (
              <>
                <div className="detail-topline"><span className="detail-label">CHI TIẾT MÓN</span><button type="button" className="icon-button" aria-label="Bỏ chọn món" onClick={() => setSelectedFood(null)}><i className="bi bi-x-lg" /></button></div>
                <div className="detail-food-hero"><span className={`detail-illustration tone-${selectedFood.category.replaceAll(' ', '-').toLowerCase()}`}>{foodEmoji(selectedFood)}</span><span className="detail-category">{selectedFood.category}{selectedFood.source === 'manual' && ' · Món riêng'}</span><h2>{selectedFood.name}</h2><p>Thông tin dinh dưỡng chuẩn hóa theo 100 g.</p></div>
                <div className="serving-control"><label htmlFor="serving-select">Khẩu phần</label><div className="serving-fields"><ChoiceField aria-label="Khẩu phần" id="serving-select" value={servingIndex} onChange={(event) => setServingIndex(Number(event.target.value))} disabled={!servings.length}>{servings.map((serving, index) => <option value={index} key={`${serving.name}-${index}`}>{servingOptionName(serving.name)} · {formatNumber(serving.grams)} g</option>)}</ChoiceField><div className="quantity-control"><button type="button" onClick={() => setPortionCount((value) => Math.max(0, value - 1))} aria-label="Giảm khẩu phần"><i className="bi bi-dash" /></button><span aria-live="polite">{selectedServingLabel}</span><button type="button" onClick={() => setPortionCount((value) => Math.min(20, value + 1))} aria-label="Tăng khẩu phần"><i className="bi bi-plus" /></button></div></div><div className="grams-hint">Tổng lượng ăn <strong>{formatNumber(totalGrams)} g</strong></div></div>
                <div className="nutrition-heading"><span>Dinh dưỡng ước tính</span><span>CHO PHẦN ĐÃ CHỌN</span></div>
                <div className="calorie-card"><span className="calorie-icon"><i className="bi bi-lightning-charge-fill" /></span><span><strong>{totals ? formatNumber(totals.calories) : '—'}</strong><small>kcal</small></span><span className="calorie-caption">Năng lượng</span></div>
                <div className="macro-list">
                  {[['Đạm', totals?.protein, 'g', 'macro-protein'], ['Tinh bột', totals?.carbs, 'g', 'macro-carbs'], ['Chất béo', totals?.fat, 'g', 'macro-fat']].map(([label, value, unit, color]) => <div className="macro-row" key={label}><span className={`macro-dot ${color}`} /><span>{label}</span><strong>{value === undefined ? '—' : `${formatNumber(value)} ${unit}`}</strong></div>)}
                </div>
                <button className="primary-button select-food-button" type="button" disabled={totalGrams <= 0} onClick={() => { sessionStorage.setItem('nutrilife.pending-food', JSON.stringify({ food: selectedFood, grams: totalGrams })); navigate('/diary'); }}><i className="bi bi-journal-plus" /> Thêm vào nhật ký</button>
                <p className="detail-footnote"><i className="bi bi-shield-check" /> Món ăn được lưu kèm giá trị dinh dưỡng tại thời điểm ghi.</p>
              </>
            ) : (
              <div className="detail-empty"><span className="detail-empty-icon">🥣</span><h3>Chọn một món ăn</h3><p>Thông tin khẩu phần và dinh dưỡng sẽ hiển thị tại đây.</p><div className="detail-empty-tip"><i className="bi bi-stars" /><span>Mẹo nhỏ<br /><strong>Chọn đúng khẩu phần để ước tính sát hơn nhé.</strong></span></div></div>
            )}
          </aside>
        </div>
        <footer className="page-footer"><span>© 2026 NutriMate</span><span>Ăn uống cân bằng bắt đầu từ những lựa chọn nhỏ.</span><a href="#help">Trung tâm trợ giúp <i className="bi bi-arrow-up-right" /></a></footer>
      </section>

      {showForm && <NutriModal title="Thêm món thủ công" close={() => setShowForm(false)} busy={saving} className="food-modal">
          <p className="nutri-sheet-copy">Nhập dinh dưỡng trên 100 g để NutriMate tự quy đổi theo khẩu phần.</p>
          <form onSubmit={handleCreateFood}>
            <label className="field-label">Tên món ăn<input required minLength="2" maxLength="80" placeholder="Ví dụ: Canh bí đỏ nấu tôm" value={form.name} onChange={(event) => setForm({ ...form, name: event.target.value })} /></label>
            <div className="form-two-columns"><label className="field-label">Nhóm món<ChoiceField aria-label="Nhóm món" value={form.category} onChange={(event) => setForm({ ...form, category: event.target.value })}>{categories.slice(1).map((item) => <option key={item}>{item}</option>)}</ChoiceField></label><label className="field-label">Tên khẩu phần<input required maxLength="40" placeholder="1 chén" value={form.servingName} onChange={(event) => setForm({ ...form, servingName: event.target.value })} /></label></div>
            <label className="field-label">Khối lượng khẩu phần <span className="input-suffix-wrap"><input required type="number" min="1" max="10000" step="1" value={form.servingGrams} onChange={(event) => setForm({ ...form, servingGrams: event.target.value })} /><span>gram</span></span></label>
            <div className="nutrition-form-heading"><span>Dinh dưỡng trên 100 g</span><small>Giá trị không âm</small></div>
            <div className="nutrition-form-grid">
              {[['calories', 'Năng lượng', 'kcal'], ['protein', 'Đạm', 'g'], ['carbs', 'Tinh bột', 'g'], ['fat', 'Chất béo', 'g']].map(([key, label, unit]) => <label className="field-label" key={key}>{label}<span className="input-suffix-wrap"><input required type="number" min="0" max="10000" step="0.1" placeholder="0" value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} /><span>{unit}</span></span></label>)}
            </div>
            {formError && <div className="form-error"><i className="bi bi-exclamation-circle" /> {formError}</div>}
            <div className="modal-actions"><button className="secondary-button" type="button" disabled={saving} onClick={() => setShowForm(false)}>Hủy</button><button className="primary-button" type="submit" disabled={saving}>{saving ? <><span className="button-spinner" /> Đang lưu...</> : <><i className="bi bi-plus-lg" /> Lưu món ăn</>}</button></div>
          </form>
      </NutriModal>}
      {toast && <div className="toast-message" role="status"><i className="bi bi-check-circle-fill" /> {toast}</div>}
    </Root>
  );
}

export default App;
