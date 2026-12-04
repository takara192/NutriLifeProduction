import api from './api';

export async function getDiary(date) {
  const response = await api.get('/diary', { params: { date } });
  return response.data.data;
}

export async function createMeal(payload) {
  const response = await api.post('/diary/meals', payload);
  return response.data.data;
}

export async function updateMeal(mealId, payload) {
  const response = await api.patch(`/diary/meals/${mealId}`, payload);
  return response.data.data;
}

export async function deleteMeal(mealId) {
  await api.delete(`/diary/meals/${mealId}`);
}

export async function addWaterEntry(entry) {
  const response = await api.post('/diary/water-entries', entry);
  return response.data.data;
}

export async function deleteWaterEntry(entryId) {
  await api.delete(`/diary/water-entries/${entryId}`);
}
