const mealAnalysisService = require('../services/mealAnalysisService');

function detectImageMime(buffer) {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 12 && buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

async function analyzeMeal(req, res, next) {
  const description = String(req.body?.description || '').trim();
  if (!req.file && !description) {
    return res.status(400).json({ status: 'error', code: 'INPUT_REQUIRED', message: 'Hãy chọn ảnh hoặc nhập mô tả món ăn.' });
  }
  if (description.length > 500) {
    return res.status(400).json({ status: 'error', message: 'Mô tả tối đa 500 ký tự.' });
  }
  if (req.file) {
    const detectedMime = detectImageMime(req.file.buffer);
    if (!detectedMime || detectedMime !== req.file.mimetype) {
      return res.status(415).json({ status: 'error', message: 'Tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ.' });
    }
  }
  try {
    const data = await mealAnalysisService.analyze({
      image: req.file?.buffer,
      mimeType: req.file?.mimetype,
      description,
      userId: req.user.id,
    });
    return res.status(201).json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
}

async function getAnalysis(req, res, next) {
  try {
    const data = await mealAnalysisService.getAnalysis(req.params.id, req.user.id);
    if (!data) return res.status(404).json({ status: 'error', message: 'Không tìm thấy kết quả nhận diện.' });
    return res.json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
}

async function searchFoods(req, res, next) {
  try {
    const data = await mealAnalysisService.searchFoods(req.query.q, req.user.id);
    return res.json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
}

async function updateDraft(req, res, next) {
  try {
    const data = await mealAnalysisService.updateDraft(req.params.id, req.user.id, req.body?.items);
    if (!data) return res.status(404).json({ status: 'error', message: 'Không tìm thấy bản nháp.' });
    return res.json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
}

async function confirmDraft(req, res, next) {
  try {
    const data = await mealAnalysisService.confirmDraft(req.params.id, req.user.id);
    if (!data) return res.status(404).json({ status: 'error', message: 'Không tìm thấy bản nháp.' });
    return res.json({ status: 'success', data });
  } catch (error) {
    return next(error);
  }
}

module.exports = { analyzeMeal, getAnalysis, searchFoods, updateDraft, confirmDraft };
