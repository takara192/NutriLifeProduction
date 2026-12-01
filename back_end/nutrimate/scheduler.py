"""Periodic job: send the reminders that have come due and record them as Notifications.

The app runs this itself every SCHEDULER_INTERVAL_SECONDS (see main.py). To run it from
cron / Task Scheduler instead, set that to 0 and call this every minute:

    python -m nutrimate.scheduler

Each run covers the reminders due from GRACE ago up to the end of the current minute.
Running it twice, or from several machines at once, keeps one inbox row per (user, rule, time).
Push delivery uses a lease and may repeat after an ambiguous transport failure; deduplicate
on the client by notification_id.
"""
from datetime import UTC, datetime, timedelta

from .db import initialize_database, make_database
from .reminders import schedule_notifications

LOOKAHEAD = timedelta(minutes=1)  # through the end of the current minute; never a reminder before its time
GRACE = timedelta(minutes=5)  # catches reminders that came due while the job was down or a push failed


def run_once(session_factory, now=None, push_sender=None, checks=None):
    now = (now or datetime.now(UTC)).replace(tzinfo=None, second=0, microsecond=0)
    with session_factory() as db:
        return schedule_notifications(db, now - GRACE, now + LOOKAHEAD, push_sender, checks)


if __name__ == "__main__":
    engine, sessions = make_database()
    initialize_database(engine)
    print(f"Created {run_once(sessions)} notification(s)")
