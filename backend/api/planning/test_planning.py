import asyncio
from datetime import date
from decimal import Decimal
import json
from uuid import uuid4

from fastapi import FastAPI
from fastapi.testclient import TestClient

from ..account import current_user
from ..db import get_db
from . import menu, weekly
from .common import NUTRIENTS
from .menu import Restrictions, choose_with_gemini, permitted, profile_restrictions
from .recipes import Recipe, calculate, food_uuid
from .weekly import slots_for, validate_selection


class FoodFixture:
    async def fetch_all(self, sql, _params):
        if "FROM food_servings" in sql:
            return [{"food_id": 1, "name": "chén", "grams": Decimal("150")}]
        return [{"id": 1, "name": "Cơm", "calories": Decimal("130"), "protein": Decimal("2.7"),
                 "carbs": Decimal("28.2"), "fat": Decimal("0.3"), "revision": 1}]


def test_recipe_macros_use_catalog_basis_and_portion():
    recipe = Recipe(title="Cơm", servings="3", ingredients=[{"foodId": food_uuid(1), "unit": "chén", "amount": "2"}])
    result = asyncio.run(calculate(FoodFixture(), "owner", recipe))
    assert result["canPublish"]
    assert result["ingredients"][0]["normalizedQty"] == "300.000000"
    assert result["totals"]["energyKcal"] == "390.000000"
    assert result["perServing"] == dict(zip(NUTRIENTS, ("130.000000", "2.700000", "28.200000", "0.300000")))


class ProfileFixture:
    async def fetch_one(self, sql, _params):
        if "profile_health" in sql:
            return {"conditions": '["condition-fixture"]', "avoided_tags": '["tag-a"]'}
        return {"allergies": '["tag-b"]'}


def test_unknown_conditions_require_review_and_configured_rules_fail_closed_on_tags(monkeypatch):
    monkeypatch.delenv("NUTRITION_CONDITION_RULES_JSON", raising=False)
    rules = asyncio.run(profile_restrictions(ProfileFixture(), {"id": "actor"}))
    assert rules.review_required
    assert not permitted({"nutrients": {}}, {"safety": []}, rules)
    monkeypatch.setenv("NUTRITION_CONDITION_RULES_JSON", json.dumps({
        "condition-fixture": {"source": "synthetic test", "avoided_tags": ["tag-c"], "per_meal_max": {"proteinG": 12}},
    }))
    rules = asyncio.run(profile_restrictions(ProfileFixture(), {"id": "actor"}))
    assert not rules.review_required
    assert rules.avoided == {"tag-a", "tag-b", "tag-c"}
    dish = {"nutrients": {"proteinG": "12.000000"}}
    assert not permitted(dish, {"safety": [{"complete": False, "tags": set()}]}, rules)
    assert not permitted(dish, {"safety": [{"complete": True, "tags": {"tag-c"}}]}, rules)
    assert permitted(dish, {"safety": [{"complete": True, "tags": set()}]}, rules)


def test_menu_candidates_respect_already_recorded_meals_and_profile_limits():
    day = date(2026, 12, 12)
    sources = {day.isoformat(): {"goal": {"calories_target": 1000}, "meals": [
        {"meal_type": "Bữa sáng", "plan_item_id": None, "kcal": 100},
    ]}}
    recipe = {"id": "e01d7911-14e7-4565-a4ad-998de6d80d34", "recipeId": "3c9e0ede-d6b2-42d1-bd04-fc72dc0fe879",
              "title": "Món demo", "mealTypes": [], "safety": [{"complete": True, "tags": set()}],
              "energyKcal": Decimal(200), "proteinG": Decimal(20), "fatG": Decimal(5), "carbG": Decimal(10)}
    slots, warnings = slots_for([day], {recipe["id"]: recipe}, Restrictions(limits={"proteinG": Decimal(15)}), sources)
    assert [slot["mealType"] for slot in slots] == ["LUNCH", "DINNER"]
    assert warnings[0]["code"] == "MEAL_RECORDED"
    assert {candidate["portions"] for slot in slots for candidate in slot["candidates"]} == {"0.500000"}
    validate_selection([slots[0]["candidates"][0]], slots)


def test_gemini_sees_only_ordinal_candidates_and_rejects_out_of_range_choice(monkeypatch):
    monkeypatch.setenv("GEMINI_API_KEY", "fake-for-test")
    returned = {"slot": 0, "option": 0, "reason": "ENERGY"}

    class Client:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, _url, *, json, headers):
            prompt = json["contents"][0]["parts"][0]["text"]
            assert "private recipe" not in prompt
            assert "private-id" not in prompt
            assert headers["x-goog-api-key"] == "fake-for-test"

            class Response:
                def raise_for_status(self):
                    return None

                def json(self):
                    return {"candidates": [{"content": {"parts": [{"text": menu.json.dumps([returned])}]}}]}

            return Response()

    monkeypatch.setattr(menu.httpx, "AsyncClient", Client)
    slots = [{"mealType": "LUNCH", "budget": Decimal(500),
              "candidates": [{"title": "private recipe", "recipeVersionId": "private-id", "nutrients": {"energyKcal": "500"}}]}]
    decisions, metadata = asyncio.run(choose_with_gemini(slots))
    assert decisions[0][0] == 0 and metadata["status"] == "USED"
    returned["option"] = 1
    decisions, metadata = asyncio.run(choose_with_gemini(slots))
    assert not decisions and metadata["status"] == "UNAVAILABLE"


