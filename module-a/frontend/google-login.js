import { authRequest } from './api';

export async function signInGoogle({ device, link = false }) {
  const result = await authRequest(link ? '/google/link/start' : '/google/start', {
    method: 'POST', body: { client: 'web', device },
  });
  window.location.assign(result.authorization_url);
  return { redirected: true };
}
