import json
from datetime import timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from nutrimate import assistant, gemini, local_parser, reminders
from nutrimate.auth import digest
from nutrimate.db import Session, User
from nutrimate.main import create_app


@pytest.mark.parametrize("text,expected", [
    ("Tôi muốn tập 3 buổi mỗi tuần vào thứ 2, 4, 6, nhắc lúc 18:00", (3, ["mon", "wed", "fri"], ["18:00"], [])),
    ("Tập hai buổi thứ Ba và thứ Năm, rảnh sau 19 giờ", (2, ["tue", "thu"], [], ["reminder_times"])),
    ("Tập hai buổi thứ Ba và thứ Năm, rảnh sau 19 giờ\nTrả lời bổ sung: 19 giờ 30 cả hai ngày, bắt đầu tuần sau",
     (2, ["tue", "thu"], ["19:30"], [])),
    ("Tập 2 buổi cuối tuần, nhắc lúc 7h30 sáng", (2, ["sat", "sun"], ["07:30"], [])),
    ("Tập 6 buổi từ thứ 2 đến thứ 7, nhắc 6h sáng và 8h tối", (6, ["mon", "tue", "wed", "thu", "fri", "sat"], ["06:00", "20:00"], [])),
    ("Nhắc lúc sáu giờ chiều thứ hai và thứ sáu", (None, ["mon", "fri"], ["18:00"], ["sessions_per_week"])),
    ("Tập 3 buổi thứ 2, 4, 6 lúc 18:00\nTrả lời bổ sung: đổi thành hai buổi thứ Ba và thứ Năm lúc 19:30",
     (2, ["tue", "thu"], ["19:30"], [])),
    ("Tập 9 buổi thứ 2 lúc 25:00", (None, ["mon"], [], ["sessions_per_week", "reminder_times"])),
    ("Tôi muốn khỏe hơn", (None, [], [], ["sessions_per_week", "free_days", "reminder_times"])),
    ("Tập ba buổi thứ 2, 4, 6 lúc 6 giờ rưỡi tối", (3, ["mon", "wed", "fri"], ["18:30"], [])),
])
def test_local_goal_parses_only_explicit_supported_fields(text, expected):
    plan = gemini.Extraction.model_validate(local_parser.goal(text))
    assert (plan.sessions_per_week, plan.free_days, plan.reminder_times, plan.missing_fields) == expected


def test_local_exception_separates_source_destination_and_weeks():
    plan = gemini.ExceptionExtraction.model_validate(local_parser.exception(
        "Dời buổi thứ Năm tuần này lúc 18:00 sang thứ Sáu tuần sau lúc 19:30"))
    assert (plan.action, plan.weekday, plan.week, plan.original_time) == ("move", "thu", "this", "18:00")
    assert (plan.new_weekday, plan.new_week, plan.new_time) == ("fri", "next", "19:30")
    assert plan.missing_fields == []


def test_local_skip_and_followup():
    skipped = local_parser.exception("Hủy buổi thứ Năm tuần sau")
    assert (skipped["action"], skipped["weekday"], skipped["week"]) == ("skip", "thu", "next")
    moved = local_parser.exception("Dời buổi thứ Năm tuần này\nTrả lời: thứ Sáu lúc 19:30")
    assert (moved["weekday"], moved["new_weekday"], moved["new_time"]) == ("thu", "fri", "19:30")


def test_ambiguous_source_requires_clarification():
    result = local_parser.exception("Dời thứ Ba và thứ Năm sang thứ Sáu lúc 19:30")
    assert result["weekday"] is None and "weekday" in result["missing_fields"]


def test_local_provider_never_makes_network_requests(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "local")
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("local mode must not call the network"))
    assert assistant.extract_plan("Tập 3 buổi thứ 2, 4, 6 lúc 18:00").sessions_per_week == 3
    assert assistant.extract_exception("Bỏ buổi thứ Năm tuần sau").action == "skip"
    assert assistant.configuration()["is_llm"] is False


