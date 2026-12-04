const axios = require('axios');
const { randomUUID } = require('crypto');
const foodService = require('./foodService');
const pool = require('../config/database');

const drafts = new Map();
const analyses = new Map();
const allowedCategories = ['Tinh bột', 'Đạm', 'Rau củ', 'Trái cây', 'Sữa', 'Khác'];

const mealSchema = {
  type: 'object',
  properties: {
    meal_name: { type: 'string' },
    items: {
      type: 'array',
      minItems: 1,
      maxItems: 20,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          estimated_grams: { type: 'number' },
          confidence: { type: 'number' },
        },
        required: ['name', 'estimated_grams', 'confidence'],
      },
    },
    note: { type: 'string' },
  },
  required: ['meal_name', 'items', 'note'],
};

function normalizeName(value) {
  return value.toLocaleLowerCase('vi')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd').replace(/[^a-z0-9 ]/g, ' ').trim().replace(/\s+/g, ' ');
}

function similarity(left, right) {
  const a = normalizeName(left);
  const b = normalizeName(right);
  if (a === b) return 1;
  if (a.includes(b) || b.includes(a)) return 0.85;
  const aWords = new Set(a.split(' '));
  const bWords = new Set(b.split(' '));
  const overlap = [...aWords].filter((word) => bWords.has(word)).length;
  return overlap / Math.max(aWords.size, bWords.size, 1);
}

function matchFoods(name, catalog) {
  return catalog
    .map((food) => ({ food, score: similarity(name, food.name) }))
    .sort((left, right) => right.score - left.score)
    .slice(0, 5);
}

function nutritionFor(food, grams) {
  if (!food) return null;
  const factor = grams / 100;
  return {
    calories: Math.round(food.calories * factor * 10) / 10,
    protein: Math.round(food.protein * factor * 10) / 10,
    carbs: Math.round(food.carbs * factor * 10) / 10,
    fat: Math.round(food.fat * factor * 10) / 10,
  };
}

