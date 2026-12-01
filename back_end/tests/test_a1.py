import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select, update

from nutrimate import db as models
from nutrimate.main import create_app

PASSWORD = "password-123"


@pytest.fixture
def tokens():
    return []


@pytest.fixture
def app(tmp_path, monkeypatch, tokens):
    monkeypatch.setattr("nutrimate.routers.auth.deliver_reset_token",
                        lambda email, token: tokens.append(token))
    return create_app("sqlite:///" + (tmp_path / "t.db").as_posix())


@pytest.fixture
def client(app):
    with TestClient(app) as c:
        yield c


def register(client, email):
    return client.post("/api/auth/register", json={"email": email, "password": PASSWORD})


def login(client, email, device="phone", client_kind="mobile", password=PASSWORD):
    r = client.post("/api/auth/login", json={"email": email, "password": password,
                                             "device": device, "client": client_kind})
    assert r.status_code == 200, r.text
    return r.json()


def bearer(body):
    return {"Authorization": "Bearer " + body["token"]}


def test_profile_is_private_and_put_replaces_it(client):
    path = "/api/profile"
    assert client.get(path).status_code == 401
    assert client.put(path, json={}).status_code == 401

    register(client, "profile@x.com")
    headers = bearer(login(client, "profile@x.com"))
    empty = client.get(path, headers=headers).json()
    assert empty["name"] is None
    assert empty["dietary_preferences"] == empty["allergies"] == []

    payload = {"name": "Nguyễn An", "birth_date": "1996-08-20", "height_cm": 172.5,
               "weight_kg": 65, "activity_level": "moderate",
               "dietary_preferences": ["ăn chay"], "allergies": ["đậu phộng"]}
    response = client.put(path, json=payload, headers=headers)
    assert response.status_code == 200
    assert response.json() == client.get(path, headers=headers).json() == payload

    invalid = client.put(path, json={"activity_level": "daily"}, headers=headers)
    assert invalid.status_code == 422
    assert invalid.json()["field_errors"][0]["field"] == "activity_level"
    assert client.get(path, headers=headers).json() == payload

    register(client, "separate@x.com")
    other_headers = bearer(login(client, "separate@x.com"))
    assert client.get(path, headers=other_headers).json() == empty
    assert client.put(path, json={"name": "Other"}, headers=other_headers).status_code == 200
    assert client.get(path, headers=headers).json() == payload

    replacement = {"name": "An", "allergies": ["sữa"]}
    updated = client.put(path, json=replacement, headers=headers)
    assert updated.status_code == 200
    assert updated.json() == client.get(path, headers=headers).json() == {**empty, **replacement}


def test_logout_then_token_is_rejected(client):
    register(client, "a@x.com")
    body = login(client, "a@x.com")
    assert client.post("/api/auth/logout", headers=bearer(body)).status_code == 204
    # Reopening a protected screen sends the old token: the app must see 401 and redirect to login.
    assert client.get("/api/auth/sessions", headers=bearer(body)).status_code == 401


def test_revoking_web_session_from_app_logs_web_out_immediately(client):
    register(client, "a@x.com")
    login(client, "a@x.com", "Chrome", "web")  # sets the session cookie in the client's jar
    web_cookies = dict(client.cookies)
    app_body = login(client, "a@x.com", "iPhone", "mobile")
    before = TestClient(client.app)
    before.cookies.update(web_cookies)
    assert before.get("/api/auth/sessions").status_code == 200  # the cookie works until revoked
    web_id = next(s["id"] for s in client.get("/api/auth/sessions", headers=bearer(app_body)).json()
                  if s["device"] == "Chrome")
    assert client.delete(f"/api/auth/sessions/{web_id}", headers=bearer(app_body)).status_code == 204
    fresh = TestClient(client.app)
    fresh.cookies.update(web_cookies)
    assert fresh.get("/api/auth/sessions").status_code == 401


def request_reset(client, email):
    assert client.post("/api/auth/password/reset/request", json={"email": email}).status_code == 202


def test_expired_reset_token_returns_400(client, app, tokens):
    register(client, "a@x.com")
    request_reset(client, "a@x.com")
    with app.state.database() as db:
        db.execute(update(models.PasswordResetRequest).values(expires="2000-01-01T00:00:00+00:00"))
        db.commit()
    r = client.post("/api/auth/password/reset/confirm",
                    json={"token": tokens[0], "new_password": "brandnew-pass1"})
    assert r.status_code == 400
    # the old password still works
    login(client, "a@x.com")


def test_reset_token_cannot_be_used_twice(client, app, tokens):
    register(client, "a@x.com")
    request_reset(client, "a@x.com")
    payload = {"token": tokens[0], "new_password": "brandnew-pass1"}
    assert client.post("/api/auth/password/reset/confirm", json=payload).status_code == 204
    payload["new_password"] = "another-pass12"
    assert client.post("/api/auth/password/reset/confirm", json=payload).status_code == 400
    login(client, "a@x.com", password="brandnew-pass1")  # the second attempt changed nothing


def test_cannot_revoke_another_accounts_session(client):
    register(client, "a@x.com")
    register(client, "b@x.com")
    a, b = login(client, "a@x.com"), login(client, "b@x.com")
    assert client.delete(f"/api/auth/sessions/{b['session_id']}", headers=bearer(a)).status_code == 403
    assert client.get("/api/auth/sessions", headers=bearer(b)).status_code == 200  # untouched


def test_duplicate_registration_looks_the_same(client):
    first = register(client, "a@x.com")
    second = register(client, "a@x.com")
    assert (first.status_code, first.json()) == (second.status_code, second.json())
    with client.app.state.database() as db:
        assert len(db.scalars(select(models.User)).all()) == 1
