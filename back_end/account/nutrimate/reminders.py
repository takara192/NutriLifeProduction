"""Reminder scheduling used by other modules (A3's entry point for the goal flow)."""
from datetime import datetime, time, timedelta, timezone

from croniter import CroniterBadCronError, croniter_range
from sqlalchemy import and_, delete, or_, select, update
from sqlalchemy.exc import IntegrityError

from . import conditions, push
from .auth import digest
from .db import Notification, PushDelivery, PushDevice, ReminderException, ReminderRule, Session, now, stamp

WORKOUT = "workout"
CRON_DAYS = {"mon": "MON", "tue": "TUE", "wed": "WED", "thu": "THU", "fri": "FRI", "sat": "SAT", "sun": "SUN"}


def cron_patterns(free_days, reminder_times):
    days = ",".join(CRON_DAYS[day] for day in free_days) or "*"
    patterns = []
    for clock in reminder_times:
        hour, minute = clock.split(":")
        patterns.append(f"{int(minute)} {int(hour)} * * {days}")
    return sorted(set(patterns))


def apply_schedule(db, user_id, free_days, reminder_times):
    """Make the user's active workout reminders exactly match the given schedule.

    Runs inside the caller's transaction and never commits, so the caller can undo it.
    Rules that no longer apply are deactivated, not deleted, because Notifications
    reference them. Returns the active rules.
    """
    wanted = set(cron_patterns(free_days, reminder_times))
    existing = db.scalars(select(ReminderRule).where(
        ReminderRule.user_id == user_id, ReminderRule.kind == WORKOUT, ReminderRule.deleted_at.is_(None),
    )).all()
    for rule in existing:
        rule.is_active = rule.cron_pattern in wanted
    active = [rule for rule in existing if rule.is_active]
    for pattern in sorted(wanted - {rule.cron_pattern for rule in active}):
        rule = ReminderRule(user_id=user_id, kind=WORKOUT, cron_pattern=pattern, is_active=True,
                            device_tokens=[])
        db.add(rule)
        active.append(rule)
    db.flush()
    return active


WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
# The app's default timezone (Asia/Ho_Chi_Minh, UTC+7, no daylight saving).
LOCAL_TZ = timezone(timedelta(hours=7))


def local_today():
    return datetime.now(LOCAL_TZ).date()


def resolve_weekday(today, weekday, week):
    """Date of `weekday` in the Monday-Sunday week asked for.

    week="this" is the week containing `today`, "next" the one after, None the next
    occurrence of that weekday counting from `today` itself.
    """
    index = WEEKDAYS.index(weekday)
    monday = today - timedelta(days=today.weekday())
    if week == "this":
        return monday + timedelta(days=index)
    if week == "next":
        return monday + timedelta(days=7 + index)
    return today + timedelta(days=(index - today.weekday()) % 7)


def active_rules(db, user_id=None, rule_id=None, kind=WORKOUT):
    """Active, not-deleted rules; narrowed to one user, one rule or one kind when given."""
    query = select(ReminderRule).where(ReminderRule.is_active.is_(True), ReminderRule.deleted_at.is_(None))
    if user_id is not None:
        query = query.where(ReminderRule.user_id == user_id)
    if rule_id is not None:
        query = query.where(ReminderRule.id == rule_id)
    if kind is not None:
        query = query.where(ReminderRule.kind == kind)
    return db.scalars(query).all()


def base_occurrences(db, user_id, start, end, rule_id=None, kind=WORKOUT):
    """Occurrences of the active rules between two local dates (inclusive), ignoring exceptions."""
    first = datetime.combine(start, time.min)
    last = datetime.combine(end, time(23, 59))
    found = []
    for rule in active_rules(db, user_id, rule_id, kind):
        try:
            for moment in croniter_range(first, last, rule.cron_pattern):
                if (rule.active_from and moment.date() < rule.active_from) or (
                        rule.active_until and moment.date() >= rule.active_until):
                    continue
                found.append({"date": moment.date(), "time": moment.strftime("%H:%M"),
                              "rule_id": rule.id, "user_id": rule.user_id, "kind": rule.kind, "source": "rule"})
        except CroniterBadCronError:
            # An older import may contain a rule that predates cron validation.
            continue
    return sorted(found, key=lambda item: (item["date"], item["time"]))


