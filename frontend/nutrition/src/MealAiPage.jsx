import { DateField, ChoiceField } from "../../web/src/nutri-controls";
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  analyzeMeal, confirmMealDraft, createDiaryMeal, saveMealDraft, searchFoodsForDraft,
} from './services/mealAnalysisService';

const formatNumber = (value) => Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const localDate = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

function MealAiPage({ embedded = false } = {}) {
  const Root = embedded ? 'div' : 'main';
  const foodPath = embedded ? '/nutrition/foods' : '/';
  const fileInput = useRef(null);
  const [image, setImage] = useState(null);
  const [description, setDescription] = useState('');
  const [diaryDate, setDiaryDate] = useState(localDate);
  const [mealType, setMealType] = useState('Bữa trưa');
  const [analysis, setAnalysis] = useState(null);
  const [draft, setDraft] = useState(null);
  const [items, setItems] = useState([]);
  const [options, setOptions] = useState({});
  const [searches, setSearches] = useState({});
  const [searchLoading, setSearchLoading] = useState({});
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const previewUrl = useMemo(() => image ? URL.createObjectURL(image) : '', [image]);

  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);

  function acceptImage(file) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setError('Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setError('Ảnh tối đa 8 MB. Bạn có thể nén ảnh hoặc chọn ảnh khác.');
      return;
    }
    setError('');
    setImage(file);
    setAnalysis(null);
    setDraft(null);
    setItems([]);
    setConfirmed(false);
  }

  async function handleAnalyze(event) {
    event.preventDefault();
    if (!image && !description.trim()) {
      setError('Hãy chọn ảnh hoặc nhập mô tả món ăn.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    setDraft(null);
    setConfirmed(false);
    try {
      const result = await analyzeMeal({ image, description });
      setAnalysis(result.analysis);
      setDraft(result.draft);
      setItems(result.draft.items);
      setOptions(Object.fromEntries(result.draft.items.map((item) => [
        item.id,
        [...(item.food ? [item.food] : []), ...item.alternatives],
      ])));
      setSearches(Object.fromEntries(result.draft.items.map((item) => [item.id, item.name])));
      setNotice('Đã tạo bản nháp. Kiểm tra tên món và khối lượng trước khi duyệt nhé.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Chưa nhận diện được món ăn. Hãy thử lại hoặc nhập thủ công.');
    } finally {
      setBusy(false);
    }
  }

  function updateItem(itemId, changes) {
    setItems((current) => current.map((item) => item.id === itemId ? { ...item, ...changes } : item));
  }

  async function searchFoods(item) {
    const query = (searches[item.id] || item.name).trim();
    if (!query) return;
    setSearchLoading((current) => ({ ...current, [item.id]: true }));
    setError('');
    try {
      const result = await searchFoodsForDraft(query);
      setOptions((current) => ({ ...current, [item.id]: result }));
      if (!result.length) setNotice(`Chưa có món “${query}” trong danh mục. Thêm món ở trang danh mục rồi quay lại đối chiếu.`);
      else setNotice(`Tìm thấy ${result.length} món phù hợp trong danh mục.`);
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Không tìm được món trong danh mục.');
    } finally {
      setSearchLoading((current) => ({ ...current, [item.id]: false }));
    }
  }

  function chooseCatalogFood(itemId, foodId) {
    const food = (options[itemId] || []).find((option) => String(option.id) === String(foodId));
    updateItem(itemId, {
      foodId: food?.id ?? null,
      food: food ? {
        id: food.id, name: food.name, category: food.category,
        calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat,
      } : null,
    });
  }

  async function handleSave() {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const saved = await saveMealDraft(draft.id, items.map(({ id, name, grams, foodId }) => ({ id, name, grams, foodId })));
      setDraft(saved);
      setItems(saved.items);
      setNotice('Đã lưu chỉnh sửa bản nháp.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Chưa lưu được thay đổi.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirm() {
    if (!draft) return;
    setSaving(true);
    setError('');
    try {
      const saved = await saveMealDraft(draft.id, items.map(({ id, name, grams, foodId }) => ({ id, name, grams, foodId })));
      const result = await confirmMealDraft(saved.id);
      await createDiaryMeal({
        mealName: result.mealName,
        mealType,
        date: diaryDate,
        source: 'ai',
        idempotencyKey: result.id,
        items: result.items.map((item) => ({ foodId: item.foodId, grams: item.grams })),
      });
      setDraft(result);
      setItems(result.items);
      setConfirmed(true);
      setNotice('Đã duyệt và ghi bữa ăn vào nhật ký.');
    } catch (requestError) {
      setError(requestError.response?.data?.message || 'Hãy đối chiếu tất cả món trước khi duyệt.');
    } finally {
      setSaving(false);
    }
  }

  function handleDrop(event) {
    event.preventDefault();
    setDragActive(false);
    acceptImage(event.dataTransfer.files?.[0]);
  }

  const readyCount = items.filter((item) => item.foodId).length;
  const totalNutrition = items.reduce((total, item) => {
    if (!item.food) return total;
    const factor = Number(item.grams) / 100;
    total.calories += item.food.calories * factor;
    total.protein += item.food.protein * factor;
    total.carbs += item.food.carbs * factor;
    total.fat += item.food.fat * factor;
    return total;
  }, { calories: 0, protein: 0, carbs: 0, fat: 0 });

  return (
    <Root className="meal-ai-page">
      <header className="meal-ai-header">
        <a href="/" className="meal-ai-brand"><span className="meal-ai-logo"><i className="bi bi-leaf-fill" /></span><span>nutri<span>mate</span><small>Ăn lành, sống vui</small></span></a>
        <nav><a href="/">Thực phẩm</a><a href="/meal-ai" className="active">AI nhận diện</a></nav>
        <a className="back-catalog-link" href="/"><i className="bi bi-arrow-left" /> Danh mục món</a>
      </header>

      <section className="meal-ai-content">
        <div className="meal-ai-breadcrumb"><a href={foodPath}>Thực phẩm</a><i className="bi bi-chevron-right" /><span>Nhận diện món ăn</span></div>
        <div className="meal-ai-title-row">
          <div><div className="meal-ai-eyebrow"><i className="bi bi-stars" /> TRỢ LÝ DINH DƯỠNG</div><h1>Bữa ăn của bạn, <span>được nhận diện.</span></h1><p>Tải ảnh hoặc mô tả món ăn. Xem lại tên món và khẩu phần trước khi đưa vào nhật ký.</p></div>
          <div className="ai-privacy"><i className="bi bi-shield-check" /><span>Ảnh chỉ được gửi để phân tích<br /><strong>và không lưu trên máy chủ.</strong></span></div>
        </div>

        <div className="meal-ai-layout">
          <section className="ai-input-card">
            <div className="ai-card-heading"><span className="ai-step">01</span><div><h2>Thêm ảnh bữa ăn</h2><p>Ảnh rõ món và chụp từ trên xuống sẽ dễ nhận diện hơn.</p></div></div>
            <div
              className={`image-dropzone ${dragActive ? 'drag-active' : ''} ${image ? 'has-image' : ''}`}
              onDragOver={(event) => { event.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={handleDrop}
              onClick={() => !image && fileInput.current?.click()}
              role="button"
              tabIndex={0}
              onKeyDown={(event) => { if ((event.key === 'Enter' || event.key === ' ') && !image) fileInput.current?.click(); }}
            >
              {image ? <>
                <img className="meal-image-preview" src={previewUrl} alt="Ảnh bữa ăn đã chọn" />
                <div className="image-preview-footer"><span><i className="bi bi-image" /> {image.name} · {(image.size / (1024 * 1024)).toFixed(1)} MB</span><button type="button" onClick={(event) => { event.stopPropagation(); setImage(null); }} aria-label="Xóa ảnh"><i className="bi bi-trash3" /></button></div>
              </> : <div className="dropzone-prompt"><span className="upload-icon"><i className="bi bi-cloud-arrow-up" /></span><strong>Kéo ảnh vào đây hoặc <em>chọn ảnh</em></strong><span>JPG, PNG hoặc WebP · Tối đa 8 MB</span><span className="camera-hint"><i className="bi bi-camera" /> Bạn cũng có thể chụp ảnh bằng điện thoại</span></div>}
              <input ref={fileInput} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp" onChange={(event) => acceptImage(event.target.files?.[0])} />
            </div>

            <div className="or-divider"><span /> hoặc nhập mô tả <span /></div>
            <label className="description-label" htmlFor="meal-description">Mô tả món ăn <small>TÙY CHỌN</small></label>
            <textarea id="meal-description" maxLength={500} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Ví dụ: Một phần cơm gà gồm cơm trắng, ức gà áp chảo và rau luộc..." />
            <div className="description-foot"><span><i className="bi bi-lightbulb" /> Mô tả thêm món hoặc khẩu phần nếu ảnh chưa rõ.</span><span>{description.length}/500</span></div>
            {error && <div className={`ai-error ${error.includes('GEMINI_API_KEY') ? 'setup-error' : ''}`}><i className="bi bi-exclamation-circle" /><span>{error}{error.includes('GEMINI_API_KEY') && <small>Thêm khóa vào <code>backend/.env</code>, rồi khởi động lại backend. Có thể xem mẫu trong <code>backend/.env.example</code>.</small>}</span></div>}
            {notice && !error && <div className="ai-notice"><i className="bi bi-info-circle" /> {notice}</div>}
            <button className="analyze-button" type="button" onClick={handleAnalyze} disabled={busy || (!image && !description.trim())}>
              {busy ? <><span className="ai-spinner" /> Đang phân tích món ăn...</> : <><i className="bi bi-stars" /> Nhận diện món ăn <i className="bi bi-arrow-right" /></>}
            </button>
            <p className="ai-disclaimer"><i className="bi bi-info-circle" /> Khối lượng và dinh dưỡng là ước tính. Hãy xác nhận khẩu phần thực tế trước khi ghi.</p>
          </section>

          <section className={`ai-result-card ${draft ? 'result-ready' : ''}`}>
            {!draft ? <div className="result-empty"><span className="result-orbit orbit-one" /><span className="result-orbit orbit-two" /><span className="result-empty-icon"><i className="bi bi-egg-fried" /></span><span className="result-empty-label">KẾT QUẢ NHẬN DIỆN</span><h2>Món ăn sẽ xuất hiện ở đây</h2><p>AI sẽ nhận diện từng món, ước tính khối lượng rồi đối chiếu với danh mục của bạn.</p><div className="result-steps"><span><i className="bi bi-camera" /> Ảnh hoặc mô tả</span><i className="bi bi-arrow-right" /><span><i className="bi bi-magic" /> Bản nháp có thể sửa</span></div></div> : <>
              <div className="result-card-header"><div><span className="result-status"><span /> {confirmed ? 'ĐÃ DUYỆT' : 'CẦN BẠN KIỂM TRA'}</span><h2>{draft.mealName || analysis?.mealName || 'Bữa ăn của bạn'}</h2><p>{draft.note || 'Kết quả nhận diện chỉ mang tính ước tính.'}</p></div><span className="item-count">{items.length} món</span></div>
              <div className="draft-list">
                {items.map((item, index) => {
                  const itemOptions = options[item.id] || item.alternatives || [];
                  return <article className={`draft-item ${item.foodId ? 'draft-item-matched' : 'draft-item-unmatched'}`} key={item.id}>
                    <div className="draft-item-top"><span className="draft-number">{String(index + 1).padStart(2, '0')}</span><div className="draft-name-input"><label htmlFor={`food-name-${item.id}`}>Món nhận diện</label><input id={`food-name-${item.id}`} value={item.name} maxLength={100} onChange={(event) => { updateItem(item.id, { name: event.target.value, foodId: null, food: null }); setSearches((current) => ({ ...current, [item.id]: event.target.value })); }} /></div><button className="remove-draft-item" type="button" aria-label={`Xóa ${item.name}`} onClick={() => setItems((current) => current.filter((candidate) => candidate.id !== item.id))}><i className="bi bi-x-lg" /></button></div>
                    <div className="draft-item-fields"><label>Khối lượng ước tính<span className="grams-input"><input type="number" min="1" max="10000" step="1" value={item.grams} onChange={(event) => updateItem(item.id, { grams: event.target.value })} /><span>g</span></span></label><span className={`confidence-pill ${item.confidence < 0.65 ? 'confidence-low' : ''}`}><i className="bi bi-stars" /> Tự tin {Math.round(item.confidence * 100)}%</span></div>
                    <div className="catalog-match"><div className="match-label"><i className={`bi ${item.foodId ? 'bi-check-circle-fill' : 'bi-link-45deg'}`} /> {item.foodId ? `Đã khớp: ${item.food?.name}` : 'Đối chiếu với danh mục món'}</div><div className="catalog-search-row"><input aria-label={`Tìm món trong danh mục cho ${item.name}`} value={searches[item.id] ?? item.name} onChange={(event) => setSearches((current) => ({ ...current, [item.id]: event.target.value }))} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); searchFoods(item); } }} placeholder="Tìm món tương ứng..." /><button type="button" onClick={() => searchFoods(item)} disabled={searchLoading[item.id]}>{searchLoading[item.id] ? <span className="mini-spinner" /> : <><i className="bi bi-search" /> Tìm</>}</button></div>
                      {itemOptions.length > 0 && <ChoiceField className="food-match-select" aria-label={`Chọn món tương ứng cho ${item.name}`} value={item.foodId ?? ''} onChange={(event) => chooseCatalogFood(item.id, event.target.value)}><option value="">Chọn món trong danh mục</option>{itemOptions.map((food) => <option key={food.id} value={food.id}>{food.name} · {food.category}</option>)}</ChoiceField>}
                    </div>
                    {item.foodId && item.food && <div className="item-nutrition"><span>{formatNumber(item.food.calories * Number(item.grams) / 100)} <small>kcal</small></span><i /> <span>Đạm {formatNumber(item.food.protein * Number(item.grams) / 100)} g</span><i /> <span>Carb {formatNumber(item.food.carbs * Number(item.grams) / 100)} g</span></div>}
                  </article>;
                })}
              </div>
              {items.length === 0 && <div className="no-items"><i className="bi bi-plus-circle" /> Không còn món trong bản nháp. Tải ảnh hoặc nhận diện lại.</div>}
              <button className="add-another-item" type="button" onClick={() => { const id = crypto.randomUUID(); setItems((current) => [...current, { id, name: '', grams: 100, confidence: 0, foodId: null, food: null, alternatives: [] }]); setSearches((current) => ({ ...current, [id]: '' })); }}>+ Thêm món vào bản nháp</button>
              <div className="draft-summary"><div className="draft-summary-heading"><span>TỔNG ƯỚC TÍNH ĐÃ ĐỐI CHIẾU</span><span>{readyCount}/{items.length} món</span></div><div className="summary-nutrients"><div><strong>{formatNumber(totalNutrition.calories)}</strong><small>kcal</small></div><div><strong>{formatNumber(totalNutrition.protein)}<small> g</small></strong><span>Đạm</span></div><div><strong>{formatNumber(totalNutrition.carbs)}<small> g</small></strong><span>Tinh bột</span></div><div><strong>{formatNumber(totalNutrition.fat)}<small> g</small></strong><span>Chất béo</span></div></div></div>
              {!confirmed && <div className="diary-destination"><label>Ngày ghi<DateField required aria-label="Ngày ghi" value={diaryDate} onChange={(event) => setDiaryDate(event.target.value)} /></label><label>Loại bữa<ChoiceField aria-label="Loại bữa" value={mealType} onChange={(event) => setMealType(event.target.value)}>{['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'].map((type) => <option key={type}>{type}</option>)}</ChoiceField></label></div>}
              {!confirmed ? <div className="draft-actions"><button className="save-draft-button" type="button" disabled={saving || !items.length} onClick={handleSave}>{saving ? 'Đang lưu…' : 'Lưu chỉnh sửa'}</button><button className="confirm-draft-button" type="button" disabled={saving || !items.length || readyCount !== items.length} onClick={handleConfirm}><i className="bi bi-check2-circle" /> {saving ? 'Đang lưu bữa…' : 'Duyệt và ghi nhật ký'} <i className="bi bi-arrow-right" /></button></div> : <div className="confirmed-banner"><i className="bi bi-check-circle-fill" /><span><strong>Bữa ăn đã được ghi.</strong><small>{diaryDate} · {mealType}</small></span><a href="/diary">Mở nhật ký <i className="bi bi-arrow-up-right" /></a></div>}
              {!confirmed && readyCount !== items.length && <p className="resolve-hint"><i className="bi bi-info-circle" /> Đối chiếu {items.length - readyCount} món còn lại để bật nút duyệt.</p>}
            </>}
          </section>
        </div>
        <footer className="meal-ai-footer"><span>© 2026 NutriMate</span><span>AI hỗ trợ ước tính, bạn là người xác nhận dữ liệu cuối cùng.</span><a href="/">Quay lại danh mục <i className="bi bi-arrow-up-right" /></a></footer>
      </section>
    </Root>
  );
}

export default MealAiPage;
