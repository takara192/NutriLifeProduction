import os
from datetime import UTC, date, datetime
from pathlib import Path
from uuid import uuid4

from dotenv import load_dotenv
from sqlalchemy import (
    JSON, Boolean, DateTime, ForeignKey, ForeignKeyConstraint, Index, Numeric,
    String, Unicode, UniqueConstraint, create_engine, event, inspect,
)
from sqlalchemy.dialects.mssql import DATETIME2
from sqlalchemy.exc import DBAPIError
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

load_dotenv()


def now():
    return datetime.now(UTC).replace(microsecond=0)


def stamp(value=None):
    return (value or now()).astimezone(UTC).replace(microsecond=0).isoformat()


def uid():
    return uuid4().hex


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    email: Mapped[str] = mapped_column(Unicode(254), unique=True)
    password: Mapped[str] = mapped_column(String(255))
    created: Mapped[str] = mapped_column(String(32), default=stamp)
    revision: Mapped[int] = mapped_column(default=1)


class Profile(Base):
    __tablename__ = "profiles"
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), primary_key=True)
    name: Mapped[str | None] = mapped_column(Unicode(100))
    birth_date: Mapped[date | None]
    height_cm: Mapped[float | None]
    weight_kg: Mapped[float | None]
    activity_level: Mapped[str | None] = mapped_column(String(16))
    dietary_preferences: Mapped[list[str]] = mapped_column(JSON)
    allergies: Mapped[list[str]] = mapped_column(JSON)


class GoogleIdentity(Base):
    __tablename__ = "googleidentities"
    subject: Mapped[str] = mapped_column(String(255), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True)
    email: Mapped[str] = mapped_column(Unicode(254))


class GoogleAttempt(Base):
    __tablename__ = "googleattempts"
    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    browser_hash: Mapped[str | None] = mapped_column(String(64))
    nonce: Mapped[str] = mapped_column(String(128))
    verifier: Mapped[str] = mapped_column(String(128))
    client: Mapped[str] = mapped_column(String(8))
    device: Mapped[str] = mapped_column(Unicode(100))
    handoff_challenge: Mapped[str | None] = mapped_column(String(64))
    link_session_id: Mapped[str | None] = mapped_column(ForeignKey("sessions.id"))
    expires: Mapped[str] = mapped_column(String(32))
    used: Mapped[str | None] = mapped_column(String(32))


class GoogleHandoff(Base):
    __tablename__ = "googlehandoffs"
    code_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    challenge: Mapped[str] = mapped_column(String(64))
    device: Mapped[str] = mapped_column(Unicode(100))
    expires: Mapped[str] = mapped_column(String(32))
    used: Mapped[str | None] = mapped_column(String(32))


