import secrets
from datetime import timedelta
from types import SimpleNamespace
from urllib.parse import parse_qs, urlsplit

import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi.testclient import TestClient
from sqlalchemy import select

from nutrimate import db as models
from nutrimate.auth import digest
from nutrimate.main import create_app
from nutrimate.routers import google_auth as google

WEB = {"x-nutrimate-client": "web"}


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "test-client.apps.googleusercontent.com")
    monkeypatch.setenv("GOOGLE_CLIENT_SECRET", "test-secret-never-public")
    monkeypatch.setenv("GOOGLE_REDIRECT_URI", "http://localhost:8000/api/auth/google/callback")
    monkeypatch.setenv("GOOGLE_WEB_RETURN_URL", "http://localhost:8000/")
    monkeypatch.setenv("COOKIE_SECURE", "0")
    with TestClient(create_app("sqlite:///" + (tmp_path / "google.db").as_posix()),
                    base_url="http://localhost:8000") as client:
        yield client


def begin(client, mobile=False, verifier=None, link=False):
    body = {"client": "mobile" if mobile else "web", "device": "Google test"}
    if mobile:
        body["handoff_challenge"] = google.challenge(verifier)
    result = client.post("/api/auth/google/link/start" if link else "/api/auth/google/start", json=body, headers=WEB)
    assert result.status_code == 200, result.text
    url = result.json()["authorization_url"]
    if mobile:
        authorize = client.get(url, follow_redirects=False)
        assert authorize.status_code == 303
        url = authorize.headers["location"]
    query = parse_qs(urlsplit(url).query)
    return {key: value[0] for key, value in query.items()}


def provider(monkeypatch, flow, **changes):
    key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    claims = {"iss": "https://accounts.google.com", "aud": "test-client.apps.googleusercontent.com",
              "sub": "google-sub-123", "email": "google@example.com", "email_verified": True,
              "nonce": flow["nonce"], "iat": models.now(), "exp": models.now() + timedelta(minutes=5), **changes}
    token = jwt.encode(claims, key, algorithm="RS256", headers={"kid": "test-key"})
    monkeypatch.setattr(google.JWKS, "get_signing_key_from_jwt", lambda value: SimpleNamespace(key=key.public_key()))
    calls = []
    def post(url, **kwargs):
        calls.append((url, kwargs))
        return httpx.Response(200, request=httpx.Request("POST", url), json={"id_token": token})
    monkeypatch.setattr(httpx, "post", post)
    return calls


def callback(client, flow, **params):
    return client.get("/api/auth/google/callback", params={"state": flow["state"], "code": "google-code", **params},
                      follow_redirects=False)


def error_of(response):
    return parse_qs(urlsplit(response.headers["location"]).query).get("google_error", [None])[0]


def test_disabled_until_client_and_secret_are_configured(client, monkeypatch):
    monkeypatch.delenv("GOOGLE_CLIENT_SECRET")
    assert client.get("/api/auth/google/config").json()["enabled"] is False
    assert client.post("/api/auth/google/start", headers=WEB, json={"client": "web"}).status_code == 503
    assert client.get("/api/auth/google/status").status_code == 401


def test_start_binds_browser_and_sends_nonce_and_pkce(client):
    flow = begin(client)
    assert flow["scope"] == "openid email" and flow["code_challenge_method"] == "S256"
    assert flow["nonce"] and flow["state"]
    with client.app.state.database() as db:
        row = db.get(models.GoogleAttempt, digest(flow["state"]))
        assert row.browser_hash == digest(client.cookies.get(google.COOKIE))
        assert flow["code_challenge"] == google.challenge(row.verifier)
    assert "test-secret" not in client.get("/api/auth/google/config").text
    assert client.post("/api/auth/google/start", json={"client": "web"}).status_code == 403
    assert client.post("/api/auth/google/start", headers=WEB, json={"client": "mobile"}).status_code == 422
    assert client.post("/api/auth/google/start", headers=WEB,
                       json={"client": "web", "return_url": "https://evil.example"}).status_code == 422


