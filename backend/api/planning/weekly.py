from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal, localcontext
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Query, Response
from pydantic import Field, field_validator

from .common import MEALS, NUTRIENTS, digest, dump, fail, fixed, in_params, invalid, iso, json_value, missing, monday, now, stale, today, uid
from .menu import choose_with_gemini, permitted, profile_restrictions, safety_row
from .recipes import Actor, Amount, DbDep, Meal, Payload, food_id

router = APIRouter()
LocalDate = date
MEAL_FRACTIONS = dict(zip(MEALS, map(Decimal, (".25", ".35", ".40", "0")), strict=True))
NUTRIENT_LIMIT = Decimal("999999999999.9999995")
WARNINGS = {
    "MISSING_GOAL": "Chưa có mục tiêu năng lượng. Bạn có thể chọn món thủ công.",
    "NO_CANDIDATES": "Chưa có công thức phù hợp với bữa và thông tin nguyên liệu.",
    "NO_ENERGY_LEFT": "Ngân sách năng lượng còn lại không dương.",
    "HEALTH_REVIEW_REQUIRED": "Chưa đủ thông tin đã xác minh để gợi ý theo hồ sơ sức khỏe hiện tại.",
    "MEAL_RECORDED": "Bữa này đã có món trong nhật ký.",
    "SLOT_ALREADY_PLANNED": "Bữa đã có món. Bạn có thể gợi ý thay từng món.",
    "PLAN_ITEM_LOGGED": "Món đã được ghi vào nhật ký.",
    "AI_UNAVAILABLE": "Gemini chưa phản hồi hợp lệ. Hệ thống đang hiển thị kết quả đã lọc theo quy tắc.",
    "AMBIGUOUS_MEAL": "Có bữa đã ghi chưa được liên kết rõ với các món trong thực đơn.",
    "WEEK_ALREADY_EXISTS": "Tuần này đã có thực đơn. Hãy gợi ý cho từng món hoặc bữa còn trống.",
}


class Choice(Payload):
    recipeVersionId: UUID
    portions: Amount

    @field_validator("portions")
    @classmethod
    def positive(cls, value):
        if Decimal(value) <= 0:
            raise ValueError("Khẩu phần phải dương.")
        return value


class Item(Choice):
    date: LocalDate
    mealType: Meal


class Preview(Payload):
    weekStart: date
    items: list[Item] | None = Field(None, max_length=200)


class CreatePlan(Preview):
    items: list[Item] = Field(min_length=1, max_length=200)
    requestId: UUID
    sourceToken: str | None = None


class AddItem(Item):
    expectedPlanRevision: int = Field(ge=1)
    requestId: UUID
    sourceToken: str | None = None


class EditItem(Choice):
    expectedPlanRevision: int = Field(ge=1)
    sourceToken: str | None = None


class Suggest(Payload):
    expectedPlanRevision: int = Field(ge=1)
    planItemId: UUID | None = None
    date: LocalDate | None = None
    mealType: Meal | None = None


def warning(day, code, meal=None):
    return {"date": iso(day), "code": code, "message": WARNINGS[code], **({"mealType": meal} if meal else {})}


def window(value):
    first = monday(value)
    if first > date.max - timedelta(days=6):
        invalid("Tuần nằm ngoài phạm vi ngày có thể lưu.")
    return [first + timedelta(days=offset) for offset in range(7)]


def nutrition(rows):
    return {key: (None if any(row["nutrients"][key] is None for row in rows)
                  else fixed(sum(Decimal(row["nutrients"][key]) for row in rows))) for key in NUTRIENTS}


def make_dish(row, day, meal, portions):
    with localcontext() as context:
        context.prec = 50
        values = {key: Decimal(row[key]) * Decimal(portions) if row[key] is not None else None for key in NUTRIENTS}
        quantities = {key: fixed(value) if value is not None and value < NUTRIENT_LIMIT else None
                      for key, value in values.items()}
    return {"recipeId": uid(row["recipeId"]), "recipeVersionId": uid(row["id"]), "title": row["title"],
            "date": iso(day), "mealType": meal, "portions": fixed(portions), "nutrients": quantities}


