from collections import defaultdict
from datetime import date, datetime, timedelta
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Path, Query
from pydantic import Field, HttpUrl, model_validator

from ..account.admin import audit, lock_admin
from ..planning.admin import Admin
from ..planning.common import dump, fail, invalid, iso, json_value, now, stale, today, uid
from ..planning.recipes import DbDep, Payload
from .library import CATEGORIES, Code, GOALS, LEVELS, catalog, program_version, programs, snapshots
from .planning import conflict, lock_user
from .progress import test_items

router = APIRouter(prefix="/api/admin/workout")


class Media(Payload):
    source: HttpUrl
    publisher: str = Field(min_length=1, max_length=120)
    clip: str | None = Field(None, pattern=r"^[a-z][a-z0-9_-]*\.mp4$")
    video: HttpUrl | None = None
    start: int | None = Field(None, ge=0, le=7200)
    end: int | None = Field(None, ge=1, le=7200)

    @model_validator(mode="after")
    def validate_video(self):
        if self.source.scheme != "https" or (self.video and self.video.scheme != "https"):
            raise ValueError("Nguồn video phải dùng HTTPS.")
        if not self.clip and not (self.video and self.start is not None and self.end is not None and self.end > self.start):
            raise ValueError("Chọn clip hoặc đoạn video hợp lệ.")
        return self


class Variant(Payload):
    code: Code
    name: str = Field(min_length=1, max_length=120)
    active: bool
    difficulty: int = Field(ge=1, le=50)
    measurement: Literal["REPS", "SECONDS"]
    counting: Literal["TOTAL", "PER_SIDE"]
    equipment: str = Field(max_length=120)
    instructions: str = Field(min_length=1, max_length=2000)
    commonMistakes: str = Field(max_length=2000)
    tempoSeconds: int | None = Field(None, ge=1, le=30)
    met: float | None = Field(None, gt=0, le=25, allow_inf_nan=False)
    aiPlanned: bool
    aiAvailable: bool | None = None
    cameraAngle: Literal["SIDE", "FRONT"] | None = None
    media: list[Media] = Field(min_length=1, max_length=4)


class Exercise(Payload):
    code: Code
    name: str = Field(min_length=1, max_length=120)
    category: Literal["WARMUP", "MAIN", "COOLDOWN"]
    muscles: str = Field(min_length=1, max_length=200)
    active: bool
    revision: int | None = None
    variants: list[Variant] = Field(min_length=1, max_length=30)

    @model_validator(mode="after")
    def validate_variants(self):
        if len({row.code for row in self.variants}) != len(self.variants) or len({row.difficulty for row in self.variants}) != len(self.variants):
            raise ValueError("Mã và bậc độ khó của các biến thể phải khác nhau.")
        for row in self.variants:
            if row.aiPlanned and (self.category != "MAIN" or row.cameraAngle is None):
                raise ValueError("Chỉ bài chính dùng AI và cần góc máy.")
            if row.measurement == "REPS" and row.tempoSeconds is None:
                raise ValueError("Bài tính lần cần nhịp mẫu.")
        if self.active and not any(row.active for row in self.variants):
            raise ValueError("Bài đang dùng cần ít nhất một biến thể đang dùng.")
        return self


class Reason(Payload):
    reason: str = Field(min_length=5, max_length=500)


class ExerciseChange(Reason):
    exercise: Exercise
    revision: int | None = Field(None, ge=1)


class Entry(Payload):
    exerciseCode: Code
    variantCode: Code
    sets: int = Field(ge=1, le=20)
    target: int = Field(ge=1, le=1800)
    restSeconds: int = Field(ge=0, le=600)
    snapshot: dict | None = None


class Session(Payload):
    title: str = Field(min_length=1, max_length=120)
    minutes: int = Field(ge=1, le=120)
    full: list[Entry] = Field(max_length=32)
    short: list[Entry] = Field(max_length=32)
    sourceId: UUID | None = None


class Week(Payload):
    fullBody: list[Session] = Field(max_length=3)
    split: list[Session] = Field(max_length=5)


