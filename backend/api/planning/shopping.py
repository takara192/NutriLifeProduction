from decimal import Decimal, localcontext
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter
from pydantic import Field

from .common import digest, dump, fail, fixed, invalid, json_value, missing, now, stale, uid
from .recipes import Actor, Amount, DbDep, Payload
from .weekly import owned_plan

router = APIRouter()


class Refresh(Payload):
    expectedPlanRevision: int = Field(ge=1)


class Change(Payload):
    expectedListRevision: int = Field(ge=1)
    overrideQty: Amount | None = None
    status: Literal["PENDING", "PURCHASED"] | None = None


async def get_list(db, plan, *, lock=False):
    hint = " WITH (UPDLOCK,HOLDLOCK)" if lock else ""
    return await db.fetch_one(f"SELECT * FROM ShoppingLists{hint} WHERE planId=:plan", {"plan": plan["id"]})


async def get_items(db, list_id):
    return await db.fetch_all("SELECT * FROM ShoppingItems WHERE listId=:id ORDER BY name,id", {"id": list_id})


def item_view(row):
    return {**{key: row[key] for key in ("name", "unit", "status")},
            "id": uid(row["id"]), "foodId": uid(row["foodId"]), "computedQty": fixed(row["computedQty"]),
            "overrideQty": fixed(row["overrideQty"]), "previousComputedQty": fixed(row["previousComputedQty"]),
            "contributions": json_value(row["contributionsJson"], []),
            "archivedSnapshot": json_value(row["archivedSnapshotJson"])}


async def list_view(db, plan, row):
    active = row and row["sourceRevision"] == plan["revision"]
    return {"id": uid(row["id"]) if row else None, "planId": uid(plan["id"]),
            "sourceRevision": row["sourceRevision"] if row else None, "planRevision": plan["revision"],
            "revision": row["revision"] if row else 0, "state": "CURRENT" if active else "STALE",
            "items": [item_view(item) for item in await get_items(db, row["id"])] if row else []}


async def calculate_groups(db, plan):
    rows = await db.fetch_all(
        "SELECT i.id AS planItemId,v.id AS recipeVersionId,v.title AS recipeTitle,v.servings,i.portions,"
        "g.id AS ingredientId,g.foodId,g.displayName,g.unit,g.amount,g.normalizedUnit,g.normalizedQty "
        "FROM PlanItems i JOIN RecipeVersions v ON v.id=i.recipeVersionId JOIN RecipeIngredients g ON g.versionId=v.id "
        "WHERE i.planId=:plan AND i.state='ACTIVE' ORDER BY i.id,g.id", {"plan": plan["id"]},
    )
    groups = {}
    with localcontext() as context:
        context.prec = 50
        for row in rows:
            if not row["servings"]:
                fail(409, "RECIPE_SNAPSHOT_INVALID", "Thiếu snapshot khẩu phần công thức.")
            unit = row["normalizedUnit"] or row["unit"]
            amount = row["normalizedQty"] if row["normalizedUnit"] is not None else row["amount"]
            quantity = Decimal(amount) * row["portions"] / row["servings"]
            key = (uid(row["foodId"]), unit)
            group = groups.setdefault(key, {"name": row["displayName"], "quantity": Decimal(0), "contributions": []})
            group["quantity"] += quantity
            group["contributions"].append(
                {**{key: uid(row[key]) for key in ("planItemId", "recipeVersionId", "ingredientId")},
                 "recipeTitle": row["recipeTitle"], "quantity": fixed(quantity), "unit": unit},
            )
        for group in groups.values():
            group["computed"] = fixed(group.pop("quantity"))
            if Decimal(group["computed"]) >= 10**12:
                invalid("Lượng mua vượt phạm vi lưu trữ.")
            group["fingerprint"] = digest([
                {key: line[key] for key in ("planItemId", "recipeVersionId", "ingredientId", "quantity", "unit")}
                for line in group["contributions"]
            ])
    return groups


@router.get("/api/v1/weekly-plans/{identifier}/shopping-list")
async def read_shopping(identifier: UUID, actor: Actor, db: DbDep):
    plan = await owned_plan(db, actor, str(identifier))
    return await list_view(db, plan, await get_list(db, plan))


