import threading
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from nutrimate import conditions, push, reminders, scheduler
from nutrimate import db as models
from nutrimate.main import create_app

PASSWORD = "password-123"
TOKEN = "ExponentPushToken[abc123]"


def next_thursday():
    today = reminders.local_today()
    return today - timedelta(days=today.weekday()) + timedelta(days=7 + 3)


def due_utc(day=None, clock="06:30"):
    """The UTC moment of the 06:30 local reminder, as an aware datetime like the real clock gives."""
    local = datetime.fromisoformat(f"{(day or next_thursday()).isoformat()}T{clock}")
    return reminders.local_to_utc(local).replace(tzinfo=UTC)


class FakePush:
    def __init__(self, fail=0, invalid=()):
        self.calls, self.fail, self.invalid = [], fail, list(invalid)
        self.lock = threading.Lock()

    def __call__(self, tokens, title, body, data):
        with self.lock:
            self.calls.append((tokens, title, body, data))
            if len(self.calls) <= self.fail:
                raise push.PushError("down")
        return push.PushResult(delivered=len(tokens) - len(self.invalid), invalid_tokens=self.invalid)


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "t.db").as_posix())) as c:
        yield c


@pytest.fixture
def headers(client):
    client.post("/api/auth/register", json={"email": "a@x.com", "password": PASSWORD})
    r = client.post("/api/auth/login", json={"email": "a@x.com", "password": PASSWORD, "client": "mobile"})
    return {"Authorization": "Bearer " + r.json()["token"]}


def make_rule(client, headers, kind="workout", tokens=(TOKEN,), cron="30 6 * * THU"):
    r = client.post("/api/reminders", headers=headers,
                    json={"type": kind, "cron_pattern": cron, "device_tokens": list(tokens)})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def run(client, now, sender=None, checks=None):
    return scheduler.run_once(client.app.state.database, now=now, push_sender=sender or FakePush(), checks=checks)


def rows(client):
    with client.app.state.database() as db:
        return db.scalars(select(models.Notification).order_by(models.Notification.scheduled_at)).all()


# ---- idempotency -----------------------------------------------------------------------

def test_running_twice_at_the_same_moment_creates_and_pushes_once(client, headers):
    make_rule(client, headers)
    sender, now = FakePush(), due_utc()
    assert run(client, now, sender) == 1
    assert run(client, now, sender) == 0
    assert len(rows(client)) == 1 and len(sender.calls) == 1


def test_registered_app_device_receives_push_and_transfers_with_sign_in(client, headers):
    path = "/api/auth/push-device"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=headers).json() == {"enabled": False}
    assert client.put(path, headers=headers, json={"token": "invalid"}).status_code == 422
    assert client.put(path, headers=headers, json={"token": TOKEN}).json() == {"enabled": True}
    first_rule = make_rule(client, headers, tokens=())
    first = FakePush()
    assert run(client, due_utc(), first) == 1
    assert first.calls[0][0] == [TOKEN]
    assert first.calls[0][3] == {"notification_id": rows(client)[0].id}
    assert rows(client)[0].reminder_rule_id == first_rule

    client.post("/api/auth/register", json={"email": "other@x.com", "password": PASSWORD})
    login = client.post("/api/auth/login", json={"email": "other@x.com", "password": PASSWORD, "client": "mobile"})
    other = {"Authorization": "Bearer " + login.json()["token"]}
    assert client.put(path, headers=other, json={"token": TOKEN}).json() == {"enabled": True}
    assert client.get(path, headers=headers).json() == {"enabled": False}
    second_rule = make_rule(client, other, tokens=())
    second = FakePush()
    assert run(client, due_utc(next_thursday() + timedelta(days=7)), second) == 2
    assert len(second.calls) == 1
    pushed = second.calls[0][3]["notification_id"]
    assert next(row for row in rows(client) if row.id == pushed).reminder_rule_id == second_rule

    assert client.delete(path, headers=other).status_code == 204
    assert client.get(path, headers=other).json() == {"enabled": False}
    assert client.put(path, headers=other, json={"token": TOKEN}).status_code == 200
    assert client.post("/api/auth/logout", headers=other).status_code == 204
    third = FakePush()
    assert run(client, due_utc(next_thursday() + timedelta(days=14)), third) == 2
    assert not third.calls


