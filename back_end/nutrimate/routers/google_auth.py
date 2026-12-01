"""Google OIDC code flow, browser binding, and PKCE-protected native handoff."""
import base64
import hashlib
import hmac
import os
import secrets
from datetime import timedelta
from urllib.parse import urlencode, urlsplit

import httpx
import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, ConfigDict, EmailStr, Field, TypeAdapter
from sqlalchemy import delete, select, update
from sqlalchemy.exc import IntegrityError

from ..auth import digest, hash_password
from ..db import GoogleAttempt, GoogleHandoff, GoogleIdentity, Session, User, now, stamp, uid
from ..dependencies import current, database
from .auth import issue_session

router = APIRouter(prefix="/auth/google", tags=["A1 Google"])
COOKIE = "nutrimate_google"
COOKIE_PATH = "/api/auth/google"
AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
TOKEN_URL = "https://oauth2.googleapis.com/token"
NATIVE_RETURN = "nutrimate://oauth/google"
JWKS = jwt.PyJWKClient("https://www.googleapis.com/oauth2/v3/certs", timeout=8)


def challenge(verifier):
    return base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).rstrip(b"=").decode()


def settings():
    client_id = os.getenv("GOOGLE_CLIENT_ID", "").strip()
    secret = os.getenv("GOOGLE_CLIENT_SECRET", "").strip()
    callback = os.getenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/auth/google/callback").strip()
    web = os.getenv("GOOGLE_WEB_RETURN_URL", "http://localhost:8000/").strip()
    for value in (callback, web):
        url = urlsplit(value)
        if (url.username or url.password or not url.hostname or url.fragment or
                (url.scheme != "https" and not (url.scheme == "http" and url.hostname in {"localhost", "127.0.0.1"}))):
            raise HTTPException(503, "Cấu hình địa chỉ đăng nhập Google chưa hợp lệ")
    if urlsplit(callback).path != COOKIE_PATH + "/callback" or urlsplit(callback).query:
        raise HTTPException(503, "Cấu hình địa chỉ chuyển hướng Google chưa hợp lệ")
    return client_id, secret, callback, web


def configured():
    values = settings()
    if not values[0] or not values[1]:
        raise HTTPException(503, "Đăng nhập Google chưa được cấu hình")
    return values


def bind_cookie(response, value, callback):
    response.set_cookie(COOKIE, value, max_age=600, httponly=True, samesite="lax", path=COOKIE_PATH,
                        secure=os.getenv("COOKIE_SECURE") == "1" or urlsplit(callback).scheme == "https")


class StartInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    client: str = Field(pattern="^(web|mobile)$")
    device: str = Field(default="Google Web", min_length=1, max_length=100)
    handoff_challenge: str | None = Field(default=None, pattern=r"^[A-Za-z0-9_-]{43}$")


class ExchangeInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    code: str = Field(min_length=40, max_length=128)
    verifier: str = Field(min_length=43, max_length=128, pattern=r"^[A-Za-z0-9._~-]+$")


@router.get("/config")
def config():
    try:
        client_id, secret, callback, _ = settings()
        return {"enabled": bool(client_id and secret), "callback_uri": callback}
    except HTTPException:
        return {"enabled": False, "callback_uri": None}


@router.get("/status")
def identity_status(session=Depends(current), db=Depends(database)):
    identity = db.scalar(select(GoogleIdentity).where(GoogleIdentity.user_id == session.user_id))
    return {"linked": identity is not None, "email": identity.email if identity else None}


def authorization_url(attempt, state):
    client_id, _, callback, _ = configured()
    return AUTH_URL + "?" + urlencode({"client_id": client_id, "redirect_uri": callback,
        "response_type": "code", "scope": "openid email", "state": state, "nonce": attempt.nonce,
        "code_challenge": challenge(attempt.verifier), "code_challenge_method": "S256", "prompt": "select_account"})


