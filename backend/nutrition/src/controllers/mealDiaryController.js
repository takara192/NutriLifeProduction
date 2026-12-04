const diaryService = require('../services/mealDiaryService');

function getDiary(req, res, next) {
  const date = String(req.query.date || '');
  diaryService.readDiary(date, req.user.id)
    .then((data) => res.json({ status: 'success', data }))
    .catch(next);
}

function createMeal(req, res, next) {
  diaryService.createMeal(req.body || {}, req.user.id)
    .then((data) => res.status(201).json({ status: 'success', data }))
    .catch(next);
}

function updateMeal(req, res, next) {
  diaryService.updateMeal(req.params.id, req.user.id, req.body || {})
    .then((data) => data
      ? res.json({ status: 'success', data })
      : res.status(404).json({ status: 'error', message: 'Không tìm thấy bữa ăn.' }))
    .catch(next);
}

function deleteMeal(req, res, next) {
  diaryService.deleteMeal(req.params.id, req.user.id)
    .then((deleted) => deleted
      ? res.status(204).end()
      : res.status(404).json({ status: 'error', message: 'Không tìm thấy bữa ăn.' }))
    .catch(next);
}

function addWater(req, res, next) {
  diaryService.addWater(req.body || {}, req.user.id)
    .then((data) => res.status(201).json({ status: 'success', data }))
    .catch(next);
}

function deleteWater(req, res, next) {
  diaryService.removeWater(req.params.id, req.user.id)
    .then((deleted) => deleted
      ? res.status(204).end()
      : res.status(404).json({ status: 'error', message: 'Không tìm thấy lần ghi nước.' }))
    .catch(next);
}

module.exports = { getDiary, createMeal, updateMeal, deleteMeal, addWater, deleteWater };
