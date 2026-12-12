import base64
from datetime import UTC, date, datetime
import hashlib
import hmac
import json
from math import ceil
import os
import re
from uuid import UUID, uuid4

from fastapi import APIRouter, Header, Query, Response
from pydantic import Field, StrictBool, StrictInt

from ..account import owner_uuid
from ..planning.common import digest, dump, fail, invalid, json_value
from ..planning.recipes import Actor, DbDep
from .health_connect import LOCAL, Payload, lock_actor, parse_stamp, range_of, stamp
from .motion import attach_analysis, attach_timer, normalize_analysis, normalize_timer, public_profiles


router = APIRouter(prefix='/api/workout', tags=['Workout journal'])


class Set(Payload):
    id: UUID | None = None
    confirmedReps: StrictInt | None = Field(default=None, ge=0, le=86400)
    recordedDurationSeconds: StrictInt | None = Field(default=None, ge=1, le=86400)
    endedEarly: StrictBool = False
    notes: str | None = Field(default=None, max_length=2000)
    analysis: dict | None = None


class Exercise(Payload):
    id: UUID | None = None
    exerciseTypeId: str = Field(min_length=1, max_length=64)
    continuousDurationSeconds: StrictInt | None = Field(default=None, ge=1, le=86400)
    notes: str | None = Field(default=None, max_length=2000)
    timer: dict | None = None
    sets: list[Set] = Field(max_length=50)


class Workout(Payload):
    name: str | None = Field(default=None, max_length=120)
    startedAt: datetime
    endedAt: datetime | None = None
    recordedDurationSeconds: StrictInt = Field(ge=1, le=604800)
    notes: str | None = Field(default=None, max_length=2000)
    items: list[Exercise] = Field(min_length=1, max_length=50)


class DraftSet(Payload):
    reps: str = Field(default='', max_length=30)
    seconds: str = Field(default='', max_length=30)
    endedEarly: StrictBool = False
    notes: str | None = Field(default=None, max_length=2000)
    analysis: dict | None = None


class DraftExercise(Payload):
    exerciseTypeId: str = Field(min_length=1, max_length=64)
    continuousSeconds: str = Field(default='', max_length=30)
    notes: str | None = Field(default=None, max_length=2000)
    sets: list[DraftSet] = Field(default_factory=list, max_length=50)
    timer: dict | None = None


class Draft(Payload):
    name: str = Field(default='', max_length=120)
    date: str = Field(default='', max_length=10)
    time: str = Field(default='', max_length=8)
    minutes: str = Field(default='30', max_length=30)
    notes: str = Field(default='', max_length=2000)
    items: list[DraftExercise] = Field(default_factory=list, max_length=50)
    endedAt: datetime | None = None
    originalStartedAt: datetime | None = None
    originalDurationSeconds: StrictInt | None = Field(default=None, ge=1, le=604800)


class DraftBody(Payload):
    form: Draft


def key_verified(key):
    if not key or not re.fullmatch(r'[A-Za-z0-9_-]{8,128}', key):
        invalid('Cần mã thao tác hợp lệ.')
    return key


def revision_of(value, allow_zero=False):
    match = re.fullmatch(r'"([0-9]{1,10})"', value or '')
    if not match:
        fail(428, 'REVISION_REQUIRED', 'Cần phiên bản dữ liệu (If-Match).')
    version = int(match[1])
    if version < (0 if allow_zero else 1) or version >= 2**31:
        invalid('Phiên bản dữ liệu không hợp lệ.')
    return version


def check_revision(current, revision):
    if current != revision:
        fail(409, 'REVISION_CONFLICT', 'Dữ liệu đã thay đổi trên thiết bị khác. Hãy tải lại.', currentRevision=current)


def capture_seconds(analysis):
    return ceil(analysis['activeDurationMs'] / 1000)


async def catalog(db):
    return {row['id']: row for row in await db.fetch_all('SELECT * FROM dbo.exercise_types WHERE is_active=1 ORDER BY display_order,id')}


