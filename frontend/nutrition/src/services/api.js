
import axios from "axios";

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || '/api',
    headers: {
        "Content-Type": "application/json",
    },
    timeout: 10000,
});

api.interceptors.request.use((config) => {
    if (!['get', 'head', 'options'].includes(config.method)) config.headers.set('X-NutriMate-Client', 'web');
    return config;
});

api.interceptors.response.use((response) => response, (error) => {
    if (error.response?.status === 401) window.dispatchEvent(new Event('nutrimate:session-expired'));
    return Promise.reject(error);
});

export default api;