def test_later_runs_in_the_same_window_do_not_repeat_it(client, headers):
    make_rule(client, headers)
    sender = FakePush()
    for minutes in range(0, 5):
        run(client, due_utc() + timedelta(minutes=minutes), sender)
    assert len(rows(client)) == 1 and len(sender.calls) == 1


def test_concurrent_workers_produce_one_notification_and_one_push(client, headers):
    make_rule(client, headers)
    sender, now = FakePush(), due_utc()
    workers = [threading.Thread(target=run, args=(client, now, sender)) for _ in range(6)]
    for worker in workers:
        worker.start()
    for worker in workers:
        worker.join()
    assert len(rows(client)) == 1 and len(sender.calls) == 1


# ---- when it fires -----------------------------------------------------------------------

def test_nothing_is_sent_before_the_reminder_is_due(client, headers):
    make_rule(client, headers)
    sender = FakePush()
    assert run(client, due_utc() - timedelta(minutes=1), sender) == 0
    assert rows(client) == [] and sender.calls == []


def test_a_missed_reminder_is_caught_up_within_the_grace_period_only(client, headers):
    make_rule(client, headers)
    assert run(client, due_utc() + timedelta(minutes=4)) == 1
    other = due_utc(next_thursday() + timedelta(days=7))
    assert run(client, other + timedelta(minutes=6)) == 0  # too late: the reminder is stale


def test_exception_is_checked_before_sending(client, headers):
    rule = make_rule(client, headers)
    r = client.post(f"/api/reminders/{rule}/exceptions", headers=headers,
                    json={"action": "skip", "occurrence_date": next_thursday().isoformat()})
    assert r.status_code == 201
    sender = FakePush()
    assert run(client, due_utc(), sender) == 0 and sender.calls == []


# ---- the push -------------------------------------------------------------------------

def test_push_carries_the_notification_id_and_marks_it_sent(client, headers):
    make_rule(client, headers, kind="meal_log")
    sender = FakePush()
    run(client, due_utc(), sender)
    [(tokens, title, body, data)] = sender.calls
    [row] = rows(client)
    assert tokens == [TOKEN] and data == {"notification_id": row.id}
    assert title == "Nhắc ghi bữa ăn" and row.sent_at is not None


def test_rule_without_devices_gets_an_inbox_record_and_no_push(client, headers):
    make_rule(client, headers, tokens=())
    sender = FakePush()
    assert run(client, due_utc(), sender) == 1
    assert sender.calls == [] and rows(client)[0].sent_at is not None


def test_temporary_push_failure_is_retried_on_the_next_run_without_a_duplicate_row(client, headers):
    make_rule(client, headers)
    sender = FakePush(fail=1)
    run(client, due_utc(), sender)
    assert rows(client)[0].sent_at is None  # still pending
    run(client, due_utc() + timedelta(minutes=1), sender)
    assert len(rows(client)) == 1 and rows(client)[0].sent_at is not None and len(sender.calls) == 2
    run(client, due_utc() + timedelta(minutes=2), sender)
    assert len(sender.calls) == 2  # delivered once it succeeded


def test_dead_tokens_are_removed_from_the_rule(client, headers):
    rule = make_rule(client, headers, tokens=(TOKEN, "ExponentPushToken[dead]"))
    run(client, due_utc(), FakePush(invalid=["ExponentPushToken[dead]"]))
    assert client.get("/api/reminders", headers=headers).json()[0]["device_tokens"] == [TOKEN]
    assert client.get("/api/reminders", headers=headers).json()[0]["id"] == rule


