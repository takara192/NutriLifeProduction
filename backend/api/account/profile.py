from datetime import date, datetime
from typing import Annotated, Literal
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from ..db import Db, get_db
from .auth import current_user
from .common import ZONE, dump_json, load_json, lock_user, uid

router = APIRouter(prefix="/api", tags=["account"])
ProfileText = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=100)]
Macro = Annotated[float, Field(ge=0, le=100000, allow_inf_nan=False)]


class Profile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: ProfileText | None = None
    birth_date: date | None = None
    height_cm: float | None = Field(default=None, gt=0, le=300)
    weight_kg: float | None = Field(default=None, gt=0, le=700)
    activity_level: Literal["sedentary", "light", "moderate", "high", "very_high"] | None = None
    dietary_preferences: list[ProfileText] = Field(default_factory=list, max_length=50)
    allergies: list[ProfileText] = Field(default_factory=list, max_length=50)
    health_conditions: list[ProfileText] | None = Field(default=None, max_length=30)
    health_avoid_tags: list[ProfileText] | None = Field(default=None, max_length=50)

    @field_validator("birth_date")
    @classmethod
    def validate_birth_date(cls, value):
        if value is not None and not date(1900, 1, 1) <= value <= today():
            raise ValueError("Ngày sinh không hợp lệ")
        return value


class HealthProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    health_conditions: list[ProfileText] = Field(default_factory=list, max_length=30)
    health_avoid_tags: list[ProfileText] = Field(default_factory=list, max_length=50)


class Goal(BaseModel):
    model_config = ConfigDict(extra="forbid")
    effective_date: date
    calories_target: int = Field(gt=0, le=20000)
    protein_g: Macro | None = None
    carbs_g: Macro | None = None
    fat_g: Macro | None = None

    @field_validator("effective_date")
    @classmethod
    def validate_date(cls, value):
        if not date(2000, 1, 1) <= value <= date(2100, 1, 1):
            raise ValueError("Ngày áp dụng không hợp lệ.")
        return value


def today() -> date:
    return datetime.now(ZoneInfo(ZONE)).date()


async def read_health(db, user_id):
    row = await db.fetch_one("SELECT conditions, avoided_tags FROM profile_health WHERE user_id = :id",
                             {"id": user_id})
    return {"health_conditions": load_json(row["conditions"], []) if row else [],
            "health_avoid_tags": load_json(row["avoided_tags"], []) if row else []}


async def read_profile(db, user_id):
    profile = await db.fetch_one(
        "SELECT name, birth_date, height_cm, weight_kg, activity_level, dietary_preferences, allergies "
        "FROM profiles WHERE user_id = :id", {"id": user_id},
    )
    if profile is None:
        profile = Profile().model_dump(exclude={"health_conditions", "health_avoid_tags"})
    for key in ("dietary_preferences", "allergies"):
        profile[key] = load_json(profile[key], [])
    return {**profile, **await read_health(db, user_id)}


async def write_health(db, user_id, body):
    values = {"health_conditions": list(dict.fromkeys(body.health_conditions)),
              "health_avoid_tags": list(dict.fromkeys(body.health_avoid_tags))}
    params = {"id": user_id, "conditions": dump_json(values["health_conditions"]),
              "avoided": dump_json(values["health_avoid_tags"])}
    count = await db.execute(
        "UPDATE profile_health SET conditions = :conditions, avoided_tags = :avoided, updated_at = SYSUTCDATETIME() "
        "WHERE user_id = :id", params,
    )
    if not count:
        await db.execute("INSERT INTO profile_health (user_id, conditions, avoided_tags) "
                         "VALUES (:id, :conditions, :avoided)", params)
    return values


@router.get("/profile")
async def get_profile(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await read_profile(db, user["id"])


@router.put("/profile")
async def put_profile(body: Profile, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    user_id = user["id"]
    await lock_user(db, user_id)
    keys = ("name", "birth_date", "height_cm", "weight_kg", "activity_level", "dietary_preferences", "allergies")
    values = body.model_dump(include=set(keys))
    for key in ("dietary_preferences", "allergies"):
        values[key] = dump_json(values[key])
    params = {"id": user_id, **values}
    count = await db.execute(
        f"UPDATE profiles SET {', '.join(f'{key} = :{key}' for key in keys)} WHERE user_id = :id", params,
    )
    if not count:
        await db.execute(
            f"INSERT INTO profiles (user_id, {', '.join(keys)}) "
            f"VALUES (:id, {', '.join(':' + key for key in keys)})", params,
        )
    if body.health_conditions is not None or body.health_avoid_tags is not None:
        health = await read_health(db, user_id)
        if body.health_conditions is not None:
            health["health_conditions"] = body.health_conditions
        if body.health_avoid_tags is not None:
            health["health_avoid_tags"] = body.health_avoid_tags
        await write_health(db, user_id, HealthProfile.model_validate(health))
    return await read_profile(db, user_id)


@router.get("/profile/health")
async def get_health_profile(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await read_health(db, user["id"])


@router.put("/profile/health")
async def put_health_profile(body: HealthProfile, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await lock_user(db, user["id"])
    return await write_health(db, user["id"], body)


async def read_active_goal(db, user_id, target):
    return await db.fetch_one(
        "SELECT TOP (1) id, effective_date, calories_target, protein_g, carbs_g, fat_g FROM goalversions "
        "WHERE user_id = :id AND effective_date <= :target ORDER BY effective_date DESC",
        {"id": user_id, "target": target},
    )


async def require_goal(db, user_id, target):
    result = await read_active_goal(db, user_id, target)
    if not result:
        raise HTTPException(404, "Chưa có mục tiêu nào áp dụng cho ngày này")
    return result


async def save_goal(db, user_id, body):
    params = {"owner": user_id, **body.model_dump()}
    count = await db.execute(
        "UPDATE goalversions SET calories_target = :calories_target, protein_g = :protein_g, "
        "carbs_g = :carbs_g, fat_g = :fat_g WHERE user_id = :owner AND effective_date = :effective_date", params,
    )
    if not count:
        await db.execute(
            "INSERT INTO goalversions (id, user_id, effective_date, calories_target, protein_g, carbs_g, fat_g) "
            "VALUES (:id, :owner, :effective_date, :calories_target, :protein_g, :carbs_g, :fat_g)",
            {**params, "id": uid()},
        )
    return await require_goal(db, user_id, body.effective_date)


@router.get("/goals")
async def get_goal(at: date, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await require_goal(db, user["id"], at)


@router.get("/goals/active")
async def get_active_goal(date: date, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await require_goal(db, user["id"], date)


@router.get("/goals/history")
async def get_goal_history(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return await db.fetch_all(
        "SELECT id, effective_date, calories_target, protein_g, carbs_g, fat_g FROM goalversions "
        "WHERE user_id = :owner ORDER BY effective_date DESC", {"owner": user["id"]},
    )


@router.post("/goals", status_code=201)
async def set_goal(body: Goal, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await lock_user(db, user["id"])
    return await save_goal(db, user["id"], body)
