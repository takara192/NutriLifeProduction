"""Decides whether a reminder is still needed: has the user already done what it asks?

Modules that own the data register a check per reminder type, for example:

    conditions.register("meal_log", lambda db, user_id, due: has_logged_meal(db, user_id, due))
    conditions.register("workout", ...)    # has the user saved a workout for that day?
    conditions.register("meal_plan", ...)  # does the user already have a plan for that day?

A check receives the database session, the user id and the local datetime the reminder was
due, and returns True when there is nothing left to remind about. Nothing is registered by
default, so until those modules exist every reminder is sent. A failing check returns None:
the worker retries within its grace window rather than assuming the activity is missing.
"""
import logging

log = logging.getLogger(__name__)

CHECKS = {}


def register(kind, check):
    CHECKS[kind] = check


def completion_state(db, kind, user_id, due_local, checks=None):
    check = (CHECKS if checks is None else checks).get(kind)
    if check is None:
        return False
    try:
        return bool(check(db, user_id, due_local))
    except Exception:
        log.exception("Reminder condition check for %s failed; deferring until a later scheduler run", kind)
        if db is not None:
            db.rollback()
        return None


def already_done(db, kind, user_id, due_local, checks=None):
    """Compatibility predicate; the scheduler uses completion_state to preserve unknown state."""
    return completion_state(db, kind, user_id, due_local, checks) is True