class Content(Payload):
    title: str = Field(min_length=1, max_length=120)
    weeks: list[Week] = Field(max_length=4)
    assessment: Session | None = None


class CreateDraft(Reason):
    level: LEVELS
    goal: GOALS


class Publish(Reason):
    revision: int = Field(ge=1)


class ChangeDraft(Publish):
    content: Content


def submitted_content(content):
    value = content.model_dump(mode="json", exclude_none=True)
    for row in [entry for week in value["weeks"] for group in week.values() for entry in group] + (
        [value["assessment"]] if value.get("assessment") else []
    ):
        row.pop("sourceId", None)
        for item in row["full"] + row["short"]:
            item.pop("snapshot", None)
    value.setdefault("assessment", None)
    return value


@router.get("/exercises")
async def list_exercises(actor: Admin, db: DbDep):
    return {"data": await catalog(db, include_inactive=True)}


async def save_exercise(db, actor, payload, identifier=None):
    actor_id = await lock_admin(db, actor)
    await lock_user(db, "workout-content")
    value = payload.exercise
    if identifier and identifier != value.code:
        invalid("Mã bài đã tạo được giữ cố định.")
    current = await db.fetch_one("SELECT revision FROM workout_catalog_exercises WHERE code=:code", {"code": value.code})
    if not identifier and current:
        conflict("Mã bài tập đã tồn tại.")
    if identifier and (not current or current["revision"] != payload.revision):
        conflict()
    revision = current["revision"] + 1 if current else 1
    params = {**value.model_dump(exclude={"variants", "revision"}), "revision": revision}
    if current:
        await db.execute("UPDATE workout_catalog_exercises SET name=:name,category=:category,muscles=:muscles,active=:active,"
                         "revision=:revision WHERE code=:code", params)
    else:
        await db.execute("INSERT INTO workout_catalog_exercises (code,name,category,muscles,active,revision) "
                         "VALUES (:code,:name,:category,:muscles,:active,:revision)", params)
    previous = {row["code"]: row["measurement"] for row in await db.fetch_all(
        "SELECT code,measurement FROM workout_catalog_variants WHERE exercise_code=:code", {"code": value.code},
    )}
    if previous.keys() - {variant.code for variant in value.variants}:
        invalid("Hãy giữ biến thể đã lưu và tắt trạng thái nếu ngừng dùng.")
    for variant in value.variants:
        details = variant.model_dump(mode="json", exclude={"code", "measurement", "name", "difficulty", "active", "aiAvailable"})
        params = {"exercise": value.code, "code": variant.code, "name": variant.name, "active": variant.active,
                  "measurement": variant.measurement, "difficulty": variant.difficulty, "details": dump(details)}
        if variant.code in previous:
            if previous[variant.code] != variant.measurement and await db.fetch_one(
                "SELECT TOP (1) session_id FROM workout_program_items WHERE exercise_code=:exercise AND variant_code=:code", params,
            ):
                invalid("Đơn vị đã được công bố. Hãy tạo biến thể mới.")
            await db.execute(
                "UPDATE workout_catalog_variants SET name=:name,active=:active,measurement=:measurement,difficulty=:difficulty,"
                "details=:details WHERE exercise_code=:exercise AND code=:code", params,
            )
        else:
            await db.execute(
                "INSERT INTO workout_catalog_variants (exercise_code,code,name,active,measurement,difficulty,details) "
                "VALUES (:exercise,:code,:name,:active,:measurement,:difficulty,:details)", params,
            )
    await audit(db, actor_id, "workout.exercise.update" if identifier else "workout.exercise.create", value.code,
                {"reason": payload.reason, "revision": revision})
    return {"data": next(row for row in await catalog(db, include_inactive=True) if row["code"] == value.code)}


@router.post("/exercises", status_code=201)
async def create_exercise(payload: ExerciseChange, actor: Admin, db: DbDep):
    return await save_exercise(db, actor, payload)


