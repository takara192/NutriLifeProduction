const pool = require('../config/database');
const catalog = pool ? [] : require('../fixtures/foodCatalog');

const manualFoods = [];
let nextId = 100;

async function getFoods({ query = '', category = 'Tất cả', userId }) {
  if (pool) {
    const conditions = ['is_active = 1', '(owner_id IS NULL OR owner_id = ?)'];
    const params = [userId];
    if (query.trim()) {
      conditions.push('name LIKE ?');
      params.push(`%${query.trim().slice(0, 80)}%`);
    }
    if (category !== 'Tất cả') {
      conditions.push('category = ?');
      params.push(category);
    }
    const [rows] = await pool.execute(
      `SELECT id, name, category, calories, protein, carbs, fat, owner_id FROM foods WHERE ${conditions.join(' AND ')} ORDER BY name LIMIT 100`,
      params,
    );
    if (!rows.length) return [];
    const ids = rows.map((food) => food.id);
    const placeholders = ids.map(() => '?').join(', ');
    const [servingRows] = await pool.query(
      `SELECT food_id, name, grams FROM food_servings WHERE food_id IN (${placeholders}) ORDER BY id`, ids,
    );
    const servingsByFood = new Map();
    for (const serving of servingRows) {
      const list = servingsByFood.get(serving.food_id) || [];
      list.push({ name: serving.name, grams: serving.grams });
      servingsByFood.set(serving.food_id, list);
    }
    return rows.map((food) => ({
      id: food.id, name: food.name, category: food.category,
      calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat,
      servings: servingsByFood.get(food.id) || [],
      ...(food.owner_id ? { source: 'manual' } : {}),
    }));
  }

  const normalizedQuery = query.trim().toLocaleLowerCase('vi');
  return [...catalog, ...manualFoods.filter((food) => food.ownerId === userId)]
    .filter((food) => !normalizedQuery || food.name.toLocaleLowerCase('vi').includes(normalizedQuery))
    .filter((food) => category === 'Tất cả' || food.category === category)
    .map(({ ownerId, ...food }) => food);
}

async function getServings(foodId, userId) {
  if (pool) {
    const [rows] = await pool.execute(
      `SELECT s.name, s.grams FROM food_servings s
       JOIN foods f ON f.id = s.food_id
       WHERE f.id = ? AND f.is_active = 1 AND (f.owner_id IS NULL OR f.owner_id = ?) ORDER BY s.id`,
      [foodId, userId],
    );
    return rows.length ? rows : null;
  }

  const food = [...catalog, ...manualFoods].find((item) =>
    String(item.id) === String(foodId) && (!item.ownerId || item.ownerId === userId));
  return food ? food.servings : null;
}

async function createManualFood(input, userId) {
  if (pool) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      const [result] = await connection.execute(
        `INSERT INTO foods (name, category, calories, protein, carbs, fat, owner_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [input.name.trim(), input.category, input.calories, input.protein, input.carbs, input.fat, userId],
      );
      await connection.execute(
        'INSERT INTO food_servings (food_id, name, grams) VALUES (?, ?, ?)',
        [result.insertId, input.servingName.trim(), input.servingGrams],
      );
      await connection.commit();
      return {
        id: result.insertId, name: input.name.trim(), category: input.category,
        calories: input.calories, protein: input.protein, carbs: input.carbs, fat: input.fat,
        servings: [{ name: input.servingName.trim(), grams: input.servingGrams }],
        source: 'manual', ownerId: userId,
      };
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  }

  const food = {
    id: nextId++,
    name: input.name.trim(),
    category: input.category,
    calories: input.calories,
    protein: input.protein,
    carbs: input.carbs,
    fat: input.fat,
    servings: [{ name: input.servingName.trim(), grams: input.servingGrams }],
    source: 'manual',
    ownerId: userId,
  };
  manualFoods.unshift(food);
  return food;
}

module.exports = { getFoods, getServings, createManualFood };
