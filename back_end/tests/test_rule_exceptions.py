from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from nutrimate import db as models
from nutrimate import reminders, scheduler
from nutrimate.main import create_app

PASSWORD = "password-123"


def monday_of_next_week():
    today = reminders.local_today()
    return today - timedelta(days=today.weekday()) + timedelta(days=7)


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "t.db").as_posix())) as c:
        yield c


def login(client, email="a@x.com"):
    client.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD, "client": "mobile"})
    return {"Authorization": "Bearer " + r.json()["token"]}


@pytest.fixture
def headers(client):
    return login(client)


def make_rule(client, headers, cron="30 6 * * THU", kind="workout"):
    r = client.post("/api/reminders", json={"type": kind, "cron_pattern": cron}, headers=headers)
    assert r.status_code == 201, r.text
    return r.json()["id"]


def except_(client, headers, rule_id, **body):
    return client.post(f"/api/reminders/{rule_id}/exceptions", json=body, headers=headers)


def fires(client, headers, start, end):
    r = client.get("/api/reminders/occurrences", params={"from": start.isoformat(), "to": end.isoformat()},
                   headers=headers)
    return [(i["date"], i["time"], i["source"]) for i in r.json()]


def window_for(day, clock, minutes=1):
    """UTC window that contains the local moment `day` `clock`."""
    local = datetime.fromisoformat(f"{day.isoformat()}T{clock}")
    start = reminders.local_to_utc(local)
    return start, start + timedelta(minutes=minutes)


def tick(client, start, end, sender=None):
    with client.app.state.database() as db:
        return reminders.schedule_notifications(db, start, end, sender)


def all_notifications(client):
    with client.app.state.database() as db:
        return db.scalars(select(models.Notification).order_by(models.Notification.scheduled_at)).all()


def notifications(client):
    with client.app.state.database() as db:
        return [(n.reminder_rule_id, n.scheduled_at) for n in db.scalars(select(models.Notification))]


def test_moving_this_weeks_thursday_to_friday_changes_only_that_occurrence(client, headers):
    monday = monday_of_next_week()
    thursday, friday = monday + timedelta(days=3), monday + timedelta(days=4)
    rule = make_rule(client, headers)
    r = except_(client, headers, rule, action="move", occurrence_date=thursday.isoformat(),
                new_date=friday.isoformat(), new_time="06:30")
    assert r.status_code == 201 and r.json()["reminder_rule_id"] == rule and r.json()["original_time"] == "06:30"
    got = fires(client, headers, monday, monday + timedelta(days=13))
    assert got == [(friday.isoformat(), "06:30", "moved"),
                   ((thursday + timedelta(days=7)).isoformat(), "06:30", "rule")]


def test_scheduler_checks_exceptions_before_creating_notifications(client, headers):
    monday = monday_of_next_week()
    thursday, friday = monday + timedelta(days=3), monday + timedelta(days=4)
    rule = make_rule(client, headers)
    except_(client, headers, rule, action="move", occurrence_date=thursday.isoformat(),
            new_date=friday.isoformat(), new_time="06:30")
    # The original Thursday slot must not produce a notification ...
    assert tick(client, *window_for(thursday, "06:30")) == 0 and notifications(client) == []
    # ... the moved Friday slot must ...
    assert tick(client, *window_for(friday, "06:30")) == 1
    assert notifications(client) == [(rule, reminders.local_to_utc(datetime.fromisoformat(f"{friday}T06:30")))]
    # ... and the following Thursday keeps its normal schedule.
    assert tick(client, *window_for(thursday + timedelta(days=7), "06:30")) == 1
    assert len(notifications(client)) == 2


def test_skipped_occurrence_creates_no_notification_but_the_next_one_does(client, headers):
    thursday = monday_of_next_week() + timedelta(days=3)
    rule = make_rule(client, headers)
    assert except_(client, headers, rule, action="skip", occurrence_date=thursday.isoformat()).status_code == 201
    assert tick(client, *window_for(thursday, "06:30")) == 0
    assert tick(client, *window_for(thursday + timedelta(days=7), "06:30")) == 1


def test_scheduler_is_idempotent(client, headers):
    thursday = monday_of_next_week() + timedelta(days=3)
    make_rule(client, headers)
    window = window_for(thursday, "06:30", minutes=60)
    assert tick(client, *window) == 1
    assert tick(client, *window) == 0
    assert len(notifications(client)) == 1


