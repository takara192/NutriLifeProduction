from datetime import UTC, date, datetime, time, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from croniter import CroniterBadCronError, croniter
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, field_validator, model_validator

from ..db import Db, get_db
from . import local_parser
from .auth import current_user, rate_limit
from .common import ZONE, dump_json, load_json, lock_user, owner_uuid, stamp, uid
from .profile import today

router = APIRouter(prefix="/api", tags=["account"])
RuleKind = Literal["meal_log", "workout", "meal_plan"]
Clock = Annotated[str, StringConstraints(pattern=r"^(?:[01][0-9]|2[0-3]):[0-5][0-9]$")]
RULE_COLUMNS = ("id", "type", "cron_pattern", "is_active", "device_tokens", "active_from", "active_until")
EXCEPTION_COLUMNS = ("id", "reminder_rule_id", "occurrence_date", "original_time", "action", "new_date", "new_time")


class Rule(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: RuleKind
    cron_pattern: str = Field(min_length=1, max_length=120)
    is_active: bool = True
    device_tokens: list[Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=512)]] = Field(
        default_factory=list, max_length=100,
    )
    active_from: date | None = None
    active_until: date | None = None

    @field_validator("cron_pattern")
    @classmethod
    def validate_cron(cls, value):
        normalized = " ".join(value.upper().split())
        if len(normalized.split()) != 5 or not croniter.is_valid(normalized):
            raise ValueError("Cron phải là biểu thức 5 trường hợp lệ")
        return normalized

    @model_validator(mode="after")
    def validate_period(self):
        if self.active_from and self.active_until and self.active_until <= self.active_from:
            raise ValueError("Ngày kết thúc phải sau ngày bắt đầu")
        return self


class Change(BaseModel):
    model_config = ConfigDict(extra="forbid")
    action: Literal["skip", "move"]
    occurrence_date: date
    original_time: Clock | Literal[""] = ""
    new_date: date | None = None
    new_time: Clock | None = None

    @model_validator(mode="after")
    def validate_destination(self):
        if self.action == "move" and not (self.new_date and self.new_time):
            raise ValueError("Cần chọn ngày và giờ mới.")
        if self.action == "skip" and (self.new_date or self.new_time):
            raise ValueError("Lần nhắc được bỏ không có ngày hoặc giờ mới.")
        return self


class ExceptionText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    today: date | None = None


def iso_day(value) -> date:
    return value if isinstance(value, date) and not isinstance(value, datetime) else date.fromisoformat(str(value)[:10])


def rule_view(row):
    return {**{key: row.get(key) for key in RULE_COLUMNS},
            "is_active": bool(row["is_active"]), "device_tokens": load_json(row["device_tokens"], [])}


def change_view(row):
    return {key: row.get(key) for key in EXCEPTION_COLUMNS}


def as_local(day, clock="00:00"):
    return datetime.combine(iso_day(day), time.fromisoformat(clock), tzinfo=ZoneInfo(ZONE))


def rule_occurrences(rule, start: date, end: date):
    lower = max(start, iso_day(rule["active_from"])) if rule["active_from"] else start
    upper = min(end, iso_day(rule["active_until"]) - timedelta(days=1)) if rule["active_until"] else end
    if upper < lower:
        return []
    base = datetime.combine(lower, time.min) - timedelta(seconds=1)
    limit = datetime.combine(upper, time(23, 59))
    results = []
    try:
        expression = croniter(rule["cron_pattern"], base)
        moment = expression.get_next(datetime)
        while moment <= limit:
            results.append({"date": moment.date(), "time": moment.strftime("%H:%M"),
                            "rule_id": rule["id"], "user_id": rule["user_id"], "kind": rule["type"], "source": "rule"})
            moment = expression.get_next(datetime)
    except (ValueError, CroniterBadCronError):
        pass
    return results