class GoalVersion(Base):
    """One goal that applies from effective_date until a later version takes over."""
    __tablename__ = "goalversions"
    __table_args__ = (UniqueConstraint("user_id", "effective_date", name="UQ_GoalVersions_user_effective"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    effective_date: Mapped[date]
    calories_target: Mapped[int]
    protein_g: Mapped[float | None] = mapped_column(Numeric(10, 2, asdecimal=False))
    carbs_g: Mapped[float | None] = mapped_column(Numeric(10, 2, asdecimal=False))
    fat_g: Mapped[float | None] = mapped_column(Numeric(10, 2, asdecimal=False))


class DraftGoal(Base):
    """AI-extracted plan waiting for the user to confirm; not a real goal yet."""
    __tablename__ = "draftgoals"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    source_text: Mapped[str] = mapped_column(Unicode(500))
    sessions_per_week: Mapped[int]
    free_days: Mapped[list[str]] = mapped_column(JSON)
    reminder_times: Mapped[list[str]] = mapped_column(JSON)
    created: Mapped[str] = mapped_column(String(32), default=stamp)
    # Rows from before these columns existed have NULL expires, which never counts as valid.
    expires: Mapped[str | None] = mapped_column(String(32))
    used: Mapped[str | None] = mapped_column(String(32))


class ReminderRule(Base):
    __tablename__ = "reminderrules"
    __table_args__ = (Index("UQ_ReminderRules_user_id_id", "user_id", "id", unique=True),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column("type", String(50))
    cron_pattern: Mapped[str] = mapped_column(String(120))
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    device_tokens: Mapped[list[str]] = mapped_column(JSON, default=list)
    deleted_at: Mapped[str | None] = mapped_column(String(32))
    active_from: Mapped[date | None]
    active_until: Mapped[date | None]
    setup_managed: Mapped[bool] = mapped_column(Boolean, default=False)


class Notification(Base):
    __tablename__ = "notifications"
    __table_args__ = (
        ForeignKeyConstraint(("user_id", "reminder_rule_id"), ("reminderrules.user_id", "reminderrules.id"),
                             name="FK_Notifications_ReminderRules"),
        UniqueConstraint("user_id", "reminder_rule_id", "scheduled_at", name="UQ_Notifications_schedule"),
        Index("IX_Notifications_user_schedule", "user_id", "scheduled_at", "id"),
    )
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"))
    reminder_rule_id: Mapped[str] = mapped_column(String(32))
    scheduled_at: Mapped[datetime] = mapped_column(DateTime().with_variant(DATETIME2(precision=7), "mssql"))
    sent_at: Mapped[datetime | None] = mapped_column(DateTime().with_variant(DATETIME2(precision=7), "mssql"))
    read_at: Mapped[datetime | None] = mapped_column(DateTime().with_variant(DATETIME2(precision=7), "mssql"))
    claim_until: Mapped[str | None] = mapped_column(String(32))


class PushDelivery(Base):
    __tablename__ = "pushdeliveries"
    __table_args__ = (UniqueConstraint("notification_id", "token_hash", name="UQ_PushDelivery_target"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    notification_id: Mapped[str] = mapped_column(ForeignKey("notifications.id", ondelete="CASCADE"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64))
    token: Mapped[str] = mapped_column(String(512))
    status: Mapped[str] = mapped_column(String(16), default="pending")
    attempts: Mapped[int] = mapped_column(default=0)
    last_error: Mapped[str | None] = mapped_column(String(100))


class SetupDraft(Base):
    __tablename__ = "setupdrafts"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    revision: Mapped[int] = mapped_column(default=1)
    source_text: Mapped[str] = mapped_column(Unicode(4000))
    payload: Mapped[dict] = mapped_column(JSON)
    status: Mapped[str] = mapped_column(String(24))
    expires: Mapped[str] = mapped_column(String(32))
    confirmation_hash: Mapped[str | None] = mapped_column(String(64))
    result: Mapped[dict | None] = mapped_column(JSON)


class ReminderException(Base):
    """A one-off change to the weekly reminder schedule: skip an occurrence or move it."""
    __tablename__ = "reminderexceptions"
    __table_args__ = (UniqueConstraint("user_id", "reminder_rule_id", "occurrence_date", "original_time",
                                       name="UQ_ReminderExceptions_occurrence"),)
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    # The rule whose occurrence changes. NULL only for "skip every reminder on that date".
    reminder_rule_id: Mapped[str | None] = mapped_column(ForeignKey("reminderrules.id"))
    occurrence_date: Mapped[date]
    # "HH:MM" of the reminder being changed, or "" for every reminder on that date.
    original_time: Mapped[str] = mapped_column(String(5), default="")
    action: Mapped[str] = mapped_column(String(8))
    new_date: Mapped[date | None]
    new_time: Mapped[str | None] = mapped_column(String(5))
    created: Mapped[str] = mapped_column(String(32), default=stamp)


class Session(Base):
    __tablename__ = "sessions"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    refresh_token_hash: Mapped[str | None] = mapped_column(String(64))
    device: Mapped[str] = mapped_column(Unicode(100))
    created: Mapped[str] = mapped_column(String(32), default=stamp)
    expires: Mapped[str] = mapped_column(String(32))
    revoked: Mapped[str | None] = mapped_column(String(32))
    last_seen: Mapped[str | None] = mapped_column(String(32))


class PushDevice(Base):
    __tablename__ = "pushdevices"
    session_id: Mapped[str] = mapped_column(ForeignKey("sessions.id"), primary_key=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    token: Mapped[str] = mapped_column(String(512))


class PasswordResetRequest(Base):
    __tablename__ = "passwordresetrequests"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=uid)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    expires: Mapped[str] = mapped_column(String(32))
    used: Mapped[str | None] = mapped_column(String(32))


# Columns added after the first release; create_all does not alter existing tables.
ADDED_COLUMNS = {
    "sessions": {"refresh_token_hash": "VARCHAR(64) NULL", "last_seen": "VARCHAR(32) NULL"},
    "draftgoals": {"expires": "VARCHAR(32) NULL", "used": "VARCHAR(32) NULL"},
    "reminderexceptions": {"reminder_rule_id": "VARCHAR(32) NULL"},
    "reminderrules": {"deleted_at": "VARCHAR(32) NULL", "active_from": "DATE NULL",
                      "active_until": "DATE NULL", "setup_managed": "BIT NOT NULL DEFAULT 0"},
    "notifications": {"claim_until": "VARCHAR(32) NULL"},
}


def table_columns(engine, table):
    return {column["name"] for column in inspect(engine).get_columns(table)}


def initialize_database(engine):
    Base.metadata.create_all(engine)
    if engine.dialect.name == "sqlite":
        # Older SQLite databases already have reminderrules without the composite key.
        with engine.begin() as connection:
            connection.exec_driver_sql(
                "CREATE UNIQUE INDEX IF NOT EXISTS UQ_ReminderRules_user_id_id ON reminderrules (user_id, id)"
            )
    for table, columns in ADDED_COLUMNS.items():
        for name, ddl in columns.items():
            if name in table_columns(engine, table):
                continue
            try:
                with engine.begin() as connection:
                    connection.exec_driver_sql(f"ALTER TABLE {table} ADD {name} {ddl}")
            except DBAPIError:
                # Another application worker may have added the column first.
                if name not in table_columns(engine, table):
                    raise


def make_database(url=None):
    url = url or os.getenv("DATABASE_URL", "sqlite:///data/nutrimate.sqlite3")
    if url == "sqlite:///data/nutrimate.sqlite3":
        Path("data").mkdir(exist_ok=True)
    engine = create_engine(url, pool_pre_ping=True)
    if engine.dialect.name == "sqlite":
        @event.listens_for(engine, "connect")
        def configure(connection, _):
            connection.execute("PRAGMA foreign_keys=ON")
            connection.execute("PRAGMA busy_timeout=5000")
    return engine, sessionmaker(engine, expire_on_commit=False)