def check_totals(dish, recipe, restrictions, rows):
    if any(value is None for value in dish["nutrients"].values()):
        return False
    slot = [item for item in rows if item["date"] == dish["date"] and item["mealType"] == dish["mealType"]]
    totals = nutrition([*slot, dish])
    return permitted({**dish, "nutrients": totals}, recipe, restrictions)


async def candidates(db, owner, *, lock=False, pinned_version=None):
    hint = " WITH (HOLDLOCK)" if lock else ""
    params = {"owner": owner, "pinned": pinned_version}
    pointer = "v.id=r.publishedVersionId"
    archived = "r.archivedAt IS NULL"
    if pinned_version:
        pointer = "(v.id=r.publishedVersionId OR (v.recipeId=r.id AND v.id=:pinned))"
        archived = "(r.archivedAt IS NULL OR v.id=:pinned)"
    source = (
        f"FROM Recipes r{hint} JOIN RecipeVersions v{hint} ON {pointer} "
        f"WHERE (r.ownerId IS NULL OR r.ownerId=:owner) AND {archived} AND v.state='ACTIVE'"
    )
    rows = await db.fetch_all(f"SELECT v.* {source} ORDER BY v.id", params)
    ingredients = await db.fetch_all(
        f"SELECT i.* FROM RecipeIngredients i{hint} JOIN ({'SELECT v.id ' + source}) versions "
        "ON versions.id=i.versionId ORDER BY i.versionId,i.[position]", params,
    )
    safety = {}
    # SQL Server has a bound-parameter limit. Query metadata in bounded groups.
    source_ids = sorted({identifier for row in ingredients if (identifier := food_id(row["foodId"])) is not None})
    for offset in range(0, len(source_ids), 500):
        placeholders, bindings = in_params(source_ids[offset:offset + 500])
        current = await db.fetch_all(
            f"SELECT f.id AS food_id,f.is_active,s.tags_json,s.complete FROM foods f{hint} "
            f"LEFT JOIN food_safety_profiles s{hint} ON s.food_id=f.id WHERE f.id IN ({placeholders})", bindings,
        )
        safety.update({row["food_id"]: row for row in current})
    grouped = defaultdict(list)
    for row in ingredients:
        grouped[uid(row["versionId"])].append(row)
    output = {}
    for row in rows:
        identifier = uid(row["id"])
        lines = grouped[identifier]
        if (not row["title"] or not row["servings"] or not lines
                or any(not line["normalizedQty"] or not line["normalizedUnit"] for line in lines)
                or (identifier != pinned_version and any(not safety.get(food_id(line["foodId"]), {}).get("is_active") for line in lines))
                or any(row[key] is None for key in NUTRIENTS)):
            continue
        output[identifier] = {**row, "mealTypes": json_value(row["mealTypesJson"], []),
                              "safety": [safety_row(line, safety) for line in lines], "ingredients": lines}
    return output


async def day_sources(db, actor, days, *, lock=False):
    hint = " WITH (HOLDLOCK)" if lock else ""
    bounds = {"first": days[0], "last": days[-1], "user": actor["id"], "owner": uid(actor["id"])}
    goals = await db.fetch_all(
        f"SELECT id,effective_date,calories_target FROM goalversions{hint} WHERE user_id=:user "
        "AND effective_date<=:last ORDER BY effective_date DESC", bounds,
    )
    rows = await db.fetch_all(
        "SELECT m.consumed_on,m.meal_type,l.plan_item_id,SUM(i.calories) AS kcal FROM meals m"
        f"{hint} JOIN meal_items i{hint} ON i.meal_id=m.id "
        f"LEFT JOIN nutrimate_plan_meal_links l{hint} ON l.meal_id=m.id WHERE m.owner_id=:owner "
        "AND m.consumed_on BETWEEN :first AND :last GROUP BY m.id,m.consumed_on,m.meal_type,l.plan_item_id", bounds,
    )
    result = {}
    for day in days:
        goal = next((row for row in goals if iso(row["effective_date"]) <= day.isoformat()), None)
        result[day.isoformat()] = {"goal": goal, "meals": [row for row in rows if iso(row["consumed_on"]) == day.isoformat()]}
    return result


