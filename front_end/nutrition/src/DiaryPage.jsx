import { useEffect, useRef, useState } from 'react';
import { getFoods } from './services/foodService';
import {
  addWaterEntry, createMeal, deleteMeal, deleteWaterEntry, getDiary, updateMeal,
} from './services/diaryService';
import './DiaryPage.css';

const mealTypes = ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'];
const formatNumber = (value) => Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 1 });
const todayLocal = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const dateShift = (dateText, amount) => {
  const date = new Date(`${dateText}T12:00:00`);
  date.setDate(date.getDate() + amount);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};
const displayDate = (dateText) => new Date(`${dateText}T12:00:00`).toLocaleDateString('vi-VN', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
});
const localTime = (dateTime) => new Date(dateTime).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

function readPendingSelection() {
  try {
    const raw = sessionStorage.getItem('nutrilife.pending-food');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function DiaryPage() {
  const [pendingSelection] = useState(readPendingSelection);
  const [date, setDate] = useState(todayLocal);
  const [diary, setDiary] = useState(null);
  const [loading, setLoading] = useState(true);
  const [pageError, setPageError] = useState('');
  const [notice, setNotice] = useState('');
  const [modalOpen, setModalOpen] = useState(Boolean(pendingSelection));
  const [editingMeal, setEditingMeal] = useState(null);
  const [form, setForm] = useState(() => ({
    mealName: '', mealType: 'Bữa trưa', items: pendingSelection?.food ? [{
      id: crypto.randomUUID(), foodId: pendingSelection.food.id, name: pendingSelection.food.name,
      grams: pendingSelection.grams || 100, calories: pendingSelection.food.calories,
      protein: pendingSelection.food.protein, carbs: pendingSelection.food.carbs, fat: pendingSelection.food.fat,
    }] : [],
  }));
  const [foodSearch, setFoodSearch] = useState('');
  const [foodResults, setFoodResults] = useState([]);
  const [foodsLoading, setFoodsLoading] = useState(false);
  const [savingMeal, setSavingMeal] = useState(false);
  const [waterAmount, setWaterAmount] = useState('250');
  const [savingWater, setSavingWater] = useState(false);
  const waterInputRef = useRef(null);

  useEffect(() => {
    if (pendingSelection) sessionStorage.removeItem('nutrilife.pending-food');
  }, [pendingSelection]);

  useEffect(() => {
    if (pendingSelection) getFoods().then(setFoodResults).catch(() => setFoodResults([]));
  }, [pendingSelection]);

  useEffect(() => {
    let active = true;
    getDiary(date)
      .then((data) => { if (active) { setDiary(data); setPageError(''); } })
      .catch((error) => { if (active) setPageError(error.response?.data?.message || 'Không tải được nhật ký. Hãy kiểm tra backend rồi thử lại.'); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [date]);

  async function refreshDiary() {
    try {
      const data = await getDiary(date);
      setDiary(data);
      setPageError('');
    } catch (error) {
      setPageError(error.response?.data?.message || 'Không cập nhật được nhật ký.');
    }
  }

  function openMealEditor(meal = null, defaultType = 'Bữa trưa') {
    setEditingMeal(meal);
    setForm(meal ? {
      mealName: meal.mealName,
      mealType: meal.mealType,
      items: meal.items.map((item) => ({
        ...item,
        id: crypto.randomUUID(),
        calories: item.calories * 100 / Number(item.grams),
        protein: item.protein * 100 / Number(item.grams),
        carbs: item.carbs * 100 / Number(item.grams),
        fat: item.fat * 100 / Number(item.grams),
      })),
    } : { mealName: '', mealType: defaultType, items: [] });
    setFoodSearch('');
    setFoodResults([]);
    setPageError('');
    setModalOpen(true);
    getFoods().then(setFoodResults).catch(() => setFoodResults([]));
  }

  async function searchCatalog(event) {
    event?.preventDefault();
    setFoodsLoading(true);
    try {
      setFoodResults(await getFoods({ query: foodSearch }));
    } catch (error) {
      setPageError(error.response?.data?.message || 'Không tìm được món ăn.');
    } finally {
      setFoodsLoading(false);
    }
  }

  function addFood(food) {
    setForm((current) => ({ ...current, items: [...current.items, {
      id: crypto.randomUUID(), foodId: food.id, name: food.name, grams: 100,
      calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat,
    }] }));
  }

  async function saveMeal(event) {
    event.preventDefault();
    if (!form.items.length) {
      setPageError('Thêm ít nhất một món vào bữa ăn.');
      return;
    }
    setSavingMeal(true);
    setPageError('');
    const payload = {
      mealName: form.mealName.trim() || form.items.map((item) => item.name).slice(0, 3).join(', '),
      mealType: form.mealType,
      date,
      source: editingMeal?.source || 'manual',
      idempotencyKey: editingMeal ? crypto.randomUUID() : crypto.randomUUID(),
      items: form.items.map((item) => ({ foodId: item.foodId, grams: Number(item.grams) })),
      ...(editingMeal ? { expectedVersion: editingMeal.version } : {}),
    };
    try {
      if (editingMeal) await updateMeal(editingMeal.id, payload);
      else await createMeal(payload);
      setModalOpen(false);
      setNotice(editingMeal ? 'Bữa ăn đã được cập nhật.' : 'Đã thêm bữa ăn vào nhật ký.');
      await refreshDiary();
    } catch (error) {
      setPageError(error.response?.data?.message || 'Chưa lưu được bữa ăn.');
    } finally {
      setSavingMeal(false);
    }
  }

  async function removeMeal(meal) {
    if (!window.confirm(`Xóa ${meal.mealName} khỏi nhật ký ngày này?`)) return;
    try {
      await deleteMeal(meal.id);
      setNotice('Đã xóa bữa ăn.');
      await refreshDiary();
    } catch (error) {
      setPageError(error.response?.data?.message || 'Chưa xóa được bữa ăn.');
    }
  }

  async function logWater(amount) {
    const amountMl = Number(amount);
    if (!Number.isInteger(amountMl) || amountMl < 1 || amountMl > 5000) {
      setPageError('Nhập lượng nước từ 1 đến 5.000 ml.');
      return;
    }
    setSavingWater(true);
    setPageError('');
    try {
      await addWaterEntry({ date, amountMl });
      setNotice(`Đã ghi ${formatNumber(amountMl)} ml nước.`);
      await refreshDiary();
    } catch (error) {
      setPageError(error.response?.data?.message || 'Chưa ghi được lượng nước.');
    } finally {
      setSavingWater(false);
    }
  }

  async function removeWater(entry) {
    try {
      await deleteWaterEntry(entry.id);
      setNotice(`Đã xóa lần ghi ${formatNumber(entry.amountMl)} ml.`);
      await refreshDiary();
    } catch (error) {
      setPageError(error.response?.data?.message || 'Chưa xóa được lần ghi nước.');
    }
  }

  const summary = diary?.summary || { calories: 0, protein: 0, carbs: 0, fat: 0, waterMl: 0 };
  const waterPercent = Math.min(100, Math.round(summary.waterMl / 2000 * 100));
  const mealsByType = (type) => diary?.meals?.filter((meal) => meal.mealType === type) || [];

  return (
    <main className="diary-page">
      <header className="diary-header">
        <a href="/" className="diary-brand"><span className="diary-brand-mark"><i className="bi bi-leaf-fill" /></span><span>nutri<span>mate</span><small>Ăn lành, sống vui</small></span></a>
        <nav><a href="/">Thực phẩm</a><a href="/meal-ai">AI nhận diện</a><a href="/diary" className="active">Nhật ký</a></nav>
        <button className="diary-profile" type="button"><span>M</span> Minh Anh <i className="bi bi-chevron-down" /></button>
      </header>

      <section className="diary-content">
        <div className="diary-breadcrumb"><a href="/">NutriMate</a><i className="bi bi-chevron-right" /><span>Nhật ký</span></div>
        <div className="diary-heading-row"><div><div className="diary-eyebrow"><i className="bi bi-journal-check" /> THEO DÕI HẰNG NGÀY</div><h1>Nhật ký <span>dinh dưỡng.</span></h1><p>Mỗi lựa chọn nhỏ giúp bạn hiểu cơ thể mình hơn.</p></div><button className="diary-primary-button" type="button" onClick={() => openMealEditor()}><i className="bi bi-plus-lg" /> Thêm bữa ăn</button></div>

        <div className="date-toolbar"><div className="date-switcher"><button type="button" aria-label="Ngày trước" onClick={() => setDate((current) => dateShift(current, -1))}><i className="bi bi-chevron-left" /></button><div><strong>{displayDate(date)}</strong><span>{date === todayLocal() ? 'Hôm nay' : 'Nhật ký theo ngày'}</span></div><button type="button" aria-label="Ngày sau" onClick={() => setDate((current) => dateShift(current, 1))}><i className="bi bi-chevron-right" /></button></div><div className="date-actions"><button className="today-button" type="button" onClick={() => setDate(todayLocal())}><i className="bi bi-calendar2-week" /> Hôm nay</button><label className="date-picker-button"><i className="bi bi-calendar3" /><input type="date" value={date} onChange={(event) => setDate(event.target.value)} aria-label="Chọn ngày nhật ký" /></label></div></div>

        {pageError && <div className="diary-alert"><i className="bi bi-exclamation-circle" /> {pageError}<button type="button" onClick={() => setPageError('')} aria-label="Đóng thông báo"><i className="bi bi-x-lg" /></button></div>}
        {notice && !pageError && <div className="diary-notice"><i className="bi bi-check-circle-fill" /> {notice}<button type="button" onClick={() => setNotice('')} aria-label="Đóng thông báo"><i className="bi bi-x-lg" /></button></div>}

        <div className="diary-overview">
          <section className="daily-summary-card"><div className="summary-card-top"><span className="summary-icon calorie-summary"><i className="bi bi-lightning-charge-fill" /></span><span className="summary-card-label">NĂNG LƯỢNG ĐÃ GHI</span></div><div className="summary-big-number">{formatNumber(summary.calories)}<small>kcal</small></div><div className="summary-target"><span>Ước tính theo món đã lưu</span><span className="summary-ring"><i className="bi bi-activity" /></span></div><div className="daily-macros"><div><span>Đạm</span><strong>{formatNumber(summary.protein)} <small>g</small></strong></div><div><span>Tinh bột</span><strong>{formatNumber(summary.carbs)} <small>g</small></strong></div><div><span>Chất béo</span><strong>{formatNumber(summary.fat)} <small>g</small></strong></div></div></section>
          <section className="water-card"><div className="water-card-heading"><span className="summary-icon water-summary"><i className="bi bi-droplet-fill" /></span><span><strong>Nước uống</strong><small>Mục tiêu tham khảo 2.000 ml</small></span><button type="button" className="water-more" aria-label="Ghi lượng nước tùy chỉnh" onClick={() => waterInputRef.current?.focus()}><i className="bi bi-three-dots" /></button></div><div className="water-total"><strong>{formatNumber(summary.waterMl)}</strong><span> / 2.000 ml</span><b>{waterPercent}%</b></div><div className="water-progress"><span style={{ width: `${waterPercent}%` }} /></div><div className="water-quick-add"><button type="button" disabled={savingWater} onClick={() => logWater(250)}><i className="bi bi-plus" /> 250 ml</button><button type="button" disabled={savingWater} onClick={() => logWater(500)}><i className="bi bi-plus" /> 500 ml</button><span>Ghi nhanh một ly nước</span></div><form className="water-custom-form" onSubmit={(event) => { event.preventDefault(); logWater(waterAmount); }}><label htmlFor="water-amount">Khác</label><input ref={waterInputRef} id="water-amount" type="number" min="1" max="5000" step="1" value={waterAmount} onChange={(event) => setWaterAmount(event.target.value)} /><span>ml</span><button type="submit" disabled={savingWater}>Ghi</button></form><div className="water-history"><div className="water-history-title"><span>LẦN GHI HÔM NAY</span><strong>{diary?.waterEntries?.length || 0}</strong></div>{diary?.waterEntries?.length ? diary.waterEntries.map((entry) => <div className="water-entry" key={entry.id}><span className="water-entry-icon"><i className="bi bi-droplet" /></span><span>{localTime(entry.consumedAt)}</span><strong>{formatNumber(entry.amountMl)} ml</strong><button type="button" onClick={() => removeWater(entry)} aria-label={`Xóa ${entry.amountMl} ml nước`}><i className="bi bi-x" /></button></div>) : <p className="water-empty">Chưa có lần uống nước nào được ghi.</p>}</div></section>
        </div>

        <div className="meal-timeline-heading"><div><span className="diary-eyebrow"><i className="bi bi-clock-history" /> BỮA ĂN TRONG NGÀY</span><h2>Hôm nay bạn đã ăn gì?</h2></div><span className="meal-count">{diary?.meals?.length || 0} bữa đã ghi</span></div>
        {loading ? <div className="diary-loading"><span /> Đang tải nhật ký...</div> : (
          <div className="meal-timeline">
            {mealTypes.map((type, index) => {
              const group = mealsByType(type);
              const icons = ['bi-sunrise', 'bi-sun', 'bi-moon-stars', 'bi-cup-hot'];
              return (
                <section className="meal-slot" key={type}>
                  <div className="meal-slot-rail"><span className={`meal-slot-icon slot-${index}`}><i className={`bi ${icons[index]}`} /></span><span className="meal-slot-line" /></div>
                  <div className="meal-slot-content">
                    <div className="meal-slot-heading"><div><span>{type.toUpperCase()}</span><small>{index === 0 ? 'Bắt đầu ngày mới' : index === 1 ? 'Nạp năng lượng giữa ngày' : index === 2 ? 'Bữa ăn cuối ngày' : 'Ăn nhẹ trong ngày'}</small></div><button type="button" onClick={() => openMealEditor(null, type)}><i className="bi bi-plus-lg" /> Thêm món</button></div>
                    {group.length ? (
                      <div className="meal-cards">
                        {group.map((meal) => (
                          <article className="meal-entry-card" key={meal.id}>
                            <div className="meal-entry-icon"><i className={`bi ${meal.source === 'ai' ? 'bi-stars' : meal.source === 'plan' ? 'bi-calendar2-check' : 'bi-egg-fried'}`} /></div>
                            <div className="meal-entry-main"><div className="meal-entry-title"><h3>{meal.mealName}</h3>{meal.source === 'ai' && <span className="source-ai-badge"><i className="bi bi-stars" /> AI</span>}{meal.source === 'plan' && <span className="source-plan-badge">THỰC ĐƠN</span>}</div><div className="meal-entry-items">{meal.items.map((item) => <span key={item.id}>{item.name} <small>{formatNumber(item.grams)} g</small></span>)}</div></div>
                            <div className="meal-entry-calories"><strong>{formatNumber(meal.totals.calories)}</strong><span>kcal</span></div>
                            <div className="meal-entry-actions"><button type="button" onClick={() => openMealEditor(meal)} aria-label="Sửa bữa ăn"><i className="bi bi-pencil" /></button><button type="button" onClick={() => removeMeal(meal)} aria-label="Xóa bữa ăn"><i className="bi bi-trash3" /></button></div>
                          </article>
                        ))}
                      </div>
                    ) : (
                      <div className="meal-slot-empty"><span>Chưa ghi món ăn</span><button type="button" onClick={() => openMealEditor(null, type)}><i className="bi bi-plus" /> Ghi bữa ăn</button></div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        )}
        <div className="diary-bottom-note"><i className="bi bi-info-circle" /><span>Dinh dưỡng được tính từ giá trị đã lưu theo từng món và khẩu phần.</span><a href="/meal-ai">Nhận diện món bằng AI <i className="bi bi-arrow-up-right" /></a></div>
        <footer className="diary-footer"><span>© 2026 NutriMate</span><span>Theo dõi nhẹ nhàng, tiến bộ mỗi ngày.</span><a href="/">Danh mục món</a></footer>
      </section>

      {modalOpen && <div className="diary-modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setModalOpen(false); }}><section className="meal-editor-modal" role="dialog" aria-modal="true" aria-labelledby="meal-editor-title"><div className="meal-editor-header"><div><span className="diary-eyebrow">{editingMeal ? 'CHỈNH SỬA NHẬT KÝ' : 'GHI NHẬN BỮA ĂN'}</span><h2 id="meal-editor-title">{editingMeal ? 'Sửa bữa ăn' : 'Thêm bữa ăn'}</h2><p>{displayDate(date)}</p></div><button type="button" onClick={() => setModalOpen(false)} aria-label="Đóng"><i className="bi bi-x-lg" /></button></div><form onSubmit={saveMeal}>
        <div className="meal-editor-fields"><label>Tên bữa ăn<input maxLength="120" placeholder="Tự đặt theo món đã chọn nếu để trống" value={form.mealName} onChange={(event) => setForm((current) => ({ ...current, mealName: event.target.value }))} /></label><label>Loại bữa<select value={form.mealType} onChange={(event) => setForm((current) => ({ ...current, mealType: event.target.value }))}>{mealTypes.map((type) => <option key={type}>{type}</option>)}</select></label></div>
        <label className="meal-food-search-label">Tìm món trong danh mục</label><div className="meal-food-search"><i className="bi bi-search" /><input value={foodSearch} onChange={(event) => setFoodSearch(event.target.value)} onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); searchCatalog(); } }} placeholder="Gõ tên món, ví dụ: cơm trắng" /><button type="button" onClick={() => searchCatalog()} disabled={foodsLoading}>{foodsLoading ? 'Đang tìm…' : 'Tìm'}</button></div>
        <div className="meal-food-results">{foodResults.slice(0, 6).map((food) => <button type="button" key={food.id} onClick={() => addFood(food)}><span className="meal-food-result-icon">{food.category === 'Trái cây' ? '🍌' : food.category === 'Rau củ' ? '🥦' : food.category === 'Đạm' ? '🍗' : '🥣'}</span><span><strong>{food.name}</strong><small>{food.category} · {formatNumber(food.calories)} kcal / 100 g</small></span><i className="bi bi-plus-circle" /></button>)}{!foodResults.length && <p>Không thấy món phù hợp. <a href="/">Thêm món thủ công trong danh mục</a>.</p>}</div>
        <div className="selected-foods-heading"><strong>Món trong bữa</strong><span>{form.items.length} món</span></div>
        <div className="selected-foods-list">{form.items.length ? form.items.map((item) => <div className="selected-food-row" key={item.id}><span className="selected-food-name"><strong>{item.name}</strong><small>{formatNumber(item.calories * Number(item.grams) / 100)} kcal ước tính</small></span><label><input type="number" min="1" max="10000" step="1" value={item.grams} onChange={(event) => setForm((current) => ({ ...current, items: current.items.map((candidate) => candidate.id === item.id ? { ...candidate, grams: event.target.value } : candidate) }))} /><span>g</span></label><button type="button" onClick={() => setForm((current) => ({ ...current, items: current.items.filter((candidate) => candidate.id !== item.id) }))} aria-label={`Bỏ ${item.name}`}><i className="bi bi-x-lg" /></button></div>) : <p className="no-selected-foods">Chưa có món. Chọn món ở danh sách phía trên.</p>}</div>
        {pageError && <div className="meal-editor-error"><i className="bi bi-exclamation-circle" /> {pageError}</div>}
        <div className="meal-editor-actions"><button className="meal-cancel-button" type="button" onClick={() => setModalOpen(false)}>Hủy</button><button className="diary-primary-button" type="submit" disabled={savingMeal || !form.items.length}>{savingMeal ? 'Đang lưu…' : editingMeal ? 'Lưu thay đổi' : 'Ghi vào nhật ký'} <i className="bi bi-arrow-right" /></button></div>
      </form></section></div>}
    </main>
  );
}

export default DiaryPage;