def test_ollama_sends_json_schema_and_validates_response(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_MODEL", "test-model")
    monkeypatch.setenv("OLLAMA_URL", "http://127.0.0.1:11434/")
    seen = {}
    def post(url, **kwargs):
        seen.update(url=url, **kwargs)
        result = local_parser.goal("Tập 2 buổi thứ Ba và thứ Năm lúc 19:30")
        return httpx.Response(200, request=httpx.Request("POST", url), json={"message": {"content": json.dumps(result)}})
    monkeypatch.setattr(httpx, "post", post)
    assert assistant.extract_plan("Tập 2 buổi...").sessions_per_week == 2
    assert seen["url"] == "http://127.0.0.1:11434/api/chat"
    assert seen["json"]["format"] == gemini.Extraction.model_json_schema()
    assert seen["json"]["stream"] is False
    assert seen["json"]["think"] is False
    assert seen["timeout"] == 120.0


def test_weekday_grounding_preserves_user_text_and_adds_canonical_codes():
    text = "Thứ Ba và thứ Năm, Chủ nhật; thu 2, thứ Tư."
    assert assistant.annotate_weekdays(text) == "Thứ Ba [tue] và thứ Năm [thu], Chủ nhật [sun]; thu 2 [mon], thứ Tư [wed]."


def test_grounding_expands_day_lists_and_annotates_clock_units():
    result = assistant.grounded_text("Thứ 2, 4, 6 lúc 8 giờ tối")
    assert "[mon]" in result and "[wed]" in result and "[fri]" in result
    assert "[clock=20:00]" in result


def test_model_cannot_fill_fields_that_have_no_source_mentions(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_MODEL", "test-model")
    invented = {"sessions_per_week": 3, "free_days": ["mon"], "reminder_times": ["18:00"], "missing_fields": []}
    monkeypatch.setattr(httpx, "post", lambda url, **kwargs: httpx.Response(200, request=httpx.Request("POST", url),
        json={"message": {"content": json.dumps(invented)}}))
    result = assistant.extract_plan("Tôi muốn tập ba buổi mỗi tuần")
    assert result.sessions_per_week == 3
    assert result.free_days == [] and result.reminder_times == []
    assert result.missing_fields == ["free_days", "reminder_times"]


def test_availability_boundary_is_not_accepted_as_a_reminder_time(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_MODEL", "test-model")
    proposed = {"sessions_per_week": 2, "free_days": ["tue", "thu"], "reminder_times": ["19:00"], "missing_fields": []}
    monkeypatch.setattr(httpx, "post", lambda url, **kwargs: httpx.Response(200, request=httpx.Request("POST", url),
        json={"message": {"content": json.dumps(proposed)}}))
    text = "Tập hai buổi thứ Ba và thứ Năm, rảnh sau 19 giờ."
    assert "[clock=" not in assistant.grounded_text(text)
    result = assistant.extract_plan(text)
    assert result.reminder_times == [] and result.missing_fields == ["reminder_times"]


@pytest.mark.parametrize("reply", ["invalid json", "{}"])
def test_ollama_invalid_output_falls_back_to_manual(monkeypatch, reply):
    monkeypatch.setenv("AI_PROVIDER", "ollama")
    monkeypatch.setenv("OLLAMA_MODEL", "test-model")
    monkeypatch.setattr(httpx, "post", lambda url, **kwargs: httpx.Response(200, request=httpx.Request("POST", url),
                        json={"message": {"content": reply}}))
    assert assistant.extract_plan("hello") is None


def test_unknown_provider_does_not_send_data_elsewhere(monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "typo")
    assert assistant.extract_plan("hello") is None


def test_local_rules_match_existing_small_labelled_fixture():
    # This is a regression fixture of supported examples, not a measure of general language accuracy.
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).parent))
    import ai_eval
    rate, _ = ai_eval.evaluate(lambda text: gemini.Extraction.model_validate(local_parser.goal(text)))
    assert rate == 1.0


def test_local_draft_clarification_and_reminder_change_end_to_end(tmp_path, monkeypatch):
    monkeypatch.setenv("AI_PROVIDER", "local")
    monkeypatch.setattr(httpx, "post", lambda *a, **k: pytest.fail("no external API calls"))
    with TestClient(create_app("sqlite:///" + (tmp_path / "test.db").as_posix())) as client:
        with client.app.state.database() as db:
            db.add(User(id="u", email="demo@example.com", password="unused"))
            db.flush()
            db.add(Session(user_id="u", digest=digest("x" * 43), device="Test", expires="2099-01-01T00:00:00+00:00"))
            db.commit()
        headers = {"Authorization": "Bearer " + "x" * 43}
        assert client.get("/api/assistant/config").status_code == 401
        assert client.get("/api/assistant/config", headers=headers).json()["provider"] == "local"
        draft = client.post("/api/setup-drafts", headers=headers, json={
            "text": "Tập hai buổi thứ Ba và thứ Năm, rảnh sau 19 giờ"}).json()
        assert draft["ai_status"] == "needs_clarification"
        assert draft["missing_fields"] == ["reminder_times"]
        start = reminders.local_today() + timedelta(days=7 - reminders.local_today().weekday())
        edited = client.patch(f"/api/setup-drafts/{draft['id']}", headers=headers, json={
            "revision": 1, "answer": "19 giờ 30 cả hai ngày, bắt đầu tuần sau",
            "goal": {"effective_date": start.isoformat(), "calories_target": 2000}}).json()
        assert edited["schedule"]["reminder_times"] == ["19:30"]
        confirmed = client.post(f"/api/setup-drafts/{draft['id']}/confirm", headers=headers, json={"revision": 2})
        assert confirmed.status_code == 201, confirmed.text
        proposal = client.post("/api/reminders/exceptions/ai/draft", headers=headers, json={
            "text": "Dời buổi thứ Năm tuần sau sang thứ Sáu lúc 19:30"})
        assert proposal.json()["status"] == "ok", proposal.text
        assert proposal.json()["proposal"]["new_date"] == (start + timedelta(days=4)).isoformat()
