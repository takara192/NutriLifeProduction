import base64
from datetime import UTC, datetime
from decimal import Decimal
import os
import re
import unicodedata
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field

from ..account import current_user, owner_uuid
from ..account.common import dump_json, load_json
from ..db import Db, get_db
from .catalog import NUTRIENTS, catalog, nutrients_for, public_food, quantity, rounded, selected_foods, success

router = APIRouter(prefix="/api/meal-analyses", tags=["nutrition"])
IMAGE_LIMIT = 8 * 1024 * 1024
PROMPT = (
    "Nhận diện các món ăn nhìn thấy hoặc được mô tả và ước tính khối lượng khẩu phần theo gam. "
    "Liệt kê riêng từng món, mức tự tin và giới hạn của kết quả trong note. "
    "Nếu không đủ thông tin để nhận ra món nào, trả items rỗng. "
    "Không suy đoán lượng người dùng đã ăn và không khẳng định giá trị dinh dưỡng chính xác."
)


class DetectedFood(BaseModel):
    name: str = Field(min_length=1, max_length=100)
    estimated_grams: float = Field(ge=0.1, le=10000, allow_inf_nan=False)
    confidence: float = Field(ge=0, le=1, allow_inf_nan=False)


class Detection(BaseModel):
    meal_name: str = Field(max_length=120)
    items: list[DetectedFood] = Field(max_length=20)
    note: str = Field(max_length=400)


def detect_mime(data: bytes) -> str | None:
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data.startswith(b"RIFF") and data[8:12] == b"WEBP":
        return "image/webp"
    return None


async def request_gemini(description: str, image: bytes | None, mime: str | None) -> Detection:
    key = os.getenv("GEMINI_API_KEY", "").strip()
    if not key:
        raise HTTPException(503, {"code": "AI_NOT_CONFIGURED", "message": "Chưa cấu hình Gemini."})
    model = os.getenv("GEMINI_MODEL", "gemini-3.1-flash-lite").strip()
    models = [model, *(part.strip() for part in os.getenv("GEMINI_FALLBACK_MODELS", "").split(","))]
    models = list(dict.fromkeys(name for name in models if re.fullmatch(r"gemini-[0-9A-Za-z._-]+", name)))[:3]
    if not models:
        raise HTTPException(503, {"code": "AI_NOT_CONFIGURED", "message": "Mô hình Gemini chưa được cấu hình hợp lệ."})
    parts = [{"text": PROMPT}]
    if description:
        parts.append({"text": "Mô tả của người dùng: " + description})
    if image:
        parts.append({"inlineData": {"mimeType": mime, "data": base64.b64encode(image).decode("ascii")}})
    request = {"contents": [{"role": "user", "parts": parts}], "generationConfig": {
        "responseMimeType": "application/json", "responseJsonSchema": Detection.model_json_schema(), "temperature": 0.2,
    }}
    async with httpx.AsyncClient(timeout=90) as client:
        for index, name in enumerate(models):
            try:
                response = await client.post(
                    f"https://generativelanguage.googleapis.com/v1beta/models/{name}:generateContent",
                    headers={"x-goog-api-key": key}, json=request,
                )
            except httpx.RequestError:
                raise HTTPException(502, {"code": "AI_PROVIDER_ERROR", "message": "Chưa kết nối được Gemini."}) from None
            if response.status_code in (404, 429, 503) and index + 1 < len(models):
                continue
            if not response.is_success:
                status = 429 if response.status_code == 429 else 503 if response.status_code in (401, 403, 503) else 502
                raise HTTPException(status, {"code": "AI_PROVIDER_ERROR",
                                              "message": "Dịch vụ nhận diện đang bận hoặc chưa được cấu hình hợp lệ."})
            try:
                candidates = response.json()["candidates"]
                result = "".join(part["text"] for part in candidates[0]["content"]["parts"]
                                 if "text" in part and not part.get("thought"))
                return Detection.model_validate_json(result)
            except (KeyError, IndexError, TypeError, ValueError):
                raise HTTPException(502, {"code": "AI_INVALID_RESPONSE",
                                           "message": "Không đọc được kết quả nhận diện."}) from None
    raise HTTPException(503, "Gemini chưa sẵn sàng.")


def normalized_name(value: str) -> str:
    unaccented = "".join(c for c in unicodedata.normalize("NFD", value.lower().replace("đ", "d"))
                         if unicodedata.category(c) != "Mn")
    return " ".join(re.findall(r"[a-z0-9]+", unaccented))