def test_first_google_login_creates_real_revocable_web_session(client, monkeypatch):
    flow = begin(client)
    calls = provider(monkeypatch, flow)
    response = callback(client, flow)
    assert response.status_code == 303 and error_of(response) is None
    assert "token=" not in response.headers["location"]
    assert "HttpOnly" in response.headers.get_list("set-cookie")[-1]
    me = client.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["email"] == "google@example.com"
    assert client.get("/api/auth/google/status").json() == {"linked": True, "email": "google@example.com"}
    with client.app.state.database() as db:
        assert len(db.scalars(select(models.User)).all()) == 1
        assert len(db.scalars(select(models.GoogleIdentity)).all()) == 1
        assert len(db.scalars(select(models.Session)).all()) == 1
    assert calls[0][0] == google.TOKEN_URL
    assert calls[0][1]["data"]["code_verifier"]
    assert client.post("/api/auth/logout", headers=WEB).status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_second_google_login_uses_stable_subject_and_does_not_duplicate_user(client, monkeypatch):
    first = begin(client)
    provider(monkeypatch, first)
    callback(client, first)
    user_id = client.get("/api/auth/me").json()["id"]
    second = begin(client)
    provider(monkeypatch, second)
    assert error_of(callback(client, second)) is None
    assert client.get("/api/auth/me").json()["id"] == user_id
    with client.app.state.database() as db:
        assert len(db.scalars(select(models.User)).all()) == 1


@pytest.mark.parametrize("changes", [
    {"aud": "wrong-client"}, {"iss": "https://evil.example"}, {"nonce": "wrong-nonce"},
    {"email_verified": False}, {"email_verified": "true"}, {"exp": models.now() - timedelta(minutes=5)},
    {"sub": ""}, {"email": "not-email"}, {"azp": "wrong-client"},
])
def test_invalid_google_claims_never_create_an_account_or_session(client, monkeypatch, changes):
    flow = begin(client)
    provider(monkeypatch, flow, **changes)
    assert error_of(callback(client, flow)) == "verification_failed"
    with client.app.state.database() as db:
        assert db.scalar(select(models.User.id)) is None
        assert db.scalar(select(models.Session.id)) is None


def test_browser_mismatch_and_expired_attempt_do_not_contact_google(client, monkeypatch):
    flow = begin(client)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("state must be checked before Google"))
    client.cookies.clear()
    assert error_of(callback(client, flow)) == "invalid_state"
    fresh = begin(client)
    with client.app.state.database() as db:
        db.get(models.GoogleAttempt, digest(fresh["state"])).expires = "2000-01-01T00:00:00+00:00"
        db.commit()
    assert error_of(callback(client, fresh)) == "invalid_state"


def test_callback_and_authorization_code_cannot_be_replayed(client, monkeypatch):
    flow = begin(client)
    calls = provider(monkeypatch, flow)
    assert error_of(callback(client, flow)) is None
    assert error_of(callback(client, flow)) == "invalid_state"
    assert len(calls) == 1


def test_denial_returns_clean_error_without_session(client):
    flow = begin(client)
    assert error_of(callback(client, flow, error="access_denied")) == "cancelled"
    assert client.get("/api/auth/me").status_code == 401


def test_google_does_not_silently_link_existing_password_account(client, monkeypatch):
    with client.app.state.database() as db:
        db.add(models.User(id="existing", email="google@example.com", password="unused"))
        db.commit()
    flow = begin(client)
    provider(monkeypatch, flow)
    assert error_of(callback(client, flow)) == "link_required"
    with client.app.state.database() as db:
        assert db.scalar(select(models.GoogleIdentity.subject)) is None
        assert db.scalar(select(models.Session.id)) is None


def test_authenticated_user_can_explicitly_link_google(client, monkeypatch):
    client.post("/api/auth/register", json={"email": "google@example.com", "password": "password-123"})
    login = client.post("/api/auth/login", json={"email": "google@example.com", "password": "password-123"})
    user_id = login.json()["id"]
    flow = begin(client, link=True)
    provider(monkeypatch, flow)
    assert error_of(callback(client, flow)) is None
    assert client.get("/api/auth/me").json()["id"] == user_id
    assert client.get("/api/auth/google/status").json()["linked"] is True


