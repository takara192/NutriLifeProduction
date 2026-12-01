import api from './api';

export async function createDiaryMeal(meal) {
  const response = await api.post('/diary/meals', meal);
  return response.data.data;
}

export async function analyzeMeal({ image, description }) {
  const formData = new FormData();
  if (image) formData.append('image', image);
  if (description.trim()) formData.append('description', description.trim());
  const response = await api.post('/meal-analyses', formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 70000,
  });
  return response.data.data;
}

export async function searchFoodsForDraft(query) {
  const response = await api.get('/meal-analyses/draft-foods/search', { params: { q: query } });
  return response.data.data;
}

export async function saveMealDraft(draftId, items) {
  const response = await api.patch(`/meal-analyses/drafts/${draftId}`, { items });
  return response.data.data;
}

export async function confirmMealDraft(draftId) {
  const response = await api.post(`/meal-analyses/drafts/${draftId}/confirm`);
  return response.data.data;
}
