from decimal import Decimal
import json

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from ..account import current_user
from ..db import get_db
from . import router
from . import analysis
from .catalog import nutrients_for
from .diary import summarize


def test_snapshot_macros_come_from_catalog_and_use_half_up_rounding():
    source = {"calories": Decimal("160.5"), "protein": Decimal("12.1"),
              "carbs": Decimal("4.9"), "fat": Decimal("8.0")}
    assert nutrients_for(source, Decimal("50")) == {
        "calories": Decimal("80.3"), "protein": Decimal("6.1"), "carbs": Decimal("2.5"), "fat": Decimal("4.0"),
    }


def test_daily_totals_consume_all_nutrient_columns_from_generator():
    snapshot = {"calories": Decimal("80.3"), "protein": Decimal("6.1"), "carbs": Decimal("2.5"), "fat": Decimal("4.0")}
    assert summarize(item for item in (snapshot, snapshot)) == {
        "calories": Decimal("160.6"), "protein": Decimal("12.2"), "carbs": Decimal("5.0"), "fat": Decimal("8.0"),
    }


class NutritionDb:
    row = {"id": 10, "name": "Cơm trắng", "category": "Tinh bột", "calories": Decimal("130.0"),
           "protein": Decimal("2.7"), "carbs": Decimal("28.2"), "fat": Decimal("0.3"), "owner_id": None}

    def __init__(self):
        self.draft = {}
        self.analysis = {}

    async def fetch_all(self, statement, params):
        assert "foods" in statement
        assert params["owner"] == "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        return [self.row]

    async def execute(self, statement, params):
        if "INSERT INTO meal_analyses" in statement:
            self.analysis = {**params}
        elif "INSERT INTO meal_drafts" in statement:
            self.draft = {
                "id": params["draft"], "analysis_id": params["analysis"], "status": "needs_review",
                "meal_name": params["meal"], "note": params["note"], "items": params["items"],
                "created_at": params["time"], "confirmed_at": None,
            }
        return 1

    async def fetch_one(self, statement, params):
        assert params["owner"] == "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
        if "meal_drafts" in statement and params["id"] == self.draft.get("id"):
            return self.draft
        return None


@pytest.fixture
def app_and_db():
    app = FastAPI()
    app.include_router(router)
    db = NutritionDb()
    app.dependency_overrides[current_user] = lambda: {"id": "a" * 32, "role": "member"}
    app.dependency_overrides[get_db] = lambda: db
    return app, db


def test_gemini_image_creates_owner_draft_with_catalog_macros(monkeypatch, app_and_db):
    app, db = app_and_db

    async def model(description, image, mime):
        assert mime == "image/jpeg"
        assert image.startswith(b"\xff\xd8\xff")
        assert description == "Bữa cơm"
        return analysis.Detection.model_validate(
            {"meal_name": "Bữa ăn", "note": "Khẩu phần ước tính.",
             "items": [{"name": "cơm trắng", "estimated_grams": 150, "confidence": 0.72}]},
        )

    monkeypatch.setattr(analysis, "request_gemini", model)
    response = TestClient(app).post("/api/meal-analyses", data={"description": "Bữa cơm"},
                                    files={"image": ("photo.jpg", b"\xff\xd8\xffdata", "image/jpeg")})
    assert response.status_code == 201, response.text
    response_draft = response.json()["data"]["draft"]
    assert response_draft["status"] == "needs_review"
    assert response_draft["items"][0]["nutrition"]["calories"] == 195
    assert json.loads(db.draft["items"])[0]["foodId"] == 10
    assert "owner" not in response_draft


def test_invalid_image_is_rejected_before_model_call(app_and_db):
    app, _ = app_and_db
    response = TestClient(app).post("/api/meal-analyses", files={"image": ("photo.png", b"invalid", "image/png")})
    assert response.status_code == 415