def begin(data, request, response, db, link_session=None):
    _, _, callback, _ = configured()
    if data.client == "web":
        if request.headers.get("x-nutrimate-client") != "web":
            raise HTTPException(403, "Thiếu xác nhận yêu cầu từ web")
        if request.url.hostname != urlsplit(callback).hostname:
            raise HTTPException(400, "Hãy mở " + callback.split(COOKIE_PATH)[0] + " để đăng nhập Google")
    elif not data.handoff_challenge:
        raise HTTPException(422, "Ứng dụng cần mã PKCE để đăng nhập Google")
    if link_session and data.client != "web":
        raise HTTPException(400, "Hãy liên kết Google từ trang Bảo mật trên web")
    state = secrets.token_urlsafe(32)
    db.execute(delete(GoogleAttempt).where(GoogleAttempt.expires <= stamp()))
    db.execute(delete(GoogleHandoff).where(GoogleHandoff.expires <= stamp()))
    browser = secrets.token_urlsafe(32) if data.client == "web" else None
    attempt = GoogleAttempt(state_hash=digest(state), browser_hash=digest(browser) if browser else None,
        nonce=secrets.token_urlsafe(32), verifier=secrets.token_urlsafe(48), client=data.client,
        device=data.device, handoff_challenge=data.handoff_challenge,
        link_session_id=link_session.id if link_session else None, expires=stamp(now() + timedelta(minutes=10)))
    db.add(attempt)
    db.commit()
    if browser:
        bind_cookie(response, browser, callback)
        return {"authorization_url": authorization_url(attempt, state)}
    origin = callback.rsplit(COOKIE_PATH, 1)[0]
    return {"authorization_url": origin + COOKIE_PATH + "/authorize?" + urlencode({"state": state})}


@router.post("/start")
def start(data: StartInput, request: Request, response: Response, db=Depends(database)):
    return begin(data, request, response, db)


@router.post("/link/start")
def start_link(data: StartInput, request: Request, response: Response,
               session=Depends(current), db=Depends(database)):
    return begin(data, request, response, db, session)


@router.get("/authorize")
def authorize(state: str = Query(min_length=40, max_length=128), db=Depends(database)):
    _, _, callback, _ = configured()
    attempt = db.get(GoogleAttempt, digest(state))
    if not attempt or attempt.client != "mobile" or attempt.used or attempt.expires <= stamp():
        raise HTTPException(400, "Yêu cầu đăng nhập không hợp lệ hoặc đã hết hạn")
    browser = secrets.token_urlsafe(32)
    claim = db.execute(update(GoogleAttempt).where(GoogleAttempt.state_hash == digest(state),
        GoogleAttempt.browser_hash.is_(None), GoogleAttempt.used.is_(None)).values(browser_hash=digest(browser)))
    if claim.rowcount != 1:
        db.rollback()
        raise HTTPException(400, "Yêu cầu đăng nhập đã được mở. Hãy bắt đầu lại")
    db.commit()
    response = RedirectResponse(authorization_url(attempt, state), status_code=303)
    bind_cookie(response, browser, callback)
    return response


def google_claims(code, attempt):
    client_id, secret, callback, _ = configured()
    try:
        response = httpx.post(TOKEN_URL, data={"client_id": client_id, "client_secret": secret,
            "redirect_uri": callback, "code": code, "code_verifier": attempt.verifier,
            "grant_type": "authorization_code"}, timeout=10)
        response.raise_for_status()
        token = response.json()["id_token"]
        key = JWKS.get_signing_key_from_jwt(token)
        claims = jwt.decode(token, key.key, algorithms=["RS256"], audience=client_id,
            issuer=["https://accounts.google.com", "accounts.google.com"], leeway=30,
            options={"require": ["exp", "iat", "iss", "aud", "sub", "nonce", "email", "email_verified"]})
        if (not isinstance(claims["nonce"], str) or not hmac.compare_digest(claims["nonce"], attempt.nonce)
                or claims["email_verified"] is not True or not isinstance(claims["sub"], str)
                or not 1 <= len(claims["sub"]) <= 255 or claims.get("azp", client_id) != client_id):
            raise ValueError("Invalid identity claims")
        claims["email"] = str(TypeAdapter(EmailStr).validate_python(claims["email"])).strip().lower()
        return claims
    except (httpx.HTTPError, jwt.PyJWTError, ValueError, KeyError, TypeError):
        raise HTTPException(400, "Không thể xác minh tài khoản Google. Hãy thử lại")


