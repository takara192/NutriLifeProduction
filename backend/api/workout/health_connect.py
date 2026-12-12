from datetime import UTC, date, datetime, time, timedelta
import json
from math import ceil
import os
from typing import Literal
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Header, Query
from pydantic import ConfigDict, BaseModel, Field

from ..account import owner_uuid
from ..planning.common import digest, fail, invalid
from ..planning.recipes import Actor, DbDep


router = APIRouter(prefix='/api/workout', tags=['Health Connect'])
LOCAL = ZoneInfo('Asia/Ho_Chi_Minh')
TOMBSTONES = ('COPY_DELETED', 'SOURCE_DELETED')


class Payload(BaseModel):
    model_config = ConfigDict(extra='forbid', str_strip_whitespace=True)


class Scoped(Payload):
    scopeId: UUID


class Connection(Scoped):
    permissionStatus: Literal['GRANTED', 'REVOKED', 'UNAVAILABLE']
    stopReceiving: bool = False
    resumeReceiving: bool = False
    unverified: bool = False


class Record(Payload):
    recordId: str = Field(min_length=1, max_length=128)
    origin: str = Field(min_length=1, max_length=200)
    sourceModifiedAt: datetime
    name: str | None = Field(default=None, max_length=120)
    exerciseCode: str = Field(min_length=1, max_length=50)
    startedAt: datetime
    endedAt: datetime


class Import(Scoped):
    sourceUseConfirmed: Literal[True]
    records: list[Record] = Field(min_length=1, max_length=400)


class Sync(Scoped):
    updates: list[Record] = Field(max_length=400)
    deletedRecordIds: list[str] = Field(max_length=400)


class Decision(Payload):
    decision: Literal['KEEP_SEPARATE', 'EXCLUDE']


def configured_sources():
    try:
        sources = json.loads(os.getenv('HEALTH_CONNECT_APPROVED_ORIGINS', '{}'))
    except ValueError:
        return {}
    if not isinstance(sources, dict):
        return {}
    return {origin: policy for origin, policy in sources.items() if isinstance(policy, dict)
            and policy.get('storageAllowed') is True and isinstance(policy.get('policyRef'), str) and policy['policyRef'].strip()}


def stamp(value=None):
    return (value or datetime.now(UTC)).astimezone(UTC).isoformat(timespec='milliseconds').replace('+00:00', 'Z')


def parse_stamp(value):
    return datetime.fromisoformat(value.replace('Z', '+00:00'))


def range_of(first, end):
    if (first is None) != (end is None) or (first is not None and first >= end):
        invalid('Cần khoảng ngày hợp lệ.')
    if not first:
        return None
    return tuple(stamp(datetime.combine(day, time(), LOCAL)) for day in (first, end))


async def lock_actor(db, actor):
    await db.scalar('SELECT id FROM dbo.users WITH (UPDLOCK,HOLDLOCK) WHERE id=:id', {'id': actor['id']})
    return owner_uuid(actor['id'])


async def connection(db, owner, scope):
    return await db.fetch_one('SELECT * FROM dbo.hc_connections WHERE user_id=:owner AND scope_id=:scope',
                              {'owner': owner, 'scope': str(scope)})


async def require_connection(db, owner, scope):
    active = await connection(db, owner, scope)
    if not active or active['permission_status'] != 'GRANTED' or not active['accepting']:
        fail(409, 'HC_CONNECTION_PAUSED', 'Mở Android để kiểm tra quyền và bật lại kết nối Health Connect.')


async def owned(db, owner, identifier):
    row = await db.fetch_one('SELECT * FROM dbo.hc_imports WHERE user_id=:owner AND id=:id', {'owner': owner, 'id': str(identifier)})
    if not row:
        fail(404, 'HC_IMPORT_NOT_FOUND', 'Không tìm thấy bản nhập của bạn.')
    return row


async def view(db, row, sources):
    linked = await connection(db, row['user_id'], row['scope_id'])
    return {'id': row['id'], 'scopeId': row['scope_id'], 'recordId': row['record_id'], 'origin': row['origin'],
            'name': row['name'], 'exerciseCode': row['exercise_code'], 'startedAt': row['started_at'], 'endedAt': row['ended_at'],
            'recordedDurationSeconds': row['duration_seconds'], 'durationBasis': 'SOURCE_INTERVAL', 'source': 'HEALTH_CONNECT',
            'status': row['status'], 'revision': row['revision'], 'sourceModifiedAt': row['source_modified_at'],
            'updatedAt': row['updated_at'], 'decision': row['decision'], 'reportEligible': row['status'] == 'ELIGIBLE'
            and sources.get(row['origin'], {}).get('reportsAllowed') is True,
            'permissionStatus': linked['permission_status'] if linked else 'UNKNOWN', 'accepting': bool(linked and linked['accepting'])}