async def active_rules(db, owner=None, rule_id=None, kind=None):
    return await db.fetch_all(
        "SELECT * FROM reminderrules WHERE is_active = 1 AND deleted_at IS NULL "
        "AND (:owner IS NULL OR user_id = :owner) AND (:id IS NULL OR id = :id) AND (:kind IS NULL OR type = :kind)",
        {"owner": owner, "id": rule_id, "kind": kind},
    )


async def changes_in(db, owner, start, end):
    return await db.fetch_all(
        "SELECT * FROM reminderexceptions WHERE (:owner IS NULL OR user_id = :owner) AND "
        "(occurrence_date BETWEEN :start AND :end OR new_date BETWEEN :start AND :end) ORDER BY occurrence_date, id",
        {"owner": owner, "start": start, "end": end},
    )


async def occurrences(db, owner, start, end, kind=None):
    rules = await active_rules(db, owner, kind=kind)
    changes = await changes_in(db, owner, start, end)
    grouped = {}
    for change in changes:
        grouped.setdefault((change["user_id"], iso_day(change["occurrence_date"])), []).append(change)
    results = []
    for rule in rules:
        for item in rule_occurrences(rule, start, end):
            if not any((not change["original_time"] or change["original_time"] == item["time"])
                       and (not change["reminder_rule_id"] or change["reminder_rule_id"] == item["rule_id"])
                       for change in grouped.get((item["user_id"], item["date"]), [])):
                results.append(item)
    by_id = {rule["id"]: rule for rule in rules}
    for change in changes:
        if change["action"] != "move" or not change["new_date"] or not start <= iso_day(change["new_date"]) <= end:
            continue
        source = by_id.get(change["reminder_rule_id"])
        origin = iso_day(change["occurrence_date"])
        if change["reminder_rule_id"] and (not source or not rule_occurrences(source, origin, origin)):
            continue
        results.append({"date": iso_day(change["new_date"]), "time": change["new_time"], "user_id": change["user_id"],
                        "rule_id": change["reminder_rule_id"], "kind": source["type"] if source else None, "source": "moved",
                        "moved_from": {"date": origin, "time": change["original_time"]}})
    return sorted(results, key=lambda row: (row["date"], row["time"]))


async def install_rule(db, owner, kind, pattern, start=None, end=None, managed=False, tokens=None, active=True):
    row = {"id": uid(), "user_id": owner, "type": kind, "cron_pattern": pattern,
           "active_from": start, "active_until": end, "setup_managed": managed,
           "is_active": active, "device_tokens": dump_json(tokens or [])}
    await db.execute(
        "INSERT INTO reminderrules (id, user_id, type, cron_pattern, active_from, active_until, setup_managed, "
        "is_active, device_tokens) VALUES (:id, :user_id, :type, :cron_pattern, :active_from, :active_until, "
        ":setup_managed, :is_active, :device_tokens)", row,
    )
    return row


async def owned_rule(db, owner, rule_id):
    return await db.fetch_one("SELECT * FROM reminderrules WHERE user_id = :owner AND id = :id AND deleted_at IS NULL",
                              {"owner": owner, "id": rule_id})


def cron_pattern(clock, days):
    hour, minute = (int(part) for part in clock.split(":"))
    fields = ",".join(day.upper() for day in days) or "*"
    return f"{minute} {hour} * * {fields}"


