const { randomUUID } = require('crypto');
const pool = require('../config/database');
const foodService = require('./foodService');

const meals = new Map();
const waterEntries = new Map();
const mealTypes = new Set(['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ']);

function isValidDate(value) {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime())
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

function round(value) {
  return Math.round(Number(value) * 10) / 10;
}

async function normalizeItems(items, userId) {
  if (!Array.isArray(items) || items.length < 1 || items.length > 30) {
    const error = new Error('Một bữa cần có từ 1 đến 30 món.');
    error.status = 400;
    throw error;
  }
  const catalog = await foodService.getFoods({ userId });
  return items.map((item) => {
    const grams = Number(item?.grams);
    if (!Number.isFinite(grams) || grams <= 0 || grams > 10000) {
      const error = new Error('Khối lượng món phải lớn hơn 0 g.');
      error.status = 400;
      throw error;
    }
    const food = catalog.find((candidate) => String(candidate.id) === String(item?.foodId));
    if (!food) {
      const error = new Error('Có món không còn trong danh mục của tài khoản. Hãy tải lại rồi thử lại.');
      error.status = 422;
      throw error;
    }
    const factor = grams / 100;
    return {
      id: randomUUID(),
      foodId: food.id,
      name: food.name,
      grams: round(grams),
      calories: round(food.calories * factor),
      protein: round(food.protein * factor),
      carbs: round(food.carbs * factor),
      fat: round(food.fat * factor),
    };
  });
}

function summarize(items) {
  return items.reduce((total, item) => ({
    calories: round(total.calories + item.calories),
    protein: round(total.protein + item.protein),
    carbs: round(total.carbs + item.carbs),
    fat: round(total.fat + item.fat),
  }), { calories: 0, protein: 0, carbs: 0, fat: 0 });
}

function normalizeMealInput(input) {
  const name = String(input.mealName || '').trim().slice(0, 120);
  const mealType = String(input.mealType || 'Bữa phụ');
  const date = String(input.date || '');
  const source = ['manual', 'ai', 'plan'].includes(input.source) ? input.source : 'manual';
  if (!name) {
    const error = new Error('Nhập tên bữa ăn trước khi lưu.');
    error.status = 400;
    throw error;
  }
  if (!mealTypes.has(mealType)) {
    const error = new Error('Loại bữa ăn không hợp lệ.');
    error.status = 400;
    throw error;
  }
  if (!isValidDate(date)) {
    const error = new Error('Ngày nhật ký không hợp lệ.');
    error.status = 400;
    throw error;
  }
  const idempotencyKey = String(input.idempotencyKey || '');
  if (!/^[\w-]{8,80}$/.test(idempotencyKey)) {
    const error = new Error('Thiếu mã yêu cầu để tránh ghi trùng bữa.');
    error.status = 400;
    throw error;
  }
  return { name, mealType, date, source, idempotencyKey };
}

function sqlMeal(row, items) {
  return {
    id: row.id,
    mealName: row.meal_name,
    mealType: row.meal_type,
    date: String(row.consumed_on).slice(0, 10),
    source: row.source,
    version: row.version,
    createdAt: row.created_at,
    items,
    totals: summarize(items),
  };
}

async function getMealFromDb(connection, mealId, userId) {
  const [rows] = await connection.execute(
    'SELECT * FROM meals WHERE id = ? AND owner_id = ? LIMIT 1', [mealId, userId],
  );
  if (!rows.length) return null;
  const [itemRows] = await connection.execute('SELECT * FROM meal_items WHERE meal_id = ? ORDER BY created_at, id', [mealId]);
  return sqlMeal(rows[0], itemRows.map((item) => ({
    id: item.id, foodId: item.food_id, name: item.food_name, grams: item.grams,
    calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat,
  })));
}

async function getMealByIdempotency(connection, key, userId) {
  const [rows] = await connection.execute(
    'SELECT id FROM meals WHERE owner_id = ? AND idempotency_key = ? LIMIT 1', [userId, key],
  );
  return rows.length ? getMealFromDb(connection, rows[0].id, userId) : null;
}