def calendar(sources, items):
    days = []
    for day, source in sources.items():
        group = [item for item in items if item["date"] == day]
        planned = nutrition(group)
        goal = source["goal"]
        actual = sum(Decimal(row["kcal"]) for row in source["meals"])
        projected = None if ambiguous(source, group) else actual + Decimal(nutrition(
            [item for item in group if not item.get("logged")]
        )["energyKcal"])
        days.append({"date": day, "targetKcal": fixed(goal["calories_target"]) if goal else None,
                     "goalVersionId": goal["id"] if goal else None, "planned": planned, "actualKcal": fixed(actual),
                     "projectedKcal": fixed(projected), "differenceKcal": (
                         fixed(projected - goal["calories_target"]) if goal and projected is not None else None
                     )})
    return days


def ambiguous(source, group):
    return any(not row["plan_item_id"] and sum(MEALS[item["mealType"]] == row["meal_type"] for item in group) > 1
               for row in source["meals"])


async def load_plan(db, owner, *, identifier=None, week=None, lock=False):
    hint = " WITH (UPDLOCK,HOLDLOCK)" if lock else ""
    if identifier is not None:
        return await db.fetch_one(f"SELECT * FROM WeeklyPlans{hint} WHERE userId=:owner AND id=:id",
                                  {"owner": owner, "id": identifier})
    return await db.fetch_one(f"SELECT * FROM WeeklyPlans{hint} WHERE userId=:owner AND weekStart=:week",
                              {"owner": owner, "week": week})


async def plan_items(db, plan, revision):
    select = (
        "SELECT i.id AS itemId,i.[date],i.mealType,i.portions,i.fromRevision,v.*, "
        "CASE WHEN m.id IS NOT NULL THEN 1 ELSE 0 END AS logged FROM ({}) i "
        "JOIN RecipeVersions v ON v.id=i.recipeVersionId "
        "LEFT JOIN nutrimate_plan_meal_links l ON l.plan_item_id=i.id LEFT JOIN meals m ON m.id=l.meal_id AND m.owner_id=:owner "
        "ORDER BY i.[date],i.mealType,i.id"
    )
    history = (
        "SELECT id,[date],mealType,portions,fromRevision,recipeVersionId FROM PlanItems "
        "WHERE planId=:plan AND state='ACTIVE' AND fromRevision<=:revision "
        "UNION ALL SELECT h.planItemId,h.[date],h.mealType,h.portions,h.fromRevision,h.recipeVersionId "
        "FROM PlanItemHistory h JOIN PlanItems i ON i.id=h.planItemId "
        "WHERE i.planId=:plan AND h.fromRevision<=:revision AND h.toRevision>:revision"
    )
    rows = await db.fetch_all(select.format(history), {"plan": plan["id"], "revision": revision, "owner": plan["userId"]})
    return [{**make_dish(row, row["date"], row["mealType"], row["portions"]), "id": uid(row["itemId"]),
             "fromRevision": row["fromRevision"], "logged": bool(row["logged"])} for row in rows]


async def week_view(db, actor, days, plan, revision=None):
    if revision is not None and (not plan or revision > plan["revision"]):
        missing()
    actual = (revision or plan["revision"]) if plan else None
    items = await plan_items(db, plan, actual) if plan else []
    header = {"id": uid(plan["id"]), "revision": plan["revision"], "weekStart": iso(days[0])} if plan else None
    return {"weekStart": iso(days[0]), "plan": header, "revision": actual,
            "historical": bool(plan and actual != plan["revision"]), "items": items,
            "days": calendar(await day_sources(db, actor, days), items)}


def taken(source, meal):
    return any(row["meal_type"] == MEALS[meal] for row in source["meals"])


def available(recipe, meal):
    return not recipe["mealTypes"] or meal in recipe["mealTypes"]


