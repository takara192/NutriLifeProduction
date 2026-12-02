import logging
import os
import secrets
import smtplib
import ssl
from datetime import timedelta
from email.message import EmailMessage
from urllib.parse import urlencode

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request, Response
from sqlalchemy import delete, or_, select, update
from sqlalchemy.exc import IntegrityError

from .. import fcm, push
from ..auth import cookie, digest, dummy_hash, hash_password, issue_token, refresh_cookie, verify
from ..db import PasswordResetRequest, PushDevice, Session, User, now, stamp, uid
from ..dependencies import current, current_user, database
from ..schemas import Credentials, PasswordChange, PushDeviceInput, ResetConfirm, ResetRequest

router = APIRouter(prefix="/auth", tags=["A1"])
AUTH_COOKIE_PATH = "/api/auth"
log = logging.getLogger(__name__)


def clear_auth_cookies(res):
    res.delete_cookie(cookie, path="/")
    res.delete_cookie(refresh_cookie, path=AUTH_COOKIE_PATH)


@router.post("/register", status_code=202)
def register(data: Credentials, db=Depends(database)):
    email = data.email.strip().lower()
    user = User(email=email, password=hash_password(data.password))
    db.add(user)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        if db.scalar(select(User.id).where(User.email == email)) is None:
            raise
    return {"message": "Đã tiếp nhận yêu cầu đăng ký. Bạn có thể thử đăng nhập."}


@router.post("/login")
def login(data: Credentials, request: Request, res: Response, db=Depends(database)):
    user = db.scalar(select(User).where(User.email == data.email.strip().lower()))
    valid = verify(user.password if user else dummy_hash, data.password)
    if not user or not valid:
        raise HTTPException(401, "Email hoặc mật khẩu không đúng", headers={"WWW-Authenticate": "Bearer"})
    return issue_session(user, request, res, db, data.client, data.device)


def issue_session(user, request, res, db, client, device, commit=True):
    """Use the same revocable NutriMate session for password and federated sign-in."""
    issued_at = now()
    expires_at = issued_at + timedelta(days=7)
    session_id = uid()
    token = issue_token(request.app.state.jwt_secret, user.id, session_id, issued_at, expires_at)
    refresh_token = secrets.token_urlsafe(32)
    session = Session(id=session_id, user_id=user.id, digest=digest(token), device=device,
                      refresh_token_hash=digest(refresh_token), created=stamp(issued_at), expires=stamp(expires_at))
    db.add(session)
    if commit:
        db.commit()
    body = {"id": user.id, "session_id": session.id, "email": user.email}
    if client == "mobile":
        body["token"] = token
        body["refresh_token"] = refresh_token
    else:
        options = {"httponly": True, "secure": os.getenv("COOKIE_SECURE") == "1", "samesite": "lax", "max_age": 604800}
        res.set_cookie(cookie, token, **options)
        res.set_cookie(refresh_cookie, refresh_token, path=AUTH_COOKIE_PATH, **options)
    return body


def active_sessions(user_id):
    return select(Session).where(Session.user_id == user_id, Session.revoked.is_(None), Session.expires > stamp())


@router.get("/push-device")
def get_push_device(session=Depends(current), db=Depends(database)):
    return {"enabled": db.get(PushDevice, session.id) is not None}


@router.put("/push-device")
def register_push_device(data: PushDeviceInput, session=Depends(current), db=Depends(database)):
    if fcm.is_token(data.token) and not push.fcm_enabled():
        raise HTTPException(503, "Máy chủ chưa cấu hình thông báo FCM")
    session_id = session.id
    token_hash = digest(data.token)
    for attempt in range(2):
        db.execute(delete(PushDevice).where(or_(
            PushDevice.session_id == session_id, PushDevice.token_hash == token_hash,
        )))
        db.add(PushDevice(session_id=session_id, token_hash=token_hash, token=data.token))
        try:
            db.commit()
            return {"enabled": True}
        except IntegrityError:
            db.rollback()
            if attempt:
                raise


@router.delete("/push-device", status_code=204)
def unregister_push_device(session=Depends(current), db=Depends(database)):
    db.execute(delete(PushDevice).where(PushDevice.session_id == session.id))
    db.commit()
    return Response(status_code=204)


@router.get("/me")
def me(user=Depends(current_user)):
    """Who is signed in. The single way for other modules to learn the current user's identity."""
    return {"id": user.id, "email": user.email, "created": user.created, "timezone": "Asia/Ho_Chi_Minh"}


@router.get("/sessions")
def list_sessions(session=Depends(current), db=Depends(database)):
    rows = db.scalars(active_sessions(session.user_id).order_by(Session.created.desc())).all()
    return [{"id": row.id, "device": row.device, "created": row.created,
             "last_seen": row.last_seen or row.created, "current": row.id == session.id} for row in rows]


