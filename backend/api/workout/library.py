from collections import defaultdict
from typing import Annotated, Literal

from fastapi import APIRouter
from pydantic import ConfigDict, Field, StringConstraints

from ..planning.common import fail, invalid, iso, json_value, missing
from ..planning.recipes import Actor, DbDep, Payload

router = APIRouter()
Code = Annotated[str, StringConstraints(pattern=r"^[a-z][a-z0-9_]{0,63}$")]
GOALS = Literal["FAT_LOSS", "STRENGTH", "FLEXIBILITY"]
LEVELS = Literal["BEGINNER", "MEDIUM", "ADVANCED"]
CATEGORIES = ["WARMUP", "MAIN", "COOLDOWN"]
POSES = {
    "squat": {"chair", "standard", "jump"}, "push_up": {"wall", "knees", "standard", "decline"},
    "plank": {"knees", "standard"}, "lunge": {"supported", "reverse", "forward"}, "glute_bridge": {"double", "single"},
    "jumping_jack": {"step", "jump"}, "mountain_climber": {"slow", "fast"}, "crunch": {"crunch", "sit_up"},
}


class Selection(Payload):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    exerciseCode: Code
    variantCode: Code
    sets: int = Field(ge=1, le=10)
    target: int = Field(ge=1, le=300)
    restSeconds: int = Field(ge=0, le=600)


def pose_available(exercise, variant):
    return variant in POSES.get(exercise, ())


async def catalog(db, include_inactive=False):
    rows = await db.fetch_all("SELECT * FROM workout_catalog_exercises ORDER BY name,code")
    variants = defaultdict(list)
    for row in await db.fetch_all("SELECT * FROM workout_catalog_variants ORDER BY difficulty,code"):
        if row["active"] or include_inactive:
            details = json_value(row["details"])
            variants[row["exercise_code"]].append({
                **details, **{key: row[key] for key in ("code", "name", "difficulty", "measurement")},
                "active": bool(row["active"]),
                "aiAvailable": bool(details.get("aiPlanned") and pose_available(row["exercise_code"], row["code"])),
            })
    rows.sort(key=lambda row: CATEGORIES.index(row["category"]))
    return [{**{key: row[key] for key in ("code", "name", "category", "muscles", "revision")},
             "active": bool(row["active"]), "variants": variants[row["code"]]}
            for row in rows if row["active"] or include_inactive]


async def snapshots(db):
    return {(row["code"], variant["code"]): {**variant, "exerciseCode": row["code"], "exerciseName": row["name"],
                                             "category": row["category"], "muscles": row["muscles"]}
            for row in await catalog(db) for variant in row["variants"]}


def validate_target(item):
    reps = item["snapshot"]["measurement"] == "REPS"
    minimum, maximum = (1, 100) if reps else (5, 300)
    if not minimum <= item["target"] <= maximum:
        invalid(f"Mục tiêu phải trong khoảng {minimum}–{maximum}.")


def copy_selection(item, lookup):
    key = (item["exerciseCode"], item["variantCode"])
    snap = lookup.get(key)
    if snap is None:
        invalid("Bài hoặc biến thể hiện không còn sử dụng.")
    result = {**item, "snapshot": snap}
    validate_target(result)
    return result


def validate_items(items):
    order = [CATEGORIES.index(item["snapshot"]["category"]) for item in items]
    if len(items) > 32 or 1 not in order or sorted(order) != order:
        invalid("Buổi cần bài chính và theo thứ tự khởi động, bài chính, giãn cơ, tối đa 32 bài.")


def item_view(row):
    return {"exerciseCode": row["exercise_code"], "variantCode": row["variant_code"], "sets": row["sets"],
            "target": row["target"], "restSeconds": row["rest_seconds"], "snapshot": json_value(row["snapshot"])}


async def programs(db):
    rows = await db.fetch_all(
        "SELECT p.*,v.version AS draft_version,v.title AS draft_title,c.title AS current_title,"
        "CASE WHEN EXISTS (SELECT 1 FROM workout_program_sessions s JOIN workout_program_items i ON i.session_id=s.id "
        "JOIN workout_catalog_exercises e ON e.code=i.exercise_code JOIN workout_catalog_variants x "
        "ON x.exercise_code=i.exercise_code AND x.code=i.variant_code "
        "WHERE s.program_id=p.id AND s.version=p.current_version AND (e.active=0 OR x.active=0)) "
        "THEN 1 ELSE 0 END AS contains_inactive FROM workout_programs p "
        "LEFT JOIN workout_program_versions v ON v.program_id=p.id AND v.published_at IS NULL "
        "LEFT JOIN workout_program_versions c ON c.program_id=p.id AND c.version=p.current_version ORDER BY p.level,p.goal",
    )
    return [{"id": row["id"], "level": row["level"], "goal": row["goal"], "draftVersion": row["draft_version"],
             "currentVersion": row["current_version"], "title": row["draft_title"] or row["current_title"],
             "assignable": row["current_version"] is not None and not row["contains_inactive"]} for row in rows]


async def program_version(db, identifier, version):
    params = {"id": identifier, "number": version}
    row = await db.fetch_one(
        "SELECT v.*,p.level,p.goal FROM workout_program_versions v JOIN workout_programs p ON p.id=v.program_id "
        "WHERE v.program_id=:id AND v.version=:number", params,
    )
    if row is None:
        missing()
    header = {"id": row["program_id"], **{key: row[key] for key in ("version", "revision", "level", "goal", "title")},
              "publishedAt": iso(row["published_at"])}
    if not row["published_at"]:
        return {**header, "content": json_value(row["draft"])}
    sessions = await db.fetch_all("SELECT * FROM workout_program_sessions WHERE program_id=:id AND version=:number "
                                  "ORDER BY week_no,track,[position]", params)
    groups = defaultdict(list)
    for item in await db.fetch_all(
        "SELECT i.* FROM workout_program_items i JOIN workout_program_sessions s ON s.id=i.session_id "
        "WHERE s.program_id=:id AND s.version=:number ORDER BY i.[position]", params,
    ):
        groups[item["session_id"]].append(item)
    week_count = max((row["week_no"] for row in sessions), default=4)
    weeks = [{"fullBody": [], "split": []} for _ in range(week_count)]
    content = {"title": row["title"], "weeks": weeks, "assessment": None}
    for session in sessions:
        entry = {"sourceId": session["id"], "title": session["title"], "minutes": session["minutes"],
                 "full": [], "short": []}
        for item in groups[session["id"]]:
            entry[item["format"].lower()].append(item_view(item))
        if session["track"] == "ASSESSMENT":
            content["assessment"] = entry
        elif session["track"] == "MID":
            content["midAssessment"] = entry
        else:
            branch = "fullBody" if session["track"] == "FULL_BODY" else "split"
            weeks[session["week_no"] - 1][branch].append(entry)
    return {**header, "content": content}


async def assignable(db, level, goal):
    selected = next((row for row in await programs(db) if row["level"] == level and row["goal"] == goal), None)
    if not selected or not selected["assignable"]:
        fail(409, "PROGRAM_UNAVAILABLE", "Chương trình chưa sẵn sàng để gán mới.")
    return await program_version(db, selected["id"], selected["currentVersion"])


@router.get("/api/workout/library/exercises")
async def exercises(actor: Actor, db: DbDep):
    return {"data": await catalog(db)}


@router.get("/api/workout/library/exercises/{code}")
async def exercise(code: Code, actor: Actor, db: DbDep):
    row = next((item for item in await catalog(db) if item["code"] == code), None)
    if row is None:
        missing()
    return {"data": row}