def occurrences(db, user_id, start, end, kind=WORKOUT):
    """What will actually fire between two local dates: the cron schedule with exceptions applied.

    `user_id=None` covers every user (used by the scheduler).
    """
    query = select(ReminderException).where(
        or_(and_(ReminderException.occurrence_date >= start, ReminderException.occurrence_date <= end),
            and_(ReminderException.new_date >= start, ReminderException.new_date <= end)))
    if user_id is not None:
        query = query.where(ReminderException.user_id == user_id)
    exceptions = db.scalars(query).all()
    items = base_occurrences(db, user_id, start, end, kind=kind)
    # An exception hits only its own rule's occurrence; one with no rule hits every rule that day.
    items = [item for item in items if not any(
        item["user_id"] == e.user_id and item["date"] == e.occurrence_date and e.original_time in ("", item["time"])
        and e.reminder_rule_id in (None, item["rule_id"]) for e in exceptions)]
    live = {rule.id: rule for rule in active_rules(db, user_id, kind=kind)}
    # Add moved ones after removing, so one exception can never erase another's result.
    for e in exceptions:
        source_exists = e.reminder_rule_id in live and bool(base_occurrences(
            db, e.user_id, e.occurrence_date, e.occurrence_date,
            rule_id=e.reminder_rule_id, kind=kind))
        if e.action == "move" and start <= e.new_date <= end and (e.reminder_rule_id is None or source_exists):
            items.append({"date": e.new_date, "time": e.new_time, "rule_id": e.reminder_rule_id,
                          "user_id": e.user_id, "kind": live[e.reminder_rule_id].kind
                          if e.reminder_rule_id in live else None, "source": "moved",
                          "moved_from": {"date": e.occurrence_date, "time": e.original_time}})
    return sorted(items, key=lambda item: (item["date"], item["time"]))


# Cron patterns are read as local time, and Notification.scheduled_at is stored as naive UTC.
def local_to_utc(local):
    return local - LOCAL_TZ.utcoffset(None)


def utc_to_local(utc):
    return utc + LOCAL_TZ.utcoffset(None)


def cancel_pending(db, user_id, rule_id, day, original_time=""):
    """Delete not-yet-sent Notifications for occurrences an exception has just replaced.

    The scheduler creates notifications ahead of time, so one may already exist for the
    original slot. `rule_id=None` covers every rule; `original_time=""` the whole local day.
    """
    if original_time:
        slot = local_to_utc(datetime.combine(day, time.fromisoformat(original_time)))
        window = (slot, slot + timedelta(minutes=1))
    else:
        begin = local_to_utc(datetime.combine(day, time.min))
        window = (begin, begin + timedelta(days=1))
    query = delete(Notification).where(
        Notification.user_id == user_id, Notification.sent_at.is_(None),
        Notification.scheduled_at >= window[0], Notification.scheduled_at < window[1])
    if rule_id is not None:
        query = query.where(Notification.reminder_rule_id == rule_id)
    db.execute(query)


MESSAGES = {
    "meal_log": ("Nhắc ghi bữa ăn", "Đã đến giờ ghi bữa ăn của bạn"),
    "workout": ("Nhắc tập luyện", "Đã đến giờ tập luyện"),
    "meal_plan": ("Nhắc lập thực đơn", "Đã đến giờ lập thực đơn"),
}


def schedule_notifications(db, window_start, window_end, push_sender=None, checks=None):
    """Create and send the Notifications due in [window_start, window_end) (naive UTC).

    This is what the periodic job runs, in this order:
      1. take the occurrences due in the window, WITH exceptions applied (a skipped one
         never appears, a moved one appears at its new time);
      2. drop those whose condition says the user already did the thing (see conditions.py);
      3. insert the missing Notification rows; the unique (user, rule, scheduled_at) key
         makes this idempotent, so a repeated or concurrent run adds nothing;
      4. deliver pending rows: push to the rule's devices, then stamp sent_at.
    Returns how many Notifications this call created. Commits as it goes.
    """
    first = utc_to_local(window_start).date()
    last = utc_to_local(window_end).date()
    created = 0
    for item in occurrences(db, None, first, last, kind=None):
        if item["rule_id"] is None:  # legacy move without a rule; nothing to attach a notification to
            continue
        due_local = datetime.combine(item["date"], time.fromisoformat(item["time"]))
        when = local_to_utc(due_local)
        if not window_start <= when < window_end:
            continue
        state = conditions.completion_state(db, item["kind"], item["user_id"], due_local, checks)
        if state is not False:
            continue
        exists = db.scalar(select(Notification.id).where(
            Notification.user_id == item["user_id"], Notification.reminder_rule_id == item["rule_id"],
            Notification.scheduled_at == when))
        if exists:
            continue
        notification = Notification(user_id=item["user_id"], reminder_rule_id=item["rule_id"], scheduled_at=when)
        db.add(notification)
        try:
            db.flush()
            rule = db.get(ReminderRule, item["rule_id"])
            stage_deliveries(db, notification, rule)
            db.commit()
            created += 1
        except IntegrityError:
            db.rollback()  # another worker inserted it first
    deliver_pending(db, window_start, window_end, push_sender or push.send, checks)
    return created


