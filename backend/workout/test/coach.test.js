import { randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { test } from 'node:test';
import { createApp } from '../src/app.js';
import { COACH_ALGORITHM, MOTION_MODELS } from '../src/motion-analysis.js';
import { openTestStore } from './mysql-fixture.js';

const started = Date.now() - 86_400_000;
const rep = (index, status, startedOffsetMs, feedbackCodes) => ({ index, status, startedOffsetMs,
  endedOffsetMs: startedOffsetMs + 9000, minJointAngle: 90, feedbackCodes });

function workout({ observed = true } = {}) {
  const repetitions = observed ? [rep(1, 'MEETS_CRITERIA', 1000, []), rep(2, 'NEEDS_ADJUSTMENT', 12000, ['HIP_DROPPED']),
    rep(3, 'INSUFFICIENT_DATA', 22000, ['OBSERVATION_GAP'])] : [rep(1, 'INSUFFICIENT_DATA', 22000, ['OBSERVATION_GAP'])];
  const analysis = { captureId: randomUUID(), exerciseCode: 'push_up', algorithmVersion: COACH_ALGORITHM,
    modelId: 'pose_lite_v1', modelSha256: MOTION_MODELS.pose_lite_v1.sha256, cameraFacing: 'BACK',
    startedAt: new Date(started).toISOString(), endedAt: new Date(started + 90000).toISOString(), activeDurationMs: 90000,
    machineReps: repetitions.length, meetsCriteriaReps: observed ? 1 : 0, needsAdjustmentReps: observed ? 1 : 0,
    unassessedReps: 1, totalFrames: 600, observedFrames: 540, observationGaps: 1, meanInferenceMs: 100,
    measurement: 'REPS', profileVersion: 'push-up-1', repetitions };
  return { startedAt: analysis.startedAt, recordedDurationSeconds: 180, items: [
    { exerciseTypeId: 'push_up', sets: [{ confirmedReps: 4, recordedDurationSeconds: 90, analysis }] },
    { exerciseTypeId: 'squat', sets: [{ confirmedReps: 40, recordedDurationSeconds: 60 }] },
  ] };
}

test('coach energy belongs to the owner, derives from assessed movement and survives retry and edits', async (t) => {
  const store = await openTestStore();
  let weight = 70;
  const server = createApp({ store, cursorSecret: 'coach-fixture-only',
    resolveUser: (req) => ({ id: req.get('Authorization').slice(7) }), resolveProfileWeight: async () => weight,
  }).listen(0, '127.0.0.1');
  t.after(async () => { await new Promise((resolve) => server.close(resolve)); await store.close(); });
  await once(server, 'listening');
  async function call(path, { user = 'owner', method = 'GET', body, key = randomUUID(), revision } = {}) {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/v1${path}`, { method, headers: {
      Authorization: `Bearer ${user}`, 'Idempotency-Key': key, ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(revision === undefined ? {} : { 'If-Match': `"${revision}"` }),
    }, body: body ? JSON.stringify(body) : undefined });
    return { status: response.status, ...await response.json() };
  }

  const body = workout();
  const key = randomUUID();
  const created = await call('/workouts', { method: 'POST', body, key });
  assert.equal(created.status, 201, JSON.stringify(created));
  const path = `/workouts/${created.data.id}`;
  assert.deepEqual(created.data.coachEnergy, { method: 'adult-compendium-2024-active-v1', activityCode: '02056', met: 3,
    status: 'ESTIMATED', observedMovementMs: 18000, weightKg: 70, activeKcal: 0.7 });
  assert.deepEqual((await call(path)).data.coachEnergy, created.data.coachEnergy);
  assert.equal((await call(path, { user: 'other' })).status, 404);

  weight = 85;
  const replay = await call('/workouts', { method: 'POST', body, key });
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data.coachEnergy, created.data.coachEnergy);
  const edited = structuredClone(body);
  edited.items.forEach((item, index) => {
    const existing = created.data.items[index];
    item.id = existing.id;
    item.sets[0].id = existing.sets[0].id;
  });
  edited.items[0].sets[0].confirmedReps = 12;
  delete edited.items[0].sets[0].analysis;
  const updated = await call(path, { method: 'PUT', body: edited, revision: 1 });
  assert.equal(updated.status, 200, JSON.stringify(updated));
  assert.deepEqual(updated.data.coachEnergy, created.data.coachEnergy);
  assert.equal(updated.data.items[0].sets[0].analysis.machineReps, 3);

  weight = null;
  const missing = await call('/workouts', { method: 'POST', body: workout() });
  assert.equal(missing.data.coachEnergy.status, 'MISSING_WEIGHT');
  assert.equal(missing.data.coachEnergy.activeKcal, null);
  weight = 70;
  const unknown = await call('/workouts', { method: 'POST', body: workout({ observed: false }) });
  assert.equal(unknown.data.coachEnergy.status, 'INSUFFICIENT_OBSERVATION');
  assert.equal(unknown.data.coachEnergy.activeKcal, null);
  assert.equal((await call('/workouts', { method: 'POST', body: { ...workout(), coachEnergy: { activeKcal: 1000 } } })).status, 422);
  assert.equal((await call(path, { method: 'DELETE', revision: 2 })).status, 200);
  assert.equal((await store.db.prepare('SELECT coach_energy_json FROM workouts WHERE id=?').get(created.data.id)).coach_energy_json, null);
});
