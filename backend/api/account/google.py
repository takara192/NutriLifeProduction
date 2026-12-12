import asyncio
import base64
from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import os
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy.exc import IntegrityError

from ..db import Db, get_db
from .auth import (create_session, current_user, deliver_session, hash_password, identify, rate_limit,
                   revoke_sessions, secure_cookies, validate_email, web_write)
from .common import digest, opaque_token, stamp, uid
from .email import lock_email

PREFIX = "/api/auth/google"
COOKIE = "nutrimate_google"
router = APIRouter(prefix=PREFIX, tags=["account"])
JWKS = jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", timeout=8)


class Begin(BaseModel):
    model_config = ConfigDict(extra="forbid")
    client: str = Field(pattern=r"^(web|mobile)$")
    device: str = Field(default="Google Web", min_length=1, max_length=100)
    handoff_challenge: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{43}$")


class Exchange(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=40, max_length=128)
    verifier: str = Field(min_length=43, max_length=128, pattern=r"^[A-Za-z0-9._~-]+$")


def challenge(value):
    return base64.urlsafe_b64encode(hashlib.sha256(value.encode()).digest()).rstrip(b"=").decode()


def same(left, right):
    return bool(left and right and hmac.compare_digest(left, right))


def configured_url(url):
    parsed = urlsplit(url)
    if (not parsed.hostname or parsed.username or parsed.password or parsed.fragment
            or (parsed.scheme != "https" and not (parsed.scheme == "http" and parsed.hostname in ("localhost", "127.0.0.1")))):
        raise ValueError("invalid OAuth endpoint")
    return parsed


