"""Route reminders to Expo, native Android FCM, or inbox-only mode.

PUSH_PROVIDER=none turns sending off, leaving only the inbox record.
EXPO_ACCESS_TOKEN is optional and only needed if the Expo project enforces push security.
"""
import logging
import os
from dataclasses import dataclass, field

import httpx
from . import fcm

log = logging.getLogger(__name__)

EXPO_URL = "https://exp.host/--/api/v2/push/send"
TIMEOUT_SECONDS = 8.0
BATCH = 100  # Expo accepts at most 100 messages per request


class PushError(Exception):
    """A temporary failure: the same notification may be sent again later."""


@dataclass
class PushResult:
    delivered: int = 0
    invalid_tokens: list[str] = field(default_factory=list)  # permanently unusable; safe to forget
    retry_tokens: list[str] = field(default_factory=list)


def is_expo_token(token):
    return token.startswith(("ExponentPushToken[", "ExpoPushToken[")) and token.endswith("]")


def enabled():
    return provider() != "none"


def provider():
    return os.getenv("PUSH_PROVIDER", "expo").strip().lower()


def fcm_enabled():
    return provider() in {"fcm", "both"} and fcm.configured()


def send(tokens, title, body, data):
    mode = provider()
    native = [token for token in tokens if fcm.is_token(token)] if mode in {"fcm", "both"} else []
    expo = [token for token in tokens if is_expo_token(token)] if mode in {"expo", "both"} else []
    try:
        result = send_expo(expo, title, body, data)
    except PushError:
        if not native:
            raise
        result = PushResult(retry_tokens=expo)
    for token, state in fcm.deliver(native, data.get("notification_id")):
        if state == "sent":
            result.delivered += 1
        elif state == "invalid":
            result.invalid_tokens.append(token)
        else:
            result.retry_tokens.append(token)
    return result


def send_expo(targets, title, body, data):
    result = PushResult()
    if not targets:
        return result
    headers = {"Accept": "application/json"}
    if os.getenv("EXPO_ACCESS_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["EXPO_ACCESS_TOKEN"]
    for start in range(0, len(targets), BATCH):
        batch = targets[start:start + BATCH]
        messages = [{"to": t, "title": title, "body": body, "data": data, "sound": None} for t in batch]
        try:
            response = httpx.post(EXPO_URL, json=messages, headers=headers, timeout=TIMEOUT_SECONDS)
            if response.status_code == 429 or response.status_code >= 500:
                raise PushError(f"Expo answered {response.status_code}")
            response.raise_for_status()
            tickets = response.json()["data"]
            if not isinstance(tickets, list) or len(tickets) != len(batch) or any(
                    not isinstance(ticket, dict) for ticket in tickets):
                raise PushError("Invalid Expo tickets")
        except PushError:
            raise
        except (httpx.HTTPError, KeyError, TypeError, ValueError) as error:
            raise PushError(type(error).__name__) from error
        for token, ticket in zip(batch, tickets):
            if ticket.get("status") == "ok":
                result.delivered += 1
            elif (ticket.get("details") or {}).get("error") == "DeviceNotRegistered":
                result.invalid_tokens.append(token)
            else:
                result.retry_tokens.append(token)
                log.warning("Push rejected: %s", (ticket.get("details") or {}).get("error", "unknown"))
    return result
