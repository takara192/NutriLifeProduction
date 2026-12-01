import logging
from datetime import date, timedelta

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from .. import assistant, gemini, reminders
from ..db import DraftGoal, GoalVersion, now, stamp
from ..dependencies import current, database
from ..schemas import ConfirmRequest, DraftRequest, GoalData, GoalOut

router = APIRouter(prefix="/goals", tags=["A2"])
log = logging.getLogger(__name__)

DRAFT_TTL = timedelta(hours=24)
MANUAL = {"status": "manual", "message": "Vui lòng nhập thủ công"}
FIELD_QUESTIONS = {
    "sessions_per_week": "bạn muốn tập mấy buổi mỗi tuần",
    "free_days": "bạn rảnh vào những ngày nào trong tuần",
    "reminder_times": "bạn muốn được nhắc lúc mấy giờ",
}


def extract_plan(text):
    """Ask Gemini for the plan in `text`. None means "go manual"."""
    return assistant.extract_plan(text)


@router.post("/ai/draft")
def draft_goal(data: DraftRequest, session=Depends(current), db=Depends(database)):
    """Turn a Vietnamese sentence into a draft plan. Nothing becomes a real goal until confirmed."""
    plan = extract_plan(data.text)
    if plan is None:
        return MANUAL
    missing = set(plan.missing_fields)
    if plan.sessions_per_week is None:
        missing.add("sessions_per_week")
    if missing:
        asked = [FIELD_QUESTIONS[name] for name in FIELD_QUESTIONS if name in missing]
        return {"status": "needs_clarification", "missing_fields": [n for n in FIELD_QUESTIONS if n in missing],
                "question": "Cho mình hỏi thêm: " + "; ".join(asked) + "?"}
    draft = DraftGoal(user_id=session.user_id, source_text=data.text,
                      expires=stamp(now() + DRAFT_TTL), sessions_per_week=plan.sessions_per_week,
                      free_days=list(dict.fromkeys(plan.free_days)),
                      reminder_times=sorted(set(plan.reminder_times)))
    db.add(draft)
    db.commit()
    return {"status": "ok", "draft_id": draft.id, "draft": {
        "sessions_per_week": draft.sessions_per_week, "free_days": draft.free_days,
        "reminder_times": draft.reminder_times}}


def goal_on(db, user_id, target):
    """The goal in force on `target`: the version with the greatest effective_date <= target.

    Deliberately not "the newest row by creation time": a goal entered later but backdated,
    or one scheduled for the future, must not change what applied on other days.
    """
    return db.scalar(select(GoalVersion)
                     .where(GoalVersion.user_id == user_id, GoalVersion.effective_date <= target)
                     .order_by(GoalVersion.effective_date.desc()).limit(1))


@router.get("/active", response_model=GoalOut)
def active_goal(date: date, session=Depends(current), db=Depends(database)):
    """Goal that applied on `date` (YYYY-MM-DD). 404 if the first goal starts after that date."""
    goal = goal_on(db, session.user_id, date)
    if goal is None:
        raise HTTPException(404, "Chưa có mục tiêu nào áp dụng cho ngày này")
    return goal


@router.get("", response_model=GoalOut)
def goal_at(at: date, session=Depends(current), db=Depends(database)):
    return active_goal(at, session, db)


@router.get("/history", response_model=list[GoalOut])
def goal_history(session=Depends(current), db=Depends(database)):
    """Every goal version, newest effective_date first."""
    return db.scalars(select(GoalVersion).where(GoalVersion.user_id == session.user_id)
                      .order_by(GoalVersion.effective_date.desc())).all()


def stage_goal(db, user_id, data):
    """Insert or replace the version for data.effective_date in the caller's transaction."""
    values = data.model_dump(exclude={"draft_id", "schedule"})
    goal = db.scalar(select(GoalVersion).where(GoalVersion.user_id == user_id,
                                               GoalVersion.effective_date == data.effective_date))
    if goal is None:
        goal = GoalVersion(user_id=user_id, **values)
        db.add(goal)
    else:
        for key, value in values.items():
            setattr(goal, key, value)
    return goal


@router.post("", response_model=GoalOut, status_code=201)
def create_goal(data: GoalData, session=Depends(current), db=Depends(database)):
    """Start a new goal on `effective_date`. Posting again for the same date replaces that version."""
    user_id = session.user_id
    for attempt in range(2):
        goal = stage_goal(db, user_id, data)
        try:
            db.commit()
            return goal
        except IntegrityError:
            db.rollback()
            # A concurrent request created the same date first; retry once as an update.
            if attempt:
                raise


@router.post("/ai/confirm", status_code=201)
def confirm_draft(data: ConfirmRequest, session=Depends(current), db=Depends(database)):
    """Turn a draft into a real goal and apply its reminder schedule, all or nothing.

    The draft is consumed, the goal saved and the reminders updated in ONE transaction:
    if any step fails everything rolls back, so the draft stays usable for a retry.
    """
    user_id = session.user_id
    try:
        moment = stamp()
        # One conditional UPDATE both validates and claims the draft, so a double submit
        # cannot apply it twice. Wrong owner, unknown id, used and expired all look the same.
        claimed = db.execute(update(DraftGoal).where(
            DraftGoal.id == data.draft_id, DraftGoal.user_id == user_id,
            DraftGoal.used.is_(None), DraftGoal.expires > moment).values(used=moment))
        if claimed.rowcount != 1:
            db.rollback()
            raise HTTPException(400, "Bản nháp không hợp lệ, đã dùng hoặc đã hết hạn")
        draft = db.get(DraftGoal, data.draft_id)
        goal = stage_goal(db, user_id, data)
        if data.schedule is not None:
            draft.sessions_per_week = data.schedule.sessions_per_week
            draft.free_days = list(dict.fromkeys(data.schedule.free_days))
            draft.reminder_times = sorted(set(data.schedule.reminder_times))
        rules = []
        if draft.reminder_times or data.schedule is not None:
            if data.effective_date > reminders.local_today():
                from .setup import apply_dated_schedule
                from ..schemas import WorkoutSchedule
                schedule = WorkoutSchedule(sessions_per_week=draft.sessions_per_week,
                                           free_days=draft.free_days, reminder_times=draft.reminder_times)
                rules = apply_dated_schedule(db, user_id, schedule, data.effective_date)
            else:
                rules = reminders.apply_schedule(db, user_id, draft.free_days, draft.reminder_times)
        db.commit()
    except HTTPException:
        raise
    except Exception:
        db.rollback()
        raise
    return {"goal": GoalOut.model_validate(goal),
            "reminder_rules": [{"id": rule.id, "cron_pattern": rule.cron_pattern} for rule in rules]}