@router.get('/exercise-types')
async def exercise_types(_actor: Actor, db: DbDep):
    profiles = public_profiles()
    return {'data': [{'id': row['id'], 'code': row['code'], 'name': row['name'], 'measurementMode': row['measurement_mode'],
                      'instructions': row['instructions'], 'cameraAvailable': row['code'] in profiles,
                      'cameraStatus': 'EXPERIMENTAL' if row['code'] in profiles else 'NOT_SUPPORTED',
                      'cameraProfile': profiles.get(row['code']), 'timerAvailable': row['measurement_mode'] == 'CONTINUOUS_DURATION'}
                     for row in (await catalog(db)).values()]}


def secret():
    value = os.getenv('CURSOR_SECRET') or os.getenv('JWT_SECRET')
    if not value:
        fail(503, 'CONFIG_REQUIRED', 'Chưa cấu hình khóa kho luyện tập.')
    return value.encode()


@router.get('/workout-context')
async def workout_context(actor: Actor):
    owner = owner_uuid(actor['id'])
    return {'data': {'storageScope': hmac.new(secret(), f'workout-local:{owner}'.encode(), hashlib.sha256).hexdigest()}}


async def prepare(db, body, previous=None):
    if body.startedAt.tzinfo is None or (body.endedAt and body.endedAt.tzinfo is None):
        invalid('Giờ bắt đầu và kết thúc cần múi giờ.')
    end, start = body.endedAt, body.startedAt
    if start > datetime.now(UTC) or (end and (end > datetime.now(UTC) or (end - start).total_seconds() < body.recordedDurationSeconds)):
        invalid('Giờ bắt đầu, kết thúc và thời lượng buổi tập không khớp.')
    types = await catalog(db)
    old_entries = {row['id']: row for row in previous['items']} if previous else {}
    entries, used_entries, used_sets = [], set(), set()
    seconds = total_sets = 0
    for item in body.items:
        info = types.get(item.exerciseTypeId)
        old = old_entries.get(str(item.id)) if item.id else None
        if not info or (item.id and (not old or old['exerciseTypeId'] != item.exerciseTypeId or item.id in used_entries)):
            invalid('Bài tập không còn hợp lệ hoặc ID lượt bài không thuộc buổi tập.')
        used_entries.add(item.id)
        mode = info['measurement_mode']
        continuous = mode == 'CONTINUOUS_DURATION'
        if continuous != (item.continuousDurationSeconds is not None) or continuous == bool(item.sets):
            invalid('Thời lượng và số hiệp phải đúng kiểu đo của bài tập.')
        seconds += item.continuousDurationSeconds or 0
        timer = normalize_timer(item.timer, info['code']) if item.timer else old['timer'] if old else None
        sets, old_sets = [], {row['id']: row for row in old['sets']} if old else {}
        for item_set in item.sets:
            original = old_sets.get(str(item_set.id)) if item_set.id else None
            if item_set.id and (not original or item_set.id in used_sets):
                invalid('ID hiệp không thuộc lượt bài này.')
            used_sets.add(item_set.id)
            reps, duration = item_set.confirmedReps, item_set.recordedDurationSeconds
            if (mode == 'REPS') != (reps is not None) or ((reps == 0 or mode == 'DURATION') and duration is None):
                invalid('Số lần và thời lượng hiệp phải đúng kiểu đo của bài tập.')
            analysis = normalize_analysis(item_set.analysis, info['code']) if item_set.analysis else original['analysis'] if original else None
            if analysis and (duration is None or analysis.get('measurement') != 'HOLD' and duration != capture_seconds(analysis)):
                invalid('Giữ thời lượng gốc của hiệp camera.')
            seconds += duration or 0
            total_sets += 1
            sets.append({**({'id': str(item_set.id)} if item_set.id else {}), 'confirmedReps': reps,
                         'recordedDurationSeconds': duration, 'endedEarly': item_set.endedEarly, 'notes': item_set.notes or None,
                         **({'analysis': analysis} if analysis else {})})
        entries.append({**({'id': str(item.id)} if item.id else {}), 'exerciseTypeId': item.exerciseTypeId,
                        **({'timer': timer} if timer else {}), 'measurementMode': mode,
                        'continuousDurationSeconds': item.continuousDurationSeconds, 'notes': item.notes or None, 'sets': sets})
    if seconds > body.recordedDurationSeconds or total_sets > 500:
        invalid('Tổng các hiệp hoặc thời lượng thành phần vượt giới hạn buổi tập.')
    return {'name': body.name or f'Buổi tập {start.astimezone(LOCAL):%d/%m/%y}', 'startedAt': stamp(start),
            'endedAt': stamp(end) if end else None, 'recordedDurationSeconds': body.recordedDurationSeconds,
            'notes': body.notes or None, 'items': entries}, types


