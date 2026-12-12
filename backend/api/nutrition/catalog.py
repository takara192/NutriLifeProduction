from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException

from ..account import current_user, owner_uuid
from ..db import Db, get_db

router = APIRouter(prefix="/api/foods", tags=["nutrition"])
NUTRIENTS = ("calories", "protein", "carbs", "fat")
CATEGORIES = {"Tinh bột", "Đạm", "Rau củ", "Trái cây", "Sữa", "Khác"}
TENTH = Decimal("0.1")


def success(data):
    return {"status": "success", "data": data}


def quantity(value, maximum: int, message: str, *, allow_zero: bool = False) -> Decimal:
    try:
        amount = Decimal(str(value))
        if amount.is_finite() and 0 <= amount <= maximum and (allow_zero or amount >= TENTH):
            return amount
    except InvalidOperation:
        pass
    raise HTTPException(400, message)


def rounded(amount) -> Decimal:
    return Decimal(str(amount)).quantize(TENTH, rounding=ROUND_HALF_UP)


def nutrients_for(food, grams: Decimal) -> dict:
    return {key: rounded(Decimal(str(food[key])) * grams / 100) for key in NUTRIENTS}


def public_food(row, servings=None):
    result = {key: row[key] for key in ("id", "name", "category", *NUTRIENTS)}
    if servings is not None:
        result["servings"] = servings
    if row.get("owner_id"):
        result["source"] = "manual"
    return result


def list_params(values, prefix="id"):
    params = {f"{prefix}{index}": value for index, value in enumerate(values)}
    return ", ".join(f":{name}" for name in params), params


async def catalog(db: Db, user_id: str, query: str = "", category: str = "Tất cả",
                  *, include_servings: bool = True, all_matches: bool = False):
    clauses = ["is_active = 1", "(owner_id IS NULL OR owner_id = :owner)"]
    params = {"owner": user_id}
    if query.strip():
        clauses.append("name LIKE :query ESCAPE N'~'")
        replaced = query.strip()[:80].replace("~", "~~").replace("%", "~%").replace("_", "~_").replace("[", "~[")
        params["query"] = f"%{replaced}%"
    if category != "Tất cả":
        clauses.append("category = :category")
        params["category"] = category
    top = "" if all_matches else "TOP (100)"
    rows = await db.fetch_all(
        f"SELECT {top} id, name, category, calories, protein, carbs, fat, owner_id FROM foods "
        f"WHERE {' AND '.join(clauses)} ORDER BY name, id", params,
    )
    if not include_servings:
        return rows
    if not rows:
        return []
    targets, bindings = list_params([food["id"] for food in rows])
    portions = await db.fetch_all(
        f"SELECT food_id, name, grams FROM food_servings WHERE food_id IN ({targets}) ORDER BY id",
        bindings,
    )
    grouped = {}
    for portion in portions:
        grouped.setdefault(portion["food_id"], []).append({"name": portion["name"], "grams": portion["grams"]})
    return [public_food(food, grouped.get(food["id"], [])) for food in rows]


async def selected_foods(db: Db, user_id: str, ids):
    ids = list(dict.fromkeys(str(food_id) for food_id in ids if food_id is not None))
    ids = [int(food_id) for food_id in ids if food_id.isascii() and food_id.isdecimal()
           and len(food_id) <= 19 and int(food_id) < 2**63]
    if not ids:
        return {}
    targets, bindings = list_params(ids)
    rows = await db.fetch_all(
        f"SELECT id, name, category, calories, protein, carbs, fat, owner_id FROM foods "
        f"WHERE id IN ({targets}) AND is_active = 1 AND (owner_id IS NULL OR owner_id = :owner)",
        {**bindings, "owner": user_id},
    )
    return {str(food["id"]): food for food in rows}


@router.get("")
async def list_foods(q: str = "", category: str = "Tất cả", user=Depends(current_user),
                     db: Db = Depends(get_db, scope='function')):
    return success(await catalog(db, owner_uuid(user["id"]), q, category))


@router.get("/{food_id}/servings")
async def get_servings(food_id: int, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    rows = await db.fetch_all(
        "SELECT s.name, s.grams FROM food_servings s JOIN foods f ON f.id = s.food_id "
        "WHERE f.id = :id AND f.is_active = 1 AND (f.owner_id IS NULL OR f.owner_id = :owner) ORDER BY s.id",
        {"id": food_id, "owner": owner_uuid(user["id"])},
    )
    if not rows:
        raise HTTPException(404, "Không tìm thấy món ăn.")
    return success(rows)


@router.post("/manual", status_code=201)
async def create_food(body: dict, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    name = body.get("name")
    if not isinstance(name, str) or not 2 <= len(name.strip()) <= 80:
        raise HTTPException(400, "Tên món cần có từ 2 đến 80 ký tự.")
    category = body.get("category", "Khác")
    if not isinstance(category, str) or category not in CATEGORIES:
        raise HTTPException(400, "Nhóm món ăn không hợp lệ.")
    serving_name = body.get("servingName", "100 g")
    if not isinstance(serving_name, str) or not 1 <= len(serving_name.strip()) <= 40:
        raise HTTPException(400, "Vui lòng nhập tên khẩu phần.")
    grams = rounded(quantity(body.get("servingGrams", 100), 10000, "Khối lượng khẩu phần phải lớn hơn 0 g."))
    values = {key: rounded(quantity(body.get(key), 10000, "Giá trị dinh dưỡng phải từ 0 đến 10.000.",
                                    allow_zero=True)) for key in NUTRIENTS}
    food_id = await db.scalar(
        "INSERT INTO foods (name, category, calories, protein, carbs, fat, owner_id) OUTPUT INSERTED.id "
        "VALUES (:name, :category, :calories, :protein, :carbs, :fat, :owner)",
        {"name": name.strip(), "category": category, **values, "owner": owner_uuid(user["id"])},
    )
    portion = {"name": serving_name.strip(), "grams": grams}
    await db.execute("INSERT INTO food_servings (food_id, name, grams) VALUES (:id, :name, :grams)",
                     {"id": food_id, **portion})
    return success({"id": food_id, "name": name.strip(), "category": category, **values,
                    "servings": [portion], "source": "manual"})