async function createMeal(input, userId) {
  const normalized = normalizeMealInput(input);
  const items = await normalizeItems(input.items, userId);
  if (pool) {
    const connection = await pool.getConnection();
    try {
      const existing = await getMealByIdempotency(connection, normalized.idempotencyKey, userId);
      if (existing) return existing;
      await connection.beginTransaction();
      const mealId = randomUUID();
      await connection.execute(
        `INSERT INTO meals (id, owner_id, meal_name, meal_type, consumed_on, source, idempotency_key)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [mealId, userId, normalized.name, normalized.mealType, normalized.date, normalized.source, normalized.idempotencyKey],
      );
      for (const item of items) {
        await connection.execute(
          `INSERT INTO meal_items (id, meal_id, food_id, food_name, grams, calories, protein, carbs, fat)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [item.id, mealId, item.foodId, item.name, item.grams, item.calories, item.protein, item.carbs, item.fat],
        );
      }
      await connection.commit();
      return getMealFromDb(connection, mealId, userId);
    } catch (error) {
      await connection.rollback();
      if (error.code === 'ER_DUP_ENTRY') {
        const existing = await getMealByIdempotency(connection, normalized.idempotencyKey, userId);
        if (existing) return existing;
      }
      throw error;
    } finally {
      connection.release();
    }
  }

  const existing = [...meals.values()].find((meal) => meal.ownerId === userId && meal.idempotencyKey === normalized.idempotencyKey);
  if (existing) return publicMeal(existing);
  const meal = {
    id: randomUUID(), ownerId: userId, idempotencyKey: normalized.idempotencyKey,
    mealName: normalized.name, mealType: normalized.mealType, date: normalized.date,
    source: normalized.source, version: 1, createdAt: new Date().toISOString(), items,
    totals: summarize(items),
  };
  meals.set(meal.id, meal);
  return publicMeal(meal);
}

function publicMeal(meal) {
  const { ownerId, idempotencyKey, ...visible } = meal;
  return visible;
}

