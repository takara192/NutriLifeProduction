import asyncio
import logging
import os
from collections import defaultdict, deque
from contextlib import asynccontextmanager
from pathlib import Path
from time import monotonic
from uuid import uuid4

from fastapi import Depends, FastAPI
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy.exc import IntegrityError, OperationalError
from starlette.exceptions import HTTPException

from .auth import LOCAL_JWT_SECRET, read_credentials
from .db import initialize_database, make_database
from .routers import auth, goals, google_auth, profile, reminders, setup
from .scheduler import run_once
from .assistant import configuration
from .dependencies import current

log = logging.getLogger(__name__)
WEB_BUILD = Path(__file__).resolve().parents[2] / "front_end" / "dist"


class OAuthAccessFilter(logging.Filter):
    """Keep routine access logs while omitting one-time OAuth credentials from URLs."""
    def filter(self, record):
        if isinstance(record.args, tuple) and len(record.args) >= 3:
            path = record.args[2]
            if isinstance(path, str) and any(path.startswith(prefix + "?") for prefix in (
                    "/api/auth/google/callback", "/api/auth/google/authorize")):
                values = list(record.args)
                values[2] = path.split("?", 1)[0] + "?[redacted]"
                record.args = tuple(values)
        return True


def scheduler_interval():
    """Seconds between reminder scheduler runs; 0 turns the built-in scheduler off."""
    raw = os.getenv("SCHEDULER_INTERVAL_SECONDS", "60")
    if not raw.isdigit() or (int(raw) and not 5 <= int(raw) <= 600):
        raise ValueError("SCHEDULER_INTERVAL_SECONDS must be 0 (off) or between 5 and 600")
    return int(raw)


def create_app(url=None):
    access_log = logging.getLogger("uvicorn.access")
    if not any(isinstance(item, OAuthAccessFilter) for item in access_log.filters):
        access_log.addFilter(OAuthAccessFilter())
    secret = os.getenv("JWT_SECRET")
    if secret and len(secret.encode()) < 32:
        raise ValueError("JWT_SECRET must contain at least 32 bytes")
    engine, database = make_database(url)
    interval = scheduler_interval()

    async def scheduler_loop():
        while True:
            try:
                # The job does blocking database work, so keep it off the event loop.
                await asyncio.to_thread(run_once, database)
            except Exception:
                log.exception("Reminder scheduler run failed; will retry")
            await asyncio.sleep(interval)

    @asynccontextmanager
    async def lifespan(_):
        initialize_database(engine)
        task = asyncio.create_task(scheduler_loop()) if interval else None
        try:
            yield
        finally:
            if task:
                task.cancel()
                await asyncio.gather(task, return_exceptions=True)
            engine.dispose()

    app = FastAPI(title="NutriMate · Thành viên A", version="1.1", lifespan=lifespan)
    app.state.database = database
    app.state.jwt_secret = secret or LOCAL_JWT_SECRET

    @app.get("/api/assistant/config", tags=["A2"])
    def assistant_configuration(session=Depends(current)):
        return configuration()
    throttled = {"/api/auth/login", "/api/auth/register", "/api/auth/password/reset/request",
                 "/api/auth/password/reset/confirm", "/api/goals/ai/draft",
                 "/api/reminders/exceptions/ai/draft", "/api/setup-drafts",
                 "/api/auth/google/start", "/api/auth/google/link/start", "/api/auth/google/exchange"}
    limits = defaultdict(deque)
    last_cleanup = 0

    def problem(request, status, message, fields=None, headers=None):
        return JSONResponse(jsonable_encoder({
            "code": status, "message": message, "field_errors": fields or [],
            "request_id": request.state.request_id,
        }), status_code=status, headers=headers)

    def apply_response_headers(request, response):
        response.headers["X-Request-Id"] = request.state.request_id
        response.headers["Referrer-Policy"] = "no-referrer"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    @app.middleware("http")
    async def request_policy(request, call_next):
        nonlocal last_cleanup
        request.state.request_id = uuid4().hex
        path = request.url.path
        if (request.method == "POST" and path in throttled) or (
                request.method == "PATCH" and path.startswith("/api/setup-drafts/")):
            elapsed = monotonic()
            if elapsed - last_cleanup > 60:
                for key in list(limits):
                    if not limits[key] or elapsed - limits[key][-1] >= 60:
                        del limits[key]
                last_cleanup = elapsed
            attempts = limits[(request.client.host if request.client else "local", path)]
            while attempts and elapsed - attempts[0] >= 60:
                attempts.popleft()
            if len(attempts) >= 8:
                return apply_response_headers(request, problem(request, 429, "Vui lòng thử lại sau một phút"))
            attempts.append(elapsed)
        read_credentials(request)
        return apply_response_headers(request, await call_next(request))

    @app.exception_handler(HTTPException)
    async def http_error(request, error):
        return problem(request, error.status_code, error.detail, headers=error.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error(request, error):
        return problem(request, 422, "Kiểm tra lại các trường đã nhập",
                       [{"field": ".".join(map(str, item["loc"][1:])), "message": item["msg"]} for item in error.errors()])

    @app.exception_handler(IntegrityError)
    async def conflict(request, _):
        return problem(request, 409, "Dữ liệu đã tồn tại hoặc vừa thay đổi. Hãy tải lại")

    @app.exception_handler(OperationalError)
    async def unavailable(request, _):
        return problem(request, 503, "Cơ sở dữ liệu tạm thời không phản hồi")

    @app.exception_handler(Exception)
    async def internal_error(request, error):
        log.error("Unexpected request error (%s)", request.state.request_id, exc_info=error)
        return apply_response_headers(request, problem(request, 500, "Đã xảy ra lỗi máy chủ"))

    for router in (auth.router, google_auth.router, profile.router, goals.router, setup.router, reminders.router, reminders.notifications_router):
        app.include_router(router, prefix="/api")

    origins = [origin.strip() for origin in os.getenv("WEB_ORIGINS", "").split(",") if origin.strip()]
    if origins:
        app.add_middleware(CORSMiddleware, allow_origins=origins, allow_credentials=True,
                           allow_methods=["GET", "POST", "DELETE", "PUT", "PATCH"],
                           allow_headers=["Content-Type", "Authorization", "X-NutriMate-Client"])

    if (WEB_BUILD / "index.html").is_file():
        app.mount("/_expo", StaticFiles(directory=WEB_BUILD / "_expo"), name="expo")
        if (WEB_BUILD / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=WEB_BUILD / "assets"), name="assets")

        @app.get("/", include_in_schema=False)
        def web_app():
            return FileResponse(WEB_BUILD / "index.html")

    return app


app = create_app()