async function requestGemini({ image, mimeType, description }) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    const error = new Error('Chưa cấu hình GEMINI_API_KEY cho backend.');
    error.status = 503;
    error.code = 'AI_NOT_CONFIGURED';
    throw error;
  }

  const prompt = `Bạn là trợ lý nhận diện món ăn cho ứng dụng ghi nhật ký dinh dưỡng Việt Nam.\n` +
    `Phải trả về ít nhất một món trong items. Hãy liệt kê riêng từng món nhìn thấy hoặc được mô tả. ` +
    `Nếu ảnh chưa rõ, chọn thức ăn nhìn thấy rõ nhất và ước lượng thận trọng, không để items rỗng. ` +
    `Ước tính khối lượng phần ăn bằng gram; ` +
    `nếu ảnh không đủ thông tin, vẫn đưa ra ước lượng thận trọng và ghi rõ hạn chế trong note. ` +
    `Không khẳng định dinh dưỡng chính xác từ ảnh. confidence là mức tự tin ước lượng từ 0 đến 1. ` +
    `Không suy đoán người dùng đã ăn hết phần thức ăn. Chỉ trả về JSON theo schema.\n` +
    (description ? `Mô tả của người dùng: ${description}` : '');

  let response;
  const models = [...new Set([
    process.env.GEMINI_MODEL || 'gemini-3.1-flash-lite',
    ...(process.env.GEMINI_FALLBACK_MODELS || 'gemini-3.5-flash-lite').split(',').map((model) => model.trim()).filter(Boolean),
  ])].slice(0, 3);
  for (let index = 0; index < models.length; index += 1) {
    const model = models[index];
    const parts = [{ text: prompt }];
    if (image) parts.push({ inlineData: { mimeType, data: image.toString('base64') } });
    try {
      response = await axios.post(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          contents: [{ role: 'user', parts }],
          generationConfig: {
            responseMimeType: 'application/json',
            responseJsonSchema: mealSchema,
            temperature: 0.2,
          },
        },
        { timeout: 90000, headers: { 'x-goog-api-key': apiKey, 'Content-Type': 'application/json' } },
      );
      break;
    } catch (error) {
      const status = error.response?.status;
      if ([404, 429, 503].includes(status) && index < models.length - 1) {
        console.warn('[nutrition-ai] Gemini model unavailable; trying fallback', { model, status });
        continue;
      }
      const responseData = error.response?.data;
      const providerError = Array.isArray(responseData) ? responseData[0]?.error : responseData?.error;
      const providerMessage = (typeof providerError === 'string' ? providerError : providerError?.message)
        || responseData?.message
        || (typeof responseData === 'string' ? responseData : null)
        || error.message;
      const providerReason = typeof providerError === 'object'
        ? providerError?.status || providerError?.details?.find((detail) => detail?.reason)?.reason
        : null;
      const invalidApiKey = providerReason === 'API_KEY_INVALID' || /api key not valid/i.test(providerMessage);
      console.error('[nutrition-ai] Gemini request failed', {
        model,
        status: status || null,
        reason: providerReason || null,
        detail: providerMessage,
      });
      const mapped = new Error(invalidApiKey
        ? 'GEMINI_API_KEY không hợp lệ. Hãy cập nhật khóa Google AI Studio trong back_end/.env.'
        : providerMessage || 'Dịch vụ nhận diện đang bận. Hãy thử lại hoặc nhập món thủ công.');
      mapped.status = invalidApiKey || status === 503
        ? 503
        : status === 429 ? 429 : 502;
      mapped.code = invalidApiKey ? 'AI_INVALID_KEY' : 'AI_PROVIDER_ERROR';
      throw mapped;
    }
  }

  const outputText = response.data?.candidates?.[0]?.content?.parts
    ?.map((part) => part.text || '')
    .join('')
    .trim();
  if (!outputText) {
    const error = new Error('AI chưa trả kết quả món ăn. Hãy thử ảnh khác hoặc nhập mô tả rõ hơn.');
    error.status = 502;
    error.code = 'AI_EMPTY_RESPONSE';
    throw error;
  }
  try {
    return JSON.parse(outputText);
  } catch {
    const error = new Error('Không đọc được kết quả nhận diện. Hãy thử lại hoặc nhập món thủ công.');
    error.status = 502;
    error.code = 'AI_INVALID_RESPONSE';
    throw error;
  }
}

function normalizeAiItems(result) {
  if (!result || !Array.isArray(result.items) || result.items.length === 0) {
    const error = new Error('Chưa nhận diện được món nào. Hãy thử ảnh khác hoặc mô tả món ăn.');
    error.status = 422;
    error.code = 'NO_FOOD_DETECTED';
    throw error;
  }
  return result.items.slice(0, 20).map((item) => {
    const grams = Number(item.estimated_grams);
    const name = typeof item.name === 'string' ? item.name.trim().slice(0, 100) : '';
    const confidence = Number(item.confidence);
    if (!name || !Number.isFinite(grams) || grams <= 0 || grams > 10000) {
      const error = new Error('Kết quả nhận diện có thông tin không hợp lệ. Hãy thử lại.');
      error.status = 502;
      error.code = 'AI_INVALID_ITEM';
      throw error;
    }
    return { id: randomUUID(), name, grams: Math.round(grams), confidence: Math.max(0, Math.min(1, Number.isFinite(confidence) ? confidence : 0)) };
  });
}

function hydrateItem(item, food, alternatives) {
  return {
    ...item,
    foodId: food?.id ?? null,
    food: food ? {
      id: food.id, name: food.name, category: food.category,
      calories: food.calories, protein: food.protein, carbs: food.carbs, fat: food.fat,
    } : null,
    alternatives: alternatives.map(({ food: option, score }) => ({
      id: option.id, name: option.name, category: option.category, score: Math.round(score * 100),
      calories: option.calories, protein: option.protein, carbs: option.carbs, fat: option.fat,
    })),
    needsReview: item.confidence < 0.65 || !food,
    nutrition: nutritionFor(food, item.grams),
  };
}

