import json

import httpx
from fastapi.testclient import TestClient

from nutrimate import fcm, push
from nutrimate.db import Notification, ReminderRule, Session, now
from nutrimate.main import create_app


NATIVE = "FCM:test_registration_0123456789"
INBOX_ID = "a" * 32


def test_fcm_sends_only_inbox_id_and_classifies_provider_results(monkeypatch):
    monkeypatch.setenv("PUSH_PROVIDER", "fcm")
    monkeypatch.setenv("FCM_PROJECT_ID", "nutrimate-test")
    monkeypatch.setattr(fcm, "access_token", lambda: "local-fake-oauth")
    expired, delayed = NATIVE + "-expired", NATIVE + "-delayed"
    seen = []

    def provider(request):
        assert request.url == "https://fcm.googleapis.com/v1/projects/nutrimate-test/messages:send"
        assert request.headers["Authorization"] == "Bearer local-fake-oauth"
        message = json.loads(request.content)["message"]
        seen.append(message)
        assert message["data"] == {"notification_id": INBOX_ID}
        assert "notification" not in message
        raw = message["token"]
        if raw.endswith("-expired"):
            return httpx.Response(404, json={"error": {"details": [{"errorCode": "UNREGISTERED"}]}})
        if raw.endswith("-delayed"):
            return httpx.Response(503, json={"error": {"status": "UNAVAILABLE"}})
        return httpx.Response(200, json={"name": "local-test"})

    client = httpx.Client(transport=httpx.MockTransport(provider))
    monkeypatch.setattr(fcm.httpx, "Client", lambda **_: client)
    result = push.send([NATIVE, expired, delayed, "ExpoPushToken[legacy]"], "Private title", "Private body", {"notification_id": INBOX_ID})
    assert result.delivered == 1
    assert result.invalid_tokens == [expired]
    assert result.retry_tokens == [delayed]
    assert sorted(item["token"] for item in seen) == sorted(token[4:] for token in [NATIVE, expired, delayed])


def test_native_registration_and_notification_ownership(tmp_path, monkeypatch):
    monkeypatch.setenv("PUSH_PROVIDER", "none")
    with TestClient(create_app(f"sqlite:///{tmp_path / 'push.sqlite3'}")) as client:
        def login(name):
            credentials = {"email": f"{name}@example.com", "password": "test-only-password", "client": "mobile"}
            assert client.post("/api/auth/register", json=credentials).status_code == 202
            payload = client.post("/api/auth/login", json=credentials).json()
            return payload["session_id"], {"Authorization": f"Bearer {payload['token']}"}

        session_id, owner = login("owner")
        _, other = login("other")
        endpoint = "/api/auth/push-device"
        assert client.put(endpoint, json={"token": NATIVE}, headers=owner).status_code == 503
        monkeypatch.setenv("PUSH_PROVIDER", "both")
        monkeypatch.setenv("FCM_PROJECT_ID", "nutrimate-test")
        assert client.put(endpoint, json={"token": NATIVE}, headers=owner).status_code == 200
        assert client.get(endpoint, headers=owner).json()["enabled"] is True

        with client.app.state.database() as db:
            user_id = db.get(Session, session_id).user_id
            rule = ReminderRule(user_id=user_id, kind="workout", cron_pattern="0 7 * * *", is_active=True)
            db.add(rule)
            db.flush()
            db.add(Notification(id=INBOX_ID, user_id=user_id, reminder_rule_id=rule.id,
                                scheduled_at=now().replace(tzinfo=None)))
            db.commit()

        inbox = f"/api/notifications/{INBOX_ID}"
        assert client.get(inbox, headers=other).status_code == 404
        assert client.get(inbox, headers=owner).json()["read_at"] is None
        assert client.patch(inbox + "/read", headers=owner).status_code == 200
        assert client.get(inbox, headers=owner).json()["read_at"] is not None
        assert client.delete(endpoint, headers=owner).status_code == 204
        assert client.get(endpoint, headers=owner).json()["enabled"] is False
