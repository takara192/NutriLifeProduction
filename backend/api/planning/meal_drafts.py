from decimal import Decimal
from uuid import UUID, uuid4

from fastapi import APIRouter
from pydantic import Field

from .common import MEALS, dump, fail, fixed, invalid, json_value, missing, uid
from .menu import permitted, profile_restrictions, safety_row
from .recipes import Actor, Amount, DbDep, Payload, food_id, version_view
from .weekly import item_plan, plan_items

router = APIRouter()


class Draft(Payload):
    expectedPlanRevision: int = Field(ge=1)
    requestId: UUID


class Confirm(Payload):
    portions: Amount


async def load_source(db, actor, item_id, revision):
    plan = await item_plan(db, actor, item_id, revision, lock=True)
    item = next((item for item in await plan_items(db, plan, revision) if item["id"] == item_id), None)
    if item is None:
        missing()
    if item["logged"]:
        fail(409, "PLAN_ITEM_LOGGED", "Bữa này đã được ghi vào nhật ký.")
    row = await db.fetch_one("SELECT * FROM RecipeVersions WHERE id=:id", {"id": item["recipeVersionId"]})
    version = await version_view(db, row)
    return {"planItemId": item_id, "planRevision": revision, "recipeVersionId": item["recipeVersionId"],
            "date": item["date"], "mealType": item["mealType"], "title": item["title"], "portions": item["portions"],
            "recipeServings": version["servings"], "ingredients": version["ingredients"],
            "nutrientsPerServing": version["preview"]["perServing"]}


@router.post("/api/v1/plan-items/{identifier}/meal-draft", status_code=201)
async def create_meal_draft(identifier: UUID, payload: Draft, actor: Actor, db: DbDep):
    owner, item = uid(actor["id"]), str(identifier)
    params = {"owner": owner, "request": str(payload.requestId), "item": item, "revision": payload.expectedPlanRevision}
    source = None
    existing = await db.fetch_one(
        "SELECT * FROM nutrimate_plan_meal_drafts WHERE owner_id=:owner AND request_id=:request", params,
    )
    if not existing:
        source = await load_source(db, actor, item, payload.expectedPlanRevision)
        existing = await db.fetch_one(
            "SELECT * FROM nutrimate_plan_meal_drafts WITH (UPDLOCK,HOLDLOCK) WHERE owner_id=:owner AND request_id=:request",
            params,
        )
    if existing:
        if uid(existing["plan_item_id"]) != item or existing["plan_revision"] != payload.expectedPlanRevision:
            fail(409, "DRAFT_REQUEST_CONFLICT", "Mã yêu cầu đã dùng cho một mục hoặc phiên bản khác.")
        draft_id = uid(existing["id"])
    else:
        draft_id = str(uuid4())
        await db.execute(
            "INSERT INTO nutrimate_plan_meal_drafts (id,owner_id,request_id,plan_item_id,plan_revision,snapshot) "
            "VALUES (:id,:owner,:request,:item,:revision,:snapshot)",
            {**params, "id": draft_id, "snapshot": dump(source)},
        )
    return {"draftId": draft_id, "url": "/nutrition/plan-drafts/" + draft_id}


async def owned_draft(db, actor, identifier, *, lock=False):
    hint = " WITH (UPDLOCK,HOLDLOCK)" if lock else ""
    row = await db.fetch_one(f"SELECT d.*,m.id AS live_meal_id FROM nutrimate_plan_meal_drafts d{hint} "
                             "LEFT JOIN meals m ON m.id=d.meal_id AND m.owner_id=d.owner_id "
                             "WHERE d.id=:id AND d.owner_id=:owner",
                             {"id": identifier, "owner": uid(actor["id"])})
    if row is None:
        missing()
    return row


@router.get("/api/v1/nutrition-plan-drafts/{identifier}")
async def get_meal_draft(identifier: UUID, actor: Actor, db: DbDep):
    draft = await owned_draft(db, actor, str(identifier))
    source = json_value(draft["snapshot"])
    return {"id": uid(draft["id"]), "title": source["title"], "date": source["date"],
            "mealType": MEALS[source["mealType"]], "portions": fixed(draft["confirmed_portions"]) or source["portions"],
            "energyPerPortion": source["nutrientsPerServing"]["energyKcal"],
            "ingredients": [row["displayName"] for row in source["ingredients"]], "confirmed": bool(draft["live_meal_id"]),
            "deleted": bool(draft["meal_id"] and not draft["live_meal_id"])}


