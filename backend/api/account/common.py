import hashlib
import json
import secrets
from datetime import UTC, datetime
from uuid import UUID, uuid4

from ..db import Db

ZONE = "Asia/Ho_Chi_Minh"


def uid() -> str:
    return uuid4().hex


def opaque_token() -> str:
    return secrets.token_urlsafe(32)


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def stamp(at: datetime | None = None) -> str:
    return (at or datetime.now(UTC)).isoformat(timespec="seconds")


def owner_uuid(user_id: str) -> str:
    return str(UUID(user_id))


def load_json(value, default):
    if isinstance(value, str):
        return json.loads(value)
    return default if value is None else value


def dump_json(value) -> str:
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"))


async def lock_user(db: Db, user_id: str):
    return await db.fetch_one(
        "SELECT * FROM users WITH (UPDLOCK, HOLDLOCK) WHERE id = :id",
        {"id": user_id},
    )