def test_an_exception_cancels_a_pending_notification_but_keeps_sent_ones(client, headers):
    from nutrimate import push

    def failing(*args):
        raise push.PushError("down")

    def working(tokens, title, body, data):
        return push.PushResult(delivered=len(tokens))

    monday = monday_of_next_week()
    thursday, friday = monday + timedelta(days=3), monday + timedelta(days=4)
    r = client.post("/api/reminders", headers=headers, json={
        "type": "workout", "cron_pattern": "30 6,18 * * THU", "device_tokens": ["ExponentPushToken[x]"]})
    rule = r.json()["id"]
    assert tick(client, *window_for(thursday, "06:30"), failing) == 1   # created, push failed: pending
    assert tick(client, *window_for(thursday, "18:30"), working) == 1   # created and delivered
    assert [n.sent_at is None for n in all_notifications(client)] == [True, False]
    assert except_(client, headers, rule, action="move", occurrence_date=thursday.isoformat(),
                   original_time="06:30", new_date=friday.isoformat(), new_time="07:00").status_code == 201
    assert except_(client, headers, rule, action="skip", occurrence_date=thursday.isoformat(),
                   original_time="18:30").status_code == 201
    remaining = notifications(client)
    assert len(remaining) == 1  # the pending 06:30 was cancelled; the delivered 18:30 stays as history
    assert remaining[0][1] == reminders.local_to_utc(datetime.fromisoformat(f"{thursday}T18:30"))
    assert tick(client, *window_for(thursday, "00:00", minutes=24 * 60), working) == 0  # nothing comes back


def test_exception_is_scoped_to_its_own_rule(client, headers):
    thursday = monday_of_next_week() + timedelta(days=3)
    first = make_rule(client, headers, "30 6 * * THU")
    second = make_rule(client, headers, "30 6 * * THU", kind="meal_log")  # same slot, different rule
    assert except_(client, headers, first, action="skip", occurrence_date=thursday.isoformat()).status_code == 201
    assert tick(client, *window_for(thursday, "06:30")) == 1
    assert [n[0] for n in notifications(client)] == [second]


def test_exception_works_on_non_workout_rules_too(client, headers):
    friday = monday_of_next_week() + timedelta(days=4)
    rule = make_rule(client, headers, "0 20 * * *", kind="meal_log")
    r = except_(client, headers, rule, action="move", occurrence_date=friday.isoformat(),
                new_date=friday.isoformat(), new_time="21:30")
    assert r.status_code == 201
    assert tick(client, *window_for(friday, "20:00")) == 0
    assert tick(client, *window_for(friday, "21:30")) == 1


def test_deleting_the_exception_brings_the_original_back(client, headers):
    thursday = monday_of_next_week() + timedelta(days=3)
    rule = make_rule(client, headers)
    created = except_(client, headers, rule, action="skip", occurrence_date=thursday.isoformat()).json()
    assert tick(client, *window_for(thursday, "06:30")) == 0
    assert client.delete(f"/api/reminders/exceptions/{created['id']}", headers=headers).status_code == 204
    assert tick(client, *window_for(thursday, "06:30")) == 1


def test_rule_must_exist_belong_to_the_caller_and_fire_that_day(client, headers):
    thursday = monday_of_next_week() + timedelta(days=3)
    rule = make_rule(client, headers)
    stranger = login(client, "b@x.com")
    day = thursday.isoformat()
    assert except_(client, stranger, rule, action="skip", occurrence_date=day).status_code == 404
    assert except_(client, headers, "0" * 32, action="skip", occurrence_date=day).status_code == 404
    assert except_(client, headers, rule, action="skip",
                   occurrence_date=(thursday + timedelta(days=1)).isoformat()).status_code == 400
    assert except_(client, headers, rule, action="skip", occurrence_date=day, original_time="09:00").status_code == 400
    assert client.delete(f"/api/reminders/{rule}", headers=headers).status_code == 204
    assert except_(client, headers, rule, action="skip", occurrence_date=day).status_code == 404  # deleted rule


def test_deleted_rule_stops_producing_notifications_even_for_a_moved_occurrence(client, headers):
    monday = monday_of_next_week()
    thursday, friday = monday + timedelta(days=3), monday + timedelta(days=4)
    rule = make_rule(client, headers)
    except_(client, headers, rule, action="move", occurrence_date=thursday.isoformat(),
            new_date=friday.isoformat(), new_time="06:30")
    client.delete(f"/api/reminders/{rule}", headers=headers)
    assert tick(client, *window_for(friday, "06:30")) == 0


def test_user_level_move_is_attached_to_a_rule_so_it_can_be_scheduled(client, headers):
    monday = monday_of_next_week()
    thursday, friday = monday + timedelta(days=3), monday + timedelta(days=4)
    rule = make_rule(client, headers)
    r = client.post("/api/reminders/exceptions", headers=headers, json={
        "action": "move", "occurrence_date": thursday.isoformat(),
        "new_date": friday.isoformat(), "new_time": "07:15"})
    assert r.status_code == 201 and r.json()["reminder_rule_id"] == rule
    assert tick(client, *window_for(friday, "07:15")) == 1


def test_scheduler_entry_point_uses_a_window_around_now(client, headers):
    thursday = monday_of_next_week() + timedelta(days=3)
    make_rule(client, headers)
    due = reminders.local_to_utc(datetime.fromisoformat(f"{thursday}T06:30")).replace(tzinfo=UTC)
    early = due - timedelta(minutes=1)
    assert scheduler.run_once(client.app.state.database, now=early) == 0  # not due yet: nothing is sent early
    assert scheduler.run_once(client.app.state.database, now=due) == 1
    assert scheduler.run_once(client.app.state.database, now=due) == 0