def test_a_rule_deleted_before_delivery_sends_nothing(client, headers):
    rule = make_rule(client, headers)
    sender = FakePush(fail=1)
    run(client, due_utc(), sender)  # created, push failed, still pending
    client.delete(f"/api/reminders/{rule}", headers=headers)
    run(client, due_utc() + timedelta(minutes=1), sender)
    assert rows(client) == [] and len(sender.calls) == 1


# ---- conditions (data owned by other modules) ---------------------------------------------

def test_done_condition_skips_the_reminder(client, headers):
    make_rule(client, headers, kind="meal_log")
    sender = FakePush()
    seen = []

    def meal_already_logged(db, user_id, due_local):
        seen.append(due_local)
        return True

    assert run(client, due_utc(), sender, checks={"meal_log": meal_already_logged}) == 0
    assert rows(client) == [] and sender.calls == []
    assert seen and seen[0] == datetime.fromisoformat(f"{next_thursday()}T06:30")


def test_not_done_condition_still_sends(client, headers):
    make_rule(client, headers, kind="workout")
    sender = FakePush()
    assert run(client, due_utc(), sender, checks={"workout": lambda db, user, due: False}) == 1
    assert len(sender.calls) == 1


def test_condition_only_applies_to_its_own_reminder_type(client, headers):
    make_rule(client, headers, kind="workout")
    assert run(client, due_utc(), checks={"meal_log": lambda db, user, due: True}) == 1


def test_a_condition_that_crashes_defers_the_reminder_until_status_recovers(client, headers):
    make_rule(client, headers)

    def broken(db, user, due):
        raise RuntimeError("module B is down")

    assert run(client, due_utc(), checks={"workout": broken}) == 0
    assert rows(client) == []
    assert run(client, due_utc() + timedelta(minutes=1), checks={"workout": lambda *args: False}) == 1


def test_condition_becoming_true_cancels_a_pending_unsent_reminder(client, headers):
    make_rule(client, headers)
    sender = FakePush(fail=1)
    done = {"value": False}
    checks = {"workout": lambda db, user, due: done["value"]}
    run(client, due_utc(), sender, checks)
    done["value"] = True  # the user logs the workout while the push is being retried
    run(client, due_utc() + timedelta(minutes=1), sender, checks)
    assert rows(client) == [] and len(sender.calls) == 1


def test_register_installs_a_default_check():
    conditions.CHECKS.clear()
    conditions.register("workout", lambda db, user, due: True)
    try:
        assert conditions.already_done(None, "workout", "u", datetime(2026, 1, 1)) is True
        assert conditions.already_done(None, "meal_log", "u", datetime(2026, 1, 1)) is False
    finally:
        conditions.CHECKS.clear()


# ---- the Expo sender itself ---------------------------------------------------------------

def post_returning(monkeypatch, response):
    sent = []

    def fake_post(url, json, headers, timeout):
        sent.append((url, json, headers))
        if isinstance(response, Exception):
            raise response
        return httpx.Response(response[0], json=response[1], request=httpx.Request("POST", url))

    monkeypatch.setattr(httpx, "post", fake_post)
    return sent


def test_expo_sender_reads_tickets_and_skips_foreign_tokens(monkeypatch):
    monkeypatch.setenv("PUSH_PROVIDER", "expo")
    tickets = {"data": [{"status": "ok"},
                        {"status": "error", "details": {"error": "DeviceNotRegistered"}}]}
    sent = post_returning(monkeypatch, (200, tickets))
    result = push.send([TOKEN, "ExponentPushToken[old]", "raw-fcm-token"], "T", "B", {"notification_id": "n1"})
    assert result.delivered == 1 and result.invalid_tokens == ["ExponentPushToken[old]"]
    [(url, messages, _)] = sent
    assert url == push.EXPO_URL and [m["to"] for m in messages] == [TOKEN, "ExponentPushToken[old]"]
    assert messages[0]["data"] == {"notification_id": "n1"}


@pytest.mark.parametrize("response", [(503, {}), (429, {}), httpx.ReadTimeout("slow"), (200, {"oops": 1})])
def test_expo_sender_reports_temporary_failures(monkeypatch, response):
    monkeypatch.setenv("PUSH_PROVIDER", "expo")
    post_returning(monkeypatch, response)
    with pytest.raises(push.PushError):
        push.send([TOKEN], "T", "B", {})


