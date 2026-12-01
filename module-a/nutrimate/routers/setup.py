"""Versioned setup drafts. AI proposals never change live data before confirmation."""
import hashlib
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from fastapi.encoders import jsonable_encoder
from pydantic import BaseModel, ConfigDict, Field, ValidationError
from sqlalchemy import select, update

from .. import assistant, reminders
from ..db import ReminderRule, SetupDraft, now, stamp
from ..dependencies import current, database
from ..schemas import GoalData, GoalOut, WorkoutSchedule
from .goals import FIELD_QUESTIONS, extract_plan, stage_goal

router = APIRouter(prefix="/setup-drafts", tags=["A2"])


class CreateDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    text: str = Field(default="", max_length=1500)


class EditDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)
    answer: str | None = Field(default=None, min_length=1, max_length=1500)
    goal: GoalData | None = None
    schedule: WorkoutSchedule | None = None


class ConfirmDraft(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(ge=1)


def owned(db, user_id, draft_id):
    row = db.get(SetupDraft, draft_id)
    if row is None or row.user_id != user_id:
        raise HTTPException(404, "Không tìm thấy bản nháp")
    return row


def editable(row):
    if row.status == "confirmed":
        raise HTTPException(409, "Bản nháp đã được áp dụng")
    if row.expires <= stamp():
        raise HTTPException(410, "Bản nháp đã hết hạn. Hãy tạo bản mới")


def preview(row):
    payload = row.payload
    missing = payload.get("missing_fields", [])
    questions = [FIELD_QUESTIONS[key] for key in missing if key in FIELD_QUESTIONS]
    return {"id": row.id, "revision": row.revision, "status": row.status,
            "expires_at": row.expires, "source_text": row.source_text, **payload,
            "question": "Cho mình hỏi thêm: " + "; ".join(questions) + "?" if questions else None,
            "result": row.result}


def analyze(text, previous=None):
    payload = dict(previous or {})
    payload["interpreter"] = assistant.configuration()
    plan = extract_plan(text) if text.strip() else None
    if plan is None:
        payload.update(ai_status="manual", missing_fields=[])
        return payload
    missing = set(plan.missing_fields)
    if plan.sessions_per_week is None:
        missing.add("sessions_per_week")
    if not plan.free_days:
        missing.add("free_days")
    if not plan.reminder_times:
        missing.add("reminder_times")
    payload.update(schedule={"sessions_per_week": plan.sessions_per_week,
                             "free_days": list(dict.fromkeys(plan.free_days)),
                             "reminder_times": sorted(set(plan.reminder_times))},
                   missing_fields=[key for key in FIELD_QUESTIONS if key in missing],
                   ai_status="needs_clarification" if missing else "ok")
    # Relative dates use the server's Vietnam calendar, never the model's invented date.
    today = reminders.local_today()
    lowered = text.lower()
    if max(lowered.rfind("tuần sau"), lowered.rfind("tuần tới")) > lowered.rfind("tuần này"):
        payload["suggested_effective_date"] = (today + timedelta(days=7 - today.weekday())).isoformat()
    elif "tuần này" in lowered:
        payload["suggested_effective_date"] = (today - timedelta(days=today.weekday())).isoformat()
    return payload


@router.post("", status_code=201)
def create(data: CreateDraft, session=Depends(current), db=Depends(database)):
    text = data.text.strip()
    row = SetupDraft(user_id=session.user_id, source_text=text, payload=analyze(text),
                     status="editing", expires=stamp(now() + timedelta(hours=24)))
    db.add(row)
    db.commit()
    return preview(row)


@router.get("")
def pending(session=Depends(current), db=Depends(database)):
    return [preview(row) for row in db.scalars(select(SetupDraft).where(
        SetupDraft.user_id == session.user_id, SetupDraft.status != "confirmed",
        SetupDraft.expires > stamp()).order_by(SetupDraft.expires.desc()).limit(20))]


@router.get("/{draft_id}")
def get(draft_id: str, session=Depends(current), db=Depends(database)):
    return preview(owned(db, session.user_id, draft_id))


@router.patch("/{draft_id}")
def edit(draft_id: str, data: EditDraft, session=Depends(current), db=Depends(database)):
    row = owned(db, session.user_id, draft_id)
    editable(row)
    if row.revision != data.revision:
        raise HTTPException(409, "Bản nháp đã thay đổi. Hãy tải lại trước khi sửa")
    text, payload = row.source_text, dict(row.payload)
    if data.answer:
        text += "\nTrả lời bổ sung: " + data.answer.strip()
        if len(text) > 4000:
            raise HTTPException(422, "Nội dung quá dài. Hãy tạo bản nháp mới")
        payload = analyze(text, payload)
    if data.goal:
        payload["goal"] = data.goal.model_dump(mode="json")
    if data.schedule:
        payload["schedule"] = data.schedule.model_dump(mode="json")
        payload["missing_fields"] = []
    changed = db.execute(update(SetupDraft).where(
        SetupDraft.id == draft_id, SetupDraft.revision == data.revision,
        SetupDraft.status != "confirmed", SetupDraft.expires > stamp(),
    ).values(payload=payload, source_text=text, revision=data.revision + 1))
    if changed.rowcount != 1:
        db.rollback()
        raise HTTPException(409, "Bản nháp vừa thay đổi. Hãy tải lại")
    db.commit()
    db.refresh(row)
    return preview(row)


def apply_dated_schedule(db, user_id, schedule, start):
    """Insert a schedule version; preserve the schedule before/after its date interval."""
    rows = db.scalars(select(ReminderRule).where(
        ReminderRule.user_id == user_id, ReminderRule.kind == "workout",
        ReminderRule.deleted_at.is_(None), ReminderRule.is_active.is_(True))).all()
    future = [r.active_from for r in rows if r.setup_managed and r.active_from and r.active_from > start]
    # A later confirmed version may intentionally contain no reminders.
    for confirmed in db.scalars(select(SetupDraft).where(
            SetupDraft.user_id == user_id, SetupDraft.status == "confirmed")):
        effective = (confirmed.payload.get("goal") or {}).get("effective_date")
        if effective and date.fromisoformat(effective) > start:
            future.append(date.fromisoformat(effective))
    end = min(future) if future else None
    for rule in rows:
        if rule.active_from and rule.active_from > start:
            continue
        if rule.active_until and rule.active_until <= start:
            continue
        if rule.active_from == start:
            rule.is_active = False
        else:
            rule.active_until = start
    active = []
    for pattern in reminders.cron_patterns(schedule.free_days, schedule.reminder_times):
        rule = ReminderRule(user_id=user_id, kind="workout", cron_pattern=pattern,
                            is_active=True, device_tokens=[], active_from=start,
                            active_until=end, setup_managed=True)
        db.add(rule)
        active.append(rule)
    db.flush()
    return active


@router.post("/{draft_id}/confirm", status_code=201)
def confirm(draft_id: str, data: ConfirmDraft, session=Depends(current), db=Depends(database)):
    row = owned(db, session.user_id, draft_id)
    fingerprint = hashlib.sha256(str(data.revision).encode()).hexdigest()
    if row.status == "confirmed":
        if row.confirmation_hash == fingerprint:
            return row.result
        raise HTTPException(409, "Phiên bản xác nhận không khớp")
    editable(row)
    if data.revision != row.revision:
        raise HTTPException(409, "Bản nháp đã thay đổi. Hãy xem lại phiên bản mới")
    try:
        goal_data = GoalData.model_validate(row.payload.get("goal", {}))
        schedule = WorkoutSchedule.model_validate(row.payload.get("schedule", {}))
    except ValidationError:
        raise HTTPException(422, "Hãy nhập đủ mục tiêu dinh dưỡng và lịch tập trước khi xác nhận")
    if row.payload.get("missing_fields"):
        raise HTTPException(422, "Bản nháp còn thông tin cần làm rõ")
    if schedule.reminder_times and (not schedule.free_days or
            len(schedule.free_days) * len(schedule.reminder_times) != schedule.sessions_per_week):
        raise HTTPException(422, "Số lần nhắc trong tuần phải khớp số buổi tập; hãy chỉnh ngày hoặc giờ nhắc")
    claimed = db.execute(update(SetupDraft).where(
        SetupDraft.id == draft_id, SetupDraft.revision == data.revision,
        SetupDraft.status != "confirmed", SetupDraft.expires > stamp(),
    ).values(status="confirmed", confirmation_hash=fingerprint))
    if claimed.rowcount != 1:
        db.rollback()
        db.refresh(row)
        if row.status == "confirmed" and row.confirmation_hash == fingerprint:
            return row.result
        raise HTTPException(409, "Bản nháp vừa thay đổi. Hãy tải lại")
    goal = stage_goal(db, session.user_id, goal_data)
    rules = apply_dated_schedule(db, session.user_id, schedule, goal_data.effective_date)
    db.flush()
    result = jsonable_encoder({"goal": GoalOut.model_validate(goal),
                              "schedule": schedule.model_dump(),
                              "reminder_rules": [{"id": r.id, "cron_pattern": r.cron_pattern,
                                                  "active_from": r.active_from} for r in rules]})
    row.result = result
    db.commit()
    return result