def stage_deliveries(db, notification, rule):
    registered = db.scalars(select(PushDevice.token).join(Session).where(
        Session.user_id == rule.user_id, Session.revoked.is_(None), Session.expires > stamp(),
    ).order_by(PushDevice.session_id)).all()
    tokens = list(dict.fromkeys([*(rule.device_tokens or []), *registered]))
    for token in tokens:
        db.add(PushDelivery(notification_id=notification.id, token_hash=digest(token), token=token))


def deliver_pending(db, window_start, window_end, push_sender, checks=None):
    """Send pending notifications with a recoverable worker lease.

    Claim a short lease rather than stamping sent_at before network I/O. A crashed worker's
    lease expires, allowing retry. Per-device tickets preserve successful delivery on partial failure.
    Push is at-least-once; clients deduplicate by notification_id after an ambiguous network failure.
    """
    pending = db.execute(select(Notification, ReminderRule).join(
        ReminderRule, and_(ReminderRule.id == Notification.reminder_rule_id,
                           ReminderRule.user_id == Notification.user_id)).where(
        Notification.sent_at.is_(None), Notification.scheduled_at >= window_start,
        Notification.scheduled_at < window_end).order_by(Notification.scheduled_at)).all()
    for notification, rule in pending:
        due_local = utc_to_local(notification.scheduled_at)
        state = conditions.completion_state(db, rule.kind, rule.user_id, due_local, checks)
        if state is None:
            continue
        if (rule.deleted_at or not rule.is_active or state):
            db.execute(delete(Notification).where(Notification.id == notification.id,
                                                  Notification.sent_at.is_(None)))
            db.commit()
            continue
        claimed = db.execute(update(Notification).where(
            Notification.id == notification.id, Notification.sent_at.is_(None),
            or_(Notification.claim_until.is_(None), Notification.claim_until <= stamp()),
        ).values(claim_until=stamp(now() + timedelta(seconds=45))))
        db.commit()
        if claimed.rowcount != 1:
            continue  # someone else is delivering it
        registered = db.scalars(select(PushDevice.token).join(Session).where(
            Session.user_id == rule.user_id, Session.revoked.is_(None), Session.expires > stamp(),
        ).order_by(PushDevice.session_id)).all()
        valid_tokens = set([*(rule.device_tokens or []), *registered])
        deliveries = db.scalars(select(PushDelivery).where(
            PushDelivery.notification_id == notification.id)).all()
        # Compatibility for pending rows created before the outbox migration.
        if not deliveries:
            stage_deliveries(db, notification, rule)
            db.flush()
            deliveries = db.scalars(select(PushDelivery).where(
                PushDelivery.notification_id == notification.id)).all()
        for delivery in deliveries:
            if delivery.status == "pending" and delivery.token not in valid_tokens:
                delivery.status = "cancelled"
        targets = [d for d in deliveries if d.status == "pending"]
        tokens = [d.token for d in targets]
        if not tokens:
            notification.sent_at = now().replace(tzinfo=None)
            notification.claim_until = None
            db.commit()
            continue
        title, body = MESSAGES.get(rule.kind, ("Nhắc nhở", "Đến giờ nhắc của bạn"))
        try:
            for delivery in targets:
                delivery.attempts += 1
            db.commit()
            result = push_sender(tokens, title, body, {"notification_id": notification.id})
        except push.PushError:
            for delivery in targets:
                delivery.last_error = "temporary_push_failure"
            notification.claim_until = None
            db.commit()
            continue
        retry_tokens = set(result.retry_tokens)
        for delivery in targets:
            if delivery.token in result.invalid_tokens:
                delivery.status = "invalid"
            elif delivery.token not in retry_tokens:
                delivery.status = "sent"
            delivery.last_error = "temporary_push_failure" if delivery.token in retry_tokens else None
        notification.claim_until = None
        if not retry_tokens:
            notification.sent_at = now().replace(tzinfo=None)
        if result.invalid_tokens:
            invalid = set(result.invalid_tokens)
            rule.device_tokens = [t for t in (rule.device_tokens or []) if t not in invalid]
            db.execute(delete(PushDevice).where(PushDevice.token_hash.in_([digest(t) for t in invalid])))
        db.commit()
