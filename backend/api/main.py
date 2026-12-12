import asyncio
from contextlib import asynccontextmanager, suppress
import logging
import os
from pathlib import Path

from fastapi import FastAPI, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import SQLAlchemyError
from starlette.datastructures import MutableHeaders

from .account import router as account
from .account.scheduler import run_reminder_scheduler
from .db import db_context, engine
from .nutrition import router as nutrition
from .planning import router as planning
from .strava import router as strava, worker
from .workout import router as workout
from .workout.health_connect import router as health_connect
from .workout.legacy import router as workout_journal
from .workout.motion import router as motion
from .workout.training import router as training


logger = logging.getLogger(__name__)


async def reminders():
    while True:
        try:
            async with db_context() as db:
                await run_reminder_scheduler(db)
        except Exception as error:
            logger.warning('Reminder worker iteration failed (%s).', type(error).__name__)
        await asyncio.sleep(30)


@asynccontextmanager
async def lifespan(_app):
    tasks = []
    if os.getenv('NUTRIMATE_STRAVA_WORKER', '1') == '1':
        tasks.append(asyncio.create_task(worker()))
    if os.getenv('NUTRIMATE_REMINDER_WORKER', '1') == '1':
        tasks.append(asyncio.create_task(reminders()))
    try:
        yield
    finally:
        for task in tasks:
            task.cancel()
        for task in tasks:
            with suppress(asyncio.CancelledError):
                await task
        if engine.cache_info().currsize:
            await engine().dispose()


class LegacyWorkoutRoute:
    roots = frozenset({'workouts', 'workout-drafts', 'exercise-types', 'workout-context', 'motion-leases',
                       'health-connect', 'reports', 'training', 'library', 'planning', 'execution', 'progress'})

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        prefix = '/native-workout/api/v1'
        path = scope.get('path', '')
        if scope['type'] == 'http':
            relative = path.removeprefix('/api/v1/')
            if path.startswith(prefix + '/'):
                scope = {**scope, 'path': '/api/workout' + path[len(prefix):]}
            elif relative != path and relative.split('/', 1)[0] in self.roots:
                scope = {**scope, 'path': '/api/workout/' + relative}
            if scope['path'] != path:
                scope['raw_path'] = scope['path'].encode('utf-8')
            if scope['path'].startswith('/api/'):
                async def send_private(message):
                    if message['type'] == 'http.response.start':
                        MutableHeaders(scope=message).setdefault('Cache-Control', 'no-store')
                    await send(message)
                await self.app(scope, receive, send_private)
                return
        await self.app(scope, receive, send)


app = FastAPI(title='NutriMate API', lifespan=lifespan, redirect_slashes=False)
app.add_middleware(LegacyWorkoutRoute)
for router in (account, nutrition, planning, strava, workout, health_connect, workout_journal, motion, training):
    app.include_router(router)
media = Path(__file__).resolve().parents[2] / 'frontend' / 'web' / 'public' / 'workout-media'
if media.is_dir():
    app.mount('/workout-media', StaticFiles(directory=media), name='workout-media')


@app.get('/healthz', include_in_schema=False)
async def health():
    return {'status': 'ok'}


@app.get('/health', include_in_schema=False)
@app.get('/api/v1/ready', include_in_schema=False)
async def readiness():
    try:
        async with db_context() as db:
            await db.scalar('SELECT COUNT_BIG(*) FROM dbo.alembic_version')
    except (SQLAlchemyError, ValueError) as error:
        logger.warning('SQL Server readiness check failed (%s).', type(error).__name__)
        return JSONResponse({'status': 'unavailable'}, 503)
    return {'status': 'ok'}


@app.exception_handler(HTTPException)
async def http_error(_request: Request, error: HTTPException):
    detail = error.detail
    default = {400: 'INVALID_REQUEST', 401: 'AUTH_REQUIRED', 403: 'FORBIDDEN', 404: 'NOT_FOUND',
               409: 'CONFLICT', 422: 'VALIDATION_ERROR', 429: 'RATE_LIMIT', 503: 'UNAVAILABLE'}
    info = detail if isinstance(detail, dict) else {'message': str(detail)}
    body = {'code': default.get(error.status_code, 'REQUEST_FAILED'), **info}
    body.setdefault('message', 'Yêu cầu chưa hoàn tất.')
    body.setdefault('error', {key: value for key, value in body.items() if key != 'detail'})
    body['detail'] = detail
    return JSONResponse(body, status_code=error.status_code, headers=error.headers)


@app.exception_handler(RequestValidationError)
async def validation_error(_request: Request, error: RequestValidationError):
    fields = [{'path': '.'.join(str(part) for part in issue['loc']), 'message': issue['msg']} for issue in error.errors()]
    return JSONResponse({'code': 'VALIDATION_ERROR', 'message': 'Dữ liệu yêu cầu không hợp lệ.', 'field_errors': fields}, 422)


@app.exception_handler(SQLAlchemyError)
async def database_error(_request: Request, error: SQLAlchemyError):
    logger.error('Database request failed (%s).', type(error).__name__)
    return JSONResponse({'code': 'DATABASE_ERROR', 'message': 'Không thể xử lý dữ liệu lúc này.'}, 503)
