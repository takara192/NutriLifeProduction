import test from 'node:test';
import assert from 'node:assert/strict';
import { googleNativeResult } from './google-links.js';

test('native callback returns only a bounded one-time code', () => {
  const code = 'a'.repeat(43);
  assert.deepEqual(googleNativeResult(`nutrimate://oauth/google?code=${code}`), { code });
});

test('callback refuses other schemes, hosts, paths and malformed codes', () => {
  for (const url of ['https://oauth/google?code=aaa', 'nutrimate://evil/google',
    'nutrimate://oauth/other', 'nutrimate://oauth/google?code=short', 'not a url']) {
    assert.equal(googleNativeResult(url), null);
  }
});

test('provider errors are shown without leaking raw provider text', () => {
  assert.match(googleNativeResult('nutrimate://oauth/google?error=link_required').error, /Bảo mật/);
  assert.equal(googleNativeResult('nutrimate://oauth/google?error=secret').error.includes('secret'), false);
});