def test_native_handoff_requires_pkce_and_can_be_consumed_only_once(client, monkeypatch):
    verifier = secrets.token_urlsafe(48)
    flow = begin(client, mobile=True, verifier=verifier)
    provider(monkeypatch, flow)
    response = callback(client, flow)
    location = response.headers["location"]
    assert location.startswith(google.NATIVE_RETURN)
    code = parse_qs(urlsplit(location).query)["code"][0]
    with client.app.state.database() as db:
        assert db.scalar(select(models.Session.id)) is None
    assert client.post("/api/auth/google/exchange", json={"code": code, "verifier": "x" * 48}).status_code == 400
    result = client.post("/api/auth/google/exchange", json={"code": code, "verifier": verifier})
    assert result.status_code == 200
    bearer = {"Authorization": "Bearer " + result.json()["token"]}
    assert client.get("/api/auth/me", headers=bearer).json()["email"] == "google@example.com"
    assert client.post("/api/auth/google/exchange", json={"code": code, "verifier": verifier}).status_code == 400


def test_google_provider_outage_is_recoverable_without_partial_user(client, monkeypatch):
    flow = begin(client)
    monkeypatch.setattr(httpx, "post", lambda *a, **k: (_ for _ in ()).throw(httpx.ConnectError("offline")))
    assert error_of(callback(client, flow)) == "verification_failed"
    with client.app.state.database() as db:
        assert db.scalar(select(models.User.id)) is None


def test_invalid_rsa_signature_is_rejected(client, monkeypatch):
    flow = begin(client)
    provider(monkeypatch, flow)
    wrong = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    monkeypatch.setattr(google.JWKS, "get_signing_key_from_jwt", lambda value: SimpleNamespace(key=wrong.public_key()))
    assert error_of(callback(client, flow)) == "verification_failed"
    assert client.get("/api/auth/me").status_code == 401


def test_link_must_keep_the_original_session_and_matching_email(client, monkeypatch):
    client.post("/api/auth/register", json={"email": "google@example.com", "password": "password-123"})
    client.post("/api/auth/login", json={"email": "google@example.com", "password": "password-123"})
    mismatch = begin(client, link=True)
    provider(monkeypatch, mismatch, email="different@example.com")
    assert error_of(callback(client, mismatch)) == "email_mismatch"
    revoked = begin(client, link=True)
    provider(monkeypatch, revoked)
    with client.app.state.database() as db:
        for session in db.scalars(select(models.Session)):
            session.revoked = models.stamp()
        db.commit()
    assert error_of(callback(client, revoked)) == "verification_failed"
    with client.app.state.database() as db:
        assert db.scalar(select(models.GoogleIdentity.subject)) is None


def test_expired_native_handoff_does_not_create_session(client, monkeypatch):
    verifier = secrets.token_urlsafe(48)
    flow = begin(client, mobile=True, verifier=verifier)
    provider(monkeypatch, flow)
    response = callback(client, flow)
    code = parse_qs(urlsplit(response.headers["location"]).query)["code"][0]
    with client.app.state.database() as db:
        db.get(models.GoogleHandoff, digest(code)).expires = "2000-01-01T00:00:00+00:00"
        db.commit()
    assert client.post("/api/auth/google/exchange", json={"code": code, "verifier": verifier}).status_code == 400


def test_oauth_access_logs_redact_one_time_codes():
    import logging
    from nutrimate.main import OAuthAccessFilter
    record = logging.LogRecord("uvicorn.access", logging.INFO, "", 1, '%s - "%s %s HTTP/%s" %d',
        ("127.0.0.1", "GET", "/api/auth/google/callback?code=secret&state=secret", "1.1", 303), None)
    assert OAuthAccessFilter().filter(record)
    assert "secret" not in record.getMessage() and "303" in record.getMessage()
