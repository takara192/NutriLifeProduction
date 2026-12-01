from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from nutrimate import db as models, gemini, push, reminders, scheduler
from nutrimate.auth import digest
from nutrimate.main import create_app


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "a.db").as_posix()),
                    raise_server_exceptions=False) as client:
        with client.app.state.database() as db:
            db.add_all([models.User(id="u1", email="one@example.com", password="unused"),
                        models.User(id="u2", email="two@example.com", password="unused")])
            db.flush()
            for number in (1, 2):
                db.add(models.Session(id=f"s{number}", user_id=f"u{number}",
                                      digest=digest(str(number) * 43), device="Test",
                                      expires="2099-01-01T00:00:00+00:00"))
            db.commit()
        yield client


def headers(number=1):
    return {"Authorization": "Bearer " + str(number) * 43}


def next_monday():
    today = reminders.local_today()
    return today + timedelta(days=7 - today.weekday())


def create_ready(client, start=None):
    row = client.post("/api/setup-drafts", headers=headers(), json={}).json()
    response = client.patch(f"/api/setup-drafts/{row['id']}", headers=headers(), json={
        "revision": row["revision"],
        "goal": {"effective_date": (start or next_monday()).isoformat(), "calories_target": 2000},
        "schedule": {"sessions_per_week": 2, "free_days": ["tue", "thu"], "reminder_times": ["19:30"]},
    })
    assert response.status_code == 200, response.text
    return response.json()


def test_draft_clarification_persists_and_can_be_reopened(client, monkeypatch):
    from nutrimate.routers import setup
    replies = iter([
        gemini.Extraction(sessions_per_week=2, free_days=["tue", "thu"], reminder_times=[], missing_fields=["reminder_times"]),
        gemini.Extraction(sessions_per_week=2, free_days=["tue", "thu"], reminder_times=["19:30"], missing_fields=[]),
    ])
    texts = []
    def extract(text):
        texts.append(text)
        return next(replies)
    monkeypatch.setattr(setup, "extract_plan", extract)
    row = client.post("/api/setup-drafts", headers=headers(), json={"text": "Tập hai buổi thứ Ba, Năm, rảnh sau 19 giờ"}).json()
    assert row["ai_status"] == "needs_clarification" and "mấy giờ" in row["question"]
    assert client.get(f"/api/setup-drafts/{row['id']}", headers=headers(2)).status_code == 404
    assert client.get("/api/setup-drafts", headers=headers()).json()[0]["id"] == row["id"]
    edited = client.patch(f"/api/setup-drafts/{row['id']}", headers=headers(), json={
        "revision": 1, "answer": "19 giờ 30 cả hai ngày, bắt đầu tuần sau"}).json()
    assert edited["revision"] == 2 and edited["schedule"]["reminder_times"] == ["19:30"]
    assert edited["suggested_effective_date"] == next_monday().isoformat()
    assert "Tập hai buổi" in texts[1] and "19 giờ 30" in texts[1]
    assert client.get("/api/goals/history", headers=headers()).json() == []


def test_confirmation_retries_return_same_result_and_stale_edits_fail(client):
    row = create_ready(client)
    path = f"/api/setup-drafts/{row['id']}"
    assert client.patch(path, headers=headers(), json={"revision": 1}).status_code == 409
    result = client.post(path + "/confirm", headers=headers(), json={"revision": 2})
    assert result.status_code == 201, result.text
    assert client.post(path + "/confirm", headers=headers(), json={"revision": 2}).json() == result.json()
    assert client.post(path + "/confirm", headers=headers(), json={"revision": 1}).status_code == 409
    assert client.patch(path, headers=headers(), json={"revision": 2}).status_code == 409
    assert len(client.get("/api/goals/history", headers=headers()).json()) == 1
    assert len(client.get("/api/reminders", headers=headers()).json()) == 1


def test_failed_confirmation_rolls_back_everything(client, monkeypatch):
    from nutrimate.routers import setup
    row = create_ready(client)
    def broken(*args):
        raise RuntimeError("database failure")
    monkeypatch.setattr(setup, "apply_dated_schedule", broken)
    response = client.post(f"/api/setup-drafts/{row['id']}/confirm", headers=headers(), json={"revision": 2})
    assert response.status_code == 500
    with client.app.state.database() as db:
        assert db.get(models.SetupDraft, row["id"]).status == "editing"
        assert db.scalar(select(models.GoalVersion.id)) is None


def test_expired_and_incomplete_drafts_cannot_be_applied(client):
    row = client.post("/api/setup-drafts", headers=headers(), json={}).json()
    path = f"/api/setup-drafts/{row['id']}"
    assert client.post(path + "/confirm", headers=headers(), json={"revision": 1}).status_code == 422
    with client.app.state.database() as db:
        db.get(models.SetupDraft, row["id"]).expires = "2000-01-01T00:00:00+00:00"
        db.commit()
    assert client.patch(path, headers=headers(), json={"revision": 1}).status_code == 410


def test_future_schedule_keeps_old_schedule_until_effective_date(client):
    start = next_monday()
    client.post("/api/reminders", headers=headers(), json={"type": "workout", "cron_pattern": "0 18 * * *"})
    row = create_ready(client, start)
    client.post(f"/api/setup-drafts/{row['id']}/confirm", headers=headers(), json={"revision": 2})
    with client.app.state.database() as db:
        before = reminders.occurrences(db, "u1", start - timedelta(days=1), start - timedelta(days=1))
        after = reminders.occurrences(db, "u1", start, start + timedelta(days=6))
    assert [i["time"] for i in before] == ["18:00"]
    assert [i["time"] for i in after] == ["19:30", "19:30"]
    assert client.get(f"/api/goals/active?date={start - timedelta(days=1)}", headers=headers()).status_code == 404