def test_expo_sender_can_be_switched_off(monkeypatch):
    monkeypatch.setenv("PUSH_PROVIDER", "none")
    sent = post_returning(monkeypatch, (200, {"data": []}))
    assert push.send([TOKEN], "T", "B", {}).delivered == 0 and sent == []


# ---- A3 acceptance checklist -------------------------------------------------------------

def set_active(client, headers, rule, active, cron="30 6 * * THU", kind="workout"):
    r = client.put(f"/api/reminders/{rule}", headers=headers, json={
        "type": kind, "cron_pattern": cron, "is_active": active, "device_tokens": [TOKEN]})
    assert r.status_code == 200, r.text


def test_turning_a_reminder_off_stops_it_and_turning_it_on_restores_it(client, headers):
    rule = make_rule(client, headers)
    sender = FakePush()
    set_active(client, headers, rule, False)
    assert run(client, due_utc(), sender) == 0 and rows(client) == [] and sender.calls == []
    set_active(client, headers, rule, True)  # back on before next week's Thursday
    next_week = due_utc(next_thursday() + timedelta(days=7))
    assert run(client, next_week, sender) == 1
    assert len(sender.calls) == 1 and len(rows(client)) == 1


def test_turning_off_cancels_a_notification_that_is_still_pending(client, headers):
    rule = make_rule(client, headers)
    sender = FakePush(fail=1)
    run(client, due_utc(), sender)  # push failed, so the notification is still pending
    set_active(client, headers, rule, False)
    run(client, due_utc() + timedelta(minutes=1), sender)
    assert rows(client) == [] and len(sender.calls) == 1


class FakeUserData:
    """Stand-in for modules B/C/D, which are not in this repository yet."""

    def __init__(self):
        self.meals_logged, self.plans = set(), set()  # {(user_id, date)}

    def checks(self):
        return {"meal_log": lambda db, user, due: (user, due.date()) in self.meals_logged,
                "meal_plan": lambda db, user, due: (user, due.date()) in self.plans}


def user_id(client):
    with client.app.state.database() as db:
        return db.scalar(select(models.User.id))


def test_logged_meal_means_no_meal_reminder_but_missing_plan_still_gets_one(client, headers):
    make_rule(client, headers, kind="meal_log")
    make_rule(client, headers, kind="meal_plan")
    data, sender = FakeUserData(), FakePush()
    data.meals_logged.add((user_id(client), next_thursday()))
    assert run(client, due_utc(), sender, checks=data.checks()) == 1
    assert [call[1] for call in sender.calls] == ["Nhắc lập thực đơn"]


def test_existing_plan_means_no_plan_reminder_but_unlogged_meal_still_gets_one(client, headers):
    make_rule(client, headers, kind="meal_log")
    make_rule(client, headers, kind="meal_plan")
    data, sender = FakeUserData(), FakePush()
    data.plans.add((user_id(client), next_thursday()))
    assert run(client, due_utc(), sender, checks=data.checks()) == 1
    assert [call[1] for call in sender.calls] == ["Nhắc ghi bữa ăn"]


def test_a_condition_only_looks_at_its_own_day(client, headers):
    make_rule(client, headers, kind="meal_log")
    data, sender = FakeUserData(), FakePush()
    data.meals_logged.add((user_id(client), next_thursday() - timedelta(days=1)))  # logged yesterday only
    assert run(client, due_utc(), sender, checks=data.checks()) == 1


def test_push_payload_key_matches_what_the_app_reads(client, headers):
    make_rule(client, headers)
    sender = FakePush()
    run(client, due_utc(), sender)
    [(_, _, _, data)] = sender.calls
    assert list(data) == ["notification_id"]  # front_end/push.native.js reads data.notification_id
    assert len(data["notification_id"]) == 32 and data["notification_id"].isalnum()
