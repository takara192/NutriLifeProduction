import logging
from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from pydantic import ValidationError
from sqlalchemy import and_, func, or_, select, update
from sqlalchemy.exc import IntegrityError

from .. import assistant, gemini, reminders
from ..db import Notification, ReminderException, ReminderRule, now, stamp
from ..dependencies import current, database
from ..schemas import (
    ExceptionData, ExceptionDraftRequest, ExceptionOut,
    NotificationOut, NotificationPage, ReminderData, ReminderOut, ReminderPatch,
)

router = APIRouter(prefix="/reminders", tags=["A3"])
notifications_router = APIRouter(prefix="/notifications", tags=["A3"])
log = logging.getLogger(__name__)

MANUAL = {"status": "manual", "message": "Vui lòng nhập thủ công"}
MAX_RANGE_DAYS = 62
MAX_SHIFT_DAYS = 60
DAY_NAMES = {"mon": "thứ Hai", "tue": "thứ Ba", "wed": "thứ Tư", "thu": "thứ Năm",
             "fri": "thứ Sáu", "sat": "thứ Bảy", "sun": "Chủ nhật"}


def rule_values(data):
    return {"kind": data.type, **data.model_dump(exclude={"type"})}


def editable_rule(user_id, reminder_id):
    return update(ReminderRule).where(
        ReminderRule.user_id == user_id, ReminderRule.id == reminder_id, ReminderRule.deleted_at.is_(None),
    )


@router.get("", response_model=list[ReminderOut])
def list_reminders(session=Depends(current), db=Depends(database)):
    return db.scalars(select(ReminderRule).where(
        ReminderRule.user_id == session.user_id, ReminderRule.deleted_at.is_(None),
    ).order_by(ReminderRule.kind, ReminderRule.id)).all()


@router.post("", response_model=ReminderOut, status_code=201)
def create_reminder(data: ReminderData, session=Depends(current), db=Depends(database)):
    rule = ReminderRule(user_id=session.user_id, **rule_values(data))
    db.add(rule)
    db.commit()
    return rule


@router.put("/{reminder_id}", response_model=ReminderOut)
def replace_reminder(reminder_id: str, data: ReminderData, session=Depends(current), db=Depends(database)):
    updated = db.execute(editable_rule(session.user_id, reminder_id).values(**rule_values(data)))
    if updated.rowcount == 0:
        raise HTTPException(404, "Không tìm thấy lịch nhắc")
    rule = db.get(ReminderRule, reminder_id)
    db.commit()
    return rule


@router.delete("/{reminder_id}", status_code=204)
def delete_reminder(reminder_id: str, session=Depends(current), db=Depends(database)):
    removed = db.execute(editable_rule(session.user_id, reminder_id)
                         .values(is_active=False, deleted_at=stamp(), device_tokens=[]))
    if removed.rowcount == 0:
        raise HTTPException(404, "Không tìm thấy lịch nhắc")
    db.commit()
    return Response(status_code=204)


@router.patch("/{reminder_id}", response_model=ReminderOut)
def patch_reminder(reminder_id: str, data: ReminderPatch, session=Depends(current), db=Depends(database)):
    row = db.scalar(select(ReminderRule).where(ReminderRule.id == reminder_id,
        ReminderRule.user_id == session.user_id, ReminderRule.deleted_at.is_(None)))
    if row is None:
        raise HTTPException(404, "Không tìm thấy lịch nhắc")
    values = ReminderOut.model_validate(row).model_dump(exclude={"id"})
    values.update(data.model_dump(exclude_unset=True))
    try:
        validated = ReminderData.model_validate(values)
    except ValidationError:
        raise HTTPException(422, "Dữ liệu lịch nhắc không hợp lệ. Hãy kiểm tra loại, ngày và giờ nhắc")
    return replace_reminder(reminder_id, validated, session, db)