async function analyze({ image, mimeType, description, userId }) {
  const result = await requestGemini({ image, mimeType, description });
  const rawItems = normalizeAiItems(result);
  const catalog = await foodService.getFoods({ userId });
  const items = rawItems.map((item) => {
    const matches = matchFoods(item.name, catalog);
    const best = matches[0]?.score >= 0.3 ? matches[0].food : null;
    return hydrateItem(item, best, matches);
  });
  const analysisId = randomUUID();
  const draftId = randomUUID();
  const analysis = {
    id: analysisId,
    status: 'completed',
    mealName: String(result.meal_name || 'Bữa ăn của bạn').slice(0, 120),
    note: String(result.note || 'Kết quả nhận diện chỉ là ước tính.').slice(0, 400),
    createdAt: new Date().toISOString(),
  };
  const draft = {
    id: draftId,
    analysisId,
    userId,
    status: 'needs_review',
    mealName: analysis.mealName,
    note: analysis.note,
    items,
    createdAt: analysis.createdAt,
  };
  const storedAnalysis = { ...analysis, draftId, userId };
  if (pool) {
    const connection = await pool.getConnection();
    try {
      await connection.beginTransaction();
      await connection.execute(
        'INSERT INTO meal_analyses (id, draft_id, owner_id, status, meal_name, note, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
        [analysisId, draftId, userId, analysis.status, analysis.mealName, analysis.note, new Date(analysis.createdAt)],
      );
      await connection.execute(
        'INSERT INTO meal_drafts (id, analysis_id, owner_id, status, meal_name, note, items, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        [draftId, analysisId, userId, draft.status, draft.mealName, draft.note, JSON.stringify(draft.items), new Date(draft.createdAt)],
      );
      await connection.commit();
    } catch (error) {
      await connection.rollback();
      throw error;
    } finally {
      connection.release();
    }
  } else {
    analyses.set(analysisId, storedAnalysis);
    drafts.set(draftId, draft);
  }
  return { analysis, draft: publicDraft(draft) };
}

function publicDraft(draft) {
  const { userId, ...visible } = draft;
  return visible;
}

function parseItems(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try { return JSON.parse(value); } catch { return []; }
  }
  return [];
}

async function getAnalysis(analysisId, userId) {
  if (pool) {
    const [rows] = await pool.execute(
      `SELECT a.id, a.draft_id AS draftId, a.status, a.meal_name AS mealName, a.note, a.created_at AS createdAt,
              d.status AS draftStatus, d.meal_name AS draftMealName, d.note AS draftNote,
              d.items, d.created_at AS draftCreatedAt, d.confirmed_at AS confirmedAt
       FROM meal_analyses a JOIN meal_drafts d ON d.id = a.draft_id
       WHERE a.id = ? AND a.owner_id = ? LIMIT 1`,
      [analysisId, userId],
    );
    if (!rows.length) return null;
    const row = rows[0];
    return {
      id: row.id, status: row.status, mealName: row.mealName, note: row.note,
      createdAt: row.createdAt, draftId: row.draftId,
      draft: {
        id: row.draftId, analysisId: row.id, status: row.draftStatus,
        mealName: row.draftMealName, note: row.draftNote,
        items: parseItems(row.items), createdAt: row.draftCreatedAt,
        ...(row.confirmedAt ? { confirmedAt: row.confirmedAt } : {}),
      },
    };
  }
  const analysis = analyses.get(analysisId);
  if (!analysis || analysis.userId !== userId) return null;
  const { userId: ownerId, ...visible } = analysis;
  return { ...visible, draft: publicDraft(drafts.get(analysis.draftId)) };
}

