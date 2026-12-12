from datetime import datetime
from unittest.mock import AsyncMock
from urllib.parse import parse_qs, urlsplit

from cryptography.fernet import Fernet
from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from api import strava


@pytest.fixture
def service(monkeypatch):
    monkeypatch.setenv('STRAVA_CLIENT_ID', '100')
    monkeypatch.setenv('STRAVA_CLIENT_SECRET', 'test-only')
    monkeypatch.setenv('STRAVA_REDIRECT_URI', 'https://example.invalid/api/workout/strava/callback')
    monkeypatch.setenv('STRAVA_TOKEN_ENCRYPTION_KEY', Fernet.generate_key().decode())
    monkeypatch.setenv('STRAVA_WEBHOOK_PATH_KEY', 'a' * 40)
    monkeypatch.setenv('STRAVA_WEBHOOK_VERIFY_TOKEN', 'test-hook')
    monkeypatch.setenv('STRAVA_WEBHOOK_SUBSCRIPTION_ID', '42')
    db = AsyncMock()
    db.session.commit = AsyncMock()
    app = FastAPI()
    app.include_router(strava.router)
    app.dependency_overrides[strava.current_user] = lambda: {'id': 'a' * 32, 'session_id': 'b' * 32}
    app.dependency_overrides[strava.get_db] = lambda: db
    return TestClient(app), db


def test_authorization_uses_read_only_scope_and_saves_digest(service):
    client, db = service
    result = client.post('/api/workout/strava/connect', json={'client': 'native'})
    assert result.status_code == 200
    url = urlsplit(result.json()['authorization_url'])
    assert url.hostname == 'www.strava.com'
    params = parse_qs(url.query)
    assert params['scope'] == ['read,activity:read']
    _, inserts = db.execute.await_args.args
    assert inserts['state'] == strava.digest(params['state'][0])
    assert inserts['session'] == 'b' * 32
    assert inserts['client'] == 'native'


def test_callback_replays_are_rejected(service):
    client, db = service
    db.fetch_one.return_value = None
    result = client.get('/api/workout/strava/callback', params={'state': 'a' * 32, 'code': 'example'})
    assert result.status_code == 400
    assert 'DELETE FROM dbo.strava_oauth_attempts' in db.fetch_one.await_args.args[0]
    db.session.commit.assert_awaited_once()


def test_callback_schedules_sync_and_encrypts_tokens(service, monkeypatch):
    client, db = service
    tokens = {'access_token': 'access-secret', 'refresh_token': 'refresh-secret',
              'expires_at': 1900000000, 'athlete': {'id': 11}}
    monkeypatch.setattr(strava, 'exchange', AsyncMock(return_value=tokens))
    db.fetch_one.return_value = {'user_id': 'a' * 32, 'session_id': 'b' * 32, 'client': 'native'}
    db.scalar.side_effect = ['a' * 32, 1, None]
    result = client.get('/api/workout/strava/callback', params={'state': 'a' * 32, 'code': 'code', 'scope': 'activity:read'},
                        follow_redirects=False)
    assert result.status_code == 303
    assert result.headers['location'] == 'nutrimate://oauth/strava?status=connected'
    calls = [call.args for call in db.execute.await_args_list]
    encrypted = next(args[1] for args in calls if 'INSERT INTO dbo.strava_connections' in args[0])
    assert encrypted['access'] != tokens['access_token']
    assert strava.decrypt_token(strava.settings().cipher, encrypted['refresh']) == tokens['refresh_token']
    assert any('INSERT INTO dbo.strava_sync_jobs' in query and params['kind'] == 'initial' for query, params in calls)


def test_webhook_challenge_is_scoped_to_subscription(service):
    client, db = service
    resource = '/api/workout/strava/webhook/' + 'a' * 40
    verify = client.get(resource, params={'hub.mode': 'subscribe', 'hub.challenge': 'proof', 'hub.verify_token': 'test-hook'})
    assert verify.json() == {'hub.challenge': 'proof'}
    event = {'object_type': 'activity', 'object_id': 1, 'aspect_type': 'create', 'owner_id': 2,
             'subscription_id': 43, 'event_time': 1800000000}
    assert client.post(resource, json=event).status_code == 403
    db.execute.assert_not_awaited()


@pytest.mark.asyncio
async def test_activity_cache_rejects_foreign_athlete():
    db = AsyncMock()
    data = {'id': 99, 'athlete': {'id': 50}, 'start_date': '2026-12-12T02:00:00Z', 'moving_time': 1300}
    await strava.cache_activity(db, 'a' * 32, 51, data)
    db.execute.assert_not_awaited()
    await strava.cache_activity(db, 'a' * 32, 50, data)
    assert db.execute.await_args.args[1]['start'] == datetime(2026, 12, 12, 2)


def test_energy_keeps_missing_inputs_distinct_from_zero():
    assert strava.energy('Walk', 1800, 70)['estimated_kcal'] == 133
    assert strava.energy('Walk', 1800, None)['estimated_kcal'] is None
    assert strava.energy('Workout', 0, 70)['estimated_kcal'] is None


@pytest.mark.asyncio
async def test_worker_consumes_initial_and_delete_jobs(service, monkeypatch):
    _, db = service
    owner = 'a' * 32
    db.scalar.return_value = owner
    candidate = {'user_id': owner, 'id': 'job'}
    now = 1800000000
    connection = {'user_id': owner, 'athlete_id': 23}
    initial = {'kind': 'initial', 'activity_id': None, 'id': 'job', 'user_id': owner, 'event_time': now, 'page': 1, 'attempts': 0}
    db.fetch_one.side_effect = [initial, connection, {**initial, 'kind': 'delete', 'activity_id': 99}, connection]
    access = AsyncMock(return_value='token')
    request = AsyncMock(return_value=[{'id': 99, 'athlete': {'id': 23}, 'start_date': '2026-12-12T02:00:00Z',
                                      'moving_time': 1300, 'sport_type': 'Run'}])
    monkeypatch.setattr(strava, 'access_token', access)
    monkeypatch.setattr(strava, 'provider_get', request)
    await strava.sync_one(db, object(), strava.settings(), candidate)
    query, params = next(call.args for call in db.execute.await_args_list if 'INSERT INTO dbo.strava_activity_cache' in call.args[0])
    assert params['owner'] == owner and params['id'] == 99 and 'DATEADD(day, 7' in query
    request.assert_awaited_once()
    assert request.await_args.args[1] == 'athlete/activities'
    await strava.sync_one(db, object(), strava.settings(), candidate)
    removal = [call.args for call in db.execute.await_args_list if call.args[0].startswith('DELETE FROM dbo.strava_activity_cache')]
    assert removal[-1][1] == {'owner': owner, 'activity': 99}
    request.assert_awaited_once()