async def record_row(db, owner, identifier):
    row = await db.fetch_one('SELECT * FROM dbo.workouts WHERE user_id=:owner AND id=:id', {'owner': owner, 'id': str(identifier)})
    if not row:
        fail(404, 'WORKOUT_NOT_FOUND', 'Không tìm thấy buổi tập bạn có quyền xem.')
    if row['deleted_at']:
        fail(410, 'WORKOUT_DELETED', 'Buổi tập đã bị xóa.')
    return row


async def record_view(db, row, detailed=False):
    params = {'id': row['id']}
    entries = await db.fetch_all('''SELECT e.*,t.data_json AS timer FROM dbo.workout_exercises e
        LEFT JOIN dbo.activity_timers t ON t.workout_exercise_id=e.id WHERE e.workout_id=:id ORDER BY e.[position]''', params)
    set_rows = await db.fetch_all('''SELECT s.*,a.data_json AS analysis FROM dbo.workout_sets s
        JOIN dbo.workout_exercises e ON e.id=s.workout_exercise_id LEFT JOIN dbo.workout_set_analyses a ON a.workout_set_id=s.id
        WHERE e.workout_id=:id ORDER BY s.[position]''', params)
    result = {'id': row['id'], 'name': row['name'], 'kind': 'INTERNAL_DETAIL', 'status': 'COMPLETED',
              'source': 'INTERNAL' if any(entry['timer'] for entry in entries) or any(item['analysis'] for item in set_rows) else 'MANUAL',
              'startedAt': row['started_at'], 'endedAt': row['ended_at'], 'timeZone': LOCAL.key, 'notes': row['notes'],
              'recordedDurationSeconds': row['duration_seconds'], 'durationBasis': 'MANUAL', 'revision': row['revision'],
              'createdAt': row['created_at'], 'updatedAt': row['updated_at'] or row['created_at'],
              'overview': {'exerciseEntryCount': len(entries), 'exerciseTypeCount': len({entry['exercise_type_id'] for entry in entries}),
                           'confirmedSetCount': len(set_rows)}, 'exerciseNames': [entry['name_snapshot'] for entry in entries]}
    if not detailed:
        return result
    items = []
    for row_entry in entries:
        mode = row_entry['mode_snapshot']
        sets = [{'id': row_set['id'], 'position': row_set['position'], 'status': 'CONFIRMED',
                 'recordingMethod': 'CAMERA' if row_set['analysis'] else 'MANUAL', 'analysis': json_value(row_set['analysis']),
                 'confirmedReps': row_set['reps'], 'recordedDurationSeconds': row_set['duration_seconds'],
                 'endedEarly': bool(row_set['ended_early']), 'notes': row_set['notes']}
                for row_set in set_rows if row_set['workout_exercise_id'] == row_entry['id']]
        totals = {'confirmedReps': sum(item['confirmedReps'] for item in sets) if mode == 'REPS' else None,
                  'recordedDurationSeconds': row_entry['continuous_seconds'] if mode == 'CONTINUOUS_DURATION' else
                  sum(item['recordedDurationSeconds'] for item in sets) if all(item['recordedDurationSeconds'] is not None for item in sets) else None}
        items.append({'id': row_entry['id'], 'exerciseTypeId': row_entry['exercise_type_id'], 'position': row_entry['position'],
                      'exerciseCodeSnapshot': row_entry['code_snapshot'], 'exerciseNameSnapshot': row_entry['name_snapshot'],
                      'measurementModeSnapshot': mode, 'continuousDurationSeconds': row_entry['continuous_seconds'],
                      'timer': json_value(row_entry['timer']), 'notes': row_entry['notes'], 'sets': sets, 'totals': totals})
    result['items'] = items
    training = await db.scalar('SELECT id FROM dbo.training_sessions WHERE workout_id=:id', params)
    if training:
        result['trainingSessionId'] = training
    if row['coach_energy_json']:
        result['coachEnergy'] = json_value(row['coach_energy_json'])
    return result


