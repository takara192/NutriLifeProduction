from collections import defaultdict
from datetime import UTC, date, datetime
import re
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response

from ..account import current_user, owner_uuid
from ..account.common import lock_user
from ..db import Db, get_db
from .catalog import NUTRIENTS, nutrients_for, quantity, rounded, selected_foods, success

router = APIRouter(prefix="/api/diary", tags=["nutrition"])
MEAL_TYPES = ("Bữa sáng", "Bữa trưa", "Bữa tối", "Bữa phụ")


def diary_date(value) -> str:
    try:
        if isinstance(value, str) and date.fromisoformat(value).isoformat() == value:
            return value
    except ValueError:
        pass
    raise HTTPException(400, "Ngày nhật ký không hợp lệ.")


def validated_meal(body: dict, update: bool = False) -> dict:
    name = str(body.get("mealName") or "").strip()[:120]
    if not name:
        raise HTTPException(400, "Nhập tên bữa ăn trước khi lưu.")
    meal_type = body.get("mealType", "Bữa phụ")
    if meal_type not in MEAL_TYPES:
        raise HTTPException(400, "Loại bữa ăn không hợp lệ.")
    key = body.get("idempotencyKey")
    if update:
        key = key or uuid4().hex
    if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z0-9_-]{8,80}", key):
        raise HTTPException(400, "Thiếu mã yêu cầu để tránh ghi trùng bữa.")
    source = body.get("source")
    return {
        "name": name, "type": meal_type, "day": diary_date(body.get("date")), "key": key,
        "source": source if source in ("manual", "ai", "plan") else "manual",
    }


def summarize(items):
    items = list(items)
    return {key: rounded(sum(row[key] for row in items)) for key in NUTRIENTS}


def public_meal(row, items):
    return {
        "id": row["id"], "mealName": row["meal_name"], "mealType": row["meal_type"],
        "date": str(row["consumed_on"])[:10], "source": row["source"], "version": row["version"],
        "createdAt": row["created_at"], "items": items, "totals": summarize(items),
    }


def public_item(row):
    return {"id": row["id"], "foodId": row["food_id"], "name": row["food_name"],
            "grams": row["grams"], **{key: row[key] for key in NUTRIENTS}}


async def read_meal(db, meal_id, user_id):
    row = await db.fetch_one("SELECT * FROM meals WHERE id = :id AND owner_id = :owner",
                             {"id": meal_id, "owner": user_id})
    if not row:
        raise HTTPException(404, "Không tìm thấy bữa ăn.")
    items = await db.fetch_all("SELECT * FROM meal_items WHERE meal_id = :id ORDER BY created_at, id",
                               {"id": meal_id})
    return public_meal(row, list(map(public_item, items)))


async def normalize_items(db, items, user_id, originals=None):
    if not isinstance(items, list) or not 1 <= len(items) <= 30 or not all(isinstance(i, dict) for i in items):
        raise HTTPException(400, "Một bữa cần có từ 1 đến 30 món.")
    originals = originals or {}
    foods = await selected_foods(db, user_id, [item.get("foodId") for item in items if not item.get("itemId")])
    snapshots = []
    for item in items:
        grams = rounded(quantity(item.get("grams"), 10000, "Khối lượng món phải lớn hơn 0 g."))
        if item.get("itemId"):
            original = originals.get(str(item["itemId"]))
            if not original or str(original["food_id"]) != str(item.get("foodId")):
                raise HTTPException(422, "Món đã ghi không còn khớp. Hãy tải lại bữa ăn.")
            factor = grams / original["grams"]
            snapshots.append({"id": str(uuid4()), "food": original["food_id"], "name": original["food_name"],
                              "grams": grams, **{key: rounded(original[key] * factor) for key in NUTRIENTS}})
            continue
        food = foods.get(str(item.get("foodId")))
        if not food:
            raise HTTPException(422, "Có món không còn trong danh mục của tài khoản. Hãy tải lại rồi thử lại.")
        snapshots.append({"id": str(uuid4()), "food": food["id"], "name": food["name"],
                          "grams": grams, **nutrients_for(food, grams)})
    return snapshots


async def add_snapshots(db, meal_id, items):
    for item in items:
        await db.execute(
            "INSERT INTO meal_items (id, meal_id, food_id, food_name, grams, calories, protein, carbs, fat) "
            "VALUES (:id, :meal, :food, :name, :grams, :calories, :protein, :carbs, :fat)",
            {"meal": meal_id, **item},
        )