def test_gemini_preview_rechecks_updated_health_tags_before_confirmation(monkeypatch):
    monkeypatch.setenv("NUTRITION_CONDITION_RULES_JSON", json.dumps({
        "test-condition": {"source": "synthetic test only", "avoided_tags": ["test-blocked"]},
    }))
    monkeypatch.setenv("GEMINI_API_KEY", "fixture")
    version_a, version_b = str(uuid4()), str(uuid4())
    recipe_a, recipe_b = str(uuid4()), str(uuid4())
    goal_id = uuid4().hex
    day = date(2026, 12, 7)

    class Fixture:
        def __init__(self):
            self.block_both = False
            self.plan = None
            self.dishes = []

        async def fetch_one(self, sql, params):
            if "FROM profile_health" in sql:
                return {"conditions": '["test-condition"]', "avoided_tags": "[]"}
            if "FROM profiles" in sql:
                return {"allergies": "[]", "dietary_preferences": "[]"}
            if "FROM WeeklyPlans" in sql:
                return self.plan
            if "FROM PlanRequests" in sql:
                return None
            raise AssertionError(sql)

        async def fetch_all(self, sql, params):
            macros_a = dict(zip(NUTRIENTS, map(Decimal, ("200", "1", "8", "2"))))
            macros_b = dict(zip(NUTRIENTS, map(Decimal, ("200", "2", "7", "1"))))
            if sql.startswith("SELECT v.*"):
                return [
                    {"id": version_a, "recipeId": recipe_a, "title": "Allowed", "servings": Decimal(1),
                     "mealTypesJson": '["LUNCH"]', **macros_a},
                    {"id": version_b, "recipeId": recipe_b, "title": "Excluded", "servings": Decimal(1),
                     "mealTypesJson": '["LUNCH"]', **macros_b},
                ]
            if sql.startswith("SELECT i.*"):
                return [{"versionId": id_, "foodId": food_uuid(food), "normalizedQty": Decimal(100), "normalizedUnit": "g"}
                        for id_, food in ((version_a, 1), (version_b, 2))]
            if sql.startswith("SELECT f.id AS food_id"):
                return [
                    {"food_id": 1, "tags_json": '["test-blocked"]' if self.block_both else "[]", "complete": True, "is_active": True},
                    {"food_id": 2, "tags_json": '["test-blocked"]', "complete": True, "is_active": True},
                ]
            if "FROM goalversions" in sql:
                return [{"id": goal_id, "effective_date": day, "calories_target": 1800}]
            if sql.startswith("SELECT m.consumed_on"):
                return []
            if sql.startswith("SELECT i.id AS itemId"):
                return [{**row, "id": version_a, "itemId": row["id"], "recipeId": recipe_a, "fromRevision": 1,
                         "logged": False, **macros_a} for row in self.dishes]
            raise AssertionError(sql)

        async def execute(self, sql, params):
            if sql.startswith("INSERT INTO WeeklyPlans"):
                self.plan = {"id": params["id"], "revision": 1, "weekStart": params["week"], "userId": params["owner"]}
            elif sql.startswith("INSERT INTO PlanItems"):
                self.dishes.append(params)
            elif not sql.startswith("INSERT INTO PlanRequests"):
                raise AssertionError(sql)

    seen = []

    class Client:
        def __init__(self, **_kwargs):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_args):
            return None

        async def post(self, _url, *, json, headers):
            prompt = json["contents"][0]["parts"][0]["text"]
            assert "test-condition" not in prompt and "test-blocked" not in prompt
            candidates = menu.json.loads(prompt.split("\n", 1)[1])
            seen.extend(candidates)

            class Response:
                def raise_for_status(self):
                    return None

                def json(self):
                    results = [{"slot": index, "option": 100, "reason": "ENERGY"} for index in range(len(candidates))]
                    return {"candidates": [{"content": {"parts": [{"text": menu.json.dumps(results)}]}}]}

            return Response()

    monkeypatch.setattr(menu.httpx, "AsyncClient", Client)
    database = Fixture()
    app = FastAPI()
    app.include_router(weekly.router)
    app.dependency_overrides[get_db] = lambda: database
    app.dependency_overrides[current_user] = lambda: {"id": "84af7a2e2e2347228f70edbbd6545f08"}
    with TestClient(app) as client:
        preview = client.post("/api/v1/weekly-plan-previews", json={"weekStart": day.isoformat()})
        assert preview.status_code == 200
        data = preview.json()
        assert seen and data["ai"]["status"] == "UNAVAILABLE"
        assert {item["recipeVersionId"] for item in data["items"]} == {version_a}
        assert all(item["selectedBy"] == "RULE" for item in data["items"])
        for slot in seen:
            assert all(Decimal(option["nutrients"]["proteinG"]) * 200 == Decimal(option["nutrients"]["energyKcal"])
                       for option in slot["options"])
        items = [{key: item[key] for key in ("date", "mealType", "recipeVersionId", "portions")} for item in data["items"]]
        payload = {"weekStart": day.isoformat(), "sourceToken": data["sourceToken"], "items": items, "requestId": str(uuid4())}
        database.block_both = True
        rejected = client.post("/api/v1/weekly-plans", json=payload)
        assert rejected.status_code == 422
        assert database.plan is None and not database.dishes
        database.block_both = False
        confirmation = client.post("/api/v1/weekly-plans", json=payload)
        assert confirmation.status_code == 201, confirmation.text
        assert len(database.dishes) == len(items)