@router.put("/exercises/{identifier}")
async def update_exercise(identifier: Code, payload: ExerciseChange, actor: Admin, db: DbDep):
    return await save_exercise(db, actor, payload, identifier)


@router.get("/programs")
async def list_programs(actor: Admin, db: DbDep):
    return {"data": await programs(db)}


@router.post("/programs/draft", status_code=201)
async def open_draft(payload: CreateDraft, actor: Admin, db: DbDep):
    actor_id = await lock_admin(db, actor)
    await lock_user(db, "workout-content")
    pair = {"level": payload.level, "goal": payload.goal}
    row = await db.fetch_one("SELECT id,current_version FROM workout_programs WHERE level=:level AND goal=:goal", pair)
    if not row:
        row = {"id": str(uuid4()), "current_version": None}
        await db.execute("INSERT INTO workout_programs (id,level,goal) VALUES (:id,:level,:goal)", {**pair, **row})
    identifier, active = uid(row["id"]), row["current_version"] or 0
    number = active + 1
    key = {"id": identifier, "version": number}
    if not await db.fetch_one("SELECT revision FROM workout_program_versions WHERE program_id=:id AND version=:version", key):
        if active:
            previous = await program_version(db, identifier, active)
            content = submitted_content(Content.model_validate(previous["content"]))
        else:
            content = {"title": "Chương trình mới", "weeks": [{"fullBody": [], "split": []} for _ in range(4)],
                       "assessment": None}
        await db.execute("INSERT INTO workout_program_versions (program_id,version,revision,title,editor_id,draft) "
                         "VALUES (:id,:version,1,:title,:actor,:draft)",
                         {**key, "title": content["title"], "actor": actor_id, "draft": dump(content)})
    result = await program_version(db, identifier, number)
    await audit(db, actor_id, "workout.program.open_draft", identifier,
                {"reason": payload.reason, "version": number, "revision": result["revision"]})
    return {"data": result}


@router.get("/programs/{identifier}/versions/{number}")
async def get_version(identifier: UUID, actor: Admin, db: DbDep, number: int = Path(ge=1)):
    return {"data": await program_version(db, str(identifier), number)}


async def editable_draft(db, actor, identifier, number, revision):
    actor_id = await lock_admin(db, actor)
    await lock_user(db, "workout-content")
    current = await program_version(db, identifier, number)
    if current["revision"] != revision or current["publishedAt"]:
        stale(current["revision"])
    return actor_id, current


@router.put("/programs/{identifier}/versions/{number}")
async def edit_draft(identifier: UUID, payload: ChangeDraft, actor: Admin, db: DbDep, number: int = Path(ge=1)):
    key = str(identifier)
    actor_id, _ = await editable_draft(db, actor, key, number, payload.revision)
    content = submitted_content(payload.content)
    await db.execute("UPDATE workout_program_versions SET title=:title,draft=:draft,revision=revision+1,editor_id=:actor "
                     "WHERE program_id=:id AND version=:version",
                     {"id": key, "version": number, "title": content["title"], "draft": dump(content), "actor": actor_id})
    result = await program_version(db, key, number)
    await audit(db, actor_id, "workout.program.update", key,
                {"reason": payload.reason, "version": number, "revision": result["revision"]})
    return {"data": result}


def materialize_session(value, lookup, assessment=False):
    if not value:
        invalid("Cần soạn buổi kiểm tra.")
    result = {**value, "full": [], "short": []}
    for branch in ("full",) if assessment else ("full", "short"):
        order = []
        for item in value[branch]:
            snap = lookup.get((item["exerciseCode"], item["variantCode"]))
            if not snap or snap["measurement"] == "REPS" and item["target"] > 300:
                invalid("Biến thể không còn sử dụng hoặc chỉ tiêu không phù hợp.")
            if assessment and snap["category"] == "MAIN" and not snap["aiAvailable"]:
                invalid("Bài chính trong buổi kiểm tra cần hỗ trợ phân tích bằng camera.")
            result[branch].append({**item, "snapshot": snap})
            order.append(CATEGORIES.index(snap["category"]))
        if order != sorted(order) or set(order) != {0, 1, 2}:
            invalid("Buổi cần đủ bài theo thứ tự khởi động, bài chính, giãn cơ.")
    return result


