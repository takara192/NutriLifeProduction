import asyncio
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hashlib
import logging
import os
import secrets
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from cryptography.fernet import Fernet, InvalidToken
from fastapi import APIRouter, Depends, HTTPException, Query, Response
from fastapi.responses import RedirectResponse
import httpx
from pydantic import BaseModel, Field

from .account import current_user
from .db import Db, db_context, get_db


router = APIRouter(prefix='/api/workout/strava', tags=['Strava'])
logger = logging.getLogger(__name__)
PROVIDER = 'https://www.strava.com'
CACHE_DAYS = 7
PAGE_SIZE = 100
SCOPE = 'read,activity:read'


@dataclass(frozen=True)
class Settings:
    client_id: str
    client_secret: str
    redirect_uri: str
    web_return: str
    native_return: str
    cipher: Fernet
    hook_path: str
    hook_verify: str
    subscription_id: int | None


def settings() -> Settings | None:
    required = ('STRAVA_CLIENT_ID', 'STRAVA_CLIENT_SECRET', 'STRAVA_REDIRECT_URI', 'STRAVA_TOKEN_ENCRYPTION_KEY')
    values = [os.environ.get(key, '').strip() for key in required]
    if not all(values):
        return None
    client, secret, callback, encryption = values
    try:
        cipher = Fernet(encryption.encode('ascii'))
        subscription = os.getenv('STRAVA_WEBHOOK_SUBSCRIPTION_ID')
        subscription = int(subscription) if subscription else None
    except (ValueError, UnicodeError):
        logger.error('Invalid Strava integration configuration.')
        return None
    return Settings(client, secret, callback, os.getenv('STRAVA_WEB_RETURN_URL', 'http://localhost:5173/workout?view=strava'),
                    os.getenv('STRAVA_NATIVE_RETURN_URL', 'nutrimate://oauth/strava'), cipher,
                    os.getenv('STRAVA_WEBHOOK_PATH_KEY', ''), os.getenv('STRAVA_WEBHOOK_VERIFY_TOKEN', ''), subscription)


def required_settings() -> Settings:
    config = settings()
    if config is None:
        raise HTTPException(503, 'Chưa cấu hình kết nối Strava.')
    return config


def digest(value: str) -> str:
    return hashlib.sha256(value.encode('utf-8')).hexdigest()


def now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def iso(value: datetime | None) -> str | None:
    return value.replace(tzinfo=UTC).isoformat(timespec='seconds') if value is not None else None


def return_url(path: str, status: str):
    url = urlsplit(path)
    query = [(key, value) for key, value in parse_qsl(url.query) if key != 'status']
    return urlunsplit(url._replace(query=urlencode([*query, ('status', status)])))


def encrypt_token(cipher: Fernet, token: str) -> str:
    return cipher.encrypt(token.encode('utf-8')).decode('ascii')


def decrypt_token(cipher: Fernet, token: str) -> str:
    return cipher.decrypt(token.encode('ascii')).decode('utf-8')


async def exchange(http: httpx.AsyncClient, config: Settings, **fields) -> dict:
    result = await http.post(f'{PROVIDER}/oauth/token', data={
        'client_id': config.client_id, 'client_secret': config.client_secret, **fields,
    })
    result.raise_for_status()
    data = result.json()
    if (not isinstance(data, dict) or not isinstance(data.get('access_token'), str)
            or not isinstance(data.get('refresh_token'), str) or type(data.get('expires_at')) is not int):
        raise ValueError('Invalid token response.')
    return data


async def lock_owner(db: Db, owner: str):
    locked = await db.scalar('SELECT id FROM dbo.users WITH (UPDLOCK, HOLDLOCK) WHERE id=:owner', {'owner': owner})
    if locked is None:
        raise HTTPException(404, 'Tài khoản không khả dụng.')


async def enqueue(db: Db, owner: str, kind: str, activity: int | None, timestamp: int):
    key = digest(f'{owner}:{kind}:{activity}:{timestamp}')
    await db.execute('''INSERT INTO dbo.strava_sync_jobs (id, user_id, activity_id, kind, event_time)
        SELECT :key, :owner, :activity, :kind, :stamp
        WHERE NOT EXISTS (SELECT 1 FROM dbo.strava_sync_jobs WITH (UPDLOCK, HOLDLOCK) WHERE id=:key)''',
        {'key': key, 'owner': owner, 'activity': activity, 'kind': kind, 'stamp': timestamp})