def test_global_skip_does_not_cancel_other_accounts(client):
    start = next_monday()
    with client.app.state.database() as db:
        db.add_all([models.ReminderRule(user_id=f"u{n}", kind="workout", cron_pattern="0 18 * * MON") for n in (1, 2)])
        db.add(models.ReminderException(user_id="u1", occurrence_date=start, original_time="", action="skip"))
        db.commit()
        occurrences = reminders.occurrences(db, None, start, start)
    assert [item["user_id"] for item in occurrences] == ["u2"]


def test_outbox_retries_only_failed_device_and_preserves_success(client):
    day = next_monday()
    due = reminders.local_to_utc(datetime.combine(day, datetime.min.time()).replace(hour=18)).replace(tzinfo=UTC)
    client.post("/api/reminders", headers=headers(), json={"type": "workout", "cron_pattern": "0 18 * * MON",
                                                       "device_tokens": ["ExpoPushToken[a]", "ExpoPushToken[b]"]})
    calls = []
    def sender(tokens, *args):
        calls.append(tokens)
        return push.PushResult(delivered=1, retry_tokens=["ExpoPushToken[b]"] if len(calls) == 1 else [])
    scheduler.run_once(client.app.state.database, due, sender)
    scheduler.run_once(client.app.state.database, due + timedelta(minutes=1), sender)
    assert calls == [["ExpoPushToken[a]", "ExpoPushToken[b]"], ["ExpoPushToken[b]"]]
    with client.app.state.database() as db:
        assert [d.status for d in db.scalars(select(models.PushDelivery))] == ["sent", "sent"]
        assert db.scalar(select(models.Notification)).sent_at is not None


def test_worker_lease_can_be_recovered_after_crash(client):
    day = next_monday()
    due = reminders.local_to_utc(datetime.combine(day, datetime.min.time()).replace(hour=18)).replace(tzinfo=UTC)
    rule = client.post("/api/reminders", headers=headers(), json={"type": "workout", "cron_pattern": "0 18 * * MON",
        "device_tokens": ["ExpoPushToken[a]"]}).json()
    with client.app.state.database() as db:
        db.add(models.Notification(user_id="u1", reminder_rule_id=rule["id"], scheduled_at=due.replace(tzinfo=None),
                                   claim_until=models.stamp(models.now() - timedelta(seconds=1))))
        db.commit()
    calls = []
    def sender(tokens, *args):
        calls.append(tokens)
        return push.PushResult(delivered=1)
    scheduler.run_once(client.app.state.database, due, sender)
    assert calls == [["ExpoPushToken[a]"]]


def test_invalid_birthdate_is_rejected(client):
    assert client.put("/api/profile", headers=headers(), json={"birth_date": "2099-01-01"}).status_code == 422


def test_partial_reminder_update_preserves_schedule_and_owner(client):
    created = client.post("/api/reminders", headers=headers(), json={
        "type": "meal_log", "cron_pattern": "0 20 * * MON,TUE,WED,THU,FRI"}).json()
    path = f"/api/reminders/{created['id']}"
    assert client.patch(path, headers=headers(2), json={"is_active": False}).status_code == 404
    result = client.patch(path, headers=headers(), json={"is_active": False})
    assert result.status_code == 200 and result.json()["cron_pattern"] == created["cron_pattern"]
    assert result.json()["is_active"] is False
    assert client.patch(path, headers=headers(), json={"cron_pattern": "invalid"}).status_code == 422


def test_move_requires_unique_source_and_unoccupied_destination(client):
    day = next_monday()
    first = client.post("/api/reminders", headers=headers(), json={
        "type": "workout", "cron_pattern": "0 18,20 * * MON"}).json()
    client.post("/api/reminders", headers=headers(), json={"type": "workout", "cron_pattern": "0 18 * * MON"})
    body = {"action": "move", "occurrence_date": day.isoformat(), "original_time": "18:00",
            "new_date": day.isoformat(), "new_time": "19:30"}
    assert client.post("/api/reminders/exceptions", headers=headers(), json=body).status_code == 409
    path = f"/api/reminders/{first['id']}/exceptions"
    assert client.post(path, headers=headers(), json={**body, "new_time": "20:00"}).status_code == 409
    assert client.post(path, headers=headers(), json=body).status_code == 201


def test_simultaneous_confirmation_replays_one_committed_result(client):
    from concurrent.futures import ThreadPoolExecutor
    row = create_ready(client)
    def submit(_):
        return client.post(f"/api/setup-drafts/{row['id']}/confirm", headers=headers(), json={"revision": 2})
    with ThreadPoolExecutor(max_workers=3) as pool:
        results = list(pool.map(submit, range(3)))
    assert [r.status_code for r in results] == [201, 201, 201]
    assert all(r.json() == results[0].json() for r in results)
    with client.app.state.database() as db:
        assert len(db.scalars(select(models.GoalVersion)).all()) == 1
        assert len(db.scalars(select(models.ReminderRule)).all()) == 1
