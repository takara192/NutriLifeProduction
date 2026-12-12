from datetime import UTC, datetime, timedelta
import hashlib
import hmac
import json

import bcrypt
import pytest
from fastapi import FastAPI, HTTPException, Request
from fastapi.testclient import TestClient

from . import router
from .auth import identify, verify_password_sync
from .common import digest, opaque_token

USER = "a" * 32
SESSION = "b" * 32
SECRET = "test-only-explicitly-32-byte-jwt-key"


class AuthDb:
    def __init__(self, token):
        self.token = digest(token)
        self.query = ""
        self.params = {}

    async def fetch_one(self, query, params):
        self.query, self.params = query, params
        return {"id": USER, "session_id": SESSION, "role": "member"} if params["digest"] == self.token else None


def request(token, source):
    headers = ([(b"authorization", f"Bearer {token}".encode())] if source == "bearer"
               else [(b"cookie", f"nutrimate_session={token}".encode())])
    return Request({"type": "http", "method": "GET", "headers": headers})


def signed_express_style_token():
    from base64 import urlsafe_b64encode

    def encode(value):
        return urlsafe_b64encode(value).rstrip(b"=")

    now = datetime.now(UTC).replace(microsecond=0)
    header = encode(b'{"alg":"HS256","typ":"JWT"}')
    payload = encode(json.dumps({"sid": SESSION, "iat": int(now.timestamp()),
                                 "exp": int((now + timedelta(days=7)).timestamp()),
                                 "aud": "nutrimate-session", "iss": "nutrimate", "sub": USER},
                                separators=(",", ":")).encode())
    base = b".".join((header, payload))
    return b".".join((base, encode(hmac.digest(SECRET.encode(), base, "sha256")))).decode()


@pytest.mark.asyncio
@pytest.mark.parametrize("source", ["bearer", "cookie"])
async def test_express_jwt_remains_bound_to_user_and_session(monkeypatch, source):
    monkeypatch.setenv("JWT_SECRET", SECRET)
    token = signed_express_style_token()
    db = AuthDb(token)
    user = await identify(request(token, source), db)
    assert user["id"] == USER
    assert db.params["subject"] == USER
    assert db.params["session"] == SESSION
    assert db.params["digest"] == digest(token)


@pytest.mark.asyncio
async def test_old_opaque_session_uses_existing_digest():
    token = opaque_token()
    db = AuthDb(token)
    assert (await identify(request(token, "bearer"), db))["session_id"] == SESSION
    assert "subject" not in db.params


def test_legacy_long_password_verification():
    from base64 import b64encode

    plaintext = "cà phê" * 15
    before = b64encode(hashlib.sha384(plaintext.encode()).digest())
    saved = "bcrypt-sha384:" + bcrypt.hashpw(before, bcrypt.gensalt(rounds=4)).decode()
    assert verify_password_sync(saved, plaintext)
    assert not verify_password_sync(saved, plaintext + "z")


def test_account_router_rejects_cross_site_cookie_write_without_database():
    from ..db import get_db

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_db] = lambda: object()
    verifier = TestClient(app)
    response = verifier.post("/api/auth/logout", headers={"cookie": "nutrimate_session=opaque", "sec-fetch-site": "cross-site"})
    assert response.status_code == 403


def test_gmail_verification_config_precedes_dynamic_routes(monkeypatch):
    for name in ("SMTP_HOST", "SMTP_FROM", "SMTP_USER", "SMTP_PASSWORD"):
        monkeypatch.delenv(name, raising=False)
    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).get("/api/auth/email/config")
    assert response.json() == {"gmail_only": True, "verification_required": True, "email_delivery_available": False}


def test_commit_failure_reaches_client_before_201_response():
    from .auth import current_user
    from ..db import get_db

    class GoalDb:
        async def execute(self, *_):
            return 1

        async def fetch_one(self, statement, _):
            if "goalversions" in statement:
                return {"id": "g" * 32, "effective_date": "2026-12-12", "calories_target": 1800}
            return {"id": USER}

    async def db_with_failed_commit():
        yield GoalDb()
        raise HTTPException(503, "Commit failed")

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[current_user] = lambda: {"id": USER}
    app.dependency_overrides[get_db] = db_with_failed_commit
    response = TestClient(app).post("/api/goals", json={"effective_date": "2026-12-12", "calories_target": 1800})
    assert response.status_code == 503