class ConnectInput(BaseModel):
    client: str = Field(default='web', pattern=r'^(web|native)$')


@router.post('/connect')
async def connect(data: ConnectInput, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    config = required_settings()
    state = secrets.token_urlsafe(32)
    await db.execute('''INSERT INTO dbo.strava_oauth_attempts (state_digest, user_id, session_id, client, expires_at)
        VALUES (:state, :owner, :session, :client, :expiry)''',
        {'state': digest(state), 'owner': user['id'], 'session': user['session_id'], 'client': data.client,
         'expiry': now() + timedelta(minutes=10)})
    params = {'client_id': config.client_id, 'redirect_uri': config.redirect_uri, 'response_type': 'code',
              'state': state, 'approval_prompt': 'auto', 'scope': SCOPE}
    return {'authorization_url': f'{PROVIDER}/oauth/authorize?{urlencode(params)}'}


@router.get('/callback')
async def callback(state: str = Query(min_length=20, max_length=128), code: str | None = Query(default=None, max_length=1024),
                   scope: str = Query(default='', max_length=300), db: Db = Depends(get_db, scope='function')):
    config = required_settings()
    attempt = await db.fetch_one('''DELETE FROM dbo.strava_oauth_attempts
        OUTPUT deleted.user_id, deleted.client, deleted.session_id
        WHERE state_digest=:state AND expires_at>SYSUTCDATETIME()''', {'state': digest(state)})
    await db.session.commit()
    if not attempt:
        raise HTTPException(400, 'Phiên liên kết Strava hết hạn hoặc đã được sử dụng.')
    destination = config.native_return if attempt['client'] == 'native' else config.web_return
    if not code or not {'activity:read', 'activity:read_all'}.intersection(scope.split(',')):
        return RedirectResponse(return_url(destination, 'error'), status_code=303)
    try:
        async with httpx.AsyncClient(timeout=10) as http:
            token = await exchange(http, config, code=code, grant_type='authorization_code')
        athlete_id = int(token['athlete']['id'])
        if not 0 < athlete_id < 2**63:
            raise ValueError('Invalid athlete ID.')
    except (httpx.HTTPError, KeyError, TypeError, ValueError):
        return RedirectResponse(return_url(destination, 'error'), status_code=303)
    owner = attempt['user_id']
    await lock_owner(db, owner)
    session = await db.scalar('''SELECT 1 FROM dbo.sessions AS s JOIN dbo.users AS u ON u.id=s.user_id
        WHERE s.id=:session AND s.user_id=:owner AND s.revoked IS NULL AND s.expires>:stamp AND u.is_active=1''',
        {'owner': owner, 'session': attempt['session_id'], 'stamp': iso(now())})
    if not session:
        return RedirectResponse(return_url(destination, 'error'), status_code=303)
    existing = await db.scalar('SELECT user_id FROM dbo.strava_connections WITH (UPDLOCK, HOLDLOCK) WHERE athlete_id=:athlete',
                               {'athlete': athlete_id})
    if existing is not None and existing != owner:
        return RedirectResponse(return_url(destination, 'error'), status_code=303)
    await db.execute('DELETE FROM dbo.strava_connections WHERE user_id=:owner', {'owner': owner})
    await db.execute('''INSERT INTO dbo.strava_connections (user_id, athlete_id, access_secret, refresh_secret, token_expires)
        VALUES (:owner, :athlete, :access, :refresh, :expires)''',
        {'owner': owner, 'athlete': athlete_id, 'access': encrypt_token(config.cipher, token['access_token']),
         'refresh': encrypt_token(config.cipher, token['refresh_token']), 'expires': token['expires_at']})
    await enqueue(db, owner, 'initial', None, int(datetime.now(UTC).timestamp()))
    return RedirectResponse(return_url(destination, 'connected'), status_code=303)


@router.get('/status')
async def status(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    row = await db.fetch_one('SELECT last_synced_at, sync_status FROM dbo.strava_connections WHERE user_id=:owner', {'owner': user['id']})
    return {'available': settings() is not None, 'connected': row is not None,
            'last_synced_at': iso(row['last_synced_at']) if row else None, 'sync_status': row['sync_status'] if row else None}


def finite_decimal(value) -> Decimal | None:
    try:
        number = Decimal(str(value))
    except (InvalidOperation, ValueError):
        return None
    return number if number.is_finite() else None


# Representative MET values for broad activity categories, not measured intensity.
MET = {'Walk': Decimal('3.8'), 'Run': Decimal('7.5'), 'TrailRun': Decimal('7.5'), 'Ride': Decimal('6.8'),
       'VirtualRide': Decimal('6.8'), 'Hike': Decimal('5.3')}


def energy(sport_type, seconds, weight) -> dict:
    met, kg = MET.get(sport_type), finite_decimal(weight)
    if met is None or kg is None or not 0 < kg <= 700 or not 0 < seconds <= 86400:
        return {'estimated_kcal': None, 'kcal_method': None}
    kcal = (met * kg * Decimal(seconds) / 3600).quantize(Decimal('0.1'), rounding=ROUND_HALF_UP)
    return {'estimated_kcal': float(kcal), 'kcal_method': 'met-weight-moving-time'}


@router.get('/activities')
async def activities(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    rows = await db.fetch_all('''SELECT TOP (200) a.activity_id, a.name, a.sport_type, a.started_at,
        a.moving_seconds, a.distance_m, p.weight_kg FROM dbo.strava_activity_cache AS a
        LEFT JOIN dbo.profiles AS p ON p.user_id=a.user_id
        WHERE a.user_id=:owner AND a.expires_at>SYSUTCDATETIME()
        ORDER BY a.started_at DESC, a.activity_id DESC''', {'owner': user['id']})
    return {'items': [dict(id=str(row['activity_id']), name=row['name'], sport_type=row['sport_type'],
                           started_at=iso(row['started_at']), moving_seconds=row['moving_seconds'],
                           distance_m=row['distance_m'], **energy(row['sport_type'], row['moving_seconds'], row['weight_kg']))
                      for row in rows]}


async def access_token(db: Db, http: httpx.AsyncClient, config: Settings, connection: dict) -> str:
    if connection['token_expires'] > datetime.now(UTC).timestamp() + 60:
        return decrypt_token(config.cipher, connection['access_secret'])
    token = await exchange(http, config, grant_type='refresh_token',
                           refresh_token=decrypt_token(config.cipher, connection['refresh_secret']))
    await db.execute('''UPDATE dbo.strava_connections SET access_secret=:access, refresh_secret=:refresh,
        token_expires=:expires WHERE user_id=:owner''',
        {'owner': connection['user_id'], 'access': encrypt_token(config.cipher, token['access_token']),
         'refresh': encrypt_token(config.cipher, token['refresh_token']), 'expires': token['expires_at']})
    return token['access_token']


@router.delete('/connection', status_code=204)
async def disconnect(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = user['id']
    await lock_owner(db, owner)
    row = await db.fetch_one('SELECT * FROM dbo.strava_connections WHERE user_id=:owner', {'owner': owner})
    config = settings()
    if row and config:
        try:
            async with httpx.AsyncClient(timeout=8) as http:
                token = await access_token(db, http, config, row)
                await http.post(f'{PROVIDER}/oauth/deauthorize', headers={'Authorization': f'Bearer {token}'})
        except (httpx.HTTPError, InvalidToken, ValueError):
            logger.warning('Could not complete remote Strava deauthorization.')
    await db.execute('DELETE FROM dbo.strava_oauth_attempts WHERE user_id=:owner', {'owner': owner})
    await db.execute('DELETE FROM dbo.strava_connections WHERE user_id=:owner', {'owner': owner})
    return Response(status_code=204)


class HookEvent(BaseModel):
    object_type: str
    object_id: int = Field(gt=0, lt=2**63)
    aspect_type: str
    owner_id: int = Field(gt=0, lt=2**63)
    subscription_id: int
    event_time: int = Field(gt=0, lt=2**63)
    updates: dict = Field(default_factory=dict)


def webhook_settings(path_key: str) -> Settings:
    config = required_settings()
    if len(config.hook_path) < 32 or not secrets.compare_digest(path_key.encode(), config.hook_path.encode()):
        raise HTTPException(404, 'Không tìm thấy đường dẫn.')
    return config


@router.get('/webhook/{path_key}')
async def verify_hook(path_key: str, mode: str = Query(alias='hub.mode'), challenge: str = Query(alias='hub.challenge', max_length=256),
                      token: str = Query(alias='hub.verify_token', max_length=256)):
    config = webhook_settings(path_key)
    if mode != 'subscribe' or not config.hook_verify or not secrets.compare_digest(token.encode(), config.hook_verify.encode()):
        raise HTTPException(403, 'Không xác thực được webhook.')
    return {'hub.challenge': challenge}


@router.post('/webhook/{path_key}')
async def receive_hook(path_key: str, event: HookEvent, db: Db = Depends(get_db, scope='function')):
    config = webhook_settings(path_key)
    if not config.subscription_id or event.subscription_id != config.subscription_id:
        raise HTTPException(403, 'Đăng ký webhook không hợp lệ.')
    if event.object_type == 'activity' and event.aspect_type in ('create', 'update', 'delete'):
        kind, activity_id = event.aspect_type, event.object_id
    elif event.object_type == 'athlete' and event.updates.get('authorized') in (False, 'false'):
        kind, activity_id = 'revoke', None
    else:
        return {'accepted': True}
    connection = await db.fetch_one('SELECT user_id, connected_at FROM dbo.strava_connections WHERE athlete_id=:athlete',
                                    {'athlete': event.owner_id})
    if connection and event.event_time >= int(connection['connected_at'].replace(tzinfo=UTC).timestamp()):
        await lock_owner(db, connection['user_id'])
        if await db.scalar('SELECT 1 FROM dbo.strava_connections WHERE user_id=:owner AND athlete_id=:athlete AND connected_at=:since',
                           {'owner': connection['user_id'], 'athlete': event.owner_id, 'since': connection['connected_at']}):
            await enqueue(db, connection['user_id'], kind, activity_id, event.event_time)
    return {'accepted': True}


async def provider_get(http: httpx.AsyncClient, path: str, token: str, params=None):
    result = await http.get(f'{PROVIDER}/api/v3/{path}', headers={'Authorization': f'Bearer {token}'}, params=params)
    result.raise_for_status()
    return result.json()


async def cache_activity(db: Db, owner: str, athlete: int, data: dict):
    try:
        activity_id = int(data['id'])
        source_athlete = int(data['athlete']['id'])
        started = datetime.fromisoformat(data['start_date'].replace('Z', '+00:00')).astimezone(UTC).replace(tzinfo=None)
        seconds = int(data['moving_time'])
    except (KeyError, AttributeError, TypeError, ValueError, OverflowError):
        return
    if source_athlete != athlete or not 0 < activity_id < 2**63 or not 0 <= seconds < 2**31:
        return
    distance = finite_decimal(data.get('distance'))
    values = {'owner': owner, 'id': activity_id, 'name': str(data.get('name') or 'Buổi tập')[:150],
              'sport': str(data.get('sport_type') or data.get('type') or 'Workout')[:48], 'start': started, 'seconds': seconds,
              'distance': distance if distance is not None and 0 <= distance < 10**9 else None}
    await db.execute('''UPDATE dbo.strava_activity_cache SET name=:name,sport_type=:sport,started_at=:start,
        moving_seconds=:seconds,distance_m=:distance,expires_at=DATEADD(day, 7, SYSUTCDATETIME())
        WHERE user_id=:owner AND activity_id=:id;
        IF @@ROWCOUNT=0 INSERT INTO dbo.strava_activity_cache
        (user_id,activity_id,name,sport_type,started_at,moving_seconds,distance_m,expires_at)
        VALUES (:owner,:id,:name,:sport,:start,:seconds,:distance,DATEADD(day, 7, SYSUTCDATETIME()));''', values)


async def sync_one(db: Db, http: httpx.AsyncClient, config: Settings, candidate: dict):
    owner, key = candidate['user_id'], candidate['id']
    await lock_owner(db, owner)
    job = await db.fetch_one('SELECT * FROM dbo.strava_sync_jobs WHERE id=:id AND pending_at<=SYSUTCDATETIME()', {'id': key})
    connection = await db.fetch_one('SELECT * FROM dbo.strava_connections WHERE user_id=:owner', {'owner': owner})
    if not job or not connection:
        return
    activity_id, kind = job['activity_id'], job['kind']
    if kind == 'revoke':
        await db.execute('DELETE FROM dbo.strava_connections WHERE user_id=:owner', {'owner': owner})
        return
    if kind == 'delete':
        await db.execute('DELETE FROM dbo.strava_activity_cache WHERE user_id=:owner AND activity_id=:activity',
                         {'owner': owner, 'activity': activity_id})
        await db.execute('DELETE FROM dbo.strava_sync_jobs WHERE id=:id', {'id': key})
        return
    try:
        token = await access_token(db, http, config, connection)
        if kind == 'initial':
            data = await provider_get(http, 'athlete/activities', token, {'page': job['page'], 'per_page': PAGE_SIZE,
                                      'after': job['event_time'] - CACHE_DAYS * 86400, 'before': job['event_time'] + 1})
            if not isinstance(data, list):
                raise ValueError('Invalid activity list.')
            for activity in data:
                if isinstance(activity, dict):
                    await cache_activity(db, owner, connection['athlete_id'], activity)
            if len(data) == PAGE_SIZE:
                await db.execute('UPDATE dbo.strava_sync_jobs SET page=page+1, attempts=0 WHERE id=:id', {'id': key})
                return
        else:
            data = await provider_get(http, f'activities/{activity_id}', token)
            if not isinstance(data, dict):
                raise ValueError('Invalid activity response.')
            await cache_activity(db, owner, connection['athlete_id'], data)
    except httpx.HTTPStatusError as error:
        code = error.response.status_code
        if code in (401, 403, 404) and activity_id is not None:
            await db.execute('DELETE FROM dbo.strava_activity_cache WHERE user_id=:owner AND activity_id=:activity',
                             {'owner': owner, 'activity': activity_id})
        elif code in (400, 401, 403) and activity_id is None:
            await db.execute("UPDATE dbo.strava_connections SET sync_status='reconnect' WHERE user_id=:owner", {'owner': owner})
            await db.execute('DELETE FROM dbo.strava_sync_jobs WHERE id=:id', {'id': key})
            return
        else:
            await retry_job(db, job, seconds=900 if code == 429 else 60)
            return
    except (httpx.RequestError, InvalidToken, ValueError):
        await retry_job(db, job, seconds=60)
        return
    await db.execute('DELETE FROM dbo.strava_sync_jobs WHERE id=:id', {'id': key})
    await db.execute("UPDATE dbo.strava_connections SET last_synced_at=SYSUTCDATETIME(), sync_status='ready' WHERE user_id=:owner", {'owner': owner})


async def retry_job(db: Db, job: dict, *, seconds: int):
    if job['attempts'] >= 6:
        await db.execute('DELETE FROM dbo.strava_sync_jobs WHERE id=:id', {'id': job['id']})
        await db.execute("UPDATE dbo.strava_connections SET sync_status='error' WHERE user_id=:owner", {'owner': job['user_id']})
    else:
        wait = min(seconds * 2**job['attempts'], 7200)
        await db.execute('UPDATE dbo.strava_sync_jobs SET attempts=attempts+1,pending_at=DATEADD(second,:wait,SYSUTCDATETIME()) WHERE id=:id',
                         {'wait': wait, 'id': job['id']})


async def worker():
    config = settings()
    async with httpx.AsyncClient(timeout=10) as http:
        while True:
            try:
                async with db_context() as db:
                    await db.execute('DELETE FROM dbo.strava_oauth_attempts WHERE expires_at<=SYSUTCDATETIME()')
                    await db.execute('DELETE FROM dbo.strava_activity_cache WHERE expires_at<=SYSUTCDATETIME()')
                    await db.execute('DELETE FROM dbo.strava_sync_jobs WHERE expires_at<=SYSUTCDATETIME()')
                    jobs = await db.fetch_all('''SELECT TOP (10) id,user_id FROM dbo.strava_sync_jobs
                        WHERE pending_at<=SYSUTCDATETIME() ORDER BY pending_at, event_time, id''') if config else []
                for job in jobs:
                    async with db_context() as db:
                        await sync_one(db, http, config, job)
            except Exception as error:
                logger.warning('Strava worker iteration failed (%s).', type(error).__name__)
            await asyncio.sleep(3 if config else 60)
