from decimal import Decimal
import re
from typing import Annotated, Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, Query, Response
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, field_validator

from ..account import current_user
from ..db import Db, get_db
from .common import NUTRIENTS, digest, dump, fail, fixed, in_params, invalid, iso, json_value, missing, now, stale, uid

router = APIRouter()
DbDep = Annotated[Db, Depends(get_db, scope='function')]
Actor = Annotated[dict, Depends(current_user)]
Amount = Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{1,12}(?:\.\d{1,6})?$")]
Meal = Literal["BREAKFAST", "LUNCH", "DINNER", "SNACK"]
FOOD_PATTERN = re.compile(r"6e6d([0-9a-f]{4})-4246-4000-8000-([0-9a-f]{12})")
NUTRIENT_COLUMNS = dict(zip(NUTRIENTS, ("calories", "protein", "carbs", "fat"), strict=True))


class Payload(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class Ingredient(Payload):
    foodId: UUID
    displayName: str | None = Field(None, max_length=150)
    amount: Amount
    unit: str = Field(min_length=1, max_length=24)

    @field_validator("amount")
    @classmethod
    def positive_amount(cls, value):
        if Decimal(value) <= 0:
            raise ValueError("Lượng nguyên liệu phải dương.")
        return value


class Recipe(Payload):
    title: str | None = Field(None, max_length=150)
    servings: Amount | None = None
    instructions: str | None = Field(None, max_length=4000)
    mealTypes: list[Meal] = Field(default_factory=list, max_length=4)
    ingredients: list[Ingredient] = Field(default_factory=list, max_length=50)

    @field_validator("servings")
    @classmethod
    def positive_servings(cls, value):
        if value is not None and Decimal(value) <= 0:
            raise ValueError("Số phần phải dương.")
        return value


class CreateRecipe(Recipe):
    state: Literal["DRAFT", "ACTIVE"]
    requestId: UUID
    sourceToken: str | None = None


class UpdateRecipe(Recipe):
    state: Literal["DRAFT", "ACTIVE", "ARCHIVED"]
    expectedRevision: int = Field(ge=1)
    sourceToken: str | None = None


def food_uuid(value):
    value = f"{int(value):016x}"
    return f"6e6d{value[:4]}-4246-4000-8000-{value[4:]}"


def food_id(value):
    match = FOOD_PATTERN.fullmatch(str(value))
    number = int("".join(match.groups()), 16) if match else 0
    return number if 0 < number < 2**63 else None


async def food_options(db, owner, q=None, food_ids=None, lock=False):
    params = {"owner": owner}
    condition = ""
    if q is not None:
        condition += " AND name LIKE :q ESCAPE '~'"
        params["q"] = "%" + q.replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[") + "%"
    if food_ids is not None:
        if not food_ids:
            return {}
        placeholders, identifiers = in_params(food_ids)
        condition += f" AND id IN ({placeholders})"
        params.update(identifiers)
    hint = " WITH (HOLDLOCK)" if lock else ""
    limit = "TOP (25)" if food_ids is None else ""
    foods = await db.fetch_all(
        f"SELECT {limit} * FROM foods{hint} WHERE is_active=1 AND (owner_id IS NULL OR owner_id=:owner)"
        f"{condition} ORDER BY name,id", params,
    )
    if not foods:
        return {}
    placeholders, identifiers = in_params([row["id"] for row in foods])
    servings = await db.fetch_all(
        f"SELECT food_id,name,grams FROM food_servings{hint} WHERE food_id IN ({placeholders}) ORDER BY id",
        identifiers,
    )
    result = {row["id"]: {**row, "units": {"g": Decimal(1)}} for row in foods}
    for row in servings:
        if row["name"] != "g":
            result[row["food_id"]]["units"][row["name"]] = row["grams"]
    return result


async def calculate(db, owner, payload, lock=False):
    foods = await food_options(db, owner, food_ids=sorted({
        identifier for item in payload.ingredients if (identifier := food_id(item.foodId)) is not None
    }), lock=lock)
    issues, lines = [], []
    totals = dict.fromkeys(NUTRIENTS, Decimal(0) if payload.ingredients else None)

    def issue(field, code, message):
        issues.append({"field": field, "code": code, "message": message})

    if not payload.title:
        issue("title", "REQUIRED", "Nhập tên công thức trước khi công bố.")
    servings = Decimal(payload.servings) if payload.servings else None
    if not servings:
        issue("servings", "REQUIRED", "Nhập số phần dương trước khi công bố.")
    if not payload.ingredients:
        issue("ingredients", "REQUIRED", "Thêm ít nhất một nguyên liệu.")

    for index, item in enumerate(payload.ingredients):
        field = f"ingredients[{index}]"
        food = foods.get(food_id(item.foodId))
        if food is None:
            issue(field + ".foodId", "FOOD_UNAVAILABLE", "Nguyên liệu không có sẵn hoặc không thuộc quyền truy cập.")
            totals = dict.fromkeys(NUTRIENTS)
            continue
        factor = food["units"].get(item.unit)
        amount = Decimal(item.amount)
        converted = amount * factor if factor and amount else None
        if converted is None or not Decimal("0.0000005") <= converted < Decimal("999999999999.9999995"):
            issue(field + ".unit", "INVALID_QUANTITY", "Thiếu hệ số quy đổi hoặc lượng nguyên liệu ngoài phạm vi.")
            converted = None
        nutrients = {key: fixed(food[column]) for key, column in NUTRIENT_COLUMNS.items()}
        for key in NUTRIENTS:
            totals[key] = (
                totals[key] + converted * Decimal(nutrients[key]) / 100
                if totals[key] is not None and converted is not None and nutrients[key] is not None else None
            )
        lines.append({
            "foodId": str(item.foodId), "displayName": item.displayName or food["name"], "amount": fixed(amount),
            "unit": item.unit, "normalizedQty": fixed(converted), "normalizedUnit": "g" if converted else None,
            "foodSnapshot": {
                "foodName": food["name"], "dataRevision": food["revision"], "baseAmount": "100.000000",
                "baseUnit": "g", "factorToBase": fixed(factor), "nutrients": nutrients, "tags": [], "tagDataComplete": False,
            },
        })

    def bounded(value):
        if value is not None and value >= Decimal("999999999999.9999995"):
            issue("ingredients", "NUTRITION_OUT_OF_RANGE", "Tổng dinh dưỡng vượt độ chính xác lưu trữ.")
            return None
        return fixed(value)

    per_serving = {key: bounded(value / servings) if value is not None and servings else None for key, value in totals.items()}
    totals_view = {key: bounded(value) for key, value in totals.items()}
    source = {
        "title": payload.title or None, "servings": payload.servings, "instructions": payload.instructions or None,
        "mealTypes": sorted(set(payload.mealTypes)), "inputIngredients": [row.model_dump(mode="json") for row in payload.ingredients],
        "ingredients": lines,
    }
    return {"totals": totals_view, "perServing": per_serving, "ingredients": lines, "issues": issues,
            "sourceToken": digest(source), "canPublish": not issues}


async def version_view(db, row):
    if row is None:
        return None
    rows = await db.fetch_all(
        "SELECT * FROM RecipeIngredients WHERE versionId=:version ORDER BY [position]", {"version": row["id"]},
    )
    return {"id": uid(row["id"]), "version": row["version"], "state": row["state"], "title": row["title"],
            "servings": fixed(row["servings"]), "instructions": row["instructions"], "mealTypes": json_value(row["mealTypesJson"], []),
            "ingredients": [{**{key: ingredient[key] for key in ("displayName", "unit", "normalizedUnit")},
                             "id": uid(ingredient["id"]), "foodId": uid(ingredient["foodId"]),
                             "amount": fixed(ingredient["amount"]), "normalizedQty": fixed(ingredient["normalizedQty"]),
                             "foodSnapshot": json_value(ingredient["foodSnapshotJson"])} for ingredient in rows],
            "preview": json_value(row["previewJson"])}


def summary(row, viewer):
    owner = uid(row["ownerId"])
    return {"id": uid(row["id"]), "state": "ARCHIVED" if row["archivedAt"] else "ACTIVE" if row["publishedVersionId"] else "DRAFT",
            "revision": row["revision"], "hasDraft": bool(row["draftVersionId"]) and owner == viewer,
            "isSystem": owner is None, "canEdit": owner == viewer and not row["archivedAt"], "updatedAt": iso(row["updatedAt"])}


async def find_recipe(db, identifier, owner, *, edit=False, admin=False, lock=False):
    hint = " WITH (UPDLOCK,HOLDLOCK)" if lock else ""
    row = await db.fetch_one(f"SELECT * FROM Recipes{hint} WHERE id=:id", {"id": identifier})
    if row is None or (not admin and uid(row["ownerId"]) != owner
                       and (edit or row["ownerId"] is not None or row["archivedAt"] or not row["publishedVersionId"])):
        missing()
    return row


async def detail(db, row, owner, admin=False):
    versions = {}
    for name, key in (("published", "publishedVersionId"), ("draft", "draftVersionId")):
        versions[name] = None
        if row[key] and (name == "published" or admin or uid(row["ownerId"]) == owner):
            versions[name] = await version_view(db, await db.fetch_one(
                "SELECT * FROM RecipeVersions WHERE id=:id", {"id": row[key]},
            ))
    return {**summary(row, owner), **versions}


@router.get("/api/v1/recipe-foods")
async def search_foods(actor: Actor, db: DbDep, q: str = Query("", max_length=150)):
    foods = await food_options(db, uid(actor["id"]), q)
    return {"items": [{"id": food_uuid(row["id"]), "name": row["name"], "baseUnit": "g", "units": list(row["units"])}
                      for row in foods.values()]}


@router.get("/api/v1/recipe-foods/{identifier}")
async def get_food(identifier: UUID, actor: Actor, db: DbDep):
    index = food_id(identifier)
    foods = await food_options(db, uid(actor["id"]), food_ids=[index] if index is not None else [])
    if index not in foods:
        missing()
    row = foods[index]
    return {"id": str(identifier), "name": row["name"], "baseUnit": "g", "units": list(row["units"])}


@router.get("/api/v1/recipes")
async def list_recipes(actor: Actor, db: DbDep, q: str = Query("", max_length=150),
                       scope: Literal["all", "mine", "system"] = "all",
                       status: Literal["DRAFT", "ACTIVE", "ARCHIVED"] | None = None,
                       page: int = Query(1, ge=1, le=100000), pageSize: int = Query(12, ge=1, le=50)):
    owner = uid(actor["id"])
    ownership = "(r.ownerId=:owner OR (r.ownerId IS NULL AND r.publishedVersionId IS NOT NULL AND r.archivedAt IS NULL))"
    if scope == "mine":
        ownership = "r.ownerId=:owner"
    elif scope == "system":
        ownership = "(r.ownerId IS NULL AND r.publishedVersionId IS NOT NULL AND r.archivedAt IS NULL)"
    condition = {"DRAFT": " AND r.archivedAt IS NULL AND r.publishedVersionId IS NULL",
                 "ACTIVE": " AND r.archivedAt IS NULL AND r.publishedVersionId IS NOT NULL",
                 "ARCHIVED": " AND r.archivedAt IS NOT NULL"}.get(status, "")
    source = ("FROM Recipes r LEFT JOIN RecipeVersions v ON v.id=COALESCE(r.publishedVersionId,r.draftVersionId) "
              f"WHERE {ownership}{condition} AND (:q='' OR CHARINDEX(:q,v.title)>0)")
    params = {"owner": owner, "q": q.strip(), "offset": (page - 1) * pageSize, "size": pageSize}
    rows = await db.fetch_all(
        f"SELECT r.*,v.title,v.servings,v.energyKcal {source} "
        "ORDER BY r.updatedAt DESC,r.id OFFSET :offset ROWS FETCH NEXT :size ROWS ONLY", params,
    )
    total = await db.scalar(f"SELECT COUNT(*) {source}", params)
    return {"items": [{**summary(row, owner), "title": row["title"], "servings": fixed(row["servings"]),
                       "energyKcalPerServing": fixed(row["energyKcal"])} for row in rows],
            "page": page, "pageSize": pageSize, "total": total}


@router.get("/api/v1/recipes/{identifier}")
async def get_recipe(identifier: UUID, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    return await detail(db, await find_recipe(db, str(identifier), owner), owner)


@router.get("/api/v1/recipes/{identifier}/versions/{version}")
async def get_recipe_version(identifier: UUID, version: UUID, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    recipe = await find_recipe(db, str(identifier), owner)
    row = await db.fetch_one("SELECT * FROM RecipeVersions WHERE id=:id AND recipeId=:recipe",
                             {"id": str(version), "recipe": str(identifier)})
    if row is None or (uid(recipe["ownerId"]) != owner and row["state"] != "ACTIVE"):
        missing()
    return await version_view(db, row)


@router.post("/api/v1/recipe-previews")
async def preview_recipe(payload: Recipe, actor: Actor, db: DbDep):
    return await calculate(db, uid(actor["id"]), payload)


async def write_version(db, recipe_id, owner, payload):
    preview = await calculate(db, owner, payload, lock=True)
    issues = preview["issues"]
    if any(issue["code"] == "FOOD_UNAVAILABLE" for issue in issues) or (payload.state == "ACTIVE" and issues):
        invalid("Công thức chưa đủ dữ liệu để công bố.", errors=issues)
    if payload.state == "ACTIVE" and payload.sourceToken and payload.sourceToken != preview["sourceToken"]:
        fail(409, "RECIPE_SOURCE_STALE", "Dữ liệu đã thay đổi. Hãy xem trước lại trước khi công bố.")
    version = str(uuid4())
    number = (await db.scalar("SELECT MAX(version) FROM RecipeVersions WHERE recipeId=:id", {"id": recipe_id}) or 0) + 1
    await db.execute(
        "INSERT INTO RecipeVersions (id,recipeId,version,state,title,servings,instructions,mealTypesJson,createdAt,"
        "energyKcal,proteinG,carbG,fatG,previewJson) VALUES (:id,:recipe,:number,:state,:title,:servings,:instructions,"
        ":mealTypes,:at,:energyKcal,:proteinG,:carbG,:fatG,:preview)",
        {"id": version, "recipe": recipe_id, "number": number, "state": payload.state, "title": payload.title or None,
         "servings": Decimal(payload.servings) or None if payload.servings else None, "instructions": payload.instructions or None,
         "mealTypes": dump(sorted(set(payload.mealTypes))), "at": now(), "preview": dump(preview), **preview["perServing"]},
    )
    for position, line in enumerate(preview["ingredients"]):
        await db.execute(
            "INSERT INTO RecipeIngredients (id,versionId,[position],foodId,displayName,amount,unit,normalizedQty,normalizedUnit,"
            "foodSnapshotJson) VALUES (:id,:version,:position,:foodId,:displayName,:amount,:unit,:normalizedQty,:normalizedUnit,:snapshot)",
            {**line, "id": str(uuid4()), "version": version, "position": position, "snapshot": dump(line["foodSnapshot"])},
        )
    if payload.state == "ACTIVE":
        await db.execute("UPDATE Recipes SET publishedVersionId=:version,draftVersionId=NULL WHERE id=:id",
                         {"id": recipe_id, "version": version})
    else:
        await db.execute("UPDATE Recipes SET draftVersionId=:version WHERE id=:id", {"id": recipe_id, "version": version})


@router.post("/api/v1/recipes", status_code=201)
async def create_recipe(payload: CreateRecipe, actor: Actor, db: DbDep, response: Response):
    owner, request = uid(actor["id"]), str(payload.requestId)
    source = payload.model_dump(mode="json", exclude={"requestId"})
    source["title"] = source["title"] or None
    source["instructions"] = source["instructions"] or None
    source["mealTypes"] = sorted(set(source["mealTypes"]))
    for ingredient in source["ingredients"]:
        ingredient["displayName"] = ingredient["displayName"] or None
    if source["sourceToken"] is None:
        del source["sourceToken"]
    signature = digest(source)
    params = {"owner": owner, "request": request}
    existing = await db.fetch_one(
        "SELECT * FROM RecipeCreateRequests WITH (UPDLOCK,HOLDLOCK) WHERE ownerId=:owner AND requestId=:request", params,
    )
    if existing:
        if signature != existing["payloadHash"]:
            fail(409, "REQUEST_CONFLICT", "Mã yêu cầu đã được dùng với dữ liệu khác.")
        result = json_value(existing["responseJson"])
    else:
        identifier = str(uuid4())
        await db.execute("INSERT INTO Recipes (id,ownerId,revision,createdAt,updatedAt) VALUES (:id,:owner,1,:at,:at)",
                         {"id": identifier, "owner": owner, "at": now()})
        await write_version(db, identifier, owner, payload)
        result = await detail(db, await find_recipe(db, identifier, owner), owner)
        await db.execute(
            "INSERT INTO RecipeCreateRequests (ownerId,requestId,payloadHash,responseJson) VALUES (:owner,:request,:hash,:response)",
            {**params, "hash": signature, "response": dump(result)},
        )
    response.headers["Location"] = "/api/v1/recipes/" + result["id"]
    return result


@router.patch("/api/v1/recipes/{identifier}")
async def update_recipe(identifier: UUID, payload: UpdateRecipe, actor: Actor, db: DbDep):
    owner, recipe_id = uid(actor["id"]), str(identifier)
    row = await find_recipe(db, recipe_id, owner, edit=True, lock=True)
    if row["revision"] != payload.expectedRevision:
        stale(row["revision"])
    if row["archivedAt"]:
        fail(409, "RECIPE_ARCHIVED", "Công thức đã được lưu trữ.")
    if payload.state != "ARCHIVED":
        await write_version(db, recipe_id, owner, payload)
    await db.execute(
        "UPDATE Recipes SET revision=revision+1,updatedAt=:at,archivedAt=:archive WHERE id=:id",
        {"id": recipe_id, "at": now(), "archive": now() if payload.state == "ARCHIVED" else None},
    )
    return await detail(db, await find_recipe(db, recipe_id, owner), owner)
