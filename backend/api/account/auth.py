import asyncio
import base64
from collections import deque
from datetime import UTC, datetime, timedelta
import hashlib
import os
import re
import time

import bcrypt
import jwt
from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error
from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..db import Db, get_db
from .common import ZONE, digest, lock_user, opaque_token, stamp, uid

router = APIRouter(prefix="/api/auth", tags=["account"])
SESSION = "nutrimate_session"
REFRESH = "nutrimate_refresh"
LIFETIME = timedelta(days=7)
ISSUER = "nutrimate"
AUDIENCE = "nutrimate-session"
PASSWORD_HASHER = PasswordHasher(time_cost=3, memory_cost=65536, parallelism=1)
EPHEMERAL_KEY = opaque_token()
DUMMY_HASH = "$argon2id$v=19$m=65536,t=3,p=1$YWRlYXVOTnFZcGdnVU56eA$1Xkkj87sOc03NU4TJTfCXF7clPGUoBrBqXACx8PVcGs"
SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
_seen: dict[tuple[str, str], deque] = {}
_last_cleaned = 0.0


def production() -> bool:
    return os.getenv("NODE_ENV") == "production" or os.getenv("NUTRIMATE_ENV") == "production"


def secret() -> str:
    value = os.getenv("JWT_SECRET") or ("" if production() else EPHEMERAL_KEY)
    if len(value.encode()) < 32:
        raise RuntimeError("JWT_SECRET must have at least 32 bytes")
    return value


def secure_cookies() -> bool:
    return production() or os.getenv("COOKIE_SECURE") == "1"


def web_write(request: Request) -> bool:
    return request.headers.get("x-nutrimate-client") == "web" and request.headers.get("sec-fetch-site") != "cross-site"


async def rate_limit(request: Request):
    global _last_cleaned
    now = time.monotonic()
    if now - _last_cleaned >= 60:
        for key in [key for key, entries in _seen.items() if not entries or entries[-1] <= now - 60]:
            del _seen[key]
        _last_cleaned = now
    peer = request.client.host if request.client else "unknown"
    route = request.scope.get("route")
    key = (peer, getattr(route, "path", request.url.path))
    entries = _seen.setdefault(key, deque())
    while entries and entries[0] <= now - 60:
        entries.popleft()
    if len(entries) >= 8:
        raise HTTPException(429, "Vui lòng thử lại sau một phút", headers={"Retry-After": "60"})
    entries.append(now)


def no_session() -> HTTPException:
    return HTTPException(401, "Vui lòng đăng nhập lại", headers={"WWW-Authenticate": "Bearer"})


def hash_password_sync(value: str) -> str:
    return PASSWORD_HASHER.hash(value)


async def hash_password(value: str) -> str:
    return await asyncio.to_thread(hash_password_sync, value)


def verify_password_sync(encoded: str, value: str) -> bool:
    try:
        if encoded.startswith("$argon2"):
            return PASSWORD_HASHER.verify(encoded, value)
        if encoded.startswith("bcrypt-sha384:"):
            candidate = base64.b64encode(hashlib.sha384(value.encode()).digest())
            encoded = encoded.removeprefix("bcrypt-sha384:")
        else:
            candidate = value.encode()
            if len(candidate) > 72:
                return False
        return bcrypt.checkpw(candidate, encoded.encode())
    except (Argon2Error, ValueError):
        return False


async def verify_password(encoded: str, value: str) -> bool:
    return await asyncio.to_thread(verify_password_sync, encoded or DUMMY_HASH, value)


def validate_email(value: str) -> str:
    normalized = value.strip().lower()
    if not re.fullmatch(r"[^ @\s]+@[^ @\s]+\.[^ @\s]+", normalized) or len(normalized) > 254:
        raise ValueError("Email không hợp lệ.")
    return normalized


class EmailInput(BaseModel):
    email: str

    _validate_email = field_validator("email")(validate_email)


class Credentials(EmailInput):
    password: str = Field(min_length=10, max_length=128)
    client: str = Field(default="web", pattern=r"^(web|mobile)$")
    device: str = Field(default="Web", min_length=1, max_length=100)


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)


