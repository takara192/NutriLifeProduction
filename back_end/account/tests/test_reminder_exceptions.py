import json
import re
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select

from nutrimate import db as models
from nutrimate import gemini, reminders
from nutrimate.main import create_app

PASSWORD = "password-123"
BLANK = {"action": None, "weekday": None, "week": None, "original_time": None, "new_weekday": None,
         "new_week": None, "new_time": None, "missing_fields": []}


def monday_of_next_week():
    today = reminders.local_today()
    return today - timedelta(days=today.weekday()) + timedelta(days=7)


@pytest.fixture
def client(tmp_path):
    with TestClient(create_app("sqlite:///" + (tmp_path / "t.db").as_posix())) as c:
        yield c


def login(client, email):
    client.post("/api/auth/register", json={"email": email, "password": PASSWORD})
    r = client.post("/api/auth/login", json={"email": email, "password": PASSWORD, "client": "mobile"})
    return {"Authorization": "Bearer " + r.json()["token"]}


@pytest.fixture
def headers(client):
    return login(client, "a@x.com")


def add_rules(client, *patterns):
    with client.app.state.database() as db:
        user_id = db.scalar(select(models.User.id).where(models.User.email == "a@x.com"))
        for pattern in patterns:
            db.add(models.ReminderRule(user_id=user_id, kind="workout", cron_pattern=pattern, device_tokens=[]))
        db.commit()


def gemini_says(monkeypatch, reply):
    monkeypatch.setattr(gemini, "generate_exception",
                        lambda text: reply if isinstance(reply, str) else json.dumps({**BLANK, **reply}))


def propose(client, headers, text="Đổi buổi thứ Năm tuần này"):
    return client.post("/api/reminders/exceptions/ai/draft", json={"text": text}, headers=headers)


def create(client, headers, **body):
    return client.post("/api/reminders/exceptions", json=body, headers=headers)


def fires(client, headers, start, end):
    r = client.get("/api/reminders/occurrences", params={"from": start.isoformat(), "to": end.isoformat()},
                   headers=headers)
    assert r.status_code == 200, r.text
    return [(i["date"], i["time"], i["source"]) for i in r.json()]


# ---- date resolution -------------------------------------------------------------------

def test_this_week_means_the_monday_to_sunday_week_containing_today():
    wednesday = date(2026, 12, 2)
    assert reminders.resolve_weekday(wednesday, "thu", "this") == date(2026, 12, 3)
    assert reminders.resolve_weekday(wednesday, "mon", "this") == date(2026, 11, 30)  # already past
    assert reminders.resolve_weekday(wednesday, "sun", "this") == date(2026, 12, 6)
    assert reminders.resolve_weekday(wednesday, "thu", "next") == date(2026, 12, 10)
    assert reminders.resolve_weekday(wednesday, "mon", None) == date(2026, 12, 7)  # next upcoming
    assert reminders.resolve_weekday(wednesday, "wed", None) == wednesday


# ---- the AI proposal -------------------------------------------------------------------

def test_move_this_week_targets_that_exact_reminder(client, headers, monkeypatch):
    today = reminders.local_today()
    weekday = reminders.WEEKDAYS[today.weekday()]
    add_rules(client, "30 6 * * *", "0 18 * * *")  # two reminders every day
    gemini_says(monkeypatch, {"action": "move", "weekday": weekday, "week": "this",
                              "original_time": "18:00", "new_time": "19:30"})
    body = propose(client, headers).json()
    assert body["status"] == "ok"
    assert body["proposal"] == {"action": "move", "occurrence_date": today.isoformat(),
                                "original_time": "18:00", "new_date": today.isoformat(), "new_time": "19:30"}


def test_proposal_picks_the_only_reminder_of_the_day_and_a_new_weekday(client, headers, monkeypatch):
    monday = monday_of_next_week()
    add_rules(client, "30 6 * * THU")
    gemini_says(monkeypatch, {"action": "move", "weekday": "thu", "week": "next", "new_weekday": "fri"})
    assert propose(client, headers).json()["proposal"] == {
        "action": "move", "occurrence_date": (monday + timedelta(days=3)).isoformat(),
        "original_time": "06:30", "new_date": (monday + timedelta(days=4)).isoformat(), "new_time": "06:30"}