def settings(require=True):
    try:
        client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
        client_secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
        callback = configured_url(os.getenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/auth/google/callback"))
        web = configured_url(os.getenv("GOOGLE_WEB_RETURN_URL", "http://localhost:5173/account"))
        if callback.path != PREFIX + "/callback" or callback.query:
            raise ValueError("invalid callback path")
    except ValueError:
        raise HTTPException(503, "Cấu hình địa chỉ đăng nhập Google chưa hợp lệ") from None
    if require and not (client_id and client_secret):
        raise HTTPException(503, "Đăng nhập Google chưa được cấu hình")
    return client_id, client_secret, callback, web


def cookie_options(callback):
    return {"path": PREFIX, "httponly": True, "samesite": "lax",
            "secure": secure_cookies() or callback.scheme == "https"}


def auth_url(attempt, state, config):
    client_id, _, callback, _ = config
    params = {"client_id": client_id, "redirect_uri": callback.geturl(), "response_type": "code",
              "scope": "openid email", "state": state, "nonce": attempt["nonce"],
              "code_challenge": challenge(attempt["verifier"]), "code_challenge_method": "S256",
              "prompt": "select_account"}
    return "https://accounts.google.com/o/oauth2/v2/auth?" + urlencode(params)


def finish(config, attempt, *, error=None, code=None):
    _, _, callback, web = config
    if attempt and attempt["client"] == "mobile":
        return_url = "nutrimate://oauth/google?" + urlencode({"error": error} if error else {"code": code})
    else:
        params = dict(parse_qsl(web.query))
        params.update({"google_error": error} if error else {"google": "success"})
        if attempt and attempt["link_session_id"]:
            params["google_intent"] = "link"
        return_url = urlunsplit(web._replace(query=urlencode(params)))
    response = RedirectResponse(return_url, status_code=303)
    response.delete_cookie(COOKIE, **cookie_options(callback))
    return response


async def begin(body, request, response, db, link_session_id=None):
    config = settings()
    callback = config[2]
    if body.client == "web":
        if not web_write(request):
            raise HTTPException(403, "Thiếu xác nhận yêu cầu từ web")
        if request.url.hostname != callback.hostname:
            raise HTTPException(400, f"Hãy mở {callback.scheme}://{callback.netloc} để đăng nhập Google")
    elif not body.handoff_challenge:
        raise HTTPException(422, "Ứng dụng cần mã PKCE để đăng nhập Google")
    if link_session_id and body.client != "web":
        raise HTTPException(400, "Hãy liên kết Google từ trang Bảo mật trên web")
    state, nonce = opaque_token(), opaque_token()
    browser = opaque_token() if body.client == "web" else None
    now = datetime.now(UTC)
    attempt = {"state_hash": digest(state), "browser_hash": digest(browser) if browser else None,
               "nonce": nonce, "verifier": opaque_token() + opaque_token()[:21],
               "client": body.client, "device": body.device, "handoff_challenge": body.handoff_challenge,
               "link_session_id": link_session_id, "expires": stamp(now + timedelta(minutes=10))}
    await db.execute("DELETE FROM googleattempts WHERE expires <= :now", {"now": stamp(now)})
    await db.execute("DELETE FROM googlehandoffs WHERE expires <= :now", {"now": stamp(now)})
    await db.execute(
        "INSERT INTO googleattempts (state_hash, browser_hash, nonce, verifier, client, device, handoff_challenge, "
        "link_session_id, expires) VALUES (:state_hash, :browser_hash, :nonce, :verifier, :client, :device, "
        ":handoff_challenge, :link_session_id, :expires)", attempt,
    )
    if browser:
        response.set_cookie(COOKIE, browser, max_age=600, **cookie_options(callback))
        url = auth_url(attempt, state, config)
    else:
        url = urlunsplit(callback._replace(path=PREFIX + "/authorize", query=urlencode({"state": state})))
    return {"authorization_url": url}


@router.get("/config")
async def google_config():
    try:
        client, secret_key, callback, _ = settings(require=False)
        return {"enabled": bool(client and secret_key), "callback_uri": callback.geturl()}
    except HTTPException:
        return {"enabled": False, "callback_uri": None}


@router.get("/status")
async def google_status(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    identity = await db.fetch_one("SELECT email FROM googleidentities WHERE user_id = :id", {"id": user["id"]})
    return {"linked": bool(identity), "email": identity["email"] if identity else None}


@router.post("/start", dependencies=[Depends(rate_limit)])
async def google_start(body: Begin, request: Request, response: Response, db: Db = Depends(get_db, scope='function')):
    return await begin(body, request, response, db)


@router.post("/link/start", dependencies=[Depends(rate_limit)])
async def google_link(body: Begin, request: Request, response: Response, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await begin(body, request, response, db, user["session_id"])


@router.get("/authorize")
async def authorize(state: str = Query(min_length=40, max_length=128), db: Db = Depends(get_db, scope='function')):
    config = settings()
    key, browser = digest(state), opaque_token()
    attempt = await db.fetch_one("SELECT * FROM googleattempts WHERE state_hash = :key AND client = 'mobile'",
                                 {"key": key})
    if not attempt:
        raise HTTPException(400, "Yêu cầu đăng nhập không hợp lệ hoặc đã hết hạn")
    claimed = await db.execute("UPDATE googleattempts SET browser_hash = :browser WHERE state_hash = :key "
                               "AND browser_hash IS NULL AND used IS NULL AND expires > :now",
                               {"browser": digest(browser), "key": key, "now": stamp()})
    if not claimed:
        raise HTTPException(400, "Yêu cầu đăng nhập đã được mở hoặc hết hạn. Hãy bắt đầu lại")
    response = RedirectResponse(auth_url(attempt, state, config), status_code=303)
    response.set_cookie(COOKIE, browser, max_age=600, **cookie_options(config[2]))
    return response


def validate_claims(token, nonce, client_id):
    public_key = JWKS.get_signing_key_from_jwt(token).key
    data = jwt.decode(token, public_key, algorithms=["RS256"], audience=client_id,
                      issuer=("https://accounts.google.com", "accounts.google.com"),
                      options={"require": ["exp", "iat", "sub", "aud", "iss"]})
    subject = data["sub"]
    if (data.get("email_verified") is not True or not isinstance(data.get("nonce"), str)
            or not same(data["nonce"], nonce) or not isinstance(subject, str) or not 0 < len(subject) <= 255
            or data.get("azp", client_id) != client_id):
        raise ValueError("Invalid identity")
    return subject, validate_email(data["email"])


async def exchange_claims(code, attempt, config):
    client_id, secret_key, callback, _ = config
    async with httpx.AsyncClient(timeout=10) as client:
        result = await client.post("https://oauth2.googleapis.com/token",
                                   data={"client_id": client_id, "client_secret": secret_key, "code": code,
                                         "redirect_uri": callback.geturl(), "code_verifier": attempt["verifier"],
                                         "grant_type": "authorization_code"})
        result.raise_for_status()
    return await asyncio.to_thread(validate_claims, result.json()["id_token"], attempt["nonce"], client_id)


async def accept_identity(db, request, attempt, subject, email):
    # Lock the account by email before inspecting the identity. Registration takes the same lock.
    user = await lock_email(db, email)
    identity = await db.fetch_one("SELECT user_id, email FROM googleidentities WHERE subject = :subject",
                                  {"subject": subject})
    if attempt["link_session_id"]:
        signed = await identify(request, db)
        if not signed or signed["session_id"] != attempt["link_session_id"]:
            raise HTTPException(401, "verification_failed")
        if not user or user["id"] != signed["id"] or (identity and identity["user_id"] != user["id"]):
            raise HTTPException(409, "email_mismatch")
        other = await db.fetch_one("SELECT subject FROM googleidentities WHERE user_id = :id", {"id": user["id"]})
        if other and other["subject"] != subject:
            raise HTTPException(409, "already_linked")
    elif identity:
        if not user or user["id"] != identity["user_id"]:
            raise HTTPException(409, "email_mismatch")
    else:
        if not email.endswith("@gmail.com"):
            raise HTTPException(400, "gmail_required")
        if user and (not user["email_verification_required"] or user["email_verified_at"]):
            raise HTTPException(409, "link_required")
        password = await hash_password(opaque_token())
        if user:
            await db.execute("UPDATE users SET password = :password, revision = revision + 1 WHERE id = :id",
                             {"password": password, "id": user["id"]})
            await revoke_sessions(db, user["id"])
            await db.execute("UPDATE passwordresetrequests SET expires = :now WHERE user_id = :id AND used IS NULL",
                             {"now": stamp(), "id": user["id"]})
        else:
            user = {"id": uid(), "email": email, "role": "member", "is_active": True}
            await db.execute(
                "INSERT INTO users (id, email, password, created, role, is_active, email_verification_required) "
                "VALUES (:id, :email, :password, :created, 'member', 1, 0)",
                {**user, "password": password, "created": stamp()},
            )
    if not user.get("is_active"):
        raise HTTPException(403, "verification_failed")
    await db.execute("UPDATE users SET email_verified_at = COALESCE(email_verified_at, :now), "
                     "email_verification_required = 0 WHERE id = :id", {"id": user["id"], "now": stamp()})
    await db.execute("UPDATE emailverifications SET used_at = :now, code_hash = NULL, pending_password = NULL "
                     "WHERE user_id = :id", {"id": user["id"], "now": stamp()})
    if not identity:
        await db.execute("INSERT INTO googleidentities (subject, user_id, email) VALUES (:subject, :id, :email)",
                         {"subject": subject, "id": user["id"], "email": email})
    return {**user, "email_verification_required": False}


@router.get("/callback")
async def callback(request: Request, state: str = Query(default="", max_length=128),
                   code: str = Query(default="", max_length=4096), error: str = Query(default="", max_length=100),
                   db: Db = Depends(get_db, scope='function')):
    config = settings()
    attempt = await db.fetch_one("SELECT * FROM googleattempts WHERE state_hash = :key", {"key": digest(state)})
    browser = request.cookies.get(COOKIE)
    if not attempt or not browser or not same(attempt["browser_hash"], digest(browser)):
        return finish(config, attempt, error="invalid_state")
    claimed = await db.execute("UPDATE googleattempts SET used = :now WHERE state_hash = :key "
                               "AND used IS NULL AND expires > :now", {"key": digest(state), "now": stamp()})
    if not claimed:
        return finish(config, attempt, error="invalid_state")
    await db.session.commit()
    if error or not code:
        return finish(config, attempt, error="cancelled")
    try:
        subject, email = await exchange_claims(code, attempt, config)
        user = await accept_identity(db, request, attempt, subject, email)
        if attempt["client"] == "web":
            session = await create_session(db, user, attempt["device"])
            response = finish(config, attempt)
            deliver_session(response, session, "web")
        else:
            handoff = opaque_token()
            await db.execute("INSERT INTO googlehandoffs (code_hash, user_id, challenge, device, expires) "
                             "VALUES (:hash, :id, :challenge, :device, :expires)",
                             {"hash": digest(handoff), "id": user["id"], "challenge": attempt["handoff_challenge"],
                              "device": attempt["device"], "expires": stamp(datetime.now(UTC) + timedelta(minutes=1))})
            response = finish(config, attempt, code=handoff)
        await db.session.commit()
        return response
    except HTTPException as failure:
        await db.session.rollback()
        code = failure.detail if failure.detail in ("email_mismatch", "already_linked", "link_required", "gmail_required") else "verification_failed"
        return finish(config, attempt, error=code)
    except (jwt.PyJWTError, httpx.HTTPError, ValueError, KeyError, TypeError, IntegrityError):
        await db.session.rollback()
        return finish(config, attempt, error="verification_failed")


@router.post("/exchange", dependencies=[Depends(rate_limit)])
async def exchange(body: Exchange, db: Db = Depends(get_db, scope='function')):
    code_hash = digest(body.code)
    row = await db.fetch_one("SELECT * FROM googlehandoffs WHERE code_hash = :hash", {"hash": code_hash})
    invalid = HTTPException(400, "Mã đăng nhập không hợp lệ hoặc đã hết hạn. Hãy bắt đầu lại")
    if not row or not same(row["challenge"], challenge(body.verifier)):
        raise invalid
    user = await db.fetch_one("SELECT * FROM users WITH (UPDLOCK, HOLDLOCK) WHERE id = :id", {"id": row["user_id"]})
    if not user:
        raise invalid
    claimed = await db.execute("UPDATE googlehandoffs SET used = :now WHERE code_hash = :hash "
                               "AND used IS NULL AND expires > :now", {"hash": code_hash, "now": stamp()})
    if not claimed:
        raise invalid
    return await create_session(db, user, row["device"])
