from datetime import date

import pytest
from fastapi.testclient import TestClient

from nutrimate.main import create_app

PASSWORD = "password-123"


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "t.db").as_posix())) as c:
        yield c


def user(client, email):
    client.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD, "client": "mobile"})
    return {"Authorization": "Bearer " + r.json()["token"]}


def add(client, headers, day, calories, **extra):
    return client.post("/api/goals", headers=headers,
                       json={"effective_date": day, "calories_target": calories, **extra})


def active(client, headers, day):
    return client.get("/api/goals/active", params={"date": day}, headers=headers)


def test_active_goal_uses_effective_date_not_creation_order(client):
    h = user(client, "a@x.com")
    assert add(client, h, "2026-01-01", 2000).status_code == 201
    assert add(client, h, "2026-03-01", 1800).status_code == 201
    # Created last but dated in between: must apply to February, and must not touch March.
    assert add(client, h, "2026-02-01", 2200, protein_g=150.5).status_code == 201
    assert active(client, h, "2026-02-15").json()["calories_target"] == 2200
    assert active(client, h, "2026-02-15").json()["protein_g"] == 150.5
    assert active(client, h, "2026-01-31").json()["calories_target"] == 2000
    assert active(client, h, "2026-03-01").json()["calories_target"] == 1800  # boundary is inclusive
    assert active(client, h, "2027-01-01").json()["calories_target"] == 1800  # latest keeps applying


def test_no_goal_before_the_first_effective_date(client):
    h = user(client, "a@x.com")
    add(client, h, "2026-05-01", 2000)
    assert active(client, h, "2026-04-30").status_code == 404


def test_future_goal_does_not_apply_early(client):
    h = user(client, "a@x.com")
    add(client, h, "2026-01-01", 2000)
    add(client, h, date.today().replace(year=date.today().year + 1).isoformat(), 1500)
    assert active(client, h, date.today().isoformat()).json()["calories_target"] == 2000


def test_same_date_replaces_version(client):
    h = user(client, "a@x.com")
    add(client, h, "2026-01-01", 2000)
    add(client, h, "2026-01-01", 2100, fat_g=60)
    history = client.get("/api/goals/history", headers=h).json()
    assert len(history) == 1 and history[0]["calories_target"] == 2100 and history[0]["fat_g"] == 60


def test_history_is_newest_effective_date_first_and_private(client):
    a, b = user(client, "a@x.com"), user(client, "b@x.com")
    for day in ("2026-02-01", "2026-01-01", "2026-03-01"):
        add(client, a, day, 2000)
    add(client, b, "2026-01-01", 1500)
    assert [g["effective_date"] for g in client.get("/api/goals/history", headers=a).json()] == \
        ["2026-03-01", "2026-02-01", "2026-01-01"]
    assert active(client, b, "2026-06-01").json()["calories_target"] == 1500  # not a's goals


def test_validation_and_auth(client):
    h = user(client, "a@x.com")
    assert add(client, h, "2026-01-01", 0).status_code == 422
    assert add(client, h, "2026-01-01", 2000, protein_g=-1).status_code == 422
    assert add(client, h, "not-a-date", 2000).status_code == 422
    assert client.get("/api/goals/active", params={"date": "2026-01-01"}).status_code == 401
    assert client.get("/api/goals/active", headers=h).status_code == 422  # date is required
