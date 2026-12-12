from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Query, Response
from pydantic import Field

from ..account import require_admin
from ..account.admin import audit, lock_admin
from .common import fail, fixed, iso, missing, now, stale, uid
from .recipes import DbDep, Payload, Recipe, detail, find_recipe, food_options, food_uuid, version_view, write_version

router = APIRouter(prefix="/api/admin")
Admin = Annotated[dict, Depends(require_admin)]


class Reason(Payload):
    reason: str = Field(min_length=5, max_length=500)
    revision: int = Field(ge=1)


class SaveRecipe(Recipe):
    state: Literal["DRAFT", "ACTIVE"]
    reason: str = Field(min_length=5, max_length=500)
    revision: int | None = Field(None, ge=1)
    sourceToken: None = None


def raw_recipe(row):
    return {**{key: uid(row[key]) for key in ("id", "ownerId", "publishedVersionId", "draftVersionId")},
            "revision": row["revision"], "archivedAt": iso(row["archivedAt"]), "updatedAt": iso(row["updatedAt"])}


@router.get("/recipes")
async def recipes(actor: Admin, db: DbDep, q: str = Query("", max_length=100),
                  status: Literal["all", "active", "inactive"] = "all", page: int = Query(1, ge=1, le=100000)):
    filter_text = {"all": "", "active": " AND r.archivedAt IS NULL", "inactive": " AND r.archivedAt IS NOT NULL"}[status]
    source = ("FROM Recipes r LEFT JOIN RecipeVersions v ON v.id=COALESCE(r.draftVersionId,r.publishedVersionId) "
              f"WHERE (:q='' OR CHARINDEX(:q,v.title)>0){filter_text}")
    params = {"q": q.strip(), "offset": (page - 1) * 20}
    rows = await db.fetch_all(f"SELECT r.*,v.title {source} ORDER BY r.updatedAt DESC,r.id "
                              "OFFSET :offset ROWS FETCH NEXT 20 ROWS ONLY", params)
    return {"items": [{**raw_recipe(row), "title": row["title"]} for row in rows],
            "total": await db.scalar(f"SELECT COUNT(*) {source}", params), "page": page, "pageSize": 20}


@router.get("/recipe-foods")
async def admin_foods(actor: Admin, db: DbDep, q: str = Query("", max_length=100), page: int = Query(1, ge=1, le=100000)):
    rows = await db.fetch_all("SELECT id FROM foods WHERE owner_id IS NULL AND is_active=1 AND (:q='' OR CHARINDEX(:q,name)>0) "
                              "ORDER BY name,id OFFSET :offset ROWS FETCH NEXT 51 ROWS ONLY",
                              {"q": q.strip(), "offset": (page - 1) * 50})
    foods = await food_options(db, None, food_ids=[row["id"] for row in rows[:50]])
    return {"items": [{"id": food_uuid(row["id"]), "name": row["name"], "units": list(row["units"])}
                      for row in foods.values()], "has_more": len(rows) > 50, "page": page}


@router.get("/recipes/{identifier}")
async def read_recipe(identifier: UUID, actor: Admin, db: DbDep):
    row = await find_recipe(db, str(identifier), None, admin=True)
    versions = await db.fetch_all("SELECT * FROM RecipeVersions WHERE recipeId=:id ORDER BY version DESC", {"id": str(identifier)})
    return {"recipe": raw_recipe(row), "versions": [
        {**await version_view(db, version), "mealTypesJson": version["mealTypesJson"],
         **{key: fixed(version[key]) for key in ("energyKcal", "proteinG", "carbG", "fatG")}} for version in versions
    ]}


async def save(db, actor, payload, identifier=None):
    actor_id = await lock_admin(db, actor)
    if identifier:
        row = await find_recipe(db, identifier, None, admin=True, lock=True)
        if row["revision"] != payload.revision:
            stale(row["revision"])
        if row["archivedAt"]:
            fail(409, "RECIPE_ARCHIVED", "Công thức đã được lưu trữ.")
        owner, action = uid(row["ownerId"]), "recipe.update"
        await db.execute("UPDATE Recipes SET revision=revision+1,updatedAt=:at WHERE id=:id",
                         {"at": now(), "id": identifier})
    else:
        owner, identifier, action = None, str(uuid4()), "recipe.create"
        await db.execute("INSERT INTO Recipes (id,revision,createdAt,updatedAt) VALUES (:id,1,:at,:at)",
                         {"id": identifier, "at": now()})
    await write_version(db, identifier, owner, payload)
    row = await find_recipe(db, identifier, owner, admin=True)
    await audit(db, actor_id, action, identifier, {"state": payload.state, "revision": row["revision"], "reason": payload.reason})
    return await detail(db, row, owner, admin=True)


@router.post("/recipes", status_code=201)
async def create(payload: SaveRecipe, actor: Admin, db: DbDep):
    return await save(db, actor, payload)


@router.put("/recipes/{identifier}")
async def update(identifier: UUID, payload: SaveRecipe, actor: Admin, db: DbDep):
    return await save(db, actor, payload, str(identifier))


async def change_archive(db, actor, identifier, payload, restore):
    actor_id = await lock_admin(db, actor)
    row = await find_recipe(db, identifier, None, admin=True, lock=True)
    if row["revision"] != payload.revision or bool(row["archivedAt"]) != restore:
        stale(row["revision"])
    await db.execute("UPDATE Recipes SET archivedAt=:archive,updatedAt=:at,revision=revision+1 WHERE id=:id",
                     {"archive": None if restore else now(), "at": now(), "id": identifier})
    await audit(db, actor_id, "recipe.restore" if restore else "recipe.delete", identifier,
                {"soft_delete": not restore, "reason": payload.reason})


@router.delete("/recipes/{identifier}", status_code=204, response_class=Response)
@router.post("/recipes/{identifier}/archive", status_code=204, response_class=Response)
async def archive(identifier: UUID, payload: Reason, actor: Admin, db: DbDep):
    await change_archive(db, actor, str(identifier), payload, False)


@router.post("/recipes/{identifier}/restore", status_code=204, response_class=Response)
async def restore(identifier: UUID, payload: Reason, actor: Admin, db: DbDep):
    await change_archive(db, actor, str(identifier), payload, True)
