import * as Crypto from 'expo-crypto';
import * as WebBrowser from 'expo-web-browser';
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { ApiError, authRequest } from './api';
import { googleNativeResult } from './google-links';

const urlSafe = (value) => value.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export async function signInGoogle({ device, link = false }) {
  if (link) throw new ApiError('Hãy liên kết Google từ trang Bảo mật trên web.', 400);
  if (Constants.executionEnvironment === ExecutionEnvironment.StoreClient) {
    throw new ApiError('Đăng nhập Google cần bản dựng development/native của NutriMate, không chạy trong Expo Go.', 400);
  }
  const verifier = Array.from(await Crypto.getRandomBytesAsync(32), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const challenge = urlSafe(await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, verifier,
    { encoding: Crypto.CryptoEncoding.BASE64 }));
  const start = await authRequest('/google/start', { method: 'POST',
    body: { client: 'mobile', device, handoff_challenge: challenge } });
  const result = await WebBrowser.openAuthSessionAsync(start.authorization_url, 'nutrimate://oauth/google');
  if (result.type !== 'success') return null;
  const response = googleNativeResult(result.url);
  if (response?.error) throw new ApiError(response.error, 400);
  if (!response?.code) throw new ApiError('Không nhận được mã đăng nhập Google hợp lệ.', 400);
  return authRequest('/google/exchange', { method: 'POST', body: { code: response.code, verifier } });
}
