from datetime import datetime
from unittest.mock import AsyncMock

from fastapi import HTTPException
import pytest

from api.workout import health_connect, legacy


def manual_workout(**overrides):
    fields = {'startedAt': '2026-11-20T05:00:00Z', 'recordedDurationSeconds': 300,
              'items': [{'exerciseTypeId': 'squat', 'sets': [{'confirmedReps': 10, 'recordedDurationSeconds': 24}]}]}
    return legacy.Workout(**{**fields, **overrides})


@pytest.mark.asyncio
async def test_legacy_journal_keeps_measurement_and_start_time():
    db = AsyncMock()
    db.fetch_all.return_value = [{'id': 'squat', 'code': 'squat', 'measurement_mode': 'REPS'}]
    prepared, _ = await legacy.prepare(db, manual_workout())
    assert prepared['startedAt'] == '2026-11-20T05:00:00.000Z'
    assert prepared['items'][0]['measurementMode'] == 'REPS'
    assert prepared['items'][0]['sets'][0]['confirmedReps'] == 10
    with pytest.raises(HTTPException, match='thời lượng'):
        await legacy.prepare(db, manual_workout(recordedDurationSeconds=10))


@pytest.mark.asyncio
async def test_missing_revision_cannot_mutate_journal():
    with pytest.raises(HTTPException) as caught:
        legacy.revision_of(None)
    assert caught.value.status_code == 428
    assert legacy.revision_of('"0"', allow_zero=True) == 0


def test_health_connect_requires_source_policy_and_timezone():
    record = health_connect.Record(recordId='exercise', origin='org.example.app', exerciseCode='walking',
                                  startedAt='2026-11-20T05:00:00Z', endedAt='2026-11-20T05:20:00Z',
                                  sourceModifiedAt='2026-11-20T05:20:00Z')
    with pytest.raises(HTTPException, match='HC_SOURCE_REVIEW_REQUIRED'):
        health_connect.normalize(record, {'walking'}, {})
    policies = {record.origin: {'storageAllowed': True, 'policyRef': 'test-only'}}
    assert health_connect.normalize(record, {'walking'}, policies)['seconds'] == 1200
    with pytest.raises(HTTPException, match='múi giờ'):
        health_connect.normalize(record.model_copy(update={'startedAt': datetime(2026, 11, 20, 5)}), {'walking'}, policies)
