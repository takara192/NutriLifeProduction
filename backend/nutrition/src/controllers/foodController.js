const foodService = require('../services/foodService');

const categories = ['Tinh bột', 'Đạm', 'Rau củ', 'Trái cây', 'Sữa', 'Khác'];

async function listFoods(req, res, next) {
  try {
    const foods = await foodService.getFoods({
    query: String(req.query.q || '').slice(0, 80),
    category: String(req.query.category || 'Tất cả'),
    userId: req.user.id,
  });
    return res.json({ status: 'success', data: foods });
  } catch (error) {
    return next(error);
  }
}

async function listServings(req, res, next) {
  try {
    const servings = await foodService.getServings(req.params.id, req.user.id);
  if (!servings) {
      return res.status(404).json({ status: 'error', message: 'Không tìm thấy món ăn.' });
    }
    return res.json({ status: 'success', data: servings });
  } catch (error) {
    return next(error);
  }
}

async function createManualFood(req, res, next) {
  const { name, category = 'Khác', servingName = '100 g', servingGrams = 100 } = req.body || {};
  const numericFields = ['calories', 'protein', 'carbs', 'fat'];

  if (typeof name !== 'string' || name.trim().length < 2 || name.trim().length > 80) {
    return res.status(400).json({ status: 'error', message: 'Tên món cần có từ 2 đến 80 ký tự.' });
  }
  if (!categories.includes(category)) {
    return res.status(400).json({ status: 'error', message: 'Nhóm món ăn không hợp lệ.' });
  }
  if (typeof servingName !== 'string' || !servingName.trim() || servingName.trim().length > 40) {
    return res.status(400).json({ status: 'error', message: 'Vui lòng nhập tên khẩu phần.' });
  }
  if (!Number.isFinite(Number(servingGrams)) || Number(servingGrams) <= 0 || Number(servingGrams) > 10000) {
    return res.status(400).json({ status: 'error', message: 'Khối lượng khẩu phần phải lớn hơn 0 g.' });
  }
  const values = {};
  for (const field of numericFields) {
    const value = Number(req.body[field]);
    if (!Number.isFinite(value) || value < 0 || value > 10000) {
      return res.status(400).json({ status: 'error', message: 'Giá trị dinh dưỡng phải từ 0 đến 10.000.' });
    }
    values[field] = Math.round(value * 10) / 10;
  }

  try {
    const food = await foodService.createManualFood({
      name: name.trim(), category, servingName: servingName.trim(), servingGrams: Number(servingGrams), ...values,
    }, req.user.id);
    const { ownerId, ...responseFood } = food;
    return res.status(201).json({ status: 'success', data: responseFood });
  } catch (error) {
    return next(error);
  }
}

module.exports = { listFoods, listServings, createManualFood };