def test_skip_without_a_time_covers_the_whole_day(client, headers, monkeypatch):
    add_rules(client, "30 6 * * THU", "0 18 * * THU")
    gemini_says(monkeypatch, {"action": "skip", "weekday": "thu", "week": "next"})
    assert propose(client, headers).json()["proposal"] == {
        "action": "skip", "occurrence_date": (monday_of_next_week() + timedelta(days=3)).isoformat(),
        "original_time": "", "new_date": None, "new_time": None}


@pytest.mark.parametrize("reply, expected", [
    ({"action": "move", "weekday": "thu", "week": "next", "new_time": "19:00"}, "các lần nhắc"),
    ({"action": "move", "weekday": "sat", "week": "next", "new_time": "19:00"}, "không có lịch nhắc"),
    ({"action": "move", "weekday": "thu", "week": "next", "original_time": "09:00", "new_time": "19:00"},
     "chỉ có lịch"),
    ({"action": "move", "weekday": "thu", "week": "next", "original_time": "18:00"}, "ngày hoặc giờ nào"),
    ({"action": None, "weekday": None, "missing_fields": ["action", "weekday"]}, "buổi nào"),
])
def test_unclear_requests_get_a_question_and_nothing_is_saved(client, headers, monkeypatch, reply, expected):
    add_rules(client, "30 6 * * THU", "0 18 * * THU")
    gemini_says(monkeypatch, reply)
    body = propose(client, headers).json()
    assert body["status"] == "needs_clarification" and re.search(expected, body["question"], re.I)
    assert client.get("/api/reminders/exceptions", headers=headers,
                      params={"from": "2000-01-01", "to": "2000-02-01"}).json() == []


def test_a_past_day_this_week_is_not_proposed(client, headers, monkeypatch):
    if reminders.local_today().weekday() == 0:
        pytest.skip("Monday has no earlier day in the same week")
    add_rules(client, "0 18 * * *")
    gemini_says(monkeypatch, {"action": "skip", "weekday": "mon", "week": "this"})
    assert "đã qua" in propose(client, headers).json()["question"]


def test_timeout_and_garbage_fall_back_to_manual(client, headers, monkeypatch):
    def timeout(text):
        raise gemini.GeminiTimeout()

    monkeypatch.setattr(gemini, "generate_exception", timeout)
    assert propose(client, headers).json() == {"status": "manual", "message": "Vui lòng nhập thủ công"}
    gemini_says(monkeypatch, "not json")
    assert propose(client, headers).json()["status"] == "manual"


# ---- saving, and the effect on what fires ------------------------------------------------

def test_skipping_one_occurrence_leaves_every_other_untouched(client, headers):
    monday = monday_of_next_week()
    wednesday = monday + timedelta(days=2)
    add_rules(client, "0 18 * * MON,WED,FRI")
    assert create(client, headers, action="skip", occurrence_date=wednesday.isoformat(),
                  original_time="18:00").status_code == 201
    got = fires(client, headers, monday, monday + timedelta(days=13))
    assert wednesday.isoformat() not in [d for d, _, _ in got]
    assert len(got) == 5  # 6 occurrences in two weeks minus the skipped one
    assert (monday.isoformat(), "18:00", "rule") in got
    assert ((wednesday + timedelta(days=7)).isoformat(), "18:00", "rule") in got


def test_moving_one_occurrence_changes_only_that_one(client, headers):
    monday = monday_of_next_week()
    wednesday, thursday = monday + timedelta(days=2), monday + timedelta(days=3)
    add_rules(client, "30 6 * * WED", "0 18 * * WED")
    r = create(client, headers, action="move", occurrence_date=wednesday.isoformat(), original_time="18:00",
               new_date=thursday.isoformat(), new_time="19:30")
    assert r.status_code == 201
    week = {"from": monday.isoformat(), "to": (monday + timedelta(days=6)).isoformat()}
    assert fires(client, headers, monday, monday + timedelta(days=6)) == [
        (wednesday.isoformat(), "06:30", "rule"), (thursday.isoformat(), "19:30", "moved")]
    moved = client.get("/api/reminders/occurrences", headers=headers, params=week).json()[1]
    assert moved["moved_from"] == {"date": wednesday.isoformat(), "time": "18:00"}
    # Next week's Wednesday keeps both reminders.
    assert len(fires(client, headers, monday + timedelta(days=7), monday + timedelta(days=13))) == 2


