from typing import Annotated, Literal

from fastapi import APIRouter, Query, Response
from pydantic import Field, StringConstraints

from ..account.admin import audit, lock_admin
from ..planning.admin import Admin
from ..planning.common import dump, fail, missing
from ..planning.recipes import DbDep
from .admin import Reason
from .library import Code

router = APIRouter(prefix="/api/admin/exercises")
Identifier = Annotated[str, StringConstraints(pattern=r"^[a-zA-Z0-9_-]{1,64}$")]


class Previous(Reason):
    previous: str = Field(min_length=1, max_length=10000)


class Changes(Reason):
    name: str = Field(min_length=1, max_length=120)
    instructions: str = Field(min_length=1, max_length=5000)
    is_active: bool
    display_order: int = Field(ge=0, le=10000)


class Create(Changes):
    code: Code
    measurement_mode: Literal["REPS", "DURATION", "CONTINUOUS_DURATION"]


class Update(Changes, Previous):
    pass


@router.get("")
async def list_legacy_exercises(actor: Admin, db: DbDep, q: str = Query("", max_length=100),
                                status: Literal["all", "active", "inactive"] = "all", page: int = Query(1, ge=1, le=100000)):
    filtering = {"active": " AND is_active=1", "inactive": " AND is_active=0"}.get(status, "")
    condition = f"FROM exercise_types WHERE (:q='' OR CHARINDEX(:q,name)>0 OR CHARINDEX(:q,code)>0){filtering}"
    params = {"q": q, "offset": (page - 1) * 20}
    rows = await db.fetch_all(f"SELECT * {condition} ORDER BY display_order,id OFFSET :offset ROWS FETCH NEXT 20 ROWS ONLY",
                              params)
    return {"items": rows, "total": await db.scalar(f"SELECT COUNT(*) {condition}", params), "page": page}


@router.post("", status_code=201)
async def create_legacy_exercise(payload: Create, actor: Admin, db: DbDep):
    actor_id = await lock_admin(db, actor)
    values = payload.model_dump(exclude={"reason"})
    if await db.fetch_one("SELECT id FROM exercise_types WHERE id=:code OR code=:code", values):
        fail(409, "REVISION_CONFLICT", "Mã bài tập đã tồn tại.")
    await db.execute(
        "INSERT INTO exercise_types (id,code,name,instructions,measurement_mode,is_active,display_order) "
        "VALUES (:code,:code,:name,:instructions,:measurement_mode,:is_active,:display_order)", values,
    )
    await audit(db, actor_id, "exercise.create", payload.code, {**values, "reason": payload.reason})
    return {"id": payload.code}


async def lock_exercise(db, identifier, expected):
    row = await db.fetch_one("SELECT * FROM exercise_types WITH (UPDLOCK,HOLDLOCK) WHERE id=:id", {"id": identifier})
    if not row:
        missing()
    snapshot = dump([row["name"], row["instructions"], bool(row["is_active"]), row["display_order"]])
    if snapshot != expected:
        fail(409, "REVISION_CONFLICT", "Bài tập vừa thay đổi. Hãy tải lại.")
    return row


@router.put("/{identifier}", status_code=204, response_class=Response)
async def update_legacy_exercise(identifier: Identifier, payload: Update, actor: Admin, db: DbDep):
    actor_id = await lock_admin(db, actor)
    await lock_exercise(db, identifier, payload.previous)
    values = payload.model_dump(exclude={"reason", "previous"})
    await db.execute("UPDATE exercise_types SET name=:name,instructions=:instructions,is_active=:is_active,"
                     "display_order=:display_order WHERE id=:id", {**values, "id": identifier})
    await audit(db, actor_id, "exercise.update", identifier, {**values, "reason": payload.reason})


@router.delete("/{identifier}", status_code=204, response_class=Response)
async def delete_legacy_exercise(identifier: Identifier, payload: Previous, actor: Admin, db: DbDep):
    actor_id = await lock_admin(db, actor)
    await lock_exercise(db, identifier, payload.previous)
    await db.execute("UPDATE exercise_types SET is_active=0 WHERE id=:id", {"id": identifier})
    await audit(db, actor_id, "exercise.delete", identifier, {"soft_delete": True, "reason": payload.reason})