async def save_template_session(db, key, week, track, position, value):
    identifier = str(uuid4())
    await db.execute(
        "INSERT INTO workout_program_sessions (id,program_id,version,week_no,track,[position],title,minutes) "
        "VALUES (:session,:id,:version,:week,:track,:position,:title,:minutes)",
        {**key, "session": identifier, "week": week, "track": track, "position": position,
         "title": value["title"], "minutes": value["minutes"]},
    )
    for branch in ("full", "short"):
        for index, item in enumerate(value[branch], start=1):
            await db.execute("INSERT INTO workout_program_items (session_id,format,[position],exercise_code,variant_code,sets,"
                             "target,rest_seconds,snapshot) VALUES (:id,:format,:position,:exerciseCode,:variantCode,:sets,"
                             ":target,:restSeconds,:snapshot)",
                             {**item, "id": identifier, "format": branch.upper(), "position": index, "snapshot": dump(item["snapshot"])})


@router.post("/programs/{identifier}/versions/{number}/publish")
async def publish(identifier: UUID, payload: Publish, actor: Admin, db: DbDep, number: int = Path(ge=1)):
    key = {"id": str(identifier), "version": number}
    actor_id, current = await editable_draft(db, actor, key["id"], number, payload.revision)
    content = current["content"]
    if len(content["weeks"]) != 4:
        invalid("Chương trình cần đủ bốn tuần.")
    lookup = await snapshots(db)
    for week_number, week in enumerate(content["weeks"], start=1):
        await db.execute("INSERT INTO workout_program_weeks (program_id,version,week_no) VALUES (:id,:version,:week)",
                         {**key, "week": week_number})
        for branch, track, count in (("fullBody", "FULL_BODY", 3), ("split", "SPLIT", 5)):
            if len(week[branch]) != count - int(week_number == 4):
                invalid(f"Tuần {week_number} chưa đủ buổi thường cho nhóm lịch.")
            for position, value in enumerate(week[branch], start=1):
                await save_template_session(db, key, week_number, track, position, materialize_session(value, lookup))
    await save_template_session(db, key, 4, "ASSESSMENT", 1, materialize_session(content["assessment"], lookup, True))
    await db.execute("UPDATE workout_program_versions SET draft=NULL,published_at=:at,revision=revision+1,editor_id=:editor "
                     "WHERE program_id=:id AND version=:version", {**key, "editor": actor_id, "at": now()})
    await db.execute("UPDATE workout_programs SET current_version=:version WHERE id=:id", key)
    result = await program_version(db, key["id"], number)
    await audit(db, actor_id, "workout.program.publish", key["id"],
                {"reason": payload.reason, "version": number, "revision": result["revision"]})
    return {"data": result}