async function loadDraft(draftId, userId) {
  if (pool) {
    const [rows] = await pool.execute(
      'SELECT id, analysis_id AS analysisId, status, meal_name AS mealName, note, items, created_at AS createdAt, confirmed_at AS confirmedAt FROM meal_drafts WHERE id = ? AND owner_id = ? LIMIT 1',
      [draftId, userId],
    );
    if (!rows.length) return null;
    const row = rows[0];
    return {
      id: row.id, analysisId: row.analysisId, userId,
      status: row.status, mealName: row.mealName, note: row.note,
      items: parseItems(row.items), createdAt: row.createdAt,
      ...(row.confirmedAt ? { confirmedAt: row.confirmedAt } : {}),
    };
  }
  const draft = drafts.get(draftId);
  return draft && draft.userId === userId ? draft : null;
}

async function saveDraft(draft) {
  if (pool) {
    await pool.execute(
      'UPDATE meal_drafts SET status = ?, items = ?, confirmed_at = ? WHERE id = ? AND owner_id = ?',
      [draft.status, JSON.stringify(draft.items), draft.confirmedAt ? new Date(draft.confirmedAt) : null, draft.id, draft.userId],
    );
  } else {
    drafts.set(draft.id, draft);
  }
}

async function updateDraft(draftId, userId, updates) {
  const draft = await loadDraft(draftId, userId);
  if (!draft) return null;
  if (!Array.isArray(updates) || updates.length > 20 || updates.some((item) => !item || typeof item !== 'object' || Array.isArray(item))) {
    const error = new Error('Danh sách món không hợp lệ.');
    error.status = 400;
    throw error;
  }
  const catalog = await foodService.getFoods({ userId });
  const updatedItems = updates.map((update, index) => {
    const original = draft.items.find((item) => item.id === update.id);
    if (update.id && !original && (typeof update.id !== 'string' || update.id.length > 80)) {
      const error = new Error('Mã món trong bản nháp không hợp lệ.');
      error.status = 400;
      throw error;
    }
    const name = typeof update.name === 'string' ? update.name.trim().slice(0, 100) : original?.name || '';
    const grams = Number(update.grams);
    if (!name || !Number.isFinite(grams) || grams <= 0 || grams > 10000) {
      const error = new Error('Tên món và khối lượng phải hợp lệ.');
      error.status = 400;
      throw error;
    }
    const food = update.foodId == null ? null : catalog.find((option) => String(option.id) === String(update.foodId));
    if (update.foodId != null && !food) {
      const error = new Error('Không tìm thấy món trong danh mục của tài khoản.');
      error.status = 404;
      throw error;
    }
    const alternatives = matchFoods(name, catalog);
    return hydrateItem({ ...(original || { id: update.id || randomUUID(), confidence: 0 }), name, grams: Math.round(grams) }, food, alternatives);
  });
  if (new Set(updatedItems.map((item) => item.id)).size !== updatedItems.length) {
    const error = new Error('Một món đang xuất hiện nhiều lần trong bản nháp.');
    error.status = 400;
    throw error;
  }
  draft.items = updatedItems;
  draft.status = updatedItems.every((item) => item.foodId != null) ? 'ready' : 'needs_review';
  await saveDraft(draft);
  return publicDraft(draft);
}

async function confirmDraft(draftId, userId) {
  const draft = await loadDraft(draftId, userId);
  if (!draft) return null;
  if (!draft.items.length) {
    const error = new Error('Bản nháp cần có ít nhất một món để duyệt.');
    error.status = 422;
    throw error;
  }
  if (draft.items.some((item) => !item.foodId || !item.nutrition)) {
    const error = new Error('Hãy đối chiếu tất cả món với danh mục trước khi duyệt.');
    error.status = 422;
    throw error;
  }
  draft.status = 'confirmed';
  draft.confirmedAt = new Date().toISOString();
  await saveDraft(draft);
  return publicDraft(draft);
}

async function searchFoods(query, userId) {
  return foodService.getFoods({ query: String(query || '').slice(0, 80), userId });
}

module.exports = { analyze, getAnalysis, updateDraft, confirmDraft, searchFoods };
