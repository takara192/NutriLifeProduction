import api from './api';

export async function getFoods({ query = '', category = 'Tất cả' } = {}) {
  const response = await api.get('/foods', { params: { q: query, category } });
  return response.data.data;
}

export async function getFoodServings(foodId) {
  const response = await api.get(`/foods/${foodId}/servings`);
  return response.data.data;
}

export async function createManualFood(food) {
  const response = await api.post('/foods/manual', food);
  return response.data.data;
}