async function updateMeal(mealId, userId, input) {
  const normalized = normalizeMealInput({ ...input, idempotencyKey: input.idempotencyKey || randomUUID() });
  const items = await normalizeItems(input.items, userId);
  if (pool) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [rows] = await connection.execute('SELECT version FROM meals WHERE id = ? AND owner_id = ? FOR UPDATE', [mealId, userId]);
      if (!rows.length) {
        await connection.rollback();
        return null;
      }
      if (Number(input.expectedVersion) !== Number(rows[0].version)) {
        await connection.rollback();
        const error = new Error('Bữa ăn đã được cập nhật ở thiết bị khác. Hãy tải lại nhật ký.');
        error.status = 409;
        throw error;
      }
      await connection.execute(
        'UPDATE meals SET meal_name = ?, meal_type = ?, consumed_on = ?, source = ?, version = version + 1 WHERE id = ? AND owner_id = ?',
        [normalized.name, normalized.mealType, normalized.date, normalized.source, mealId, userId],
      );
      await connection.execute('DELETE FROM meal_items WHERE meal_id = ?', [mealId]);
      for (const item of items) {
        await connection.execute(
          `INSERT INTO meal_items (id, meal_id, food_id, food_name, grams, calories, protein, carbs, fat)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [item.id, mealId, item.foodId, item.name, item.grams, item.calories, item.protein, item.carbs, item.fat],
        );
      }
      await connection.commit();
      return getMealFromDb(connection, mealId, userId);
    } catch (error) {
      if (connection.connection?._closing !== true) await connection.rollback().catch(() => {});
      throw error;
    } finally {
      connection.release();
    }
  }

  const meal = meals.get(mealId);
  if (!meal || meal.ownerId !== userId) return null;
  if (Number(input.expectedVersion) !== meal.version) {
    const error = new Error('Bữa ăn đã được cập nhật ở thiết bị khác. Hãy tải lại nhật ký.');
    error.status = 409;
    throw error;
  }
  Object.assign(meal, {
    mealName: normalized.name, mealType: normalized.mealType, date: normalized.date,
    source: normalized.source, version: meal.version + 1, items, totals: summarize(items),
  });
  meals.set(mealId, meal);
  return publicMeal(meal);
}

async function deleteMeal(mealId, userId) {
  if (pool) {
    const [result] = await pool.execute('DELETE FROM meals WHERE id = ? AND owner_id = ?', [mealId, userId]);
    return result.affectedRows > 0;
  }
  const meal = meals.get(mealId);
  if (!meal || meal.ownerId !== userId) return false;
  return meals.delete(mealId);
}

function asPublicWater(entry) {
  const { ownerId, ...visible } = entry;
  return visible;
}

async function addWater(input, userId) {
  const amountMl = Number(input.amountMl);
  if (!Number.isInteger(amountMl) || amountMl < 1 || amountMl > 5000 || !isValidDate(String(input.date || ''))) {
    const error = new Error('Lượng nước phải từ 1 đến 5.000 ml và ngày ghi hợp lệ.');
    error.status = 400;
    throw error;
  }
  const id = randomUUID();
  const consumedAt = input.consumedAt ? new Date(input.consumedAt) : new Date();
  if (Number.isNaN(consumedAt.getTime())) {
    const error = new Error('Thời điểm uống nước không hợp lệ.');
    error.status = 400;
    throw error;
  }
  const entry = { id, ownerId: userId, date: input.date, amountMl, consumedAt: consumedAt.toISOString() };
  if (pool) {
    await pool.execute(
      'INSERT INTO water_entries (id, owner_id, consumed_on, amount_ml, consumed_at) VALUES (?, ?, ?, ?, ?)',
      [id, userId, input.date, amountMl, consumedAt],
    );
  } else waterEntries.set(id, entry);
  return asPublicWater(entry);
}

async function removeWater(entryId, userId) {
  if (pool) {
    const [result] = await pool.execute('DELETE FROM water_entries WHERE id = ? AND owner_id = ?', [entryId, userId]);
    return result.affectedRows > 0;
  }
  const entry = waterEntries.get(entryId);
  if (!entry || entry.ownerId !== userId) return false;
  return waterEntries.delete(entryId);
}

async function readDiary(date, userId) {
  if (!isValidDate(date)) {
    const error = new Error('Ngày nhật ký không hợp lệ.');
    error.status = 400;
    throw error;
  }
  let dayMeals;
  let dayWater;
  if (pool) {
    const [mealRows] = await pool.execute(
      'SELECT * FROM meals WHERE owner_id = ? AND consumed_on = ? ORDER BY FIELD(meal_type, ?, ?, ?, ?), created_at',
      [userId, date, 'Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'],
    );
    const mealIds = mealRows.map((meal) => meal.id);
    const itemRows = mealIds.length ? (await pool.query(
      `SELECT * FROM meal_items WHERE meal_id IN (${mealIds.map(() => '?').join(', ')}) ORDER BY created_at, id`, mealIds,
    ))[0] : [];
    const itemsByMeal = new Map();
    for (const item of itemRows) {
      const list = itemsByMeal.get(item.meal_id) || [];
      list.push({ id: item.id, foodId: item.food_id, name: item.food_name, grams: item.grams, calories: item.calories, protein: item.protein, carbs: item.carbs, fat: item.fat });
      itemsByMeal.set(item.meal_id, list);
    }
    dayMeals = mealRows.map((meal) => sqlMeal(meal, itemsByMeal.get(meal.id) || []));
    const [waterRows] = await pool.execute(
      'SELECT id, consumed_on AS date, amount_ml AS amountMl, consumed_at AS consumedAt FROM water_entries WHERE owner_id = ? AND consumed_on = ? ORDER BY consumed_at DESC',
      [userId, date],
    );
    dayWater = waterRows.map((row) => ({ ...row, date: String(row.date).slice(0, 10) }));
  } else {
    dayMeals = [...meals.values()].filter((meal) => meal.ownerId === userId && meal.date === date).map(publicMeal);
    const order = ['Bữa sáng', 'Bữa trưa', 'Bữa tối', 'Bữa phụ'];
    dayMeals.sort((left, right) => order.indexOf(left.mealType) - order.indexOf(right.mealType));
    dayWater = [...waterEntries.values()].filter((entry) => entry.ownerId === userId && entry.date === date)
      .sort((left, right) => right.consumedAt.localeCompare(left.consumedAt)).map(asPublicWater);
  }
  const summary = summarize(dayMeals.flatMap((meal) => meal.items));
  summary.waterMl = dayWater.reduce((total, entry) => total + Number(entry.amountMl), 0);
  return { date, meals: dayMeals, waterEntries: dayWater, summary };
}

module.exports = { createMeal, updateMeal, deleteMeal, addWater, removeWater, readDiary };