def test_move_without_a_time_is_resolved_when_the_day_has_one_reminder(client, headers):
    monday = monday_of_next_week()
    add_rules(client, "0 18 * * MON")
    r = create(client, headers, action="move", occurrence_date=monday.isoformat(),
               new_date=monday.isoformat(), new_time="20:00")
    assert r.status_code == 201 and r.json()["original_time"] == "18:00"


def test_invalid_exceptions_are_rejected(client, headers):
    monday = monday_of_next_week()
    add_rules(client, "0 18 * * MON", "0 7 * * MON")
    day = monday.isoformat()
    assert create(client, headers, action="skip",
                  occurrence_date=(monday + timedelta(days=1)).isoformat()).status_code == 400  # no reminder
    assert create(client, headers, action="skip", occurrence_date=day, original_time="09:00").status_code == 400
    assert create(client, headers, action="move", occurrence_date=day, new_date=day,
                  new_time="20:00").status_code == 400  # two reminders that day: which one?
    assert create(client, headers, action="skip", occurrence_date="2020-01-06").status_code == 400  # in the past
    assert create(client, headers, action="move", occurrence_date=day, original_time="18:00",
                  new_date=(monday + timedelta(days=200)).isoformat(), new_time="20:00").status_code == 400
    assert create(client, headers, action="move", occurrence_date=day, original_time="18:00").status_code == 422
    assert create(client, headers, action="skip", occurrence_date=day, new_time="20:00").status_code == 422


def test_same_occurrence_twice_replaces_the_exception(client, headers):
    monday = monday_of_next_week()
    add_rules(client, "0 18 * * MON")
    day = monday.isoformat()
    first = create(client, headers, action="skip", occurrence_date=day, original_time="18:00").json()
    second = create(client, headers, action="move", occurrence_date=day, original_time="18:00",
                    new_date=day, new_time="21:00").json()
    assert first["id"] == second["id"]
    assert fires(client, headers, monday, monday) == [(day, "21:00", "moved")]


def test_deleting_an_exception_restores_the_weekly_schedule(client, headers):
    monday = monday_of_next_week()
    add_rules(client, "0 18 * * MON")
    created = create(client, headers, action="skip", occurrence_date=monday.isoformat(),
                     original_time="18:00").json()
    assert fires(client, headers, monday, monday) == []
    assert client.delete(f"/api/reminders/exceptions/{created['id']}", headers=headers).status_code == 204
    assert fires(client, headers, monday, monday) == [(monday.isoformat(), "18:00", "rule")]


def test_exceptions_are_private(client, headers):
    monday = monday_of_next_week()
    add_rules(client, "0 18 * * MON")
    created = create(client, headers, action="skip", occurrence_date=monday.isoformat(),
                     original_time="18:00").json()
    stranger = login(client, "b@x.com")
    assert client.delete(f"/api/reminders/exceptions/{created['id']}", headers=stranger).status_code == 404
    assert client.delete("/api/reminders/exceptions/" + "0" * 32, headers=stranger).status_code == 404
    assert fires(client, headers, monday, monday) == []  # still skipped for the owner
    assert create(client, stranger, action="skip", occurrence_date=monday.isoformat()).status_code == 400


def test_auth_and_range_limits(client, headers):
    assert client.get("/api/reminders/occurrences",
                      params={"from": "2026-01-01", "to": "2026-01-02"}).status_code == 401
    assert client.get("/api/reminders/occurrences", headers=headers,
                      params={"from": "2026-01-01", "to": "2026-06-01"}).status_code == 422
    assert client.get("/api/reminders/occurrences", headers=headers,
                      params={"from": "2026-02-01", "to": "2026-01-01"}).status_code == 422


def test_exception_extraction_retries_a_temporary_error_once(client, headers, monkeypatch):
    monkeypatch.setattr(gemini, "RETRY_DELAY", 0)
    add_rules(client, "30 6 * * THU")
    answers = [gemini.GeminiUnavailable("HTTP 503 UNAVAILABLE", transient=True),
               json.dumps({**BLANK, "action": "skip", "weekday": "thu", "week": "next"})]
    calls = []

    def flaky(text):
        calls.append(text)
        answer = answers[len(calls) - 1]
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(gemini, "generate_exception", flaky)
    assert propose(client, headers).json()["status"] == "ok" and len(calls) == 2
