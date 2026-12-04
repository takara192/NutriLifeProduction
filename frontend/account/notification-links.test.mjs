// Run with: node --test frontend/notification-links.test.mjs
import assert from 'node:assert/strict';
import test from 'node:test';

import { notificationFromUrl, notificationId } from './notification-links.js';

const id = '0123456789abcdef0123456789abcdef'; // the shape the API gives notification ids

test('push data.notification_id from the API is accepted', () => {
  assert.equal(notificationId(id), id);
});

test('native, web and query links all open the same notification', () => {
  assert.equal(notificationFromUrl(`nutrimate://notifications/${id}`), id);
  assert.equal(notificationFromUrl(`nutrimate:///notifications/${id}`), id);
  assert.equal(notificationFromUrl(`nutrimate://notifications/${id}?from=push`), id);
  assert.equal(notificationFromUrl(`https://app.example/?notification=${id}`), id);
  assert.equal(notificationFromUrl(`https://app.example/?a=1&notification=${id}#top`), id);
});

test('links that are not for a notification open nothing', () => {
  for (const url of [undefined, null, 42, '', 'nutrimate://profile', 'https://app.example/',
                     'nutrimate://notifications/', 'https://app.example/?notification=']) {
    assert.equal(notificationFromUrl(url), null, String(url));
  }
});

test('unsafe or malformed ids are rejected, not opened', () => {
  for (const bad of ['../../etc/passwd', 'a b', 'x'.repeat(33), '', 12, null, {}, '<script>']) {
    assert.equal(notificationId(bad), null, String(bad));
  }
  assert.equal(notificationFromUrl('nutrimate://notifications/%E0%A4%A'), null);  // broken escape
  assert.equal(notificationFromUrl('nutrimate://notifications/..%2F..%2Fsecret'), null);
});