class PasswordReset(BaseModel):
    token: str = Field(min_length=20, max_length=128)
    new_password: str = Field(min_length=10, max_length=128)


class PushRegistration(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(max_length=512, pattern=r"^(?:(?:Expo|Exponent)PushToken\[[^\s\[\]]+\]|FCM:[A-Za-z0-9_:-]{20,500})$")


def get_auth_token(request: Request) -> tuple[str | None, bool]:
    authorization = request.headers.get("authorization")
    if authorization:
        match = re.fullmatch(r"Bearer ([^\s]+)", authorization, re.IGNORECASE)
        return (match.group(1), True) if match else (None, True)
    return request.cookies.get(SESSION), False


async def identify(request: Request, db: Db):
    value, _ = get_auth_token(request)
    if not value or len(value) > 2048:
        return None
    condition = ""
    params = {"digest": digest(value), "now": stamp()}
    if not re.fullmatch(r"[A-Za-z0-9_-]{43}", value):
        try:
            claims = jwt.decode(value, secret(), algorithms=["HS256"], audience=AUDIENCE, issuer=ISSUER,
                                options={"require": ["iat", "exp", "sub", "sid"]})
        except jwt.InvalidTokenError:
            return None
        subject, session = claims["sub"], claims["sid"]
        if not isinstance(subject, str) or not isinstance(session, str):
            return None
        condition = " AND s.id = :session AND s.user_id = :subject"
        params.update(subject=subject, session=session)
    return await db.fetch_one(
        "SELECT u.id, u.email, u.role, u.created, u.email_verified_at, u.email_verification_required, "
        "s.id AS session_id, s.last_seen FROM sessions s JOIN users u ON u.id = s.user_id "
        "WHERE s.digest = :digest AND s.revoked IS NULL AND s.expires > :now "
        "AND u.is_active = 1 AND u.email_verification_required = 0" + condition,
        params,
    )


async def current_user(request: Request, db: Db = Depends(get_db, scope='function')):
    value, bearer = get_auth_token(request)
    if value and not bearer and request.method not in SAFE_METHODS and not web_write(request):
        raise HTTPException(403, "Thiếu xác nhận yêu cầu từ web")
    user = await identify(request, db)
    if not user:
        raise no_session()
    cutoff = stamp(datetime.now(UTC) - timedelta(minutes=1))
    if not user["last_seen"] or str(user["last_seen"]) < cutoff:
        await db.execute(
            "UPDATE sessions SET last_seen = :now WHERE id = :id AND revoked IS NULL "
            "AND (last_seen IS NULL OR last_seen < :cutoff)",
            {"now": stamp(), "id": user["session_id"], "cutoff": cutoff},
        )
        await db.session.commit()
    return user


async def require_admin(user=Depends(current_user)):
    if user.get("role") != "admin":
        raise HTTPException(403, "Bạn không có quyền quản trị.")
    return user


async def create_session(db: Db, user: dict, device: str):
    if not user.get("is_active"):
        raise HTTPException(403, "Tài khoản đã bị vô hiệu hóa. Vui lòng liên hệ quản trị viên.")
    if user.get("email_verification_required"):
        raise HTTPException(403, "Gmail chưa được xác thực. Hãy nhập mã gửi tới Gmail trước khi đăng nhập.")
    now = datetime.now(UTC)
    session_id, refresh = uid(), opaque_token()
    value = jwt.encode({"sid": session_id, "sub": user["id"], "aud": AUDIENCE, "iss": ISSUER,
                        "iat": int(now.timestamp()), "exp": int((now + LIFETIME).timestamp())},
                       secret(), algorithm="HS256")
    await db.execute(
        "INSERT INTO sessions (id, user_id, digest, refresh_token_hash, device, created, expires) "
        "VALUES (:id, :user_id, :digest, :refresh, :device, :created, :expires)",
        {"id": session_id, "user_id": user["id"], "digest": digest(value), "refresh": digest(refresh),
         "device": device, "created": stamp(now), "expires": stamp(now + LIFETIME)},
    )
    return {"id": user["id"], "session_id": session_id, "email": user["email"], "role": user["role"],
            "token": value, "refresh_token": refresh}


def deliver_session(response: Response, session: dict, client: str):
    if client == "mobile":
        return session
    options = {"max_age": int(LIFETIME.total_seconds()), "httponly": True, "secure": secure_cookies(), "samesite": "lax"}
    response.set_cookie(SESSION, session["token"], path="/", **options)
    response.set_cookie(REFRESH, session["refresh_token"], path="/api/auth", **options)
    return {key: val for key, val in session.items() if key not in ("token", "refresh_token")}


def clear_cookies(response: Response):
    options = {"httponly": True, "secure": secure_cookies(), "samesite": "lax"}
    response.delete_cookie(SESSION, path="/", **options)
    response.delete_cookie(REFRESH, path="/api/auth", **options)


async def revoke_sessions(db, owner, except_id=None):
    await db.execute(
        "UPDATE sessions SET revoked = :now WHERE user_id = :owner AND revoked IS NULL"
        + (" AND id <> :except_id" if except_id else ""),
        {"now": stamp(), "owner": owner, "except_id": except_id},
    )


@router.post("/login", dependencies=[Depends(rate_limit)])
async def login(body: Credentials, request: Request, response: Response, db: Db = Depends(get_db, scope='function')):
    if body.client == "web" and request.headers.get("sec-fetch-site") == "cross-site":
        raise HTTPException(403, "Thiếu xác nhận yêu cầu từ web")
    user = await db.fetch_one("SELECT * FROM users WHERE email = :email", {"email": body.email})
    if not await verify_password(user["password"] if user else DUMMY_HASH, body.password) or not user:
        raise HTTPException(401, "Email hoặc mật khẩu không đúng")
    locked = await lock_user(db, user["id"])
    if not locked or locked["password"] != user["password"]:
        raise HTTPException(401, "Email hoặc mật khẩu không đúng")
    return deliver_session(response, await create_session(db, locked, body.device), body.client)


@router.get("/me")
async def me(user=Depends(current_user)):
    return {
        "id": user["id"], "email": user["email"], "role": user["role"], "created": user["created"],
        "email_verified_at": user["email_verified_at"],
        "email_verification_required": int(user["email_verification_required"]), "timezone": ZONE,
    }


@router.get("/sessions")
async def sessions(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    rows = await db.fetch_all(
        "SELECT id, device, created, COALESCE(last_seen, created) AS last_seen FROM sessions "
        "WHERE user_id = :id AND revoked IS NULL AND expires > :now ORDER BY created DESC",
        {"id": user["id"], "now": stamp()},
    )
    return [{**row, "current": row["id"] == user["session_id"]} for row in rows]


@router.delete("/sessions/{session_id}", status_code=204)
async def revoke(session_id: str, response: Response, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    row = await db.fetch_one("SELECT id FROM sessions WHERE id = :id AND user_id = :owner",
                             {"id": session_id, "owner": user["id"]})
    if not row:
        raise HTTPException(403, "Không có quyền thực hiện thao tác này")
    await db.execute("UPDATE sessions SET revoked = :now WHERE id = :id AND revoked IS NULL",
                     {"now": stamp(), "id": session_id})
    if session_id == user["session_id"]:
        clear_cookies(response)


@router.post("/logout", status_code=204)
async def logout(response: Response, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await db.execute("UPDATE sessions SET revoked = :now WHERE id = :id AND revoked IS NULL",
                     {"now": stamp(), "id": user["session_id"]})
    clear_cookies(response)


@router.post("/password/change", status_code=204)
@router.put("/password/change", status_code=204)
async def change_password(body: PasswordChange, request: Request, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    account = await db.fetch_one("SELECT password FROM users WHERE id = :id", {"id": user["id"]})
    if not account or not await verify_password(account["password"], body.current_password):
        raise HTTPException(400, "Mật khẩu hiện tại không đúng")
    if body.new_password == body.current_password:
        raise HTTPException(400, "Mật khẩu mới phải khác mật khẩu hiện tại")
    hashed = await hash_password(body.new_password)
    await lock_user(db, user["id"])
    if not await identify(request, db):
        raise no_session()
    count = await db.execute("UPDATE users SET password = :password, revision = revision + 1 "
                             "WHERE id = :id AND password = :previous",
                             {"id": user["id"], "password": hashed, "previous": account["password"]})
    if not count:
        raise HTTPException(409, "Mật khẩu vừa thay đổi. Vui lòng thử lại.")
    await revoke_sessions(db, user["id"], except_id=user["session_id"])


@router.post("/password/reset/request", status_code=202, dependencies=[Depends(rate_limit)])
async def request_password_reset(body: EmailInput, tasks: BackgroundTasks, db: Db = Depends(get_db, scope='function')):
    from .email import send_reset_email

    user = await db.fetch_one("SELECT id FROM users WHERE email = :email", {"email": body.email})
    if user:
        await lock_user(db, user["id"])
        value, now = opaque_token(), datetime.now(UTC)
        await db.execute("UPDATE passwordresetrequests SET expires = :now WHERE user_id = :owner AND used IS NULL",
                         {"owner": user["id"], "now": stamp(now)})
        await db.execute(
            "INSERT INTO passwordresetrequests (id, user_id, token_hash, expires) VALUES (:id, :owner, :token, :expires)",
            {"id": uid(), "owner": user["id"], "token": digest(value), "expires": stamp(now + timedelta(minutes=30))},
        )
        await db.session.commit()
        tasks.add_task(send_reset_email, body.email, value)
    return {"message": "Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi."}


@router.post("/password/reset/confirm", status_code=204, dependencies=[Depends(rate_limit)])
async def confirm_password_reset(body: PasswordReset, db: Db = Depends(get_db, scope='function')):
    token_hash = digest(body.token)
    reset = await db.fetch_one("SELECT user_id FROM passwordresetrequests WHERE token_hash = :hash "
                               "AND used IS NULL AND expires > :now", {"hash": token_hash, "now": stamp()})
    invalid = HTTPException(400, "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn")
    if not reset:
        raise invalid
    hashed = await hash_password(body.new_password)
    owner = reset["user_id"]
    await lock_user(db, owner)
    claimed = await db.execute("UPDATE passwordresetrequests SET used = :now WHERE token_hash = :hash "
                               "AND used IS NULL AND expires > :now", {"hash": token_hash, "now": stamp()})
    if not claimed:
        raise invalid
    await db.execute("UPDATE emailverifications SET pending_password = :password WHERE user_id = :id AND used_at IS NULL",
                     {"id": owner, "password": hashed})
    await db.execute("UPDATE users SET password = :password, revision = revision + 1 WHERE id = :id",
                     {"id": owner, "password": hashed})
    await revoke_sessions(db, owner)


@router.get("/push-device")
async def push_status(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    enabled = await db.scalar("SELECT COUNT(*) FROM pushdevices WHERE session_id = :id", {"id": user["session_id"]})
    return {"enabled": bool(enabled)}


@router.put("/push-device")
async def register_push(body: PushRegistration, request: Request, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    if body.token.startswith("FCM:") and (os.getenv("PUSH_PROVIDER") not in ("fcm", "both")
                                          or not re.fullmatch(r"[a-z][a-z0-9-]{4,29}", os.getenv("FCM_PROJECT_ID", ""))):
        raise HTTPException(503, "Máy chủ chưa cấu hình thông báo FCM")
    await lock_user(db, user["id"])
    if not await identify(request, db):
        raise no_session()
    params = {"id": user["session_id"], "token": body.token, "hash": digest(body.token)}
    await db.execute("DELETE FROM pushdevices WHERE session_id = :id OR token_hash = :hash", params)
    await db.execute("INSERT INTO pushdevices (session_id, token_hash, token) VALUES (:id, :hash, :token)", params)
    return {"enabled": True}


@router.delete("/push-device", status_code=204)
async def delete_push(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await db.execute("DELETE FROM pushdevices WHERE session_id = :id", {"id": user["session_id"]})
