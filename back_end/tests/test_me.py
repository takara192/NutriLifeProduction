import pytest
from fastapi.testclient import TestClient

from nutrimate.main import create_app

PASSWORD = "password-123"


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "t.db").as_posix())) as c:
        yield c


def test_me_identifies_the_caller_and_never_exposes_the_password(client):
    client.post("/api/auth/register", json={"email": "A@X.com", "password": PASSWORD})
    login = client.post("/api/auth/login", json={"email": "a@x.com", "password": PASSWORD, "client": "mobile"})
    r = client.get("/api/auth/me", headers={"Authorization": "Bearer " + login.json()["token"]})
    assert r.status_code == 200
    assert r.json() == {"id": login.json()["id"], "email": "a@x.com", "created": r.json()["created"],
                        "timezone": "Asia/Ho_Chi_Minh"}
    assert "password" not in r.text


def test_me_works_with_the_web_cookie_and_needs_a_session(client):
    assert client.get("/api/auth/me").status_code == 401
    client.post("/api/auth/register", json={"email": "a@x.com", "password": PASSWORD})
    client.post("/api/auth/login", json={"email": "a@x.com", "password": PASSWORD})  # web: sets the cookie
    assert client.get("/api/auth/me").json()["email"] == "a@x.com"
    client.post("/api/auth/logout", headers={"x-nutrimate-client": "web"})
    assert client.get("/api/auth/me").status_code == 401