def similarity(left: str, right: str) -> float:
    if not left or not right:
        return 0
    if left == right:
        return 1
    if left in right or right in left:
        return 0.85
    a, b = set(left.split()), set(right.split())
    return len(a & b) / max(len(a), len(b))


def candidates(name, foods):
    normalized = normalized_name(name)
    matches = [(similarity(normalized, normalized_name(food["name"])), food) for food in foods]
    return sorted(matches, key=lambda item: (-item[0], item[1]["id"]))[:5]


def food_for_json(food):
    visible = public_food(food)
    return {**visible, **{key: float(visible[key]) for key in NUTRIENTS}}


def hydrate(item, food, alternatives):
    return {
        **item, "foodId": food["id"] if food else None, "food": food_for_json(food) if food else None,
        "alternatives": [{**food_for_json(option), "score": round(score * 100)} for score, option in alternatives],
        "needsReview": not food or item["confidence"] < 0.65,
        "nutrition": {key: float(value) for key, value in nutrients_for(food, Decimal(str(item["grams"]))).items()}
                     if food else None,
    }


def visible_draft(row):
    return {
        "id": row["id"], "analysisId": row["analysis_id"], "status": row["status"],
        "mealName": row["meal_name"], "note": row["note"], "items": load_json(row["items"], []),
        "createdAt": row["created_at"], **({"confirmedAt": row["confirmed_at"]} if row["confirmed_at"] else {}),
    }


async def draft_by_id(db, draft_id, owner, write=False):
    table = "meal_drafts WITH (UPDLOCK, HOLDLOCK)" if write else "meal_drafts"
    row = await db.fetch_one(f"SELECT * FROM {table} WHERE id = :id AND owner_id = :owner",
                             {"id": draft_id, "owner": owner})
    if not row:
        raise HTTPException(404, "Không tìm thấy bản nháp.")
    return row