async def save_entries(db, owner, identifier, prepared, types, previous=None):
    old_items = {row['id']: row for row in previous['items']} if previous else {}
    fields = {'id': identifier}
    if previous:
        await db.execute('UPDATE dbo.workout_exercises SET [position]=[position]+10000 WHERE workout_id=:id', fields)
        await db.execute('''UPDATE s SET [position]=s.[position]+10000 FROM dbo.workout_sets s
            JOIN dbo.workout_exercises e ON e.id=s.workout_exercise_id WHERE e.workout_id=:id''', fields)
    for position, item in enumerate(prepared['items'], 1):
        item_id = item.get('id') or str(uuid4())
        old = old_items.pop(item_id, None)
        kind = types[item['exerciseTypeId']]
        values = {'id': item_id, 'workout': identifier, 'type': kind['id'], 'position': position, 'code': kind['code'],
                  'name': kind['name'], 'mode': kind['measurement_mode'], 'seconds': item['continuousDurationSeconds'], 'notes': item['notes']}
        if old:
            await db.execute('UPDATE dbo.workout_exercises SET [position]=:position,continuous_seconds=:seconds,notes=:notes WHERE id=:id', values)
        else:
            await db.execute('''INSERT INTO dbo.workout_exercises (id,workout_id,exercise_type_id,[position],code_snapshot,name_snapshot,
                mode_snapshot,continuous_seconds,notes) VALUES (:id,:workout,:type,:position,:code,:name,:mode,:seconds,:notes)''', values)
        await attach_timer(db, owner, item_id, item.get('timer'))
        old_sets = {row['id'] for row in old['sets']} if old else set()
        for sequence, item_set in enumerate(item['sets'], 1):
            set_id = item_set.get('id') or str(uuid4())
            fields = {'id': set_id, 'entry': item_id, 'position': sequence, 'reps': item_set['confirmedReps'],
                      'seconds': item_set['recordedDurationSeconds'], 'early': int(item_set['endedEarly']), 'notes': item_set['notes']}
            if set_id in old_sets:
                old_sets.remove(set_id)
                await db.execute('''UPDATE dbo.workout_sets SET [position]=:position,reps=:reps,duration_seconds=:seconds,
                    ended_early=:early,notes=:notes WHERE id=:id''', fields)
            else:
                await db.execute('''INSERT INTO dbo.workout_sets (id,workout_exercise_id,[position],reps,duration_seconds,ended_early,notes)
                    VALUES (:id,:entry,:position,:reps,:seconds,:early,:notes)''', fields)
            await attach_analysis(db, owner, set_id, item_set.get('analysis'))
        for set_id in old_sets:
            await db.execute('DELETE FROM dbo.workout_sets WHERE id=:id', {'id': set_id})
    for removed in old_items:
        await db.execute('DELETE FROM dbo.workout_exercises WHERE id=:id', {'id': removed})
    await flag_overlaps(db, owner, prepared, types)


async def flag_overlaps(db, owner, prepared, types):
    from datetime import timedelta
    first = parse_stamp(prepared['startedAt'])
    last = first + timedelta(seconds=prepared['recordedDurationSeconds'])
    codes = {types[item['exerciseTypeId']]['code'] for item in prepared['items']}
    for code in codes:
        await db.execute('''UPDATE dbo.hc_imports SET status='POSSIBLE_DUPLICATE', revision=revision+1,updated_at=:at
            WHERE user_id=:owner AND exercise_code=:code AND decision IS NULL AND status='ELIGIBLE' AND started_at<:finish
            AND ended_at>:start AND DATEDIFF(second,
            CASE WHEN started_at>:start THEN TRY_CONVERT(datetimeoffset,started_at) ELSE TRY_CONVERT(datetimeoffset,:start) END,
            CASE WHEN ended_at<:finish THEN TRY_CONVERT(datetimeoffset,ended_at) ELSE TRY_CONVERT(datetimeoffset,:finish) END)*2
            >= CASE WHEN duration_seconds<:length THEN duration_seconds ELSE :length END''',
            {'owner': owner, 'code': code, 'start': stamp(first), 'finish': stamp(last), 'length': prepared['recordedDurationSeconds'], 'at': stamp()})