async def apply_schedule(db, owner, schedule, start=None):
    wanted = sorted({cron_pattern(value, schedule.free_days) for value in schedule.reminder_times})
    existing = {}
    rows = await db.fetch_all("SELECT * FROM reminderrules WHERE user_id = :id AND type = 'workout' AND deleted_at IS NULL",
                              {"id": owner})
    end = None
    if start:
        drafts = await db.fetch_all("SELECT payload FROM setupdrafts WHERE user_id = :id AND status = 'confirmed'",
                                    {"id": owner})
        boundaries = [value for value in (
            *[row["active_from"] for row in rows if row["setup_managed"] and row["is_active"]],
            *[load_json(draft["payload"], {}).get("goal", {}).get("effective_date") for draft in drafts],
        ) if value and iso_day(value) > start]
        end = min(map(iso_day, boundaries), default=None)
        for row in rows:
            if not row["is_active"] or (row["active_from"] and iso_day(row["active_from"]) > start):
                continue
            if row["active_until"] and iso_day(row["active_until"]) <= start:
                continue
            active = not row["active_from"] or iso_day(row["active_from"]) != start
            await db.execute("UPDATE reminderrules SET is_active = :active, active_until = :end WHERE id = :id",
                             {"id": row["id"], "end": start if active else row["active_until"], "active": active})
    else:
        for row in rows:
            enabled = row["cron_pattern"] in wanted
            await db.execute("UPDATE reminderrules SET is_active = :enabled WHERE id = :id",
                             {"id": row["id"], "enabled": enabled})
            if enabled:
                existing[row["cron_pattern"]] = {**row, "is_active": True}
    added = [await install_rule(db, owner, "workout", pattern, start, end, bool(start))
             for pattern in wanted if pattern not in existing]
    return [*existing.values(), *added]


async def sync_workout_plan_reminder(db, user_id: str, settings: dict | None, day):
    account_id, canonical = user_id.replace("-", ""), owner_uuid(user_id)
    await lock_user(db, account_id)
    managed = await db.fetch_one("SELECT rule_id FROM workout_plan_reminders WHERE user_id = :owner",
                                 {"owner": canonical})
    row = await owned_rule(db, account_id, managed["rule_id"]) if managed else None
    clock = (settings or {}).get("reminderTime")
    pattern = cron_pattern(clock, settings["trainingDays"]) if clock else None
    if row:
        if (not clock and not row["is_active"]) or (clock and row["is_active"] and row["cron_pattern"] == pattern):
            return
        await db.execute(
            "UPDATE reminderrules SET is_active = :active, cron_pattern = :pattern, active_from = :start, "
            "active_until = :end WHERE id = :id",
            {"id": row["id"], "active": bool(clock), "pattern": pattern or row["cron_pattern"],
             "start": day if clock else row["active_from"], "end": None if clock else row["active_until"]},
        )
        await db.execute(
            "DELETE FROM notifications WHERE user_id = :owner AND reminder_rule_id = :id "
            "AND sent_at IS NULL AND scheduled_at >= :start",
            {"owner": account_id, "id": row["id"], "start": stamp(as_local(day).astimezone(UTC))},
        )
    elif clock:
        rule = await install_rule(db, account_id, "workout", pattern, day)
        params = {"owner": canonical, "rule": rule["id"]}
        if managed:
            await db.execute("UPDATE workout_plan_reminders SET rule_id = :rule WHERE user_id = :owner", params)
        else:
            await db.execute("INSERT INTO workout_plan_reminders (user_id, rule_id) VALUES (:owner, :rule)", params)


def checked_range(start, end):
    if end < start or (end - start).days > 62:
        raise HTTPException(422, "Khoảng ngày không hợp lệ (tối đa 62 ngày)")


