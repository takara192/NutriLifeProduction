import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

export const isWeb = Platform.OS === 'web';
const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
const nativeDefault = Platform.OS === 'android' ? 'http://10.0.2.2:3000' : 'http://localhost:3000';
const base = configuredUrl || (isWeb ? '' : nativeDefault);
const storageKey = 'nutrimate.access';

export async function readSession() {
  if (isWeb) return {};
  const stored = await SecureStore.getItemAsync(storageKey);
  return stored?.startsWith('{') ? JSON.parse(stored) : { token: stored };
}
export const saveSession = (token, accountId) => isWeb ? Promise.resolve()
  : SecureStore.setItemAsync(storageKey, JSON.stringify({ token, accountId }));
export const removeToken = () => isWeb ? Promise.resolve() : SecureStore.deleteItemAsync(storageKey);

export class ApiError extends Error {
  constructor(message, status, fields = []) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

export function authRequest(path, options) {
  return apiRequest(`/auth${path}`, options);
}

export function mediaUrl(path) {
  return path?.startsWith('/') && !path.startsWith('//') ? `${base}${path}` : path;
}

export async function apiRequest(path, { method = 'GET', body, token, timeout = 12000, headers: extraHeaders } = {}) {
  const headers = { Accept: 'application/json', ...extraHeaders };
  if (isWeb) headers['X-NutriMate-Client'] = 'web';
  if (token) headers.Authorization = `Bearer ${token}`;
  const multipart = body instanceof FormData;
  if (body !== undefined && !multipart) headers['Content-Type'] = 'application/json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeout);
  try {
    const response = await fetch(`${base}/api${path}`, {
      method,
      headers,
      credentials: isWeb ? 'include' : 'omit',
      body: multipart ? body : body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    if (response.status === 204) return null;
    const json = await response.json().catch(() => null);
    if (!response.ok || json === null) {
      throw new ApiError(json?.message ?? 'Máy chủ chưa phản hồi đúng. Vui lòng thử lại.', response.status, json?.field_errors);
    }
    return json;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('Không thể kết nối. Kiểm tra mạng rồi thử lại.', 0);
  } finally {
    clearTimeout(timer);
  }
}
