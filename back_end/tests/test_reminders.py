from datetime import datetime

import pytest
from fastapi.testclient import TestClient

from nutrimate.db import Notification, ReminderRule
from nutrimate.main import create_app
from nutrimate.reminders import apply_schedule


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "reminders.db").as_posix())) as client:
        yield client


def sign_in(client, email):
    credentials = {"email": email, "password": "password-123", "client": "mobile"}
    assert client.post("/api/auth/register", json=credentials).status_code == 202
    login = client.post("/api/auth/login", json=credentials)
    assert login.status_code == 200
    return login.json()["id"], {"Authorization": "Bearer " + login.json()["token"]}


def test_rule_crud_validates_and_keeps_notifications(client):
    assert client.get("/api/reminders").status_code == 401
    owner, headers = sign_in(client, "owner@example.com")
    _, other = sign_in(client, "other@example.com")
    body = {"type": "workout", "cron_pattern": "0 18 * * mon",
            "device_tokens": [" token-one ", "token-one", "token-two"]}
    for invalid in ({**body, "type": "unknown"}, {**body, "cron_pattern": "0 99 * * *"},
                    {**body, "cron_pattern": "@daily"}, {**body, "cron_pattern": "0 18 31 2 *"}):
        assert client.post("/api/reminders", json=invalid, headers=headers).status_code == 422
    response = client.post("/api/reminders", json=body, headers=headers)
    assert response.status_code == 201
    item = response.json()
    assert item == {"id": item["id"], "type": "workout", "cron_pattern": "0 18 * * MON",
                    "device_tokens": ["token-one", "token-two"], "is_active": True,
                    "active_from": None, "active_until": None}
    path = "/api/reminders/" + item["id"]
    assert client.get("/api/reminders", headers=other).json() == []
    assert client.put(path, json=body, headers=other).status_code == 404
    assert client.delete(path, headers=other).status_code == 404
    for kind in ("meal_log", "meal_plan", "workout"):
        response = client.put(path, json={**body, "type": kind, "is_active": False}, headers=headers)
        assert response.status_code == 200
        assert response.json()["type"] == kind and not response.json()["is_active"]
    assert client.get("/api/reminders", headers=headers).json() == [response.json()]

    with client.app.state.database() as db:
        db.add(Notification(user_id=owner, reminder_rule_id=item["id"], scheduled_at=datetime(2026, 1, 1, 18)))
        db.commit()

    assert client.delete(path, headers=headers).status_code == 204
    assert client.get("/api/reminders", headers=headers).json() == []
    assert client.put(path, json=body, headers=headers).status_code == 404
    inbox = client.get("/api/notifications", headers=headers).json()
    assert inbox["total"] == 1 and inbox["items"][0]["reminder_type"] == "workout"
    with client.app.state.database() as db:
        active = apply_schedule(db, owner, ["mon"], ["18:00"])
        assert len(active) == 1 and active[0].id != item["id"]
        assert not db.get(ReminderRule, item["id"]).is_active


def test_notification_paging_and_read_are_private_and_idempotent(client, monkeypatch):
    assert client.get("/api/notifications").status_code == 401
    owner, headers = sign_in(client, "owner@example.com")
    stranger, other = sign_in(client, "stranger@example.com")
    moment = datetime(2026, 3, 2, 18)
    with client.app.state.database() as db:
        for index, user in enumerate((owner, owner, stranger)):
            rule = ReminderRule(user_id=user, kind="workout", cron_pattern="0 18 * * *")
            db.add(rule)
            db.flush()
            db.add(Notification(id=str(index + 1), user_id=user, reminder_rule_id=rule.id,
                                scheduled_at=moment, sent_at=moment))
        db.commit()

    response = client.get("/api/notifications?page=1&page_size=1&status=unread", headers=headers)
    assert response.json()["total"] == 2 and response.json()["items"][0]["id"] == "2"
    page_two = client.get("/api/notifications?page=2&page_size=1", headers=headers).json()
    assert page_two["items"][0]["id"] == "1"
    assert page_two["items"][0]["scheduled_at"] == "2026-03-02T18:00:00Z"
    assert client.get("/api/notifications?page=0", headers=headers).status_code == 422
    assert client.get("/api/notifications?status=invalid", headers=headers).status_code == 422
    assert client.patch("/api/notifications/1/read", headers=other).status_code == 404
    assert client.patch("/api/notifications/1/read").status_code == 401
    read = client.patch("/api/notifications/1/read", headers=headers)
    assert read.status_code == 200 and read.json()["read_at"] is not None
    monkeypatch.setattr("nutrimate.routers.reminders.now", lambda: datetime(2100, 1, 1))
    assert client.patch("/api/notifications/1/read", headers=headers).json() == read.json()
    assert client.get("/api/notifications?status=read", headers=headers).json()["items"] == [read.json()]
    unread = client.get("/api/notifications?status=unread", headers=headers).json()
    assert unread["total"] == 1 and unread["items"][0]["id"] == "2"
    assert client.get("/api/notifications", headers=other).json()["items"][0]["id"] == "3"


def test_workout_occurrences_use_the_same_cron_as_crud(client):
    _, headers = sign_in(client, "workout@example.com")
    payload = {"type": "workout", "cron_pattern": "0,30 6 * * 1-5"}
    assert client.post("/api/reminders", json=payload, headers=headers).status_code == 201
    response = client.get("/api/reminders/occurrences?from=2026-11-30&to=2026-11-30", headers=headers)
    assert response.status_code == 200
    assert [item["time"] for item in response.json()] == ["06:00", "06:30"]