@router.get("/reminders")
async def get_rules(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    rows = await db.fetch_all(
        "SELECT * FROM reminderrules WHERE user_id = :id AND deleted_at IS NULL ORDER BY type, id",
        {"id": user["id"]},
    )
    return list(map(rule_view, rows))


@router.post("/reminders", status_code=201)
async def add_rule(body: Rule, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await lock_user(db, user["id"])
    row = await install_rule(db, user["id"], body.type, body.cron_pattern, body.active_from, body.active_until,
                             tokens=list(dict.fromkeys(body.device_tokens)), active=body.is_active)
    return rule_view(row)


@router.put("/reminders/{rule_id}")
@router.patch("/reminders/{rule_id}")
async def update_rule(rule_id: str, body: dict, request: Request,
                      user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await lock_user(db, user["id"])
    row = await owned_rule(db, user["id"], rule_id)
    if not row:
        raise HTTPException(404, "Không tìm thấy lịch nhắc")
    previous = {key: value for key, value in rule_view(row).items() if key != "id"}
    try:
        parsed = Rule.model_validate({**previous, **body} if request.method == "PATCH" else body)
    except ValidationError as error:
        raise HTTPException(422, {"message": "Kiểm tra lại các trường đã nhập",
                                   "field_errors": [{"field": ".".join(map(str, issue["loc"])), "message": issue["msg"]}
                                                    for issue in error.errors()]}) from None
    params = {**parsed.model_dump(), "id": rule_id, "owner": user["id"],
              "device_tokens": dump_json(list(dict.fromkeys(parsed.device_tokens)))}
    await db.execute(
        "UPDATE reminderrules SET type = :type, cron_pattern = :cron_pattern, is_active = :is_active, "
        "device_tokens = :device_tokens, active_from = :active_from, active_until = :active_until "
        "WHERE id = :id AND user_id = :owner AND deleted_at IS NULL", params,
    )
    return rule_view(params)


@router.delete("/reminders/{rule_id}", status_code=204)
async def delete_rule(rule_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await lock_user(db, user["id"])
    changed = await db.execute(
        "UPDATE reminderrules SET is_active = 0, deleted_at = :now, device_tokens = N'[]' "
        "WHERE id = :id AND user_id = :owner AND deleted_at IS NULL",
        {"id": rule_id, "owner": user["id"], "now": stamp()},
    )
    if not changed:
        raise HTTPException(404, "Không tìm thấy lịch nhắc")


@router.get("/reminders/occurrences")
async def get_occurrences(start: date = Query(alias="from"), end: date = Query(alias="to"),
                          user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    checked_range(start, end)
    return [{key: value for key, value in row.items() if key != "user_id"}
            for row in await occurrences(db, user["id"], start, end)]


@router.get("/reminders/exceptions")
async def get_exceptions(start: date = Query(alias="from"), end: date = Query(alias="to"),
                         user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    checked_range(start, end)
    return list(map(change_view, await changes_in(db, user["id"], start, end)))


async def cancel_pending(db, owner, scope, day, clock):
    lower = as_local(day, clock or "00:00").astimezone(UTC)
    upper = lower + (timedelta(minutes=1) if clock else timedelta(days=1))
    await db.execute(
        "DELETE FROM notifications WHERE user_id = :owner AND sent_at IS NULL "
        "AND (:scope IS NULL OR reminder_rule_id = :scope) AND scheduled_at >= :start AND scheduled_at < :end",
        {"owner": owner, "scope": scope, "start": stamp(lower), "end": stamp(upper)},
    )


async def save_exception(db, owner, body, rule_id=None):
    current = today()
    day, new_day = body.occurrence_date, body.new_date
    if day < current - timedelta(days=1):
        raise HTTPException(400, "Không thể thay đổi lần nhắc đã qua")
    if new_day and abs((new_day - day).days) > 60:
        raise HTTPException(400, "Ngày mới quá xa ngày gốc")
    if new_day and new_day < current:
        raise HTTPException(400, "Không thể dời lịch sang ngày đã qua")
    await lock_user(db, owner)
    if rule_id and not await owned_rule(db, owner, rule_id):
        raise HTTPException(404, "Không tìm thấy lịch nhắc")
    rules = await active_rules(db, owner, rule_id, "workout" if not rule_id else None)
    found = [item for rule in rules for item in rule_occurrences(rule, day, day)]
    times = {item["time"] for item in found}
    original = body.original_time
    if not times or (original and original not in times):
        raise HTTPException(400, "Không có lần nhắc nào vào ngày và giờ này")
    scope = rule_id
    if body.action == "move":
        if not original:
            if len(times) != 1:
                raise HTTPException(400, "Ngày này có nhiều lần nhắc, hãy chọn lần cần dời")
            original = next(iter(times))
        if not scope:
            matched = [item for item in found if item["time"] == original]
            if len(matched) != 1:
                raise HTTPException(409, "Có nhiều lịch cùng giờ. Hãy chọn lịch cụ thể để dời")
            scope = matched[0]["rule_id"]
        if new_day == day and body.new_time == original:
            raise HTTPException(400, "Ngày và giờ mới phải khác lần nhắc gốc")
        other = await db.fetch_one(
            "SELECT id FROM reminderexceptions WHERE user_id = :owner AND reminder_rule_id = :scope AND action = 'move' "
            "AND new_date = :date AND new_time = :time AND (occurrence_date <> :day OR original_time <> :original)",
            {"owner": owner, "scope": scope, "date": new_day, "time": body.new_time, "day": day, "original": original},
        )
        selected = next(rule for rule in rules if rule["id"] == scope)
        if other or any(item["time"] == body.new_time for item in rule_occurrences(selected, new_day, new_day)):
            raise HTTPException(409, "Lịch này đã có một lần nhắc ở ngày và giờ mới. Hãy chọn giờ khác")
    params = {"owner": owner, "scope": scope, "rule": rule_id, "day": day, "original": original,
              "action": body.action, "date": new_day, "time": body.new_time}
    previous = await db.fetch_all(
        "SELECT * FROM reminderexceptions WHERE user_id = :owner AND occurrence_date = :day AND original_time = :original "
        "AND ((:rule IS NULL AND reminder_rule_id IS NULL) OR reminder_rule_id = :scope) ORDER BY id",
        params,
    )
    for index, row in enumerate(previous):
        if row["action"] == "move" and row["new_date"] and row["new_time"]:
            await cancel_pending(db, owner, row["reminder_rule_id"], row["new_date"], row["new_time"])
        if index:
            await db.execute("DELETE FROM reminderexceptions WHERE id = :id AND user_id = :owner",
                             {"id": row["id"], "owner": owner})
    record_id = previous[0]["id"] if previous else uid()
    if previous:
        await db.execute(
            "UPDATE reminderexceptions SET reminder_rule_id = :scope, action = :action, new_date = :date, new_time = :time "
            "WHERE id = :id AND user_id = :owner", {**params, "id": record_id},
        )
    else:
        await db.execute(
            "INSERT INTO reminderexceptions (id, user_id, reminder_rule_id, occurrence_date, original_time, action, "
            "new_date, new_time, created) VALUES (:id, :owner, :scope, :day, :original, :action, :date, :time, :now)",
            {**params, "id": record_id, "now": stamp()},
        )
    await cancel_pending(db, owner, scope, day, original)
    return change_view({**body.model_dump(), "id": record_id, "reminder_rule_id": scope, "original_time": original})


@router.post("/reminders/exceptions", status_code=201)
async def add_exception(body: Change, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await save_exception(db, user["id"], body)


@router.post("/reminders/{rule_id}/exceptions", status_code=201)
async def add_rule_exception(rule_id: str, body: Change, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await save_exception(db, user["id"], body, rule_id)


@router.delete("/reminders/exceptions/{exception_id}", status_code=204)
async def delete_exception(exception_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = user["id"]
    await lock_user(db, owner)
    params = {"id": exception_id, "owner": owner}
    row = await db.fetch_one("SELECT * FROM reminderexceptions WHERE id = :id AND user_id = :owner", params)
    if not row:
        raise HTTPException(404, "Không tìm thấy ngoại lệ")
    if row["action"] == "move" and row["new_date"] and row["new_time"]:
        await cancel_pending(db, owner, row["reminder_rule_id"], row["new_date"], row["new_time"])
    await db.execute("DELETE FROM reminderexceptions WHERE id = :id AND user_id = :owner", params)


def choose_day(current, weekday, week):
    offset = local_parser.DAYS.index(weekday) - current.weekday()
    return current + timedelta(days=(offset + (7 if week == "next" else 0) if week else offset % 7))


@router.post("/reminders/exceptions/ai/draft", dependencies=[Depends(rate_limit)])
async def exception_draft(body: ExceptionText, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    from .assistant import extract

    current = body.today or today()
    if abs((current - today()).days) > 2:
        raise HTTPException(422, "Ngày hiện tại của thiết bị lệch quá nhiều so với máy chủ")
    proposal = await extract("exception", body.text)
    if proposal is None:
        return {"status": "manual", "message": "Vui lòng nhập thủ công"}
    if not proposal["action"] or not proposal["weekday"]:
        return {"status": "needs_clarification", "question": "Bạn muốn bỏ hay dời buổi nào (thứ mấy, tuần này hay tuần sau)?"}
    day = choose_day(current, proposal["weekday"], proposal["week"])
    rules = await active_rules(db, user["id"], kind="workout")
    times = sorted({row["time"] for rule in rules for row in rule_occurrences(rule, day, day)})
    original = proposal["original_time"]
    if day < current or not times or (original and original not in times):
        return {"status": "needs_clarification", "question": "Bạn muốn đổi lần nhắc nào sắp tới?"}
    if proposal["action"] == "skip":
        return {"status": "ok", "proposal": Change(action="skip", occurrence_date=day, original_time=original or "")}
    original = original or (times[0] if len(times) == 1 else None)
    if not original:
        return {"status": "needs_clarification", "question": f"Vào {day} có các lần nhắc lúc {', '.join(times)}. Dời lần nào?"}
    destination = proposal["new_weekday"]
    destination = choose_day(current, destination, proposal["new_week"] or proposal["week"]) if destination else day
    new_time = proposal["new_time"] or original
    if destination < current or (destination == day and new_time == original):
        return {"status": "needs_clarification", "question": "Bạn muốn dời sang ngày và giờ nào?"}
    return {"status": "ok", "proposal": Change(action="move", occurrence_date=day, original_time=original,
                                               new_date=destination, new_time=new_time)}


INBOX_JOINS = "FROM notifications n LEFT JOIN reminderrules r ON r.id = n.reminder_rule_id AND r.user_id = n.user_id"
INBOX_FIELDS = "n.id, n.reminder_rule_id, r.type AS reminder_type, n.scheduled_at, n.sent_at, n.read_at"


@router.get("/notifications")
async def inbox(page: int = Query(1, ge=1, le=1_000_000), page_size: int = Query(20, ge=1, le=100),
               status: Literal["all", "read", "unread"] = "all", user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    where = " WHERE n.user_id = :id" + {"all": "", "read": " AND n.read_at IS NOT NULL",
                                       "unread": " AND n.read_at IS NULL"}[status]
    params = {"id": user["id"], "offset": (page - 1) * page_size, "limit": page_size}
    total = await db.scalar(f"SELECT COUNT(*) {INBOX_JOINS}{where}", params)
    rows = await db.fetch_all(
        f"SELECT {INBOX_FIELDS} {INBOX_JOINS}{where} ORDER BY n.scheduled_at DESC, n.id DESC "
        "OFFSET :offset ROWS FETCH NEXT :limit ROWS ONLY", params,
    )
    return {"items": rows, "page": page, "page_size": page_size, "total": total}


async def inbox_item(db, owner, notification_id):
    row = await db.fetch_one(f"SELECT {INBOX_FIELDS} {INBOX_JOINS} WHERE n.user_id = :owner AND n.id = :id",
                             {"id": notification_id, "owner": owner})
    if not row:
        raise HTTPException(404, "Không tìm thấy thông báo")
    return row


@router.get("/notifications/{notification_id}")
async def get_notification(notification_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await inbox_item(db, user["id"], notification_id)


@router.patch("/notifications/{notification_id}/read")
async def mark_read(notification_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await db.execute("UPDATE notifications SET read_at = :now WHERE id = :id AND user_id = :owner AND read_at IS NULL",
                     {"id": notification_id, "owner": user["id"], "now": stamp()})
    return await inbox_item(db, user["id"], notification_id)