@router.post("", status_code=201)
async def analyze(description: str = Form(default=""), image: UploadFile | None = File(default=None),
                  user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    description = description.strip()
    if not image and not description:
        raise HTTPException(400, {"code": "INPUT_REQUIRED", "message": "Hãy chọn ảnh hoặc nhập mô tả món ăn."})
    if len(description) > 500:
        raise HTTPException(400, "Mô tả tối đa 500 ký tự.")
    data, mime = None, None
    if image:
        try:
            data = await image.read(IMAGE_LIMIT + 1)
        finally:
            await image.close()
        if len(data) > IMAGE_LIMIT:
            raise HTTPException(413, "Ảnh vượt quá 8 MB.")
        mime = detect_mime(data)
        if mime is None or mime != image.content_type:
            raise HTTPException(415, "Tệp không phải ảnh JPG, PNG hoặc WebP hợp lệ.")
    found = await request_gemini(description, data, mime)
    if not found.items:
        raise HTTPException(422, {"code": "NO_FOOD_DETECTED", "message": "Chưa nhận diện được món. Hãy thử ảnh khác."})
    owner = owner_uuid(user["id"])
    foods = await catalog(db, owner, include_servings=False, all_matches=True)
    items = []
    for entry in found.items:
        name = entry.name.strip()
        if not name:
            raise HTTPException(502, {"code": "AI_INVALID_ITEM", "message": "Kết quả nhận diện có tên món không hợp lệ."})
        matches = candidates(name, foods)
        best = matches[0][1] if matches and matches[0][0] >= 0.3 else None
        items.append(hydrate({"id": str(uuid4()), "name": name,
                              "grams": float(rounded(entry.estimated_grams)), "confidence": entry.confidence}, best, matches))
    analysis_id, draft_id = str(uuid4()), str(uuid4())
    values = {"analysis": analysis_id, "draft": draft_id, "owner": owner,
              "meal": found.meal_name.strip() or "Bữa ăn của bạn",
              "note": found.note.strip() or "Kết quả nhận diện là ước tính.",
              "time": datetime.now(UTC).replace(tzinfo=None)}
    await db.execute(
        "INSERT INTO meal_analyses (id, draft_id, owner_id, status, meal_name, note, created_at) "
        "VALUES (:analysis, :draft, :owner, 'completed', :meal, :note, :time)", values,
    )
    await db.execute(
        "INSERT INTO meal_drafts (id, analysis_id, owner_id, status, meal_name, note, items, created_at) "
        "VALUES (:draft, :analysis, :owner, 'needs_review', :meal, :note, :items, :time)",
        {**values, "items": dump_json(items)},
    )
    analysis = {"id": analysis_id, "status": "completed", "mealName": values["meal"],
                "note": values["note"], "createdAt": values["time"].replace(tzinfo=UTC)}
    return success({"analysis": analysis, "draft": visible_draft(await draft_by_id(db, draft_id, owner))})


@router.get("/draft-foods/search")
async def search_food(q: str = "", user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    return success(await catalog(db, owner_uuid(user["id"]), query=q))


@router.get("/{analysis_id}")
async def get_analysis(analysis_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = owner_uuid(user["id"])
    row = await db.fetch_one("SELECT * FROM meal_analyses WHERE id = :id AND owner_id = :owner",
                             {"id": analysis_id, "owner": owner})
    if row is None:
        raise HTTPException(404, "Không tìm thấy kết quả nhận diện.")
    return success({
        "id": row["id"], "status": row["status"], "mealName": row["meal_name"],
        "note": row["note"], "createdAt": row["created_at"], "draftId": row["draft_id"],
        "draft": visible_draft(await draft_by_id(db, row["draft_id"], owner)),
    })


@router.patch("/drafts/{draft_id}")
async def update_draft(draft_id: str, body: dict, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    updates = body.get("items")
    if not isinstance(updates, list) or len(updates) > 20 or not all(isinstance(item, dict) for item in updates):
        raise HTTPException(400, "Danh sách món không hợp lệ.")
    owner = owner_uuid(user["id"])
    row = await draft_by_id(db, draft_id, owner, write=True)
    if row["status"] == "confirmed":
        raise HTTPException(409, "Bản nháp đã được xác nhận.")
    original = {item["id"]: item for item in load_json(row["items"], [])}
    foods = await catalog(db, owner, include_servings=False, all_matches=True)
    food_by_id = {str(food["id"]): food for food in foods}
    items, ids = [], set()
    for update in updates:
        item_id = update.get("id") or str(uuid4())
        if not isinstance(item_id, str) or len(item_id) > 80 or item_id in ids:
            raise HTTPException(400, "Mã món trong bản nháp bị trùng hoặc không hợp lệ.")
        ids.add(item_id)
        old = original.get(item_id, {})
        name = update.get("name", old.get("name"))
        if not isinstance(name, str) or not name.strip():
            raise HTTPException(400, "Tên món và khối lượng phải hợp lệ.")
        grams = rounded(quantity(update.get("grams"), 10000, "Tên món và khối lượng phải hợp lệ."))
        food_id = update.get("foodId")
        food = food_by_id.get(str(food_id)) if food_id is not None else None
        if food_id is not None and not food:
            raise HTTPException(404, "Không tìm thấy món trong danh mục của tài khoản.")
        item = {"id": item_id, "name": name.strip()[:100], "grams": float(grams),
                "confidence": old.get("confidence", 0)}
        items.append(hydrate(item, food, candidates(item["name"], foods)))
    status = "ready" if items and all(item["foodId"] is not None for item in items) else "needs_review"
    await db.execute("UPDATE meal_drafts SET items = :items, status = :status WHERE id = :id AND owner_id = :owner",
                     {"id": draft_id, "owner": owner, "items": dump_json(items), "status": status})
    return success(visible_draft({**row, "items": items, "status": status}))


@router.post("/drafts/{draft_id}/confirm")
async def confirm_draft(draft_id: str, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = owner_uuid(user["id"])
    row = await draft_by_id(db, draft_id, owner, write=True)
    if row["status"] == "confirmed":
        return success(visible_draft(row))
    items = load_json(row["items"], [])
    if not items:
        raise HTTPException(422, "Bản nháp cần có ít nhất một món để duyệt.")
    foods = await selected_foods(db, owner, [item["foodId"] for item in items])
    if any(str(item["foodId"]) not in foods for item in items):
        raise HTTPException(422, "Hãy đối chiếu tất cả món với danh mục trước khi duyệt.")
    refreshed = []
    for item in items:
        updated = hydrate(item, foods[str(item["foodId"])], [])
        refreshed.append({**updated, "alternatives": item.get("alternatives", [])})
    time = datetime.now(UTC).replace(tzinfo=None)
    await db.execute(
        "UPDATE meal_drafts SET items = :items, status = 'confirmed', confirmed_at = :time "
        "WHERE id = :id AND owner_id = :owner",
        {"id": draft_id, "owner": owner, "time": time, "items": dump_json(refreshed)},
    )
    return success(visible_draft({**row, "status": "confirmed", "confirmed_at": time, "items": refreshed}))