def normalize(record, codes, sources):
    if record.origin not in sources:
        fail(422, 'HC_SOURCE_REVIEW_REQUIRED', 'Nguồn này chỉ được xem trước trên Android.')
    if record.exerciseCode not in codes:
        invalid('Loại hoạt động không được hỗ trợ.')
    if any(value.tzinfo is None for value in (record.startedAt, record.endedAt, record.sourceModifiedAt)):
        invalid('Thời điểm nguồn cần múi giờ.')
    seconds = ceil((record.endedAt - record.startedAt).total_seconds())
    latest = datetime.now(UTC) + timedelta(minutes=5)
    if not 1 <= seconds <= 604800 or max(record.endedAt, record.sourceModifiedAt) > latest:
        invalid('Khoảng buổi nguồn không hợp lệ.')
    return {'record': record.recordId, 'origin': record.origin, 'modified': stamp(record.sourceModifiedAt),
            'name': record.name or f'Buổi {record.exerciseCode}', 'code': record.exerciseCode,
            'start': stamp(record.startedAt), 'end': stamp(record.endedAt), 'seconds': seconds}


async def codes(db):
    return {'other', *(row['code'] for row in await db.fetch_all('SELECT code FROM dbo.exercise_types WHERE is_active=1'))}


async def overlap(db, params):
    first, last = parse_stamp(params['start']), parse_stamp(params['end'])
    def matches(begin, end):
        length = min(last - first, end - begin)
        return length > timedelta(0) and min(last, end) - max(first, begin) >= length / 2
    internal = await db.fetch_all('''SELECT DISTINCT w.started_at,w.duration_seconds FROM dbo.workouts w
        JOIN dbo.workout_exercises e ON e.workout_id=w.id WHERE w.user_id=:owner AND w.deleted_at IS NULL
        AND e.code_snapshot=:code AND w.started_at<:end''', params)
    for row in internal:
        begin = parse_stamp(row['started_at'])
        if matches(begin, begin + timedelta(seconds=row['duration_seconds'])):
            return True
    external = await db.fetch_all('''SELECT started_at,ended_at FROM dbo.hc_imports WHERE user_id=:owner AND id<>:id
        AND exercise_code=:code AND status NOT IN ('COPY_DELETED','SOURCE_DELETED','EXCLUDED')
        AND started_at<:end AND ended_at>:start''', params)
    return any(matches(parse_stamp(row['started_at']), parse_stamp(row['ended_at'])) for row in external)


async def upsert(db, owner, scope, values, sources, existing_only=False):
    params = {**values, 'owner': owner, 'scope': str(scope)}
    old = await db.fetch_one('''SELECT * FROM dbo.hc_imports WHERE user_id=:owner AND scope_id=:scope
        AND origin=:origin AND record_id=:record''', params)
    if not old and existing_only:
        return None
    if old and (old['status'] in TOMBSTONES or values['modified'] < old['source_modified_at']):
        return await view(db, old, sources)
    params['id'] = old['id'] if old else str(uuid4())
    same = old and (old['started_at'], old['ended_at'], old['exercise_code']) == (values['start'], values['end'], values['code'])
    decision = old['decision'] if old and (same or old['decision'] == 'EXCLUDE') else None
    status = ('EXCLUDED' if decision == 'EXCLUDE' else 'ELIGIBLE' if decision == 'KEEP_SEPARATE' else
              'POSSIBLE_DUPLICATE' if await overlap(db, params) else 'ELIGIBLE')
    hashed = digest({key: value for key, value in values.items() if key != 'modified'})
    params.update(at=stamp(), status=status, hash=hashed, decision=decision)
    if old and old['source_hash'] == hashed and old['status'] == status:
        await db.execute('UPDATE dbo.hc_imports SET source_modified_at=:modified,updated_at=:at WHERE id=:id', params)
    elif old:
        await db.execute('''UPDATE dbo.hc_imports SET source_modified_at=:modified,name=:name,exercise_code=:code,
            started_at=:start,ended_at=:end,duration_seconds=:seconds,status=:status,revision=revision+1,
            source_hash=:hash,updated_at=:at,decision=:decision WHERE id=:id''', params)
    else:
        await db.execute('''INSERT INTO dbo.hc_imports (id,user_id,scope_id,record_id,origin,source_modified_at,name,
            exercise_code,started_at,ended_at,duration_seconds,status,revision,source_hash,created_at,updated_at,decision)
            VALUES (:id,:owner,:scope,:record,:origin,:modified,:name,:code,:start,:end,:seconds,:status,1,:hash,:at,:at,:decision)''', params)
    return await view(db, await owned(db, owner, params['id']), sources)