def validate_items(payload, days, recipes, restrictions, prior=()):
    result = list(prior)
    for item in payload:
        if item.date not in days:
            invalid("Ngày của món phải nằm trong tuần đang lập.")
        recipe = recipes.get(str(item.recipeVersionId))
        if not recipe or not available(recipe, item.mealType):
            invalid("Công thức không khả dụng cho bữa ăn này.")
        dish = make_dish(recipe, item.date, item.mealType, item.portions)
        if any(value is None for value in dish["nutrients"].values()):
            invalid("Dinh dưỡng của khẩu phần vượt phạm vi lưu trữ.")
        if not check_totals(dish, recipe, restrictions, result):
            invalid("Chưa thể xác nhận món phù hợp với hồ sơ sức khỏe hoặc thành phần cần tránh.")
        result.append(dish)
    return result[len(prior):]


def slots_for(days, recipes, restrictions, sources, kept=(), only=None, replaced=None):
    slots, warnings = [], []
    for day in days:
        date_text = iso(day)
        source = sources[date_text]
        current = [item for item in kept if item["date"] == date_text]
        if restrictions.review_required:
            warnings.append(warning(day, "HEALTH_REVIEW_REQUIRED"))
            continue
        if not source["goal"]:
            warnings.append(warning(day, "MISSING_GOAL"))
            continue
        if ambiguous(source, current):
            warnings.append(warning(day, "AMBIGUOUS_MEAL"))
            continue
        target = Decimal(source["goal"]["calories_target"])
        remaining = target - sum(Decimal(row["kcal"]) for row in source["meals"]) - sum(
            Decimal(item["nutrients"]["energyKcal"]) for item in current if not item.get("logged")
        )
        if remaining <= 0:
            warnings.append(warning(day, "NO_ENERGY_LEFT"))
            continue
        types = [only] if only else list(MEAL_FRACTIONS)[:3]
        weights = {}
        for meal in types:
            if taken(source, meal):
                warnings.append(warning(day, "MEAL_RECORDED", meal))
                continue
            if not replaced and any(item["mealType"] == meal for item in current):
                warnings.append(warning(day, "SLOT_ALREADY_PLANNED", meal))
                continue
            weights[meal] = MEAL_FRACTIONS[meal] or Decimal(".1")
        total_weight = sum(weights.values())
        for meal, weight in weights.items():
            budget = remaining * weight / total_weight
            ranked = []
            for recipe in recipes.values():
                if not available(recipe, meal):
                    continue
                for portion in ("0.5", "1", "1.5", "2"):
                    dish = make_dish(recipe, day, meal, portion)
                    if replaced and dish["recipeVersionId"] == replaced["recipeVersionId"] and dish["portions"] == replaced["portions"]:
                        continue
                    if (check_totals(dish, recipe, restrictions, current) and Decimal(dish["nutrients"]["energyKcal"]) <= budget):
                        preferred = any(not restrictions.preferred.isdisjoint(item["tags"]) for item in recipe["safety"])
                        score = (budget - Decimal(dish["nutrients"]["energyKcal"])) / target
                        if restrictions.preferred and not preferred:
                            score += Decimal(".1")
                        ranked.append((score, dish))
            ranked.sort(key=lambda item: (item[0], item[1]["recipeVersionId"], item[1]["portions"]))
            if ranked:
                slots.append({"date": date_text, "mealType": meal, "budget": budget, "candidates": [dish for _, dish in ranked[:5]]})
            else:
                warnings.append(warning(day, "NO_CANDIDATES", meal))
    return slots, warnings


def slot_signature(slots, sources, prior=None):
    return digest({"slots": slots, "sources": sources, "prior": prior})


def validate_selection(items, slots):
    options = {(row["date"], row["mealType"], row["recipeVersionId"], row["portions"])
               for slot in slots for row in slot["candidates"]}
    if any((row["date"], row["mealType"], row["recipeVersionId"], row["portions"]) not in options for row in items):
        fail(409, "PLAN_SOURCE_STALE", "Phương án đã thay đổi. Hãy yêu cầu gợi ý lại.")
    if len({(row["date"], row["mealType"]) for row in items}) != len(items):
        invalid("Mỗi bữa có thể xác nhận một gợi ý tự động.")