@notifications_router.get("", response_model=NotificationPage)
def list_notifications(
    page: Annotated[int, Query(ge=1, le=1000000)] = 1,
    page_size: Annotated[int, Query(ge=1, le=100)] = 20,
    status: Literal["all", "read", "unread"] = "all",
    session=Depends(current),
    db=Depends(database),
):
    filters = [Notification.user_id == session.user_id]
    if status == "read":
        filters.append(Notification.read_at.is_not(None))
    elif status == "unread":
        filters.append(Notification.read_at.is_(None))
    total = db.scalar(select(func.count()).select_from(Notification).where(*filters))
    rows = db.execute(notification_rows().where(*filters)
                      .order_by(Notification.scheduled_at.desc(), Notification.id.desc())
                      .offset((page - 1) * page_size).limit(page_size)).all()
    return {"items": [notification_payload(row) for row in rows],
            "page": page, "page_size": page_size, "total": total}


def notification_rows():
    return select(Notification, ReminderRule.kind).outerjoin(ReminderRule, and_(
        ReminderRule.id == Notification.reminder_rule_id, ReminderRule.user_id == Notification.user_id,
    ))


def notification_payload(row):
    notification, kind = row
    return NotificationOut.model_validate(notification).model_copy(update={"reminder_type": kind})


@notifications_router.get("/{notification_id}", response_model=NotificationOut)
def read_notification(notification_id: str, session=Depends(current), db=Depends(database)):
    row = db.execute(notification_rows().where(
        Notification.id == notification_id, Notification.user_id == session.user_id,
    )).first()
    if row is None:
        raise HTTPException(404, "Không tìm thấy thông báo")
    return notification_payload(row)


@notifications_router.patch("/{notification_id}/read", response_model=NotificationOut)
def mark_notification_read(notification_id: str, session=Depends(current), db=Depends(database)):
    filters = (Notification.id == notification_id, Notification.user_id == session.user_id)
    db.execute(update(Notification).where(*filters, Notification.read_at.is_(None))
               .values(read_at=now().replace(tzinfo=None)))
    row = db.execute(notification_rows().where(*filters)).first()
    if row is None:
        raise HTTPException(404, "Không tìm thấy thông báo")
    db.commit()
    return notification_payload(row)


def extract_exception(text):
    """Ask Gemini for the one-off change in `text`. None means "go manual"."""
    return assistant.extract_exception(text)


def ask(question):
    return {"status": "needs_clarification", "question": question}


@router.post("/exceptions/ai/draft")
def draft_exception(data: ExceptionDraftRequest, session=Depends(current), db=Depends(database)):
    """Read "đổi buổi thứ Năm tuần này..." and propose the exact occurrence to change.

    Nothing is saved. The client shows the proposal and, once the user agrees, sends it
    to POST /reminders/exceptions, which checks it again.
    """
    today = data.today or reminders.local_today()
    if abs((today - reminders.local_today()).days) > 2:
        raise HTTPException(422, "Ngày hiện tại của thiết bị lệch quá nhiều so với máy chủ")
    plan = extract_exception(data.text)
    if plan is None:
        return MANUAL
    if plan.action is None or plan.weekday is None or {"action", "weekday"} & set(plan.missing_fields):
        return ask("Bạn muốn bỏ hay dời buổi nào (thứ mấy, tuần này hay tuần sau)?")

    day = reminders.resolve_weekday(today, plan.weekday, plan.week)
    if day < today:
        return ask(f"{DAY_NAMES[plan.weekday]} tuần này ({day.isoformat()}) đã qua rồi. "
                   "Bạn muốn đổi buổi nào sắp tới?")
    times = sorted({o["time"] for o in reminders.base_occurrences(db, session.user_id, day, day)})
    if not times:
        return ask(f"Bạn không có lịch nhắc vào {DAY_NAMES[plan.weekday]} {day.isoformat()}. "
                   "Bạn muốn đổi buổi nào?")
    if plan.original_time and plan.original_time not in times:
        return ask(f"Vào {day.isoformat()} bạn chỉ có lịch nhắc lúc {', '.join(times)}. "
                   "Bạn muốn đổi lần nào?")

    if plan.action == "skip":
        proposal = {"action": "skip", "occurrence_date": day, "original_time": plan.original_time or "",
                    "new_date": None, "new_time": None}
        return {"status": "ok", "proposal": ExceptionData(**proposal).model_dump(mode="json")}

    original = plan.original_time or (times[0] if len(times) == 1 else "")
    if not original:
        return ask(f"Vào {day.isoformat()} bạn có các lần nhắc lúc {', '.join(times)}. Bạn muốn dời lần nào?")
    new_date = reminders.resolve_weekday(today, plan.new_weekday, plan.new_week or plan.week) \
        if plan.new_weekday else day
    new_time = plan.new_time or original
    if new_date == day and new_time == original:
        return ask("Bạn muốn dời sang ngày hoặc giờ nào?")
    if new_date < today:
        return ask(f"Ngày mới ({new_date.isoformat()}) đã qua rồi. Bạn muốn dời sang ngày nào?")
    proposal = ExceptionData(action="move", occurrence_date=day, original_time=original,
                             new_date=new_date, new_time=new_time)
    return {"status": "ok", "proposal": proposal.model_dump(mode="json")}


