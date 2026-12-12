from decimal import Decimal
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Query
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator

from ..account.admin import ReasonOnly, Status, WithRevision, audit, like, lock_admin, paginate
from ..account.auth import require_admin
from ..account.common import dump_json, load_json
from ..db import Db, get_db

router = APIRouter(prefix="/api/admin/foods", tags=["administration"])
FoodId = Annotated[int, Path(gt=0, lt=2**53)]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
Category = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=40)]
Nutrient = Annotated[Decimal, Field(ge=0, le=99999.9, multiple_of=Decimal("0.1"))]
Size = Annotated[Decimal, Field(gt=0, le=999999.9, multiple_of=Decimal("0.1"))]


class Serving(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    grams: Size


class Food(ReasonOnly):
    name: Name
    category: Category
    calories: Nutrient
    protein: Nutrient
    carbs: Nutrient
    fat: Nutrient
    is_active: bool
    revision: int | None = Field(default=None, ge=1)
    servings: list[Serving] = Field(min_length=1, max_length=30)

    @model_validator(mode="after")
    def unique_servings(self):
        if len({portion.name.casefold() for portion in self.servings}) != len(self.servings):
            raise ValueError("Tên khẩu phần không được trùng.")
        return self


class Safety(ReasonOnly):
    tags: list[Name] = Field(default_factory=list, max_length=100)
    complete: bool


async def get_public_food(db, food_id, lock=False):
    table = "foods WITH (UPDLOCK, HOLDLOCK)" if lock else "foods"
    food = await db.fetch_one(f"SELECT * FROM {table} WHERE id = :id AND owner_id IS NULL", {"id": food_id})
    if food is None:
        raise HTTPException(404, "Không tìm thấy thực phẩm dùng chung.")
    return food


@router.get("")
async def list_foods(page: int = Query(1, ge=1, le=100000), q: str = Query("", max_length=100),
                     status: Status = "all", _=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    where = "WHERE owner_id IS NULL AND name LIKE :pattern ESCAPE N'~'"
    if status != "all":
        where += " AND is_active = :active"
    result = await paginate(db, "FROM foods", where, "id DESC",
                            "id, name, category, calories, protein, carbs, fat, is_active, revision",
                            {"pattern": like(q), "active": status == "active"}, page)
    for food in result["items"]:
        food["servings"] = await db.fetch_all("SELECT name, grams FROM food_servings WHERE food_id = :id ORDER BY id",
                                             {"id": food["id"]})
    return result


async def save_food(db, user, body, food_id=None):
    actor = await lock_admin(db, user)
    row = await get_public_food(db, food_id, lock=True) if food_id is not None else None
    if row and row["revision"] != body.revision:
        raise HTTPException(409, "Thực phẩm vừa thay đổi. Hãy tải lại.")
    columns = ("name", "category", "calories", "protein", "carbs", "fat", "is_active", "revision")
    values = {**body.model_dump(include=set(columns)), "revision": row["revision"] + 1 if row else 1}
    if row:
        statement = ", ".join(f"{key} = :{key}" for key in columns)
        await db.execute(f"UPDATE foods SET {statement} WHERE id = :id", {**values, "id": food_id})
        await db.execute("DELETE FROM food_servings WHERE food_id = :id", {"id": food_id})
        if any(row[key] != values[key] for key in columns if key not in ("is_active", "revision")):
            await db.execute("UPDATE food_safety_profiles SET complete = 0, updated_at = SYSUTCDATETIME() WHERE food_id = :id",
                             {"id": food_id})
    else:
        bindings = ", ".join(":" + key for key in columns)
        food_id = await db.scalar(f"INSERT INTO foods ({', '.join(columns)}) OUTPUT INSERTED.id VALUES ({bindings})", values)
    for portion in body.servings:
        await db.execute("INSERT INTO food_servings (food_id, name, grams) VALUES (:id, :name, :grams)",
                         {"id": food_id, **portion.model_dump()})
    await audit(db, actor, "food.update" if row else "food.create", food_id,
                {**body.model_dump(mode="json"), "revision": values["revision"]})
    return {"id": food_id}


@router.post("", status_code=201)
async def create_food(body: Food, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    return await save_food(db, user, body)


@router.put("/{food_id}")
async def update_food(food_id: FoodId, body: Food, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    return await save_food(db, user, body, food_id)


@router.delete("/{food_id}", status_code=204)
async def delete_food(food_id: FoodId, body: WithRevision, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    actor = await lock_admin(db, user)
    row = await get_public_food(db, food_id, lock=True)
    if row["revision"] != body.revision:
        raise HTTPException(409, "Thực phẩm vừa thay đổi. Hãy tải lại.")
    await db.execute("UPDATE foods SET is_active = 0, revision = revision + 1 WHERE id = :id", {"id": food_id})
    await audit(db, actor, "food.delete", food_id, {"soft_delete": True, "reason": body.reason})


@router.get("/{food_id}/safety")
async def get_safety(food_id: FoodId, _=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    await get_public_food(db, food_id)
    tags = await db.fetch_one("SELECT tags_json, complete, updated_at FROM food_safety_profiles WHERE food_id = :id",
                              {"id": food_id})
    return {"tags": load_json(tags["tags_json"], []) if tags else [], "complete": bool(tags and tags["complete"]),
            "updated_at": tags["updated_at"] if tags else None}


@router.put("/{food_id}/safety")
async def set_safety(food_id: FoodId, body: Safety, user=Depends(require_admin), db: Db = Depends(get_db, scope='function')):
    actor = await lock_admin(db, user)
    await get_public_food(db, food_id, lock=True)
    tags = list(dict.fromkeys(value.casefold() for value in body.tags))
    params = {"id": food_id, "tags": dump_json(tags), "complete": body.complete}
    touched = await db.execute(
        "UPDATE food_safety_profiles SET tags_json = :tags, complete = :complete, updated_at = SYSUTCDATETIME() "
        "WHERE food_id = :id", params,
    )
    if not touched:
        await db.execute("INSERT INTO food_safety_profiles (food_id, tags_json, complete) VALUES (:id, :tags, :complete)",
                         params)
    await audit(db, actor, "food.safety.update", food_id, {"tags": tags, "complete": body.complete, "reason": body.reason})
    return {"tags": tags, "complete": body.complete}
