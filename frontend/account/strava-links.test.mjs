import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStravaCallback } from './strava-links.js';

test('recognizes only the callback statuses the mobile app can display', () => {
  assert.equal(parseStravaCallback('nutrimate://oauth/strava?status=connected'), 'connected');
  assert.equal(parseStravaCallback('nutrimate://oauth/strava?status=error'), 'error');
  assert.equal(parseStravaCallback('nutrimate://oauth/strava?status=anything'), null);
});

test('does not treat other links or ambiguous status values as Strava results', () => {
  for (const input of [null, 'https://oauth/strava?status=connected', 'nutrimate://oauth/google?status=connected',
    'nutrimate://other@oauth/strava?status=connected', 'nutrimate://oauth/strava?status=connected&status=error',
    'nutrimate://oauth/strava#status=connected']) {
    assert.equal(parseStravaCallback(input), null);
  }
});