async def create_record(db, owner, key, hashed, prepared, types):
    prior = await db.fetch_one('SELECT id,payload_hash FROM dbo.workouts WHERE user_id=:owner AND request_key=:key', {'owner': owner, 'key': key})
    if prior:
        if prior['payload_hash'] != hashed:
            fail(409, 'IDEMPOTENCY_KEY_REUSED', 'Mã thao tác đã dùng với nội dung khác.')
        return await record_view(db, await record_row(db, owner, prior['id']), True), True
    identifier = str(uuid4())
    await db.execute('''INSERT INTO dbo.workouts (id,user_id,name,started_at,ended_at,duration_seconds,notes,request_key,payload_hash,created_at)
        VALUES (:id,:owner,:name,:startedAt,:endedAt,:recordedDurationSeconds,:notes,:key,:hash,:at)''',
        {'id': identifier, 'owner': owner, 'key': key, 'hash': hashed, 'at': stamp(), **prepared})
    await save_entries(db, owner, identifier, prepared, types)
    return await record_view(db, await record_row(db, owner, identifier), True), False


def packaged(data, replay):
    return {'data': data, 'meta': {'replayed': replay}}


@router.post('/workouts', status_code=201)
async def post_workout(body: Workout, actor: Actor, db: DbDep, response: Response, key: str | None = Header(default=None, alias='Idempotency-Key')):
    owner = await lock_actor(db, actor)
    prepared, types = await prepare(db, body)
    data, replayed = await create_record(db, owner, key_verified(key), digest(prepared), prepared, types)
    response.status_code = 200 if replayed else 201
    response.headers['Location'] = '/api/v1/workouts/' + data['id']
    response.headers['ETag'] = f'"{data["revision"]}"'
    return packaged(data, replayed)


@router.get('/workouts')
async def list_workouts(actor: Actor, db: DbDep, limit: int = Query(default=20, ge=1, le=100),
                        first: date | None = Query(default=None, alias='from'), end: date | None = Query(default=None, alias='to'),
                        q: str | None = Query(default=None, max_length=120), exerciseTypeId: str | None = Query(default=None, max_length=64),
                        cursor: str | None = Query(default=None, max_length=2000)):
    owner = owner_uuid(actor['id'])
    dates = range_of(first, end)
    conditions, params = ['w.user_id=:owner', 'w.deleted_at IS NULL'], {'owner': owner, 'take': limit + 1}
    query = {'userId': owner, 'from': dates[0] if dates else None, 'to': dates[1] if dates else None,
             'limit': limit, 'q': q, 'exerciseTypeId': exerciseTypeId}
    if dates:
        conditions += ['w.started_at>=:start', 'w.started_at<:end']
        params.update(start=dates[0], end=dates[1])
    if q:
        conditions.append("(w.name LIKE :q ESCAPE '~' OR COALESCE(w.notes,'') LIKE :q ESCAPE '~')")
        params['q'] = '%' + q.replace('~','~~').replace('%','~%').replace('_','~_').replace('[','~[') + '%'
    if exerciseTypeId:
        conditions.append('EXISTS (SELECT 1 FROM dbo.workout_exercises e WHERE e.workout_id=w.id AND e.exercise_type_id=:type)')
        params['type'] = exerciseTypeId
    if cursor:
        try:
            payload, signature = cursor.split('.')
            if not hmac.compare_digest(sign_cursor(payload), signature):
                raise ValueError()
            parsed = json.loads(decode_url(payload))
            if any(parsed.get(key) != value for key, value in query.items()):
                raise ValueError()
            after = parsed['after']
            params.update(after=stamp(parse_stamp(after['startedAt'])), id=str(UUID(after['id'])))
        except (KeyError, TypeError, ValueError):
            invalid('Con trỏ không còn phù hợp với bộ lọc.')
        conditions.append('(w.started_at<:after OR (w.started_at=:after AND w.id<:id))')
    rows = await db.fetch_all('SELECT TOP (:take) w.* FROM dbo.workouts w WHERE ' + ' AND '.join(conditions)
                              + ' ORDER BY w.started_at DESC,w.id DESC', params)
    next_cursor = None
    if len(rows) > limit:
        after = rows[limit - 1]
        payload = encode_url(dump({**query, 'after': {'id': after['id'], 'startedAt': after['started_at']}}).encode())
        next_cursor = payload + '.' + sign_cursor(payload)
    return {'data': {'items': [await record_view(db, row) for row in rows[:limit]], 'nextCursor': next_cursor, 'timeZone': LOCAL.key}}