@router.get("")
async def get_diary(date: str = "", user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    day, owner = diary_date(date), owner_uuid(user["id"])
    params = {"owner": owner, "day": day}
    meal_rows = await db.fetch_all(
        "SELECT * FROM meals WHERE owner_id = :owner AND consumed_on = :day ORDER BY created_at, id", params,
    )
    items = defaultdict(list)
    if meal_rows:
        rows = await db.fetch_all(
            "SELECT i.* FROM meal_items i JOIN meals m ON m.id = i.meal_id "
            "WHERE m.owner_id = :owner AND m.consumed_on = :day ORDER BY i.created_at, i.id", params,
        )
        for row in rows:
            items[row["meal_id"]].append(public_item(row))
    order = {meal: index for index, meal in enumerate(MEAL_TYPES)}
    meal_rows.sort(key=lambda row: order.get(row["meal_type"], len(order)))
    meals = [public_meal(row, items[row["id"]]) for row in meal_rows]
    water = await db.fetch_all(
        "SELECT id, consumed_on AS [date], amount_ml AS amountMl, consumed_at AS consumedAt "
        "FROM water_entries WHERE owner_id = :owner AND consumed_on = :day ORDER BY consumed_at DESC, id",
        params,
    )
    for entry in water:
        entry["consumedAt"] = entry["consumedAt"].replace(tzinfo=UTC)
    summary = summarize(item for meal in meals for item in meal["items"])
    return success({"date": day, "meals": meals, "waterEntries": water,
                    "summary": {**summary, "waterMl": sum(row["amountMl"] for row in water)}})


@router.post("/meals", status_code=201)
async def create_meal(body: dict, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    normalized = validated_meal(body)
    owner = owner_uuid(user["id"])
    await lock_user(db, user["id"])
    existing = await db.fetch_one(
        "SELECT id FROM meals WHERE owner_id = :owner AND idempotency_key = :key",
        {"owner": owner, "key": normalized["key"]},
    )
    if existing:
        return success(await read_meal(db, existing["id"], owner))
    items = await normalize_items(db, body.get("items"), owner)
    meal_id = str(uuid4())
    await db.execute(
        "INSERT INTO meals (id, owner_id, meal_name, meal_type, consumed_on, source, idempotency_key) "
        "VALUES (:id, :owner, :name, :type, :day, :source, :key)",
        {"id": meal_id, "owner": owner, **normalized},
    )
    await add_snapshots(db, meal_id, items)
    return success(await read_meal(db, meal_id, owner))


@router.patch("/meals/{meal_id}")
async def update_meal(meal_id: str, body: dict, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    normalized = validated_meal(body, update=True)
    owner = owner_uuid(user["id"])
    await lock_user(db, user["id"])
    current = await db.fetch_one("SELECT version, source FROM meals WITH (UPDLOCK, HOLDLOCK) WHERE id = :id AND owner_id = :owner",
                                 {"id": meal_id, "owner": owner})
    if not current:
        raise HTTPException(404, "Không tìm thấy bữa ăn.")
    if str(body.get("expectedVersion")) != str(current["version"]):
        raise HTTPException(409, "Bữa ăn đã được cập nhật ở thiết bị khác. Hãy tải lại nhật ký.")
    originals = await db.fetch_all("SELECT * FROM meal_items WHERE meal_id = :id", {"id": meal_id})
    items = await normalize_items(db, body.get("items"), owner, {str(item["id"]): item for item in originals})
    normalized["source"] = current["source"]
    await db.execute(
        "UPDATE meals SET meal_name = :name, meal_type = :type, consumed_on = :day, source = :source, "
        "version = version + 1, updated_at = SYSUTCDATETIME() WHERE id = :id AND owner_id = :owner",
        {"id": meal_id, "owner": owner, **normalized},
    )
    await db.execute("DELETE FROM meal_items WHERE meal_id = :id", {"id": meal_id})
    await add_snapshots(db, meal_id, items)
    return success(await read_meal(db, meal_id, owner))


@router.delete("/meals/{meal_id}", status_code=204)
async def delete_meal(meal_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    await lock_user(db, user["id"])
    changed = await db.execute("DELETE FROM meals WHERE id = :id AND owner_id = :owner",
                               {"id": meal_id, "owner": owner_uuid(user["id"])})
    if not changed:
        raise HTTPException(404, "Không tìm thấy bữa ăn.")
    return Response(status_code=204)


@router.post("/water-entries", status_code=201)
async def add_water(body: dict, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    day = diary_date(body.get("date"))
    amount = quantity(body.get("amountMl"), 5000, "Lượng nước phải từ 1 đến 5.000 ml.")
    if amount < 1 or amount != amount.to_integral_value():
        raise HTTPException(400, "Lượng nước phải từ 1 đến 5.000 ml.")
    value = body.get("consumedAt")
    try:
        time = datetime.fromisoformat(value) if value else datetime.now(UTC)
        time = time.astimezone(UTC) if time.tzinfo else time.replace(tzinfo=UTC)
    except (TypeError, ValueError):
        raise HTTPException(400, "Thời điểm uống nước không hợp lệ.") from None
    record = {"id": str(uuid4()), "date": day, "amountMl": int(amount), "consumedAt": time}
    await db.execute(
        "INSERT INTO water_entries (id, owner_id, consumed_on, amount_ml, consumed_at) "
        "VALUES (:id, :owner, :date, :amountMl, :consumedAt)",
        {**record, "owner": owner_uuid(user["id"]), "consumedAt": time.replace(tzinfo=None)},
    )
    return success(record)


@router.delete("/water-entries/{entry_id}", status_code=204)
async def delete_water(entry_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    changed = await db.execute("DELETE FROM water_entries WHERE id = :id AND owner_id = :owner",
                               {"id": entry_id, "owner": owner_uuid(user["id"])})
    if not changed:
        raise HTTPException(404, "Không tìm thấy lần ghi nước.")
    return Response(status_code=204)
