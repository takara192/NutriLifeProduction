from dataclasses import dataclass, field
from decimal import Decimal, InvalidOperation
import json
import logging
import os
import unicodedata
from urllib.parse import quote

import httpx

from .common import NUTRIENTS, json_value
from .recipes import food_id

logger = logging.getLogger(__name__)
RATIONALES = {
    "ENERGY": "Năng lượng gần với ngân sách của bữa.",
    "VARIETY": "Đa dạng lựa chọn trong thực đơn.",
    "BALANCE": "Tỷ lệ các nhóm chất phù hợp với tập ứng viên của bữa.",
}


def label(value):
    return unicodedata.normalize("NFC", value).strip().casefold()


@dataclass
class Restrictions:
    avoided: set[str] = field(default_factory=set)
    preferred: set[str] = field(default_factory=set)
    limits: dict[str, Decimal] = field(default_factory=dict)
    review_required: bool = False


def apply_rule(restrictions, rule):
    if not isinstance(rule, dict) or not isinstance(rule.get("source"), str) or not rule["source"].strip():
        return False
    avoided = rule.get("avoided_tags", [])
    limits = rule.get("per_meal_max", {})
    if (not isinstance(avoided, list) or any(not isinstance(tag, str) or not label(tag) for tag in avoided)
            or not isinstance(limits, dict) or any(key not in NUTRIENTS for key in limits)
            or not (avoided or limits)):
        return False
    try:
        parsed = {key: Decimal(str(value)) for key, value in limits.items()}
        if any(not value.is_finite() or value <= 0 for value in parsed.values()):
            return False
    except InvalidOperation:
        return False
    restrictions.avoided.update(map(label, avoided))
    for key, value in parsed.items():
        restrictions.limits[key] = min(restrictions.limits.get(key, value), value)
    return True


async def profile_restrictions(db, actor, *, lock=False):
    hint = " WITH (HOLDLOCK)" if lock else ""
    params = {"user": actor["id"]}
    profile = await db.fetch_one(f"SELECT allergies,dietary_preferences FROM profiles{hint} WHERE user_id=:user", params)
    health = await db.fetch_one(f"SELECT conditions,avoided_tags FROM profile_health{hint} WHERE user_id=:user", params)
    result = Restrictions()
    if profile:
        result.avoided.update(map(label, json_value(profile["allergies"], [])))
        result.preferred.update(map(label, json_value(profile.get("dietary_preferences"), [])))
    if not health:
        return result
    result.avoided.update(map(label, json_value(health["avoided_tags"], [])))
    try:
        configured = json.loads(os.environ.get("NUTRITION_CONDITION_RULES_JSON", "{}"))
        if not isinstance(configured, dict):
            configured = {}
    except ValueError:
        configured = {}
    rules = {label(key): value for key, value in configured.items()}
    for condition in json_value(health["conditions"], []):
        if not apply_rule(result, rules.get(label(condition))):
            result.review_required = True
    return result


def permitted(item, recipe, restrictions):
    if restrictions.review_required:
        return False
    if any(item["nutrients"][key] is None or Decimal(item["nutrients"][key]) > maximum
           for key, maximum in restrictions.limits.items()):
        return False
    if not restrictions.avoided:
        return True
    return all(
        ingredient["complete"] and restrictions.avoided.isdisjoint(ingredient["tags"])
        for ingredient in recipe["safety"]
    ) and bool(recipe["safety"])


def safety_row(row, safety):
    current = safety.get(food_id(row["foodId"]))
    return {"complete": bool(current and current.get("is_active", True) and current["complete"]), "tags": (
        set(map(label, json_value(current["tags_json"], []))) if current else set()
    )}


async def choose_with_gemini(slots):
    model = os.getenv("GEMINI_MENU_MODEL") or os.getenv("GEMINI_MODEL") or "gemini-2.5-flash"
    key = os.getenv("GEMINI_API_KEY")
    if not slots:
        return {}, {"status": "SKIPPED"}
    if not key:
        return {}, {"status": "UNAVAILABLE", "model": model}
    candidates = [
        {"slot": index, "meal": slot["mealType"], "budget": str(slot["budget"]),
         "options": [{"option": position, "nutrients": choice["nutrients"]}
                     for position, choice in enumerate(slot["candidates"])]}
        for index, slot in enumerate(slots)
    ]
    instructions = (
        "Choose one provided option per slot for an informational meal planner. "
        "Options already passed backend constraints. Rank using only supplied nutrition and energy budget. "
        "Return only slot index, option index and a rationale code. Do not add options or medical statements.\n"
    )
    schema = {
        "type": "array", "items": {
            "type": "object", "properties": {
                "slot": {"type": "integer"}, "option": {"type": "integer"},
                "reason": {"type": "string", "enum": list(RATIONALES)},
            }, "required": ["slot", "option", "reason"],
        },
    }
    body = {
        "contents": [{"parts": [{"text": instructions + json.dumps(candidates, ensure_ascii=False)}]}],
        "generationConfig": {"responseMimeType": "application/json", "responseSchema": schema},
    }
    try:
        async with httpx.AsyncClient(timeout=25) as client:
            response = await client.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{quote(model, safe='')}:generateContent",
                headers={"x-goog-api-key": key}, json=body,
            )
            response.raise_for_status()
        rows = json.loads(response.json()["candidates"][0]["content"]["parts"][0]["text"])
        if not isinstance(rows, list) or len(rows) != len(slots):
            raise ValueError("Unexpected selection count")
        selected = {}
        for row in rows:
            slot, option, rationale = row["slot"], row["option"], row["reason"]
            if (type(slot) is not int or not 0 <= slot < len(slots) or slot in selected
                    or type(option) is not int or not 0 <= option < len(slots[slot]["candidates"])
                    or rationale not in RATIONALES):
                raise ValueError("Invalid candidate selection")
            selected[slot] = (option, RATIONALES[rationale])
        return selected, {"status": "USED", "model": model}
    except (httpx.HTTPError, IndexError, KeyError, TypeError, ValueError) as exc:
        logger.warning("Gemini menu selection failed (%s)", type(exc).__name__)
        return {}, {"status": "UNAVAILABLE", "model": model}