def check_token(given, expected):
    if given and given != expected:
        fail(409, "PLAN_SOURCE_STALE", "Dữ liệu nguồn đã đổi. Hãy xem lại gợi ý.")


@router.get("/api/v1/weekly-plans")
async def get_week(actor: Actor, db: DbDep, response: Response, week: date | None = None,
                   revision: int | None = Query(None, ge=1)):
    days = window(week or today())
    plan = await load_plan(db, uid(actor["id"]), week=days[0])
    response.headers["Cache-Control"] = "no-store"
    return await week_view(db, actor, days, plan, revision)


@router.get("/api/v1/weekly-plan-recipes")
async def recipe_options(actor: Actor, db: DbDep, date: LocalDate, mealType: Meal, q: str = Query("", max_length=150),
                         page: int = Query(1, ge=1, le=100000)):
    owner = uid(actor["id"])
    rules = await profile_restrictions(db, actor)
    choices = []
    for recipe in (await candidates(db, owner)).values():
        item = make_dish(recipe, date, mealType, "1")
        if q.casefold() in recipe["title"].casefold() and available(recipe, mealType) and permitted(item, recipe, rules):
            choices.append({"recipeVersionId": item["recipeVersionId"], "recipeId": item["recipeId"],
                            "title": item["title"], "perServing": item["nutrients"]})
    choices.sort(key=lambda row: (row["title"].casefold(), row["recipeVersionId"]))
    size = 20
    return {"items": choices[(page - 1) * size:page * size], "page": page, "pageSize": size, "total": len(choices)}


