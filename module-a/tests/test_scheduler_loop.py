import asyncio
import time as clock
from datetime import datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from nutrimate import db as models
from nutrimate import main, reminders

PASSWORD = "password-123"


@pytest.fixture
def fast_sleep(monkeypatch):
    """Make the loop's pause 10 ms so several runs fit in a test."""
    real_sleep = asyncio.sleep

    async def quick(_seconds):
        await real_sleep(0.01)

    monkeypatch.setattr(main.asyncio, "sleep", quick)


def wait_for(condition, seconds=10):
    deadline = clock.monotonic() + seconds
    while clock.monotonic() < deadline:
        if condition():
            return True
        clock.sleep(0.02)
    return False


def test_loop_keeps_running_after_a_failed_run_and_stops_on_shutdown(tmp_path, monkeypatch, fast_sleep):
    monkeypatch.setenv("SCHEDULER_INTERVAL_SECONDS", "5")
    calls = []

    def flaky(database):
        calls.append(database)
        if len(calls) == 1:
            raise RuntimeError("database hiccup")

    monkeypatch.setattr(main, "run_once", flaky)
    with TestClient(main.create_app("sqlite:///" + (tmp_path / "t.db").as_posix())):
        assert wait_for(lambda: len(calls) >= 3)  # the first run failed, the loop carried on
    stopped_at = len(calls)
    clock.sleep(0.2)
    assert len(calls) == stopped_at  # nothing runs after shutdown


def test_built_in_scheduler_is_off_when_interval_is_zero(tmp_path, monkeypatch, fast_sleep):
    monkeypatch.setenv("SCHEDULER_INTERVAL_SECONDS", "0")
    calls = []
    monkeypatch.setattr(main, "run_once", lambda database: calls.append(1))
    with TestClient(main.create_app("sqlite:///" + (tmp_path / "t.db").as_posix())):
        clock.sleep(0.3)
    assert calls == []


@pytest.mark.parametrize("value", ["abc", "-1", "3", "601", "1.5"])
def test_bad_interval_is_rejected_at_startup(tmp_path, monkeypatch, value):
    monkeypatch.setenv("SCHEDULER_INTERVAL_SECONDS", value)
    with pytest.raises(ValueError, match="SCHEDULER_INTERVAL_SECONDS"):
        main.create_app("sqlite:///" + (tmp_path / "t.db").as_posix())


def test_running_app_creates_a_notification_for_a_due_reminder(tmp_path, monkeypatch, fast_sleep):
    monkeypatch.setenv("SCHEDULER_INTERVAL_SECONDS", "5")
    app = main.create_app("sqlite:///" + (tmp_path / "t.db").as_posix())
    with TestClient(app) as client:
        client.post("/api/auth/register", json={"email": "a@x.com", "password": PASSWORD})
        token = client.post("/api/auth/login", json={"email": "a@x.com", "password": PASSWORD,
                                                     "client": "mobile"}).json()["token"]
        now = datetime.now(reminders.LOCAL_TZ)
        rule = client.post("/api/reminders", headers={"Authorization": "Bearer " + token},
                           json={"type": "workout", "cron_pattern": f"{now.minute} {now.hour} * * *"})
        assert rule.status_code == 201

        def created():
            with app.state.database() as db:
                return db.scalars(select(models.Notification.reminder_rule_id)).all()

        assert wait_for(lambda: created() == [rule.json()["id"]])
        clock.sleep(0.3)  # more runs happen, but the unique key keeps it to one
        assert created() == [rule.json()["id"]]