async def scrub(db, owner, identifier, status):
    await db.execute('''UPDATE dbo.hc_imports SET status=:status,name='',exercise_code='',started_at='1970-01-01T00:00:00.000Z',
        ended_at='1970-01-01T00:00:00.000Z',duration_seconds=0,source_hash='',revision=revision+1,deleted_at=:at,
        updated_at=:at WHERE user_id=:owner AND id=:id''', {'status': status, 'at': stamp(), 'owner': owner, 'id': str(identifier)})


@router.get('/health-connect/sources')
async def sources(_actor: Actor):
    return {'data': [{**policy, 'origin': origin} for origin, policy in configured_sources().items()]}


@router.get('/health-connect/connections')
async def connections(actor: Actor, db: DbDep):
    rows = await db.fetch_all('''SELECT scope_id AS scopeId,permission_status AS permissionStatus,checked_at AS checkedAt,
        accepting FROM dbo.hc_connections WHERE user_id=:owner''', {'owner': owner_uuid(actor['id'])})
    return {'data': rows}


@router.put('/health-connect/connection')
async def update_connection(body: Connection, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    old = await connection(db, owner, body.scopeId)
    accepting = not body.stopReceiving and (body.resumeReceiving or not old or bool(old['accepting']))
    params = {'owner': owner, 'scope': str(body.scopeId), 'permission': body.permissionStatus, 'at': stamp(), 'accept': int(accepting)}
    if old:
        await db.execute('''UPDATE dbo.hc_connections SET permission_status=:permission,checked_at=:at,accepting=:accept
            WHERE user_id=:owner AND scope_id=:scope''', params)
    else:
        await db.execute('''INSERT INTO dbo.hc_connections (user_id,scope_id,permission_status,checked_at,accepting)
            VALUES (:owner,:scope,:permission,:at,:accept)''', params)
    if body.unverified:
        await db.execute('''UPDATE dbo.hc_imports SET status='STALE',revision=revision+1 WHERE user_id=:owner AND scope_id=:scope
            AND status IN ('ELIGIBLE','POSSIBLE_DUPLICATE','EXCLUDED')''', params)
    return {'data': {'scopeId': str(body.scopeId), 'permissionStatus': body.permissionStatus, 'accepting': accepting}}


@router.get('/health-connect/imports')
async def imports(actor: Actor, db: DbDep, scopeId: UUID | None = None, after: UUID | None = None,
                  first: date | None = Query(default=None, alias='from'), end: date | None = Query(default=None, alias='to')):
    clauses, params = ['user_id=:owner'], {'owner': owner_uuid(actor['id'])}
    if scopeId:
        clauses.append('scope_id=:scope')
        params['scope'] = str(scopeId)
    if after:
        clauses.append('id>:after')
        params['after'] = str(after)
    if dates := range_of(first, end):
        clauses.append('started_at>=:start AND started_at<:end')
        params.update(start=dates[0], end=dates[1])
    rows = await db.fetch_all('SELECT TOP (101) * FROM dbo.hc_imports WHERE ' + ' AND '.join(clauses) + ' ORDER BY id', params)
    policies = configured_sources()
    return {'data': {'items': [await view(db, row, policies) for row in rows[:100]], 'nextCursor': rows[99]['id'] if len(rows) > 100 else None}}


@router.post('/health-connect/imports')
async def import_records(body: Import, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    await require_connection(db, owner, body.scopeId)
    accepted, policies = await codes(db), configured_sources()
    return {'data': [await upsert(db, owner, body.scopeId, normalize(record, accepted, policies), policies) for record in body.records]}


@router.post('/health-connect/sync')
async def sync_records(body: Sync, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    await require_connection(db, owner, body.scopeId)
    accepted, policies = await codes(db), configured_sources()
    updated = []
    for record in body.updates:
        row = await upsert(db, owner, body.scopeId, normalize(record, accepted, policies), policies, existing_only=True)
        if row:
            updated.append(row)
    for identifier in body.deletedRecordIds:
        if not 1 <= len(identifier) <= 128:
            invalid('Mã bản ghi nguồn không hợp lệ.')
        rows = await db.fetch_all('''SELECT id FROM dbo.hc_imports WHERE user_id=:owner AND scope_id=:scope AND record_id=:record
            AND status NOT IN ('COPY_DELETED','SOURCE_DELETED')''', {'owner': owner, 'scope': str(body.scopeId), 'record': identifier})
        for row in rows:
            await scrub(db, owner, row['id'], 'SOURCE_DELETED')
    return {'data': {'updated': updated, 'deleted': len(body.deletedRecordIds)}}


def check_revision(expected, row):
    if expected != f'"{row["revision"]}"':
        fail(409, 'REVISION_CONFLICT', 'Bản nhập đã thay đổi. Hãy tải lại trước khi quyết định.')


@router.put('/health-connect/imports/{identifier}/decision')
async def decide(identifier: UUID, body: Decision, actor: Actor, db: DbDep, expected: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    row = await owned(db, owner, identifier)
    check_revision(expected, row)
    if row['status'] in TOMBSTONES:
        invalid('Không áp dụng quyết định này cho bản nhập đã xóa.')
    status = 'STALE' if row['status'] == 'STALE' else 'EXCLUDED' if body.decision == 'EXCLUDE' else 'ELIGIBLE'
    await db.execute('UPDATE dbo.hc_imports SET decision=:decision,status=:status,revision=revision+1,updated_at=:at WHERE id=:id',
                     {'decision': body.decision, 'status': status, 'at': stamp(), 'id': str(identifier)})
    return {'data': await view(db, await owned(db, owner, identifier), configured_sources())}


@router.delete('/health-connect/imports/{identifier}')
async def delete_record(identifier: UUID, actor: Actor, db: DbDep, expected: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    row = await owned(db, owner, identifier)
    if row['status'] != 'COPY_DELETED':
        check_revision(expected, row)
        await scrub(db, owner, identifier, 'COPY_DELETED')
    return {'data': {'id': str(identifier), 'deleted': True}}


@router.get('/reports/workouts/combined')
async def combined(actor: Actor, db: DbDep, weekStart: date):
    if weekStart.weekday() != 0:
        invalid('Ngày bắt đầu tuần phải là thứ Hai.')
    end = weekStart + timedelta(days=7)
    start_at, end_at = range_of(weekStart, end)
    params = {'owner': owner_uuid(actor['id']), 'start': start_at, 'end': end_at}
    internal = await db.fetch_all('''SELECT started_at,duration_seconds FROM dbo.workouts WHERE user_id=:owner
        AND deleted_at IS NULL AND started_at>=:start AND started_at<:end''', params)
    external = await db.fetch_all('''SELECT started_at,duration_seconds,origin FROM dbo.hc_imports WHERE user_id=:owner
        AND status='ELIGIBLE' AND started_at>=:start AND started_at<:end''', params)
    policies = configured_sources()
    external = [row for row in external if policies.get(row['origin'], {}).get('reportsAllowed') is True]
    days = {(weekStart + timedelta(days=i)).isoformat(): {'date': (weekStart + timedelta(days=i)).isoformat(),
            'internalCount': 0, 'externalCount': 0, 'sourceIntervalSeconds': 0} for i in range(7)}
    for field, rows in (('internalCount', internal), ('externalCount', external)):
        for row in rows:
            day = days[parse_stamp(row['started_at']).astimezone(LOCAL).date().isoformat()]
            day[field] += 1
            if field == 'externalCount':
                day['sourceIntervalSeconds'] += row['duration_seconds']
    return {'data': {'weekStart': weekStart.isoformat(), 'timeZone': LOCAL.key, 'workoutCount': len(internal) + len(external),
                     'internalWorkoutCount': len(internal), 'externalWorkoutCount': len(external),
                     'internalRecordedSeconds': sum(row['duration_seconds'] for row in internal),
                     'sourceIntervalSeconds': sum(row['duration_seconds'] for row in external),
                     'durationBasis': 'SEPARATE_BASES', 'days': list(days.values())}}