def replay(draft, portions):
    if not draft["meal_id"]:
        return None
    if not draft["live_meal_id"]:
        fail(409, "DRAFT_MEAL_DELETED", "Bữa đã bị xóa. Hãy mở thực đơn và tạo bản nháp mới.")
    if draft["confirmed_portions"] is None or Decimal(draft["confirmed_portions"]) != portions:
        fail(409, "DRAFT_ALREADY_CONFIRMED", "Bản nháp đã được ghi với khẩu phần khác.")
    return {"mealId": uid(draft["meal_id"])}


async def recheck_health(db, actor, source, portions):
    restrictions = await profile_restrictions(db, actor, lock=True)
    safety = []
    if restrictions.avoided:
        for line in source["ingredients"]:
            identifier = food_id(line["foodId"])
            current = await db.fetch_one("SELECT * FROM food_safety_profiles WITH (HOLDLOCK) WHERE food_id=:id",
                                         {"id": identifier})
            safety.append(safety_row(line, {identifier: current} if current else {}))
    scaled = {key: fixed(Decimal(value) * portions) if value is not None else None
              for key, value in source["nutrientsPerServing"].items()}
    if not permitted({"nutrients": scaled}, {"safety": safety}, restrictions):
        invalid("Bữa không còn phù hợp với hồ sơ sức khỏe hoặc chưa đủ dữ liệu thành phần.")


@router.post("/api/v1/nutrition-plan-drafts/{identifier}/confirm")
async def confirm_meal(identifier: UUID, payload: Confirm, actor: Actor, db: DbDep):
    draft_id, owner, portions = str(identifier), uid(actor["id"]), Decimal(payload.portions)
    if not 0 < portions <= 100:
        invalid("Khẩu phần phải lớn hơn 0 và không vượt quá 100.")
    initial = await owned_draft(db, actor, draft_id)
    if previous := replay(initial, portions):
        return previous
    item_id, revision = uid(initial["plan_item_id"]), initial["plan_revision"]
    await item_plan(db, actor, item_id, None, lock=True)
    draft = await owned_draft(db, actor, draft_id, lock=True)
    if previous := replay(draft, portions):
        return previous
    source = await load_source(db, actor, item_id, revision)
    await recheck_health(db, actor, source, portions)
    if not source["ingredients"]:
        invalid("Công thức chưa có nguyên liệu để ghi bữa.")
    meal_id = str(uuid4())
    await db.execute(
        "INSERT INTO meals (id,owner_id,meal_name,meal_type,consumed_on,source,idempotency_key) "
        "VALUES (:id,:owner,:title,:meal,:day,'plan',:draft)",
        {"id": meal_id, "owner": owner, "title": source["title"], "meal": MEALS[source["mealType"]],
         "day": source["date"], "draft": draft_id},
    )
    for ingredient in source["ingredients"]:
        index = food_id(ingredient["foodId"])
        data = ingredient["foodSnapshot"]
        if index is None or not data["baseAmount"] or not ingredient["normalizedQty"] or ingredient["normalizedUnit"] != "g":
            invalid("Nguồn thực đơn có nguyên liệu chưa quy đổi được sang nhật ký.")
        amount = Decimal(ingredient["normalizedQty"]) * portions / Decimal(source["recipeServings"])
        grams = fixed(amount, 1)
        if not Decimal(".1") <= Decimal(grams) <= 10000:
            invalid("Khối lượng từng món phải từ 0,1 đến 10.000 g.")
        values = [fixed(amount * Decimal(value) / Decimal(data["baseAmount"]), 1) if value is not None else None
                  for value in (data["nutrients"][key] for key in ("energyKcal", "proteinG", "carbG", "fatG"))]
        if any(value is None for value in values):
            invalid("Nguồn thực đơn thiếu dữ liệu dinh dưỡng.")
        await db.execute(
            "INSERT INTO meal_items (id,meal_id,food_id,food_name,grams,calories,protein,carbs,fat) "
            "VALUES (:id,:meal,:food,:name,:grams,:calories,:protein,:carbs,:fat)",
            {"id": str(uuid4()), "meal": meal_id, "food": index, "name": data["foodName"], "grams": grams,
             **dict(zip(("calories", "protein", "carbs", "fat"), values, strict=True))},
        )
    await db.execute(
        "DELETE FROM nutrimate_plan_meal_links WHERE plan_item_id=:item AND NOT EXISTS "
        "(SELECT 1 FROM meals WHERE id=nutrimate_plan_meal_links.meal_id)", {"item": item_id},
    )
    await db.execute(
        "INSERT INTO nutrimate_plan_meal_links (meal_id,plan_item_id,plan_revision) VALUES (:meal,:item,:revision)",
        {"meal": meal_id, "item": item_id, "revision": revision},
    )
    await db.execute("UPDATE nutrimate_plan_meal_drafts SET confirmed_portions=:portions,meal_id=:meal WHERE id=:draft",
                     {"portions": portions, "meal": meal_id, "draft": draft_id})
    return {"mealId": meal_id}
