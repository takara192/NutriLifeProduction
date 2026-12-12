from datetime import date, datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP
import hashlib
import json
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import HTTPException

NUTRIENTS = ("energyKcal", "proteinG", "carbG", "fatG")
MEALS = {"BREAKFAST": "Bữa sáng", "LUNCH": "Bữa trưa", "DINNER": "Bữa tối", "SNACK": "Bữa phụ"}


def fail(status, code, message, **extra):
    raise HTTPException(status, {"code": code, "message": message, **extra})


def missing():
    fail(404, "NOT_FOUND", "Không tìm thấy dữ liệu.")


def stale(revision):
    fail(409, "REVISION_CONFLICT", "Dữ liệu đã thay đổi. Hãy tải lại.", currentRevision=revision)


def invalid(message, **extra):
    fail(422, "VALIDATION_ERROR", message, **extra)


def json_value(value, default=None):
    if value is None:
        return default
    return json.loads(value) if isinstance(value, str) else value


def dump(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), default=str, allow_nan=False)


def digest(value):
    return hashlib.sha256(dump(value).encode()).hexdigest()


def fixed(value, places=6):
    return None if value is None else format(Decimal(value).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP), "f")


def now():
    return datetime.now(timezone.utc).replace(tzinfo=None)


def today():
    return datetime.now(ZoneInfo("Asia/Ho_Chi_Minh")).date()


def monday(day):
    return day - timedelta(days=day.weekday())


def iso(value):
    if isinstance(value, datetime):
        instant = value.replace(tzinfo=timezone.utc) if value.tzinfo is None else value.astimezone(timezone.utc)
        return instant.isoformat(timespec="milliseconds").replace("+00:00", "Z")
    return value.isoformat() if isinstance(value, date) else value


def uid(value):
    return str(UUID(str(value))) if value is not None else None


def in_params(values, name="param"):
    params = {f"{name}{index}": value for index, value in enumerate(values)}
    return ",".join(":" + key for key in params), params