def identify(db, claims, attempt, request):
    identity = db.get(GoogleIdentity, claims["sub"])
    existing_email = db.scalar(select(User).where(User.email == claims["email"]))
    if attempt.link_session_id:
        target_session = db.get(Session, attempt.link_session_id)
        # A link must return to the same still-authenticated browser session.
        if (not target_session or target_session.revoked or target_session.expires <= stamp()
                or not request.state.auth_token or digest(request.state.auth_token) != target_session.digest):
            raise HTTPException(401, "Phiên liên kết đã kết thúc")
        user = db.get(User, target_session.user_id)
        if user.email != claims["email"] or (identity and identity.user_id != user.id):
            raise HTTPException(409, "email_mismatch")
        other = db.scalar(select(GoogleIdentity).where(GoogleIdentity.user_id == user.id))
        if other and other.subject != claims["sub"]:
            raise HTTPException(409, "already_linked")
    elif identity:
        user = db.get(User, identity.user_id)
    elif existing_email:
        raise HTTPException(409, "Đăng nhập bằng mật khẩu rồi liên kết Google trong Bảo mật")
    else:
        user = User(id=uid(), email=claims["email"], password=hash_password(secrets.token_urlsafe(48)))
        db.add(user)
        db.flush()
    if identity is None:
        db.add(GoogleIdentity(subject=claims["sub"], user_id=user.id, email=claims["email"]))
    else:
        identity.email = claims["email"]
    return user


def finish(attempt, error=None, code=None):
    web = settings()[3]
    if attempt and attempt.client == "mobile":
        target = NATIVE_RETURN + "?" + urlencode({"error": error} if error else {"code": code})
    else:
        values = {"google_error": error} if error else {"google": "success"}
        if attempt and attempt.link_session_id:
            values["google_intent"] = "link"
        target = web + ("&" if "?" in web else "?") + urlencode(values)
    response = RedirectResponse(target, status_code=303)
    response.delete_cookie(COOKIE, path=COOKIE_PATH)
    return response


@router.get("/callback", include_in_schema=False)
def callback(request: Request, state: str = Query(default="", max_length=128),
             code: str = Query(default="", max_length=4096), error: str = Query(default="", max_length=100),
             db=Depends(database)):
    configured()
    attempt = db.get(GoogleAttempt, digest(state)) if state else None
    browser = request.cookies.get(COOKIE, "")
    if (not attempt or attempt.used or attempt.expires <= stamp() or not browser or not attempt.browser_hash
            or not hmac.compare_digest(attempt.browser_hash, digest(browser))):
        return finish(attempt, "invalid_state")
    claimed = db.execute(update(GoogleAttempt).where(GoogleAttempt.state_hash == digest(state),
        GoogleAttempt.used.is_(None), GoogleAttempt.expires > stamp()).values(used=stamp()))
    db.commit()  # one-use even on denial, network error or invalid provider response
    if claimed.rowcount != 1:
        return finish(attempt, "invalid_state")
    if error or not code:
        return finish(attempt, "cancelled")
    try:
        claims = google_claims(code, attempt)
        user = identify(db, claims, attempt, request)
        if attempt.client == "mobile":
            handoff = secrets.token_urlsafe(32)
            db.add(GoogleHandoff(code_hash=digest(handoff), user_id=user.id,
                challenge=attempt.handoff_challenge, device=attempt.device,
                expires=stamp(now() + timedelta(seconds=60))))
            response = finish(attempt, code=handoff)
        else:
            response = finish(attempt)
            issue_session(user, request, response, db, "web", attempt.device, commit=False)
        db.commit()
        return response
    except HTTPException as failure:
        db.rollback()
        result = failure.detail if failure.detail in ("email_mismatch", "already_linked") else (
            "link_required" if failure.status_code == 409 else "verification_failed")
        return finish(attempt, result)
    except IntegrityError:
        db.rollback()
        return finish(attempt, "account_changed")


@router.post("/exchange")
def exchange(data: ExchangeInput, request: Request, response: Response, db=Depends(database)):
    handoff = db.get(GoogleHandoff, digest(data.code))
    if (not handoff or handoff.used or handoff.expires <= stamp()
            or not hmac.compare_digest(handoff.challenge, challenge(data.verifier))):
        raise HTTPException(400, "Mã đăng nhập không hợp lệ hoặc đã hết hạn. Hãy bắt đầu lại")
    claimed = db.execute(update(GoogleHandoff).where(GoogleHandoff.code_hash == digest(data.code),
        GoogleHandoff.used.is_(None), GoogleHandoff.expires > stamp(),
    ).values(used=stamp()))
    if claimed.rowcount != 1:
        db.rollback()
        raise HTTPException(400, "Mã đăng nhập không hợp lệ hoặc đã hết hạn. Hãy bắt đầu lại")
    user = db.get(User, handoff.user_id)
    body = issue_session(user, request, response, db, "mobile", handoff.device, commit=False)
    db.commit()
    return body