def encode_url(data):
    return base64.urlsafe_b64encode(data).decode().rstrip('=')


def decode_url(data):
    return base64.urlsafe_b64decode(data + '=' * (-len(data) % 4))


def sign_cursor(payload):
    return encode_url(hmac.new(secret(), payload.encode(), hashlib.sha256).digest())


@router.get('/workouts/{identifier}')
async def get_workout(identifier: UUID, actor: Actor, db: DbDep, response: Response):
    data = await record_view(db, await record_row(db, owner_uuid(actor['id']), identifier), True)
    response.headers['ETag'] = f'"{data["revision"]}"'
    return {'data': data}


async def receipt(db, owner, identifier, key, operation, hashed):
    row = await db.fetch_one('SELECT * FROM dbo.mutation_receipts WHERE user_id=:owner AND request_key=:key', {'owner': owner, 'key': key})
    if not row:
        return None
    if (row['target_id'], row['operation'], row['payload_hash']) != (str(identifier), operation, hashed):
        fail(409, 'IDEMPOTENCY_KEY_REUSED', 'Mã thao tác đã dùng với nội dung khác.')
    return json_value(row['response_json'])


async def remember(db, owner, identifier, key, operation, hashed, data):
    await db.execute('''INSERT INTO dbo.mutation_receipts (user_id,request_key,operation,target_id,payload_hash,response_json)
        VALUES (:owner,:key,:operation,:id,:hash,:result)''',
        {'owner': owner, 'key': key, 'operation': operation, 'id': str(identifier), 'hash': hashed, 'result': dump(data)})


