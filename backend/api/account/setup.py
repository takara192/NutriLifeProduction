from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, ValidationError, field_validator

from ..db import Db, get_db
from .assistant import Clock, Day, clarification, extract, missing_fields, provider_config
from .auth import current_user, rate_limit
from .common import digest, dump_json, load_json, lock_user, stamp, uid
from .profile import Goal, save_goal, today
from .reminders import apply_schedule

router = APIRouter(prefix="/api", tags=["account"])
MANUAL = {"status": "manual", "message": "Vui lòng nhập thủ công"}


class Schedule(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sessions_per_week: int = Field(ge=1, le=7)
    free_days: list[Day] = Field(max_length=7)
    reminder_times: list[Clock] = Field(max_length=10)

    @field_validator("free_days", "reminder_times")
    @classmethod
    def unique(cls, values):
        return list(dict.fromkeys(values))


class GoalText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ConfirmGoal(Goal):
    draft_id: str = Field(min_length=1, max_length=32)
    schedule: Schedule | None = None


class SetupText(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1500)] = ""


class Revision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)


class SetupPatch(Revision):
    answer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1500)] | None = None
    goal: Goal | None = None
    schedule: Schedule | None = None


def expires():
    return stamp(datetime.now(UTC) + timedelta(days=1))


def rule_list(rules, include_start=False):
    return [{key: row[key] for key in ("id", "cron_pattern", "active_from") if include_start or key != "active_from"}
            for row in rules]


def conflict():
    return HTTPException(409, "Bản nháp đã thay đổi. Hãy tải lại trước khi sửa")


def check_editable(row, revision):
    if row["status"] == "confirmed":
        raise HTTPException(409, "Bản nháp đã được áp dụng")
    if row["expires"] <= stamp():
        raise HTTPException(410, "Bản nháp đã hết hạn. Hãy tạo bản mới")
    if row["revision"] != revision:
        raise conflict()


def preview(row):
    payload = load_json(row["payload"], {})
    return {"id": row["id"], "revision": row["revision"], "status": row["status"], "expires_at": row["expires"],
            "source_text": row["source_text"], **payload, "question": clarification(payload.get("missing_fields", [])),
            "result": load_json(row.get("result"), None)}


async def analyze(text, previous=None):
    payload = {**(previous or {}), "interpreter": provider_config()}
    schedule = await extract("goal", text)
    if schedule is None:
        return {**payload, "ai_status": "manual", "missing_fields": []}
    fields = missing_fields(schedule)
    current = today()
    monday = current - timedelta(days=current.weekday())
    last_time = text.lower()
    current_week = last_time.rfind("tuần này")
    next_week = max(last_time.rfind("tuần sau"), last_time.rfind("tuần tới"))
    if next_week > current_week:
        payload["suggested_effective_date"] = (monday + timedelta(days=7)).isoformat()
    elif current_week >= 0:
        payload["suggested_effective_date"] = monday.isoformat()
    schedule["free_days"] = list(dict.fromkeys(schedule["free_days"]))
    schedule["reminder_times"] = sorted(set(schedule["reminder_times"]))
    return {**payload, "schedule": schedule, "missing_fields": fields,
            "ai_status": "needs_clarification" if fields else "ok"}


async def fetch_setup(db, owner, setup_id, lock=False):
    table = "setupdrafts WITH (UPDLOCK, HOLDLOCK)" if lock else "setupdrafts"
    row = await db.fetch_one(f"SELECT * FROM {table} WHERE id = :id AND user_id = :owner",
                            {"id": setup_id, "owner": owner})
    if not row:
        raise HTTPException(404, "Không tìm thấy bản nháp")
    return row