@router.post("/api/v1/weekly-plan-previews")
async def preview_week(payload: Preview, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    days = window(payload.weekStart)
    recipes = await candidates(db, owner)
    rules = await profile_restrictions(db, actor)
    sources = await day_sources(db, actor, days)
    if payload.items is not None:
        items = validate_items(payload.items, days, recipes, rules)
        return {"weekStart": iso(days[0]), "items": items, "days": calendar(sources, items), "warnings": [],
                "partial": sum(row["mealType"] != "SNACK" for row in items) < 21, "ai": {"status": "SKIPPED"}}
    if await load_plan(db, owner, week=days[0]):
        return {"weekStart": iso(days[0]), "items": [], "days": calendar(sources, []),
                "warnings": [warning(days[0], "WEEK_ALREADY_EXISTS")], "partial": True, "ai": {"status": "SKIPPED"}}
    slots, warnings = slots_for(days, recipes, rules, sources)
    selected, ai = await choose_with_gemini(slots)
    items = []
    for index, slot in enumerate(slots):
        choice, reason = selected.get(index, (0, None))
        items.append({**slot["candidates"][choice], "selectedBy": "AI" if index in selected else "RULE", "reason": reason})
    if ai["status"] == "UNAVAILABLE":
        warnings.append(warning(days[0], "AI_UNAVAILABLE"))
    return {"weekStart": iso(days[0]), "items": items, "days": calendar(sources, items), "warnings": warnings,
            "partial": len(items) < 21,
            "sourceToken": slot_signature(slots, sources), "ideas": [], "ai": ai}


async def lookup_receipt(db, owner, operation, request, payload):
    signature = digest(payload)
    params = {"owner": owner, "operation": operation, "request": request}
    receipt = await db.fetch_one(
        "SELECT * FROM PlanRequests WITH (UPDLOCK,HOLDLOCK) WHERE userId=:owner AND operation=:operation AND requestId=:request",
        params,
    )
    if receipt and receipt["payloadHash"] != signature:
        fail(409, "REQUEST_CONFLICT", "Mã yêu cầu đã dùng với dữ liệu khác.")
    return (json_value(receipt["responseJson"]) if receipt else None,
            {**params, "hash": signature})


async def save_receipt(db, params, result):
    await db.execute(
        "INSERT INTO PlanRequests (userId,operation,requestId,payloadHash,responseJson) "
        "VALUES (:owner,:operation,:request,:hash,:response)", {**params, "response": dump(result)},
    )


async def write_item(db, plan, item, revision):
    identifier = str(uuid4())
    await db.execute(
        "INSERT INTO PlanItems (id,planId,[date],mealType,recipeVersionId,portions,fromRevision,state) "
        "VALUES (:id,:plan,:date,:mealType,:recipeVersionId,:portions,:revision,'ACTIVE')",
        {**item, "plan": plan, "id": identifier, "revision": revision},
    )
    return identifier


def canonical_item(payload):
    return {"date": iso(payload.date), "mealType": payload.mealType, "recipeVersionId": str(payload.recipeVersionId),
            "portions": fixed(payload.portions)}


def ingredient_delta(changed, recipe, before=None, previous_recipe=None):
    groups = {}
    inputs = [(before, previous_recipe, -1)] if before and previous_recipe else []
    inputs.append((changed, recipe, 1))
    for dish, source, sign in inputs:
        for row in source["ingredients"]:
            identifier, unit = uid(row["foodId"]), row["normalizedUnit"]
            if unit is None or row["normalizedQty"] is None:
                continue
            quantity = Decimal(row["normalizedQty"]) * Decimal(dish["portions"]) / Decimal(source["servings"])
            key = (identifier, unit)
            group = groups.setdefault(key, {"foodId": identifier, "name": row["displayName"], "unit": unit, "delta": Decimal(0)})
            group["delta"] += sign * quantity
    return [{**row, "delta": fixed(row["delta"])} for row in groups.values() if Decimal(fixed(row["delta"]))]


def item_response(identifier, revision, changed=True):
    return {"planItemId": identifier, "planRevision": revision, **({"shoppingListState": "refresh_required"} if changed else {})}


@router.post("/api/v1/weekly-plans", status_code=201)
async def create_week(payload: CreatePlan, actor: Actor, db: DbDep, response: Response):
    owner = uid(actor["id"])
    days = window(payload.weekStart)
    source = {"weekStart": iso(days[0]), "items": [canonical_item(item) for item in payload.items]}
    if payload.sourceToken is not None:
        source["sourceToken"] = payload.sourceToken
    receipt, receipt_params = await lookup_receipt(db, owner, "CREATE_WEEK", str(payload.requestId), source)
    if receipt:
        response.headers["Location"] = "/api/v1/weekly-plans?week=" + iso(days[0])
        return receipt
    existing = await load_plan(db, owner, week=days[0], lock=True)
    if existing:
        fail(409, "WEEK_ALREADY_EXISTS", "Tuần này đã có thực đơn.", currentRevision=existing["revision"])
    rules = await profile_restrictions(db, actor, lock=True)
    recipes = await candidates(db, owner, lock=True)
    items = validate_items(payload.items, days, recipes, rules)
    if payload.sourceToken:
        sources = await day_sources(db, actor, days, lock=True)
        slots, _ = slots_for(days, recipes, rules, sources)
        check_token(payload.sourceToken, slot_signature(slots, sources))
        validate_selection(items, slots)
        if len(items) != len(slots):
            invalid("Xác nhận đủ các bữa đã được gợi ý.")
    identifier = str(uuid4())
    await db.execute(
        "INSERT INTO WeeklyPlans (id,userId,weekStart,revision,createdAt,updatedAt) VALUES (:id,:owner,:week,1,:at,:at)",
        {"id": identifier, "owner": owner, "week": days[0], "at": now()},
    )
    for item in items:
        await write_item(db, identifier, item, 1)
    result = await week_view(db, actor, days, await load_plan(db, owner, identifier=identifier))
    await save_receipt(db, receipt_params, result)
    response.headers["Location"] = "/api/v1/weekly-plans?week=" + iso(days[0])
    return result


async def owned_plan(db, actor, identifier, expected=None, *, lock=False):
    row = await load_plan(db, uid(actor["id"]), identifier=identifier, lock=lock)
    if not row:
        missing()
    if expected is not None and row["revision"] != expected:
        stale(row["revision"])
    return row


async def source_for_suggestion(db, actor, plan, day, meal, replacing, *, lock=False):
    dates = window(date.fromisoformat(iso(plan["weekStart"])))
    if day not in dates:
        invalid("Bữa không nằm trong tuần đang lập.")
    items = await plan_items(db, plan, plan["revision"])
    replaced = next((item for item in items if item["id"] == replacing), None)
    if replacing and not replaced:
        missing()
    sources = await day_sources(db, actor, [day], lock=lock)
    rules = await profile_restrictions(db, actor, lock=lock)
    recipes = await candidates(db, uid(actor["id"]), lock=lock)
    remaining = [item for item in items if item["id"] != replacing]
    slots, warnings = slots_for([day], recipes, rules, sources, remaining, meal, replaced)
    return slots, warnings, sources, items, recipes, rules


@router.post("/api/v1/weekly-plans/{identifier}/suggestions")
async def suggest_item(identifier: UUID, payload: Suggest, actor: Actor, db: DbDep):
    plan = await owned_plan(db, actor, str(identifier), payload.expectedPlanRevision)
    replacing = str(payload.planItemId) if payload.planItemId else None
    if replacing:
        items = await plan_items(db, plan, plan["revision"])
        replaced = next((item for item in items if item["id"] == replacing), None)
        if not replaced:
            missing()
        day, meal = date.fromisoformat(replaced["date"]), replaced["mealType"]
        if replaced["logged"]:
            fail(409, "PLAN_ITEM_LOGGED", "Món đã được ghi vào nhật ký.")
    elif payload.date and payload.mealType:
        day, meal = payload.date, payload.mealType
    else:
        invalid("Cần chọn món hoặc bữa cần gợi ý.")
    slots, warnings, sources, items, recipes, _ = await source_for_suggestion(db, actor, plan, day, meal, replacing)
    selected, ai = await choose_with_gemini(slots)
    result = []
    if slots:
        preferred, reason = selected.get(0, (0, None))
        ranked = slots[0]["candidates"]
        changed = next((item for item in items if item["id"] == replacing), None)
        kept = [item for item in items if item["id"] != replacing]
        previous_recipe = recipes.get(changed["recipeVersionId"]) if changed else None
        if changed and not previous_recipe:
            pinned = changed["recipeVersionId"]
            previous_recipe = (await candidates(db, uid(actor["id"]), pinned_version=pinned)).get(pinned)
        original = calendar(sources, items)[0]["projectedKcal"]
        for index in [preferred, *(i for i in range(len(ranked)) if i != preferred)]:
            dish = ranked[index]
            calculated = calendar(sources, [*kept, dish])[0]
            projected = calculated["projectedKcal"]
            delta = Decimal(projected) - Decimal(original) if projected is not None and original is not None else None
            result.append({**dish, "selectedBy": "AI" if index == preferred and 0 in selected else "RULE",
                           "reason": reason if index == preferred else None,
                           "ingredients": ingredient_delta(dish, recipes[dish["recipeVersionId"]], changed, previous_recipe),
                           "projectedKcal": calculated["projectedKcal"], "differenceKcal": calculated["differenceKcal"],
                           "changeKcal": fixed(delta)})
    if ai["status"] == "UNAVAILABLE":
        warnings.append(warning(day, "AI_UNAVAILABLE"))
    return {"candidates": result, "expectedPlanRevision": plan["revision"],
            "sourceToken": slot_signature(slots, sources, items), "warnings": warnings,
            "remainingKcal": fixed(slots[0]["budget"]) if slots else None, "day": calendar(sources, items)[0],
            "ideas": [], "ai": ai}


async def touch(db, plan):
    await db.execute("UPDATE WeeklyPlans SET revision=revision+1,updatedAt=:at WHERE id=:id",
                     {"id": plan["id"], "at": now()})
    return {**plan, "revision": plan["revision"] + 1}


@router.post("/api/v1/weekly-plans/{identifier}/items", status_code=201)
async def add_item(identifier: UUID, payload: AddItem, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    source = {"planId": str(identifier), "item": canonical_item(payload), "revision": payload.expectedPlanRevision}
    if payload.sourceToken is not None:
        source["sourceToken"] = payload.sourceToken
    prior, params = await lookup_receipt(db, owner, "ADD_ITEM", str(payload.requestId), source)
    if prior:
        return prior
    plan = await owned_plan(db, actor, str(identifier), payload.expectedPlanRevision, lock=True)
    slots, _, sources, items, recipes, rules = await source_for_suggestion(
        db, actor, plan, payload.date, payload.mealType, None, lock=True,
    )
    if len(items) >= 200:
        invalid("Thực đơn đã đạt giới hạn 200 món.")
    dates = window(date.fromisoformat(iso(plan["weekStart"])))
    result = validate_items([payload], dates, recipes, rules, items)
    if payload.sourceToken:
        check_token(payload.sourceToken, slot_signature(slots, sources, items))
        validate_selection(result, slots)
    plan = await touch(db, plan)
    item_id = await write_item(db, plan["id"], result[0], plan["revision"])
    response = item_response(item_id, plan["revision"])
    await save_receipt(db, params, response)
    return response


async def item_plan(db, actor, identifier, expected, *, lock=False):
    row = await db.fetch_one("SELECT planId FROM PlanItems WHERE id=:id", {"id": identifier})
    if not row:
        missing()
    return await owned_plan(db, actor, row["planId"], expected, lock=lock)


async def change_item(db, actor, identifier, expected, payload=None):
    plan = await item_plan(db, actor, identifier, expected, lock=True)
    items = await plan_items(db, plan, plan["revision"])
    saved = next((row for row in items if row["id"] == identifier), None)
    if not saved:
        missing()
    if saved["logged"]:
        fail(409, "PLAN_ITEM_LOGGED", "Món đã được ghi vào nhật ký.")
    dates = window(date.fromisoformat(iso(plan["weekStart"])))
    revision = plan["revision"] + 1
    changed = None
    if payload:
        day, meal = date.fromisoformat(saved["date"]), saved["mealType"]
        slots, _, sources, items, recipes, rules = await source_for_suggestion(
            db, actor, plan, day, meal, identifier, lock=True,
        )
        data = Item(date=day, mealType=meal, recipeVersionId=payload.recipeVersionId, portions=payload.portions)
        if payload.sourceToken:
            check_token(payload.sourceToken, slot_signature(slots, sources, items))
        if uid(payload.recipeVersionId) == saved["recipeVersionId"]:
            if Decimal(payload.portions) == Decimal(saved["portions"]):
                return item_response(identifier, expected, False)
            recipes = await candidates(db, uid(actor["id"]), lock=True, pinned_version=saved["recipeVersionId"])
        changed = validate_items([data], dates, recipes, rules, [row for row in items if row["id"] != identifier])[0]
        if payload.sourceToken:
            validate_selection([changed], slots)
    persisted = {**saved, "revision": revision}
    await db.execute(
        "INSERT INTO PlanItemHistory (planItemId,[date],mealType,recipeVersionId,portions,fromRevision,toRevision) "
        "VALUES (:id,:date,:mealType,:recipeVersionId,:portions,:fromRevision,:revision)", persisted,
    )
    if changed:
        await db.execute("UPDATE PlanItems SET recipeVersionId=:recipeVersionId,portions=:portions,fromRevision=:revision WHERE id=:id",
                         {**changed, "revision": revision, "id": identifier})
    else:
        await db.execute("UPDATE PlanItems SET state='ARCHIVED',fromRevision=:revision WHERE id=:id",
                         {"id": identifier, "revision": revision})
    await touch(db, plan)
    return item_response(identifier, revision)


@router.patch("/api/v1/plan-items/{identifier}")
async def edit_item(identifier: UUID, payload: EditItem, actor: Actor, db: DbDep):
    return await change_item(db, actor, str(identifier), payload.expectedPlanRevision, payload)


@router.delete("/api/v1/plan-items/{identifier}")
async def delete_item(identifier: UUID, actor: Actor, db: DbDep, expectedPlanRevision: int = Query(ge=1)):
    return await change_item(db, actor, str(identifier), expectedPlanRevision)