@router.delete("/sessions/{session_id}", status_code=204)
def revoke_session(session_id: str, session=Depends(current), db=Depends(database)):
    target = db.get(Session, session_id)
    # Same answer for "missing" and "belongs to someone else" so ids cannot be probed.
    if target is None or target.user_id != session.user_id:
        raise HTTPException(403, "Không có quyền thực hiện thao tác này")
    if target.revoked is None:
        target.revoked = stamp()
        db.commit()
    res = Response(status_code=204)
    if target.id == session.id:
        clear_auth_cookies(res)
    return res


@router.post("/logout", status_code=204)
def logout(session=Depends(current), db=Depends(database)):
    session.revoked = stamp()
    db.commit()
    res = Response(status_code=204)
    clear_auth_cookies(res)
    return res


@router.post("/password/change", status_code=204)
@router.put("/password/change", status_code=204)
def change_password(data: PasswordChange, session=Depends(current), user=Depends(current_user),
                    db=Depends(database)):
    if not verify(user.password, data.current_password):
        raise HTTPException(400, "Mật khẩu hiện tại không đúng")
    if data.new_password == data.current_password:
        raise HTTPException(400, "Mật khẩu mới phải khác mật khẩu hiện tại")
    user.password = hash_password(data.new_password)
    user.revision += 1
    # Sign out every other device; the session that made the change stays valid.
    for other in db.scalars(active_sessions(user.id).where(Session.id != session.id)):
        other.revoked = stamp()
    db.commit()
    return Response(status_code=204)


RESET_TTL = timedelta(minutes=30)
RESET_MESSAGE = "Nếu email tồn tại, hướng dẫn đặt lại mật khẩu đã được gửi."


def deliver_reset_token(email, token):
    if os.getenv("DEBUG_RESET_TOKENS") == "1":
        log.warning("Password reset token for %s: %s", email, token)
    host = os.getenv("SMTP_HOST")
    if not host:
        return
    try:
        base_url = os.environ["PUBLIC_URL"].rstrip("/")
        link = f"{base_url}/?{urlencode({'reset': token})}"
        message = EmailMessage()
        message["From"] = os.environ["SMTP_FROM"]
        message["To"] = email
        message["Subject"] = "NutriMate · Đặt lại mật khẩu"
        message.set_content(f"Mở liên kết trong vòng 30 phút:\n{link}\n\nMã đặt lại trong ứng dụng: {token}")
        with smtplib.SMTP(host, int(os.getenv("SMTP_PORT", "587")), timeout=10) as client:
            client.starttls(context=ssl.create_default_context())
            if os.getenv("SMTP_USER"):
                client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
            client.send_message(message)
    except (OSError, smtplib.SMTPException, ValueError, KeyError) as error:
        log.warning("Password reset delivery failed (%s)", type(error).__name__)


@router.post("/password/reset/request", status_code=202)
def reset_request(data: ResetRequest, background: BackgroundTasks, db=Depends(database)):
    email = data.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if user is not None:
        issued_at = now()
        # Only the newest link stays usable.
        for old in db.scalars(select(PasswordResetRequest).where(
                PasswordResetRequest.user_id == user.id, PasswordResetRequest.used.is_(None),
                PasswordResetRequest.expires > stamp(issued_at))):
            old.expires = stamp(issued_at)
        token = secrets.token_urlsafe(32)
        db.add(PasswordResetRequest(user_id=user.id, token_hash=digest(token),
                                    expires=stamp(issued_at + RESET_TTL)))
        db.commit()
        background.add_task(deliver_reset_token, email, token)
    return {"message": RESET_MESSAGE}


@router.post("/password/reset/confirm", status_code=204)
def reset_confirm(data: ResetConfirm, db=Depends(database)):
    invalid = HTTPException(400, "Liên kết đặt lại mật khẩu không hợp lệ hoặc đã hết hạn")
    new_hash = hash_password(data.new_password)  # slow work stays outside the transaction
    try:
        current_time = stamp()
        # Single conditional UPDATE claims the token, so concurrent confirms cannot both win.
        claimed = db.execute(update(PasswordResetRequest).where(
            PasswordResetRequest.token_hash == digest(data.token),
            PasswordResetRequest.used.is_(None), PasswordResetRequest.expires > current_time,
        ).values(used=current_time))
        if claimed.rowcount != 1:
            db.rollback()
            raise invalid
        request = db.scalar(select(PasswordResetRequest).where(
            PasswordResetRequest.token_hash == digest(data.token)))
        user = db.get(User, request.user_id)
        user.password = new_hash
        user.revision += 1
        for other in db.scalars(active_sessions(user.id)):
            other.revoked = current_time
        db.commit()  # used + password + session revocation land together
    except HTTPException:
        raise
    except Exception:
        db.rollback()  # token stays unused if anything failed
        raise
    return Response(status_code=204)