@router.post("/goals/ai/draft", dependencies=[Depends(rate_limit)])
async def draft_goal(body: GoalText, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    raw = await extract("goal", body.text)
    if raw is None:
        return MANUAL
    fields = missing_fields(raw)
    if fields:
        return {"status": "needs_clarification", "missing_fields": fields, "question": clarification(fields)}
    draft = Schedule.model_validate(raw).model_dump()
    row_id = uid()
    await db.execute(
        "INSERT INTO draftgoals (id, user_id, source_text, sessions_per_week, free_days, reminder_times, created, expires) "
        "VALUES (:id, :owner, :text, :count, :days, :times, :now, :expires)",
        {"id": row_id, "owner": user["id"], "text": body.text, "count": draft["sessions_per_week"],
         "days": dump_json(draft["free_days"]), "times": dump_json(draft["reminder_times"]),
         "now": stamp(), "expires": expires()},
    )
    return {"status": "ok", "draft_id": row_id, "draft": draft}


@router.post("/goals/ai/confirm", status_code=201)
async def confirm_goal(body: ConfirmGoal, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = user["id"]
    await lock_user(db, owner)
    params = {"id": body.draft_id, "owner": owner, "now": stamp()}
    row = await db.fetch_one(
        "SELECT * FROM draftgoals WHERE id = :id AND user_id = :owner AND used IS NULL AND expires > :now", params,
    )
    if row is None:
        raise HTTPException(400, "Bản nháp không hợp lệ, đã dùng hoặc đã hết hạn")
    schedule = body.schedule or Schedule(sessions_per_week=row["sessions_per_week"],
                                        free_days=load_json(row["free_days"], []),
                                        reminder_times=load_json(row["reminder_times"], []))
    await db.execute(
        "UPDATE draftgoals SET used = :now, sessions_per_week = :count, free_days = :days, reminder_times = :times "
        "WHERE id = :id AND user_id = :owner",
        {**params, "count": schedule.sessions_per_week,
         "days": dump_json(schedule.free_days), "times": dump_json(schedule.reminder_times)},
    )
    goal = Goal.model_validate(body.model_dump(exclude={"draft_id", "schedule"}))
    saved = await save_goal(db, owner, goal)
    rules = []
    if schedule.reminder_times or body.schedule is not None:
        rules = await apply_schedule(db, owner, schedule, goal.effective_date if goal.effective_date > today() else None)
    return {"goal": saved, "reminder_rules": rule_list(rules)}


@router.post("/setup-drafts", status_code=201, dependencies=[Depends(rate_limit)])
async def create_setup(body: SetupText, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    row = {"id": uid(), "owner": user["id"], "source_text": body.text, "payload": dump_json(await analyze(body.text)),
           "status": "editing", "revision": 1, "expires": expires()}
    await db.execute("INSERT INTO setupdrafts (id, user_id, source_text, payload, status, revision, expires) "
                     "VALUES (:id, :owner, :source_text, :payload, :status, :revision, :expires)", row)
    return preview(row)


@router.get("/setup-drafts")
async def list_setup(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    rows = await db.fetch_all("SELECT TOP (20) * FROM setupdrafts WHERE user_id = :owner "
                              "AND status <> 'confirmed' AND expires > :now ORDER BY expires DESC, id",
                              {"owner": user["id"], "now": stamp()})
    return list(map(preview, rows))


@router.get("/setup-drafts/{setup_id}")
async def get_setup(setup_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return preview(await fetch_setup(db, user["id"], setup_id))


@router.patch("/setup-drafts/{setup_id}", dependencies=[Depends(rate_limit)])
async def edit_setup(setup_id: str, body: SetupPatch, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    row = await fetch_setup(db, user["id"], setup_id)
    check_editable(row, body.revision)
    text, payload = row["source_text"], load_json(row["payload"], {})
    if body.answer:
        text += "\nTrả lời bổ sung: " + body.answer
        if len(text) > 4000:
            raise HTTPException(422, "Nội dung quá dài. Hãy tạo bản nháp mới")
        payload = await analyze(text, payload)
    if body.goal:
        payload["goal"] = body.goal.model_dump(mode="json")
    if body.schedule:
        payload["schedule"] = body.schedule.model_dump(mode="json")
        payload["missing_fields"] = []
    params = {"id": setup_id, "owner": user["id"], "source_text": text,
              "payload": dump_json(payload), "expected": body.revision, "now": stamp()}
    touched = await db.execute(
        "UPDATE setupdrafts SET source_text = :source_text, payload = :payload, revision = revision + 1 "
        "WHERE id = :id AND user_id = :owner AND revision = :expected AND status <> 'confirmed' AND expires > :now",
        params,
    )
    if not touched:
        raise conflict()
    return preview({**row, **params, "revision": row["revision"] + 1})


@router.post("/setup-drafts/{setup_id}/confirm", status_code=201)
async def confirm_setup(setup_id: str, body: Revision, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = user["id"]
    await lock_user(db, owner)
    row = await fetch_setup(db, owner, setup_id, lock=True)
    fingerprint = digest(str(body.revision))
    if row["status"] == "confirmed" and row["confirmation_hash"] == fingerprint:
        return load_json(row["result"], {})
    check_editable(row, body.revision)
    payload = load_json(row["payload"], {})
    if payload.get("missing_fields"):
        raise HTTPException(422, "Bản nháp còn thông tin cần làm rõ")
    try:
        goal = Goal.model_validate(payload.get("goal"))
        schedule = Schedule.model_validate(payload.get("schedule"))
    except ValidationError:
        raise HTTPException(422, "Kiểm tra lại mục tiêu và lịch nhắc") from None
    if schedule.reminder_times and len(schedule.free_days) * len(schedule.reminder_times) != schedule.sessions_per_week:
        raise HTTPException(422, "Số lần nhắc trong tuần phải khớp số buổi tập.")
    saved = await save_goal(db, owner, goal)
    rules = await apply_schedule(db, owner, schedule, goal.effective_date)
    result = {"goal": {**saved, "effective_date": str(saved["effective_date"]),
                       **{key: float(saved[key]) if saved[key] is not None else None for key in ("protein_g", "carbs_g", "fat_g")}},
              "schedule": schedule.model_dump(),
              "reminder_rules": [{**row, "active_from": str(row["active_from"]) if row["active_from"] else None}
                                 for row in rule_list(rules, include_start=True)]}
    await db.execute("UPDATE setupdrafts SET status = 'confirmed', confirmation_hash = :hash, result = :result "
                     "WHERE id = :id AND user_id = :owner",
                     {"id": setup_id, "owner": owner, "hash": fingerprint, "result": dump_json(result)})
    return result
