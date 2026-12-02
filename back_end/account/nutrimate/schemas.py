from datetime import UTC, date, datetime
from typing import Annotated, Literal

from croniter import croniter
from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator


Password = Annotated[str, Field(min_length=10, max_length=128)]


class PasswordChange(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: Password


class Credentials(BaseModel):
    email: EmailStr
    password: Password
    device: str = Field(default="Web", min_length=1, max_length=100)
    client: Literal["web", "mobile"] = "web"


class PushDeviceInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: Annotated[str, StringConstraints(
        max_length=512, pattern=r"^((Expo|Exponent)PushToken\[[^\s\[\]]+\]|FCM:[A-Za-z0-9_:\-]{20,500})$",
    )]


class ResetRequest(BaseModel):
    email: EmailStr


class ResetConfirm(BaseModel):
    token: str = Field(min_length=20, max_length=128)
    new_password: Password


ActivityLevel = Literal["sedentary", "light", "moderate", "high", "very_high"]
ProfileText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]


Grams = Annotated[float, Field(ge=0, le=100000)]


class GoalData(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    effective_date: date = Field(ge=date(2000, 1, 1), le=date(2100, 1, 1))
    calories_target: int = Field(gt=0, le=20000)
    protein_g: Grams | None = None
    carbs_g: Grams | None = None
    fat_g: Grams | None = None


class GoalOut(GoalData):
    id: str


Weekday = Literal["mon", "tue", "wed", "thu", "fri", "sat", "sun"]
ClockTime = Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]


class WorkoutSchedule(BaseModel):
    model_config = ConfigDict(extra="forbid")

    sessions_per_week: int = Field(ge=1, le=7)
    free_days: list[Weekday] = Field(max_length=7)
    reminder_times: list[ClockTime] = Field(max_length=10)

    @field_validator("free_days", "reminder_times")
    @classmethod
    def unique_schedule_values(cls, values):
        return list(dict.fromkeys(values))


class ConfirmRequest(GoalData):
    """Confirm a draft with nutrition targets and optional edits to its schedule."""
    draft_id: Annotated[str, StringConstraints(min_length=1, max_length=32)]
    schedule: WorkoutSchedule | None = None


class DraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]


class ProfileData(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    name: ProfileText | None = None
    birth_date: date | None = None
    height_cm: float | None = Field(default=None, gt=0, le=300)
    weight_kg: float | None = Field(default=None, gt=0, le=700)
    activity_level: ActivityLevel | None = None
    dietary_preferences: list[ProfileText] = Field(default_factory=list, max_length=50)
    allergies: list[ProfileText] = Field(default_factory=list, max_length=50)

    @field_validator("birth_date")
    @classmethod
    def check_birth_date(cls, value):
        from .reminders import local_today
        if value and (value > local_today() or value.year < 1900):
            raise ValueError("Ngày sinh phải từ năm 1900 đến ngày hiện tại")
        return value


class ExceptionData(BaseModel):
    """A one-off change to one reminder occurrence (or every reminder on a date)."""
    model_config = ConfigDict(extra="forbid", from_attributes=True)

    action: Literal["skip", "move"]
    occurrence_date: date
    original_time: ClockTime | Literal[""] = ""
    new_date: date | None = None
    new_time: ClockTime | None = None

    @model_validator(mode="after")
    def check_shape(self):
        if self.action == "skip" and (self.new_date or self.new_time):
            raise ValueError("skip must not have new_date or new_time")
        if self.action == "move" and not (self.new_date and self.new_time):
            raise ValueError("move needs new_date and new_time")
        return self


class ExceptionOut(ExceptionData):
    id: str
    reminder_rule_id: str | None = None


class ExceptionDraftRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    text: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=500)]
    today: date | None = None  # the client's local date; defaults to today in UTC+7


ReminderType = Literal["meal_log", "workout", "meal_plan"]
DeviceToken = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=512)]


class ReminderData(BaseModel):
    model_config = ConfigDict(extra="forbid")

    type: ReminderType
    cron_pattern: str = Field(min_length=1, max_length=120)
    is_active: bool = True
    device_tokens: list[DeviceToken] = Field(default_factory=list, max_length=100)
    active_from: date | None = None
    active_until: date | None = None

    @model_validator(mode="after")
    def check_dates(self):
        if self.active_from and self.active_until and self.active_until <= self.active_from:
            raise ValueError("Ngày kết thúc phải sau ngày bắt đầu")
        return self

    @field_validator("cron_pattern")
    @classmethod
    def validate_cron(cls, value):
        parts = value.split()
        pattern = " ".join(parts).upper()
        if len(parts) != 5 or not croniter.is_valid(pattern, strict=True):
            raise ValueError("Cron phải là biểu thức 5 trường hợp lệ")
        return pattern

    @field_validator("device_tokens")
    @classmethod
    def unique_devices(cls, value):
        return list(dict.fromkeys(value))


class ReminderOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    type: str = Field(validation_alias="kind")
    cron_pattern: str
    is_active: bool
    device_tokens: list[str]
    active_from: date | None = None
    active_until: date | None = None


class ReminderPatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    type: ReminderType | None = None
    cron_pattern: str | None = Field(default=None, min_length=1, max_length=120)
    is_active: bool | None = None
    device_tokens: list[DeviceToken] | None = Field(default=None, max_length=100)
    active_from: date | None = None
    active_until: date | None = None


class NotificationOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: str
    reminder_rule_id: str
    reminder_type: str | None = None
    scheduled_at: datetime
    sent_at: datetime | None
    read_at: datetime | None

    @field_validator("scheduled_at", "sent_at", "read_at")
    @classmethod
    def timestamps_in_utc(cls, value):
        if value is not None:
            return value.replace(tzinfo=UTC) if value.tzinfo is None else value.astimezone(UTC)
        return None


class NotificationPage(BaseModel):
    items: list[NotificationOut]
    page: int
    page_size: int
    total: int
