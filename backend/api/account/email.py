import asyncio
from datetime import UTC, datetime, timedelta
from email.message import EmailMessage
import hmac
import logging
import os
import secrets
import smtplib
import ssl
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, field_validator

from ..db import Db, get_db
from .auth import Credentials, EmailInput, hash_password, rate_limit, revoke_sessions, secret, verify_password
from .common import stamp, uid

router = APIRouter(prefix="/api/auth", tags=["account"])
logger = logging.getLogger(__name__)
REPLY = "Nếu địa chỉ đủ điều kiện, mã xác thực đã được gửi. Kiểm tra Gmail và mục thư rác; mã có hiệu lực 10 phút."


def gmail(value: str) -> str:
    if not value.endswith("@gmail.com"):
        raise ValueError("Chỉ chấp nhận địa chỉ @gmail.com.")
    return value


class Register(Credentials):
    _gmail = field_validator("email")(gmail)


class RequestCode(EmailInput):
    model_config = ConfigDict(extra="forbid")
    password: str = Field(min_length=10, max_length=128)
    _gmail = field_validator("email")(gmail)


class CodeChallenge(EmailInput):
    model_config = ConfigDict(extra="forbid")
    challenge_id: str = Field(pattern=r"^[a-f0-9]{32}$")
    _gmail = field_validator("email")(gmail)


class CodeVerification(CodeChallenge):
    code: str = Field(pattern=r"^[0-9]{6}$")


def configured():
    return all(os.getenv(name, "").strip() for name in ("SMTP_HOST", "SMTP_FROM", "SMTP_USER", "SMTP_PASSWORD"))


def require_mail():
    if not configured():
        raise HTTPException(503, "Chưa cấu hình gửi mã Gmail. Bạn có thể dùng đăng nhập Google hoặc liên hệ quản trị viên.")


def mail(address, subject, body):
    message = EmailMessage()
    message["From"] = os.environ["SMTP_FROM"]
    message["To"] = address
    message["Subject"] = subject
    message.set_content(body)
    port = int(os.getenv("SMTP_PORT", "587"))
    context = ssl.create_default_context()
    arguments = {"host": os.environ["SMTP_HOST"], "port": port, "timeout": 10}
    smtp = smtplib.SMTP_SSL(context=context, **arguments) if port == 465 else smtplib.SMTP(**arguments)
    with smtp as client:
        if port != 465:
            client.starttls(context=context)
        client.login(os.environ["SMTP_USER"], os.environ["SMTP_PASSWORD"])
        client.send_message(message)


async def send_reset_email(address, value):
    public_url = os.getenv("PUBLIC_URL")
    if not configured() or not public_url:
        return
    url = urlsplit(public_url)
    link = urlunsplit(url._replace(query=urlencode([*parse_qsl(url.query), ("reset", value)])))
    try:
        await asyncio.to_thread(mail, address, "NutriMate · Đặt lại mật khẩu",
                                f"Mở liên kết trong vòng 30 phút: {link}\n\nMã đặt lại trong ứng dụng: {value}")
    except (OSError, ValueError, smtplib.SMTPException):
        logger.warning("Password reset email delivery failed")


def code_hash(challenge, code):
    return hmac.digest(secret().encode(), f"{challenge}:{code}".encode(), "sha256").hex()


def reply(challenge):
    return {"message": REPLY, "verification_required": True, "challenge_id": challenge, "expires_in": 600}


async def lock_email(db, address):
    return await db.fetch_one("SELECT * FROM users WITH (UPDLOCK, HOLDLOCK) WHERE email = :email", {"email": address})


async def stage_code(db, user, previous, password, fixed_challenge=None):
    now = datetime.now(UTC)
    window_start, send_count = stamp(now), 1
    if previous:
        if (not previous["used_at"] and previous["delivery_state"] != "failed"
                and previous["last_sent"] > stamp(now - timedelta(minutes=1))):
            raise HTTPException(429, "Vui lòng chờ 60 giây trước khi yêu cầu mã mới.")
        if previous["window_start"] > stamp(now - timedelta(hours=1)):
            window_start = previous["window_start"]
            send_count = previous["send_count"] + 1
            if send_count > 5:
                raise HTTPException(429, "Đã đạt giới hạn 5 lần gửi mã mỗi giờ. Vui lòng thử lại sau.")
    challenge = fixed_challenge or uid()
    code = f"{secrets.randbelow(1_000_000):06d}"
    while previous and code_hash(challenge, code) == previous["code_hash"]:
        code = f"{secrets.randbelow(1_000_000):06d}"
    hashed = code_hash(challenge, code)
    params = {"id": user["id"], "challenge": challenge, "hash": hashed, "password": password,
              "expires": stamp(now + timedelta(minutes=10)), "sent": stamp(now),
              "window": window_start, "count": send_count}
    if previous:
        await db.execute(
            "UPDATE emailverifications SET challenge_id = :challenge, code_hash = :hash, pending_password = :password, "
            "expires = :expires, attempts = 0, last_sent = :sent, window_start = :window, send_count = :count, "
            "delivery_state = 'pending', used_at = NULL WHERE user_id = :id", params,
        )
    else:
        await db.execute(
            "INSERT INTO emailverifications (user_id, challenge_id, code_hash, pending_password, expires, last_sent, "
            "window_start, send_count, delivery_state) VALUES (:id, :challenge, :hash, :password, :expires, "
            ":sent, :window, :count, 'pending')", params,
        )
    await db.session.commit()
    state = "sent"
    try:
        await asyncio.to_thread(
            mail, user["email"], "NutriMate · Mã xác thực Gmail",
            f"Mã xác thực NutriMate của bạn: {code}\n\nMã có hiệu lực 10 phút, dùng một lần. "
            "Nếu bạn không yêu cầu đăng ký, hãy bỏ qua thư này.",
        )
    except (OSError, ValueError, smtplib.SMTPException):
        state = "failed"
    await db.execute("UPDATE emailverifications SET delivery_state = :state WHERE user_id = :id "
                     "AND challenge_id = :challenge AND code_hash = :hash", {**params, "state": state})
    await db.session.commit()
    if state == "failed":
        raise HTTPException(503, "Không gửi được mã xác thực. Hãy kiểm tra địa chỉ hoặc thử lại sau.")
    return reply(challenge)


