"""Opt-in real Ollama check using a temporary database, never the user's account data."""
import json
import os
import secrets
import sys
import tempfile
from datetime import timedelta
from pathlib import Path
from time import monotonic

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
sys.stdout.reconfigure(encoding="utf-8")

from dotenv import load_dotenv

load_dotenv(ROOT / ".env")
os.environ["AI_PROVIDER"] = "ollama"
os.environ["SCHEDULER_INTERVAL_SECONDS"] = "0"

from fastapi.testclient import TestClient
from nutrimate import assistant, reminders
from nutrimate.auth import digest
from nutrimate.db import Session, User, now, stamp
from nutrimate.main import create_app


def main():
    (ROOT / "data").mkdir(exist_ok=True)
    results = {"model": os.getenv("OLLAMA_MODEL"), "provider": "ollama", "calls": []}
    try:
        with tempfile.TemporaryDirectory(prefix="ollama-check-", dir=ROOT / "data") as directory:
            app = create_app("sqlite:///" + (Path(directory) / "check.sqlite3").as_posix())
            with TestClient(app) as client:
                token = secrets.token_urlsafe(32)
                with app.state.database() as db:
                    db.add(User(id="ollama-check", email="ollama-check@example.com", password="unused"))
                    db.flush()
                    db.add(Session(user_id="ollama-check", digest=digest(token), device="Ollama check",
                                   expires=stamp(now() + timedelta(hours=1))))
                    db.commit()
                headers = {"Authorization": "Bearer " + token}

                def call(label, path, body, method="POST"):
                    begin = monotonic()
                    response = client.request(method, path, headers=headers, json=body)
                    seconds = round(monotonic() - begin, 2)
                    record = {"label": label, "seconds": seconds, "status": response.status_code,
                              "result": response.json()}
                    results["calls"].append(record)
                    print(json.dumps(record, ensure_ascii=False), flush=True)
                    assert response.is_success, record
                    return response.json()

                draft = call("clarification", "/api/setup-drafts", {
                    "text": "Tôi muốn tập hai buổi mỗi tuần vào thứ Ba và thứ Năm, rảnh sau 19 giờ."})
                assert draft["ai_status"] == "needs_clarification", draft
                assert draft["schedule"]["sessions_per_week"] == 2, draft
                assert set(draft["schedule"]["free_days"]) == {"tue", "thu"}, draft
                assert draft["schedule"]["reminder_times"] == [], draft

                today = reminders.local_today()
                start = today + timedelta(days=7 - today.weekday())
                edited = call("followup", f"/api/setup-drafts/{draft['id']}", {
                    "revision": draft["revision"], "answer": "Nhắc lúc 19 giờ 30 cả hai ngày, bắt đầu tuần sau.",
                    "goal": {"effective_date": start.isoformat(), "calories_target": 2000}}, "PATCH")
                assert edited["ai_status"] == "ok", edited
                assert edited["schedule"]["reminder_times"] == ["19:30"], edited
                confirmed = call("confirmation", f"/api/setup-drafts/{draft['id']}/confirm", {
                    "revision": edited["revision"]})
                assert len(confirmed["reminder_rules"]) == 1, confirmed

                change = call("move", "/api/reminders/exceptions/ai/draft", {
                    "text": "Dời buổi thứ Năm tuần sau sang thứ Sáu lúc 19:30."})
                assert change["status"] == "ok", change
                assert change["proposal"]["new_date"] == (start + timedelta(days=4)).isoformat(), change
                assert change["proposal"]["new_time"] == "19:30", change
                results["passed"] = True
    except Exception as error:
        results["passed"] = False
        results["error"] = str(error)
    (ROOT / "data" / "ollama-verification.json").write_text(
        json.dumps(results, ensure_ascii=False, indent=2), encoding="utf-8")
    print("Ollama real-model check:", "PASS" if results["passed"] else "FAIL", flush=True)
    return 0 if results["passed"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
