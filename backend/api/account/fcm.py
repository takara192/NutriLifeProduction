"""Send native Android data messages over the Firebase HTTP v1 API."""
import logging
import os
import re
from concurrent.futures import ThreadPoolExecutor
from functools import partial
from threading import Lock

import httpx

log = logging.getLogger(__name__)
PREFIX = "FCM:"
SCOPE = "https://www.googleapis.com/auth/firebase.messaging"
TOKEN_PATTERN = re.compile(r"FCM:[A-Za-z0-9_:\-]{20,500}\Z")
PROJECT_PATTERN = re.compile(r"[a-z][a-z0-9-]{4,29}\Z")
_lock = Lock()
_credentials = None


def is_token(token):
    return isinstance(token, str) and TOKEN_PATTERN.fullmatch(token) is not None


def configured():
    return PROJECT_PATTERN.fullmatch(os.getenv("FCM_PROJECT_ID", "")) is not None


def access_token():
    import google.auth
    from google.auth.transport.requests import Request

    global _credentials
    with _lock:
        if _credentials is None:
            _credentials, _ = google.auth.default(scopes=[SCOPE])
        if not _credentials.valid:
            request = Request()

            def bounded_request(*args, **kwargs):
                kwargs["timeout"] = 5
                return request(*args, **kwargs)

            _credentials.refresh(bounded_request)
        return _credentials.token


def deliver(tokens, notification_id):
    if not tokens:
        return []
    if not configured() or not isinstance(notification_id, str) or not re.fullmatch(r"[a-f0-9]{32}", notification_id):
        return [(token, "retry") for token in tokens]
    try:
        bearer = access_token()
    except Exception as error:
        log.warning("FCM authorization unavailable (%s)", type(error).__name__)
        return [(token, "retry") for token in tokens]
    url = f"https://fcm.googleapis.com/v1/projects/{os.environ['FCM_PROJECT_ID']}/messages:send"
    with httpx.Client(timeout=6.0, follow_redirects=False) as client, ThreadPoolExecutor(max_workers=8) as executor:
        # Bound provider work to one wave per outbox claim. Leave excess devices pending.
        delivered = list(executor.map(partial(_send, client, url, bearer, notification_id), tokens[:8]))
    return delivered + [(token, "retry") for token in tokens[8:]]


def _send(client, url, bearer, notification_id, token):
    try:
        result = client.post(url, headers={"Authorization": f"Bearer {bearer}"}, json={"message": {
            "token": token.removeprefix(PREFIX),
            "data": {"notification_id": notification_id},
            "android": {"priority": "HIGH", "ttl": "900s"},
        }})
        if result.is_success:
            return token, "sent"
        errors = result.json().get("error", {}).get("details") or []
        if result.status_code == 404 and any(
            isinstance(detail, dict) and detail.get("errorCode") == "UNREGISTERED"
            for detail in errors
        ):
            return token, "invalid"
        log.warning("FCM rejected a delivery (HTTP %d)", result.status_code)
    except (httpx.HTTPError, ValueError, AttributeError, TypeError) as error:
        log.warning("FCM delivery unavailable (%s)", type(error).__name__)
    return token, "retry"
