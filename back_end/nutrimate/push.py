"""Sends push notifications through the Expo Push API (what expo-notifications tokens use).

PUSH_PROVIDER=none turns sending off, leaving only the inbox record.
EXPO_ACCESS_TOKEN is optional and only needed if the Expo project enforces push security.
"""
import logging
import os
from dataclasses import dataclass, field

import httpx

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
    return os.getenv("PUSH_PROVIDER", "expo").lower() != "none"


def send(tokens, title, body, data):
    """Push one message to every Expo token. Raises PushError on timeouts, network errors and 5xx/429."""
    result = PushResult()
    targets = [t for t in tokens if is_expo_token(t)]  # other token kinds are not ours to send to
    if not targets or not enabled():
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