@router.post("/api/v1/weekly-plans/{identifier}/shopping-list/refresh")
async def refresh_shopping(identifier: UUID, payload: Refresh, actor: Actor, db: DbDep):
    plan = await owned_plan(db, actor, str(identifier), payload.expectedPlanRevision, lock=True)
    row = await get_list(db, plan, lock=True)
    if row and row["sourceRevision"] == plan["revision"]:
        return await list_view(db, plan, row)
    stamping = now()
    if row is None:
        row = {"id": str(uuid4()), "revision": 0, "sourceRevision": None}
        await db.execute("INSERT INTO ShoppingLists (id,planId,revision,state,updatedAt) VALUES (:id,:plan,0,'STALE',:at)",
                         {"id": row["id"], "plan": plan["id"], "at": stamping})
    old = {(uid(item["foodId"]), item["unit"]): item for item in await get_items(db, row["id"])}
    for (food, unit), group in (await calculate_groups(db, plan)).items():
        existing = old.pop((food, unit), None)
        params = {"list": row["id"], "food": food, "unit": unit, "at": stamping,
                  **group, "contributions": dump(group["contributions"])}
        if existing:
            unchanged = existing["sourceFingerprint"] == group["fingerprint"] and Decimal(
                existing["computedQty"]
            ) == Decimal(group["computed"])
            status = existing["status"] if unchanged and existing["status"] != "ARCHIVED" else "NEEDS_REVIEW"
            previous = existing["previousComputedQty"] if unchanged else existing["computedQty"]
            await db.execute(
                "UPDATE ShoppingItems SET name=:name,computedQty=:computed,status=:status,previousComputedQty=:previous,"
                "sourceFingerprint=:fingerprint,contributionsJson=:contributions,archivedSnapshotJson=NULL,updatedAt=:at WHERE id=:id",
                {**params, "id": existing["id"], "status": status, "previous": previous},
            )
        else:
            await db.execute(
                "INSERT INTO ShoppingItems (id,listId,foodId,name,unit,computedQty,status,sourceFingerprint,contributionsJson,updatedAt) "
                "VALUES (:id,:list,:food,:name,:unit,:computed,'PENDING',:fingerprint,:contributions,:at)",
                {**params, "id": str(uuid4())},
            )
    for existing in old.values():
        if existing["status"] == "ARCHIVED":
            continue
        snapshot = {**{key: existing[key] for key in ("status",)}, "computedQty": fixed(existing["computedQty"]),
                    "overrideQty": fixed(existing["overrideQty"]), "purchaseQty": fixed(
                        existing["overrideQty"] if existing["overrideQty"] is not None else existing["computedQty"]
                    ), "contributions": json_value(existing["contributionsJson"], [])}
        await db.execute(
            "UPDATE ShoppingItems SET status='ARCHIVED',archivedSnapshotJson=:snapshot,updatedAt=:at WHERE id=:id",
            {"id": existing["id"], "snapshot": dump(snapshot), "at": stamping},
        )
    await db.execute(
        "UPDATE ShoppingLists SET revision=revision+1,state='CURRENT',sourceRevision=:source,updatedAt=:at WHERE id=:id",
        {"source": plan["revision"], "at": stamping, "id": row["id"]},
    )
    return await list_view(db, plan, {**row, "revision": row["revision"] + 1, "sourceRevision": plan["revision"]})


@router.patch("/api/v1/shopping-items/{identifier}")
async def change_shopping_item(identifier: UUID, payload: Change, actor: Actor, db: DbDep):
    if not payload.status and "overrideQty" not in payload.model_fields_set:
        invalid("Cần lượng chỉnh hoặc trạng thái.")
    item_id = str(identifier)
    relation = await db.fetch_one(
        "SELECT l.planId FROM ShoppingItems i JOIN ShoppingLists l ON l.id=i.listId WHERE i.id=:id", {"id": item_id},
    )
    if not relation:
        missing()
    plan = await owned_plan(db, actor, relation["planId"], lock=True)
    row = await get_list(db, plan, lock=True)
    if row["revision"] != payload.expectedListRevision:
        stale(row["revision"])
    if row["sourceRevision"] != plan["revision"]:
        fail(409, "SHOPPING_STALE", "Cần làm mới danh sách theo thực đơn hiện tại.")
    item = await db.fetch_one("SELECT * FROM ShoppingItems WITH (UPDLOCK) WHERE id=:id AND listId=:list",
                              {"id": item_id, "list": row["id"]})
    if not item or item["status"] == "ARCHIVED":
        missing()
    quantity = payload.overrideQty if "overrideQty" in payload.model_fields_set else item["overrideQty"]
    await db.execute("UPDATE ShoppingItems SET overrideQty=:quantity,status=:status,updatedAt=:at WHERE id=:id",
                     {"quantity": quantity, "status": payload.status or item["status"], "id": item_id, "at": now()})
    await db.execute("UPDATE ShoppingLists SET revision=revision+1,updatedAt=:at WHERE id=:id",
                     {"id": row["id"], "at": now()})
    return await list_view(db, plan, {**row, "revision": row["revision"] + 1})