@router.put('/workouts/{identifier}')
async def put_workout(identifier: UUID, body: Workout, actor: Actor, db: DbDep, response: Response,
                      key: str | None = Header(default=None, alias='Idempotency-Key'), version: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    identifier, key, revision = str(identifier), key_verified(key), revision_of(version)
    original = await record_view(db, await record_row(db, owner, identifier), True)
    prepared, types = await prepare(db, body, original)
    hashed = digest({'revision': revision, 'payload': prepared})
    if await receipt(db, owner, identifier, key, 'update', hashed):
        response.headers['ETag'] = f'"{original["revision"]}"'
        return packaged(original, True)
    check_revision(original['revision'], revision)
    if original.get('trainingSessionId'):
        fail(409, 'TRAINING_LINKED', 'Buổi được giao giữ nguyên kết quả từng bước.')
    await save_entries(db, owner, identifier, prepared, types, original)
    await db.execute('''UPDATE dbo.workouts SET name=:name,started_at=:startedAt,ended_at=:endedAt,duration_seconds=:recordedDurationSeconds,
        notes=:notes,revision=revision+1,updated_at=:at WHERE id=:id''', {'id': identifier, 'at': stamp(), **prepared})
    await remember(db, owner, identifier, key, 'update', hashed, {'id': identifier, 'revision': revision + 1})
    data = await record_view(db, await record_row(db, owner, identifier), True)
    response.headers['ETag'] = f'"{data["revision"]}"'
    return packaged(data, False)


@router.delete('/workouts/{identifier}')
async def delete_workout(identifier: UUID, actor: Actor, db: DbDep,
                         key: str | None = Header(default=None, alias='Idempotency-Key'), version: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    identifier, key, revision = str(identifier), key_verified(key), revision_of(version)
    hashed = digest({'revision': revision})
    if prior := await receipt(db, owner, identifier, key, 'delete', hashed):
        return packaged(prior, True)
    check_revision((await record_row(db, owner, identifier))['revision'], revision)
    params = {'id': identifier, 'at': stamp()}
    await db.execute("UPDATE dbo.training_sessions SET status='VOID',workout_id=NULL,results_json='[]',summary_json=NULL WHERE workout_id=:id", params)
    await db.execute('DELETE FROM dbo.workout_exercises WHERE workout_id=:id', params)
    await db.execute('''UPDATE dbo.workouts SET name=N'Buổi đã xóa',notes=NULL,coach_energy_json=NULL,ended_at=NULL,started_at=created_at,
        duration_seconds=1,deleted_at=:at,updated_at=:at,revision=revision+1 WHERE id=:id''', params)
    data = {'id': identifier, 'deleted': True, 'revision': revision + 1}
    await remember(db, owner, identifier, key, 'delete', hashed, data)
    return packaged(data, False)


async def draft_data(db, owner, identifier, *, pending=False):
    row = await db.fetch_one('SELECT * FROM dbo.workout_drafts WITH (UPDLOCK,HOLDLOCK) WHERE id=:id' if pending
                             else 'SELECT * FROM dbo.workout_drafts WHERE id=:id AND user_id=:owner',
                             {'owner': owner, 'id': str(identifier)})
    if row is None and pending:
        return None
    if not row or row['user_id'] != owner:
        fail(404, 'DRAFT_NOT_FOUND', 'Không tìm thấy bản nháp.')
    if row['deleted_at']:
        fail(410, 'DRAFT_CLOSED', 'Bản nháp đã hoàn tất hoặc bị xóa.')
    return {'id': row['id'], 'form': json_value(row['form_json']), 'updatedAt': row['updated_at'], 'revision': row['revision']}


async def check_draft_lease(db, owner, identifier):
    if await db.scalar('''SELECT 1 FROM dbo.motion_leases WHERE user_id=:owner AND draft_id=:id
        AND expires_at>:now''', {'owner': owner, 'id': str(identifier), 'now': int(datetime.now(UTC).timestamp() * 1000)}):
        fail(409, 'DRAFT_CONTROLLED_BY_CAMERA', 'Kết thúc hiệp camera trước khi sửa hoặc xóa bản nháp.')


async def prepare_draft(db, form):
    types = await catalog(db)
    if sum(len(item.sets) for item in form.items) > 500:
        invalid('Tối đa 500 hiệp.')
    result = form.model_dump(mode='json', exclude_none=True, exclude={'originalStartedAt', 'originalDurationSeconds'})
    if form.endedAt:
        if not form.endedAt.tzinfo:
            invalid('Giờ kết thúc cần múi giờ.')
        result['endedAt'] = stamp(form.endedAt)
    for view, model in zip(result['items'], form.items, strict=True):
        if model.exerciseTypeId not in types:
            invalid('Bài tập không còn được chọn.')
        code = types[model.exerciseTypeId]['code']
        if model.timer:
            view['timer'] = normalize_timer(model.timer, code)
        for set_view, set_model in zip(view['sets'], model.sets, strict=True):
            if set_model.analysis:
                analysis = normalize_analysis(set_model.analysis, code)
                if analysis.get('measurement') != 'HOLD' and set_model.seconds != str(capture_seconds(analysis)):
                    invalid('Giữ thời lượng gốc của hiệp camera.')
                set_view['analysis'] = analysis
    return result


@router.get('/workout-drafts')
async def list_drafts(actor: Actor, db: DbDep):
    rows = await db.fetch_all('''SELECT id,revision,updated_at,JSON_VALUE(form_json,'$.name') AS name FROM dbo.workout_drafts
        WHERE user_id=:owner AND deleted_at IS NULL ORDER BY updated_at DESC,id DESC''', {'owner': owner_uuid(actor['id'])})
    return {'data': [{'id': row['id'], 'name': row['name'] or 'Buổi chưa đặt tên', 'revision': row['revision'],
                      'updatedAt': row['updated_at']} for row in rows]}


@router.get('/workout-drafts/{identifier}')
async def get_draft(identifier: UUID, actor: Actor, db: DbDep, response: Response):
    data = await draft_data(db, owner_uuid(actor['id']), identifier)
    response.headers['ETag'] = f'"{data["revision"]}"'
    return {'data': data}


@router.put('/workout-drafts/{identifier}')
async def save_draft(identifier: UUID, body: DraftBody, actor: Actor, db: DbDep,
                     key: str | None = Header(default=None, alias='Idempotency-Key'), version: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    key, revision = key_verified(key), revision_of(version, allow_zero=True)
    await check_draft_lease(db, owner, identifier)
    form = await prepare_draft(db, body.form)
    hashed = digest({'revision': revision, 'form': form})
    if await receipt(db, owner, identifier, key, 'draft-save', hashed):
        return packaged(await draft_data(db, owner, identifier), True)
    row = await draft_data(db, owner, identifier, pending=True)
    check_revision(row['revision'] if row else 0, revision)
    params = {'id': str(identifier), 'owner': owner, 'form': dump(form), 'at': stamp()}
    if row:
        await db.execute('UPDATE dbo.workout_drafts SET form_json=:form,revision=revision+1,updated_at=:at WHERE id=:id', params)
    else:
        await db.execute('INSERT INTO dbo.workout_drafts (id,user_id,form_json,revision,updated_at) VALUES (:id,:owner,:form,1,:at)', params)
    await remember(db, owner, identifier, key, 'draft-save', hashed, {'id': str(identifier)})
    return packaged(await draft_data(db, owner, identifier), False)


async def close_draft(db, owner, identifier, completed=None):
    params = {'id': str(identifier), 'owner': owner, 'at': stamp(), 'completed': completed}
    await db.execute('''UPDATE dbo.workout_drafts SET form_json='{}',revision=revision+1,updated_at=:at,
        deleted_at=:at,completed_workout_id=:completed WHERE id=:id AND user_id=:owner''', params)


@router.delete('/workout-drafts/{identifier}')
async def delete_draft(identifier: UUID, actor: Actor, db: DbDep,
                       key: str | None = Header(default=None, alias='Idempotency-Key'), version: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    key, revision = key_verified(key), revision_of(version)
    await check_draft_lease(db, owner, identifier)
    hashed = digest({'revision': revision})
    if prior := await receipt(db, owner, identifier, key, 'draft-delete', hashed):
        return packaged(prior, True)
    check_revision((await draft_data(db, owner, identifier))['revision'], revision)
    await close_draft(db, owner, identifier)
    data = {'id': str(identifier), 'deleted': True, 'revision': revision + 1}
    await remember(db, owner, identifier, key, 'draft-delete', hashed, data)
    return packaged(data, False)


@router.post('/workout-drafts/{identifier}/complete', status_code=201)
async def complete_draft(identifier: UUID, body: Workout, actor: Actor, db: DbDep, response: Response,
                         key: str | None = Header(default=None, alias='Idempotency-Key'), version: str | None = Header(default=None, alias='If-Match')):
    owner = await lock_actor(db, actor)
    key, revision = key_verified(key), revision_of(version)
    await check_draft_lease(db, owner, identifier)
    prepared, types = await prepare(db, body)
    hashed = digest({'revision': revision, 'payload': prepared})
    prior = await receipt(db, owner, identifier, key, 'draft-complete', hashed)
    if prior:
        data = await record_view(db, await record_row(db, owner, prior['id']), True)
        response.status_code = 200
    else:
        check_revision((await draft_data(db, owner, identifier))['revision'], revision)
        data, _ = await create_record(db, owner, key, hashed, prepared, types)
        await close_draft(db, owner, identifier, data['id'])
        await remember(db, owner, identifier, key, 'draft-complete', hashed, {'id': data['id']})
    response.headers['Location'] = '/api/v1/workouts/' + data['id']
    response.headers['ETag'] = f'"{data["revision"]}"'
    return packaged(data, bool(prior))