def save_exception(db, user_id, data, rule=None):
    """Validate and store one exception; `rule` limits it to that rule's occurrence.

    The exception, the removal of any already-created pending Notification for the replaced
    slot, and nothing else, are committed together. Posting the same occurrence again
    replaces the earlier change.
    """
    today = reminders.local_today()
    if data.occurrence_date < today - timedelta(days=1):
        raise HTTPException(400, "Không thể thay đổi lần nhắc đã qua")
    if data.new_date and abs((data.new_date - data.occurrence_date).days) > MAX_SHIFT_DAYS:
        raise HTTPException(400, "Ngày mới quá xa ngày gốc")
    if data.action == "move" and data.new_date < today:
        raise HTTPException(400, "Không thể dời lịch sang ngày đã qua")
    day = data.occurrence_date
    found = reminders.base_occurrences(db, user_id, day, day, rule_id=rule.id if rule else None,
                                       kind=None if rule else reminders.WORKOUT)
    times = sorted({o["time"] for o in found})
    if not times:
        raise HTTPException(400, "Không có lần nhắc nào vào ngày này")
    original = data.original_time
    if original and original not in times:
        raise HTTPException(400, "Không có lần nhắc nào vào giờ này")
    if data.action == "move" and not original:
        if len(times) != 1:
            raise HTTPException(400, "Ngày này có nhiều lần nhắc, hãy chọn lần cần dời")
        original = times[0]
    # A move must stay attached to one rule so a Notification can be created for it later.
    rule_id = rule.id if rule else None
    if rule_id is None and data.action == "move":
        matches = [o for o in found if o["time"] == original]
        if len(matches) != 1:
            raise HTTPException(409, "Có nhiều lịch cùng giờ. Hãy chọn lịch cụ thể để dời")
        rule_id = matches[0]["rule_id"]
    if data.action == "move":
        if data.new_date == day and data.new_time == original:
            raise HTTPException(400, "Ngày và giờ mới phải khác lần nhắc gốc")
        collision = reminders.base_occurrences(db, user_id, data.new_date, data.new_date,
                                               rule_id=rule_id, kind=None)
        other_move = db.scalar(select(ReminderException.id).where(
            ReminderException.user_id == user_id, ReminderException.reminder_rule_id == rule_id,
            ReminderException.action == "move", ReminderException.new_date == data.new_date,
            ReminderException.new_time == data.new_time,
            or_(ReminderException.occurrence_date != day, ReminderException.original_time != original)))
        if any(item["time"] == data.new_time for item in collision) or other_move:
            raise HTTPException(409, "Lịch này đã có một lần nhắc ở ngày và giờ mới. Hãy chọn giờ khác")
    values = {"action": data.action, "new_date": data.new_date, "new_time": data.new_time}
    for attempt in range(2):
        same_slot = [ReminderException.user_id == user_id, ReminderException.occurrence_date == day,
                     ReminderException.original_time == original]
        if rule is None:
            # A user-level change replaces whatever user-level change that slot already had,
            # whether it was stored without a rule (skip) or with one (move).
            owner = ReminderException.reminder_rule_id.is_(None) if rule_id is None else or_(
                ReminderException.reminder_rule_id.is_(None), ReminderException.reminder_rule_id == rule_id)
        else:
            owner = ReminderException.reminder_rule_id == rule_id
        rows = db.scalars(select(ReminderException).where(*same_slot, owner)
                          .order_by(ReminderException.id)).all()
        row = rows[0] if rows else None
        for extra in rows[1:]:
            db.delete(extra)
        if row is None:
            row = ReminderException(user_id=user_id, reminder_rule_id=rule_id, occurrence_date=day,
                                    original_time=original, **values)
            db.add(row)
        else:
            if row.action == "move" and row.new_date and row.new_time:
                reminders.cancel_pending(db, user_id, row.reminder_rule_id, row.new_date, row.new_time)
            row.reminder_rule_id = rule_id
            for key, value in values.items():
                setattr(row, key, value)
        reminders.cancel_pending(db, user_id, rule_id, day, original)
        try:
            db.commit()
            return row
        except IntegrityError:
            db.rollback()
            if attempt:
                raise