@router.get("/statistics")
async def statistics(actor: Admin, db: DbDep, to: date | None = None, from_: date | None = Query(None, alias="from")):
    end, first = to or today(), from_ or today() - timedelta(days=29)
    if not first <= end <= first + timedelta(days=366):
        invalid("Chọn khoảng tối đa một năm.")
    params = {"from": first, "to": end, "first": datetime.combine(first, datetime.min.time()) - timedelta(hours=7),
              "last": datetime.combine(end + timedelta(days=1), datetime.min.time()) - timedelta(hours=7)}
    runs = await db.fetch_all("SELECT id,user_id,snapshot,state FROM workout_runs WHERE status IN ('COMPLETED','PARTIAL') "
                              "AND deleted_at IS NULL AND started_on BETWEEN :from AND :to", params)
    exercises, modes = {}, {}
    for run in runs:
        for step, result in zip(json_value(run["snapshot"])["steps"], json_value(run["state"])["results"]):
            mode = result["mode"]
            if mode == "SKIPPED":
                continue
            snapshot, exercise = step["snapshot"], step["exerciseCode"]
            key = f"{exercise}/{step['variantCode']}/{mode}"
            row = exercises.setdefault(key, {"code": key, "name": snapshot["exerciseName"], "variant": snapshot["name"],
                                             "mode": mode, "users": set(), "runs": set(), "total": 0})
            row["users"].add(run["user_id"])
            row["runs"].add(run["id"])
            row["total"] += 1
            if snapshot["category"] == "MAIN":
                tally = modes.setdefault(exercise, {"name": snapshot["exerciseName"], "users": defaultdict(set),
                                                    "count": defaultdict(int)})
                tally["users"][mode].add(run["user_id"])
                tally["count"][mode] += 1
    summary = [{**{key: row[key] for key in ("code", "name", "variant", "mode")},
                "people": len(row["users"]) if len(row["users"]) >= 3 else None,
                "sessions": len(row["runs"]) if len(row["users"]) >= 3 else None,
                "sets": row["total"] if len(row["users"]) >= 3 else None} for row in exercises.values()]
    shares = []
    for exercise, row in modes.items():
        cohorts = [len(row["users"][mode]) for mode in ("AI", "NORMAL")]
        shares.append({"exercise": exercise, "name": row["name"],
                       "ratio": row["count"]["AI"] / sum(row["count"].values())
                       if max(cohorts) >= 3 and all(count == 0 or count >= 3 for count in cohorts) else None})
    plans = await db.fetch_all(
        "SELECT p.id,p.user_id,p.status,p.program_id,p.program_version,v.title FROM workout_plans p "
        "JOIN workout_program_versions v ON v.program_id=p.program_id AND v.version=p.program_version "
        "WHERE p.status='ACTIVE' OR (p.ended_at>=:first AND p.ended_at<:last)", params,
    )
    test_runs = await db.fetch_all(
        "SELECT s.plan_id,r.snapshot,r.state FROM workout_runs r JOIN workout_plan_sessions s ON s.id=r.plan_session_id "
        "JOIN workout_plans p ON p.id=s.plan_id WHERE p.status='COMPLETED' AND p.ended_at>=:first AND p.ended_at<:last "
        "AND r.deleted_at IS NULL AND s.test_kind='FINAL' AND r.status IN ('COMPLETED','PARTIAL')", params,
    )
    tests = defaultdict(list)
    for run in test_runs:
        tests[uid(run["plan_id"])].append(test_items({"snapshot": json_value(run["snapshot"]), "state": json_value(run["state"])}))
    groups = defaultdict(list)
    for plan in plans:
        groups[f"{uid(plan['program_id'])}/{plan['program_version']}"].append(plan)
    program_stats = []
    for code, group in groups.items():
        completed = [row for row in group if row["status"] == "COMPLETED"]
        ended = [row for row in group if row["status"] != "ACTIVE"]
        active_people = {row["user_id"] for row in group if row["status"] == "ACTIVE"}
        ended_people = {row["user_id"] for row in ended}
        completed_people = {row["user_id"] for row in completed}
        passed = 0
        for row in completed:
            attempts = tests[uid(row["id"])]
            if attempts and attempts[0] and all(any(
                entry["key"] == item["key"] and entry["measured"] is not None and entry["measured"] >= item["target"]
                for attempt in attempts for entry in attempt
            ) for item in attempts[0]):
                passed += 1
        hidden = len({row["user_id"] for row in group}) < 3
        program_stats.append({"code": code, "title": group[0]["title"], "version": group[0]["program_version"],
                              "hidden": hidden, "active": None if hidden or 0 < len(active_people) < 3 else
                              sum(row["status"] == "ACTIVE" for row in group),
                              "completion": len(completed) / len(ended) if len(ended_people) >= 3 else None,
                              "assessment": passed / len(completed) if len(completed_people) >= 3 else None})
    return {"data": {"from": iso(first), "to": iso(end), "exercises": sorted(summary, key=lambda row: -(row["sessions"] or 0)),
                     "aiUsage": shares, "programs": program_stats}}