@router.get("/email/config")
async def email_config():
    return {"gmail_only": True, "verification_required": True, "email_delivery_available": configured()}


@router.post("/register", status_code=202, dependencies=[Depends(rate_limit)])
async def register(body: Register, db: Db = Depends(get_db, scope='function')):
    require_mail()
    hashed = await hash_password(body.password)
    user = await lock_email(db, body.email)
    if not user:
        user = {"id": uid(), "email": body.email}
        await db.execute(
            "INSERT INTO users (id, email, password, created, role, is_active, email_verification_required) "
            "VALUES (:id, :email, :password, :created, 'member', 1, 1)",
            {**user, "password": hashed, "created": stamp()},
        )
    elif not user["email_verification_required"] or user["email_verified_at"] or not user["is_active"]:
        return reply(uid())
    previous = await db.fetch_one("SELECT * FROM emailverifications WHERE user_id = :id", {"id": user["id"]})
    return await stage_code(db, user, previous, hashed)


async def resend_code(db, email, challenge):
    require_mail()
    user = await lock_email(db, email)
    if not user or not user["is_active"] or not user["email_verification_required"]:
        return reply(challenge)
    previous = await db.fetch_one("SELECT * FROM emailverifications WHERE user_id = :id AND challenge_id = :challenge",
                                  {"id": user["id"], "challenge": challenge})
    if not previous or previous["used_at"] or not previous["pending_password"]:
        return reply(challenge)
    return await stage_code(db, user, previous, previous["pending_password"], challenge)


@router.post("/email/request", status_code=202, dependencies=[Depends(rate_limit)])
async def request_code(body: RequestCode, db: Db = Depends(get_db, scope='function')):
    user = await db.fetch_one(
        "SELECT u.password, u.is_active, u.email_verification_required, v.pending_password, v.challenge_id "
        "FROM users u LEFT JOIN emailverifications v ON v.user_id = u.id WHERE u.email = :email", {"email": body.email},
    )
    encoded = (user["pending_password"] or user["password"]) if user else ""
    matches = await verify_password(encoded, body.password)
    if matches and user and user["is_active"] and user["email_verification_required"] and user["challenge_id"]:
        return await resend_code(db, body.email, user["challenge_id"])
    return reply(uid())


@router.post("/email/resend", status_code=202, dependencies=[Depends(rate_limit)])
async def resend(body: CodeChallenge, db: Db = Depends(get_db, scope='function')):
    return await resend_code(db, body.email, body.challenge_id)


@router.post("/email/verify", status_code=204, dependencies=[Depends(rate_limit)])
async def verify(body: CodeVerification, db: Db = Depends(get_db, scope='function')):
    invalid = HTTPException(400, "Mã xác thực không đúng, đã hết hạn hoặc đã được sử dụng. Hãy yêu cầu mã mới.")
    user = await lock_email(db, body.email)
    if not user or not user["is_active"] or not user["email_verification_required"]:
        raise invalid
    record = await db.fetch_one("SELECT * FROM emailverifications WHERE user_id = :id AND challenge_id = :challenge",
                                {"id": user["id"], "challenge": body.challenge_id})
    if (not record or record["used_at"] or record["delivery_state"] != "sent"
            or record["expires"] <= stamp() or record["attempts"] >= 5 or not record["code_hash"]):
        raise invalid
    if not hmac.compare_digest(record["code_hash"], code_hash(body.challenge_id, body.code)):
        await db.execute("UPDATE emailverifications SET attempts = attempts + 1 WHERE user_id = :id", {"id": user["id"]})
        await db.session.commit()
        raise invalid
    params = {"id": user["id"], "now": stamp(), "password": record["pending_password"]}
    await db.execute(
        "UPDATE users SET email_verified_at = :now, email_verification_required = 0, password = :password, "
        "revision = revision + 1 WHERE id = :id", params,
    )
    await revoke_sessions(db, user["id"])
    await db.execute("UPDATE emailverifications SET used_at = :now, code_hash = NULL, pending_password = NULL "
                     "WHERE user_id = :id", params)