@router.post("/exceptions", response_model=ExceptionOut, status_code=201)
def create_exception(data: ExceptionData, session=Depends(current), db=Depends(database)):
    """Skip or move one occurrence of the user's workout schedule."""
    return save_exception(db, session.user_id, data)


@router.post("/{reminder_id}/exceptions", response_model=ExceptionOut, status_code=201)
def create_rule_exception(reminder_id: str, data: ExceptionData, session=Depends(current),
                          db=Depends(database)):
    """Skip or move ONE occurrence of this reminder, e.g. this week's Thursday to Friday.

    Every other occurrence keeps the rule's normal cron schedule.
    """
    rule = db.scalar(select(ReminderRule).where(
        ReminderRule.id == reminder_id, ReminderRule.user_id == session.user_id,
        ReminderRule.deleted_at.is_(None)))
    if rule is None:
        raise HTTPException(404, "Không tìm thấy lịch nhắc")
    return save_exception(db, session.user_id, data, rule)


@router.get("/exceptions", response_model=list[ExceptionOut])
def list_exceptions(start: date = Query(alias="from"), end: date = Query(alias="to"),
                    session=Depends(current), db=Depends(database)):
    """Exceptions whose original occurrence falls between the two dates."""
    check_range(start, end)
    return db.scalars(select(ReminderException).where(
        ReminderException.user_id == session.user_id,
        or_(and_(ReminderException.occurrence_date >= start, ReminderException.occurrence_date <= end),
            and_(ReminderException.new_date >= start, ReminderException.new_date <= end)),
    ).order_by(ReminderException.occurrence_date)).all()


@router.delete("/exceptions/{exception_id}", status_code=204)
def delete_exception(exception_id: str, session=Depends(current), db=Depends(database)):
    row = db.get(ReminderException, exception_id)
    # Unknown and someone else's look the same.
    if row is None or row.user_id != session.user_id:
        raise HTTPException(404, "Không tìm thấy ngoại lệ")
    if row.action == "move" and row.new_date and row.new_time:
        reminders.cancel_pending(db, session.user_id, row.reminder_rule_id, row.new_date, row.new_time)
    db.delete(row)
    db.commit()


def check_range(start, end):
    if end < start or (end - start).days > MAX_RANGE_DAYS:
        raise HTTPException(422, f"Khoảng ngày không hợp lệ (tối đa {MAX_RANGE_DAYS} ngày)")


@router.get("/occurrences")
def list_occurrences(start: date = Query(alias="from"), end: date = Query(alias="to"),
                     session=Depends(current), db=Depends(database)):
    """Reminders that will actually fire between two dates, with exceptions applied."""
    check_range(start, end)
    return [{k: v for k, v in item.items() if k != "user_id"}
            for item in reminders.occurrences(db, session.user_id, start, end, kind=None)]
