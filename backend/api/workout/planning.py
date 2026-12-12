from collections import defaultdict
from copy import deepcopy
from datetime import date, timedelta
import hashlib
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Query, Response
from pydantic import ConfigDict, Field, model_validator

from ..planning.common import digest, dump, fail, invalid, iso, json_value, missing, monday, now, stale, today, uid
from ..planning.recipes import Actor, DbDep, Payload
from .library import CATEGORIES, Code, GOALS, LEVELS, Selection, assignable, copy_selection, item_view, snapshots, validate_items, validate_target

router = APIRouter()
WEEKDAYS = ("MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN")
Weekday = Literal["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]
Length = Literal["SHORT", "FULL", "LONG"]


class Settings(Payload):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    level: LEVELS
    goal: GOALS
    sessionsPerWeek: int = Field(ge=2, le=5)
    trainingDays: list[Weekday] = Field(min_length=2, max_length=5)
    reminderTime: str | None = Field(None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    length: Length
    weightKg: float | None = Field(None, gt=0, le=700, allow_inf_nan=False)
    healthAccepted: bool

    @model_validator(mode="after")
    def check_days(self):
        if len(self.trainingDays) != self.sessionsPerWeek or len(set(self.trainingDays)) != self.sessionsPerWeek:
            raise ValueError("Số ngày tập phải bằng số buổi mỗi tuần.")
        if self.level == "BEGINNER" and self.sessionsPerWeek > 4:
            raise ValueError("Beginner chọn từ 2 đến 4 buổi mỗi tuần.")
        return self


class Reference(Payload):
    model_config = ConfigDict(extra="ignore", str_strip_whitespace=True)

    id: UUID
    version: int = Field(ge=1)


class Edit(Payload):
    type: Literal["add", "replace", "values", "remove", "move", "restore"]
    sequence: int | None = Field(None, ge=1, le=100)
    format: Literal["full", "short"] | None = None
    itemKey: str | None = Field(None, min_length=1, max_length=36)
    scope: Literal["ONE", "REMAINING"] = "ONE"
    to: int | None = Field(None, ge=0, le=31)
    exerciseCode: Code | None = None
    variantCode: Code | None = None
    sets: int | None = Field(None, ge=1, le=10)
    target: int | None = Field(None, ge=1, le=300)
    restSeconds: int | None = Field(None, ge=0, le=300)

    @model_validator(mode="after")
    def check_fields(self):
        if self.type == "restore":
            return self
        extra = {"add": ("exerciseCode", "variantCode", "sets", "target", "restSeconds"),
                 "replace": ("exerciseCode", "variantCode"), "values": ("sets", "target", "restSeconds"),
                 "move": ("to",), "remove": ()}
        if any(getattr(self, field) is None for field in ("sequence", "format", "itemKey", *extra[self.type])):
            raise ValueError("Thiếu thông tin chỉnh sửa buổi tập.")
        return self


class Preview(Payload):
    settings: Settings
    edits: list[Edit] = Field(default_factory=list, max_length=180)
    program: Reference | None = None


class Start(Preview):
    program: Reference
    replacing: Reference | None
    profileVersion: int | None = Field(ge=1)
    confirmReplace: bool
    requestId: UUID


class Update(Payload):
    version: int = Field(ge=1)
    edits: list[Edit] = Field(min_length=1, max_length=180)


class Profile(Payload):
    version: int = Field(ge=1)
    settings: Settings


class Custom(Payload):
    name: str = Field(min_length=1, max_length=120)
    dates: list[date] = Field(max_length=60)
    items: list[Selection] = Field(min_length=1, max_length=32)
    copiedFrom: UUID | None = None
    version: int | None = Field(None, ge=1)


def conflict(message="Dữ liệu đã thay đổi trên thiết bị khác. Hãy tải lại."):
    fail(409, "REVISION_CONFLICT", message)


async def lock_user(db, owner):
    params = {"id": owner}
    if not await db.fetch_one("SELECT user_id FROM workout_write_locks WITH (UPDLOCK,HOLDLOCK) WHERE user_id=:id", params):
        await db.execute("INSERT INTO workout_write_locks (user_id) VALUES (:id)", params)


async def profile(db, owner):
    row = await db.fetch_one("SELECT * FROM workout_profiles WHERE user_id=:owner", {"owner": owner})
    return {**json_value(row["settings"]), "healthAccepted": True, "version": row["version"]} if row else None


async def overwrite_profile(db, owner, settings, previous):
    body = settings.model_dump(mode="json")
    encoded = {"owner": owner, "settings": dump(body), "at": now()}
    params = {"owner": owner, "week": monday(today()), "count": (previous or body)["sessionsPerWeek"]}
    if not await db.fetch_one("SELECT target FROM workout_week_targets WHERE user_id=:owner AND week_start=:week", params):
        await db.execute("INSERT INTO workout_week_targets (user_id,week_start,target) VALUES (:owner,:week,:count)", params)
    if previous:
        await db.execute("UPDATE workout_profiles SET settings=:settings,version=version+1 WHERE user_id=:owner", encoded)
    else:
        await db.execute("INSERT INTO workout_profiles (user_id,settings,health_notice_ack_at,version) "
                         "VALUES (:owner,:settings,:at,1)", encoded)
    return {**body, "healthAccepted": True, "version": (previous["version"] if previous else 0) + 1}


def plan_view(row):
    if row is None:
        return None
    return {"id": uid(row["id"]), "version": row["version"], "program": {"id": uid(row["program_id"]), "version": row["program_version"]},
            "level": row["level"], "goal": row["goal"], "track": row["track"], "status": row["status"],
            "total": row["total_sessions"], "nextSequence": row["next_seq_no"], "startedOn": iso(row["started_on"]),
            "explanation": row["recommendation_reason"]}


async def active_plan(db, owner):
    return plan_view(await db.fetch_one("SELECT * FROM workout_plans WHERE user_id=:owner AND status='ACTIVE'", {"owner": owner}))


async def get_plan(db, owner, identifier):
    row = await db.fetch_one("SELECT * FROM workout_plans WHERE user_id=:owner AND id=:id",
                             {"owner": owner, "id": identifier})
    if not row:
        missing()
    return plan_view(row)


async def sessions(db, identifier):
    rows = await db.fetch_all(
        "SELECT s.*,r.deleted_at AS result_deleted FROM workout_plan_sessions s LEFT JOIN workout_runs r ON r.id=s.workout_id "
        "WHERE s.plan_id=:id ORDER BY s.seq_no", {"id": identifier},
    )
    items = defaultdict(lambda: defaultdict(list))
    for row in await db.fetch_all(
        "SELECT i.* FROM workout_plan_items i JOIN workout_plan_sessions s ON s.id=i.plan_session_id "
        "WHERE s.plan_id=:id ORDER BY i.[position]", {"id": identifier},
    ):
        items[uid(row["plan_session_id"])][row["format"].lower()].append(
            {**item_view(row), "itemKey": row["item_key"].rstrip(), "modified": bool(row["modified"])},
        )
    return [{"id": uid(row["id"]), "sourceId": uid(row["source_session_id"]), "sequence": row["seq_no"],
             "week": row["week_no"], "testKind": row["test_kind"], "title": row["title"], "minutes": row["minutes"],
             "status": row["status"], "doneOn": iso(row["done_on"]), "deletedResult": row["result_deleted"] is not None,
             "origin": json_value(row["origin"]), "full": items[uid(row["id"])]["full"],
             "short": items[uid(row["id"])]["short"]} for row in rows]


def public_session(row):
    return {key: value for key, value in row.items() if key != "origin"}


def track(count):
    return "FULL_BODY" if count <= 3 else "SPLIT"


def freeze_items(session, branch):
    counts = defaultdict(int)
    entries = []
    for item in session[branch]:
        code = item["exerciseCode"]
        counts[code] += 1
        key = hashlib.sha256(f"{session['sourceId']}:{code}:{counts[code]}".encode()).hexdigest()[:32]
        entries.append({**item, "itemKey": key, "modified": False})
    return entries


def build(program, settings):
    content = program["content"]
    weeks = content["weeks"]
    count = settings.sessionsPerWeek
    branch = "fullBody" if track(count) == "FULL_BODY" else "split"
    entries = []
    for index, week in enumerate(weeks):
        final = index == len(weeks) - 1
        picked = [(entry, None) for entry in week[branch][:count - int(final)]]
        if final:
            picked.append((content["assessment"], "FINAL"))
        if len(weeks) >= 6 and index == (len(weeks) + 1) // 2 - 1 and content.get("midAssessment") and picked:
            picked[-1] = (content["midAssessment"], "MID")
        if len(picked) != count or any(not entry for entry, _ in picked):
            conflict("Chương trình chưa đủ buổi để lập kế hoạch.")
        for session, check in picked:
            origin = {"full": freeze_items(session, "full"), "short": [] if check else freeze_items(session, "short")}
            entries.append({**{key: session[key] for key in ("sourceId", "title", "minutes")}, "sequence": len(entries) + 1,
                            "week": index + 1, "testKind": check, "status": "PENDING", "origin": origin, **deepcopy(origin)})
    return {"program": {"id": program["id"], "version": program["version"]}, "track": track(count),
            "explanation": f"{program['title']} · {count} buổi/tuần · {len(entries)} buổi, buổi cuối là kiểm tra.",
            "sessions": entries}


def edit_sessions(rows, edits, lookup):
    by_number = {row["sequence"]: row for row in rows}
    editable = [row for row in rows if row["status"] == "PENDING" and not row["testKind"]]
    changed = set()
    for edit in edits:
        current = by_number.get(edit.sequence)
        if edit.sequence is not None and (current is None or current not in editable):
            invalid("Buổi kiểm tra và buổi đã tập được khóa.")
        if edit.type == "restore":
            for row in [current] if current else editable:
                row.update(deepcopy(row["origin"]))
                changed.add(row["sequence"])
            continue
        items = current[edit.format]
        found = next((item for item in items if item["itemKey"] == edit.itemKey), None)
        if edit.type == "add":
            if found:
                invalid("Bài đã có trong buổi.")
            added = copy_selection({**edit.model_dump(include={"exerciseCode", "variantCode", "sets", "target", "restSeconds", "itemKey"}),
                                    "modified": True}, lookup)
            group = CATEGORIES.index(added["snapshot"]["category"])
            index = next((i for i, row in enumerate(items) if CATEGORIES.index(row["snapshot"]["category"]) > group), len(items))
            items.insert(index, added)
            validate_items(items)
            changed.add(current["sequence"])
            continue
        if found is None:
            invalid("Không tìm thấy bài trong buổi.")
        if edit.type == "move":
            if edit.to >= len(items):
                invalid("Vị trí bài không hợp lệ.")
            items.remove(found)
            items.insert(edit.to, {**found, "modified": True})
            validate_items(items)
            changed.add(current["sequence"])
            continue
        for target in editable if edit.scope == "REMAINING" else [current]:
            for branch in ("full", "short") if edit.type == "replace" else (edit.format,):
                updated = []
                did_change = False
                for row in target[branch]:
                    matches = row["exerciseCode"] == found["exerciseCode"] if edit.scope == "REMAINING" else row["itemKey"] == found["itemKey"]
                    if not matches:
                        updated.append(row)
                        continue
                    did_change = True
                    if edit.type == "remove":
                        continue
                    item = {**row, "modified": True}
                    if edit.type == "values":
                        if row["snapshot"]["measurement"] != found["snapshot"]["measurement"]:
                            invalid("Biến thể còn lại dùng đơn vị khác.")
                        item.update(edit.model_dump(include={"sets", "target", "restSeconds"}))
                    else:
                        snapshot = lookup.get((edit.exerciseCode, edit.variantCode))
                        if not snapshot or snapshot["category"] != row["snapshot"]["category"]:
                            invalid("Chỉ đổi sang bài đang dùng cùng nhóm.")
                        if snapshot["measurement"] != row["snapshot"]["measurement"]:
                            item["target"] = 20 if snapshot["measurement"] == "SECONDS" else 8
                        item.update(exerciseCode=edit.exerciseCode, variantCode=edit.variantCode, snapshot=snapshot)
                    validate_target(item)
                    updated.append(item)
                if did_change:
                    validate_items(updated)
                    target[branch] = updated
                    changed.add(target["sequence"])
    return changed


async def draft(db, settings, reference, edits):
    source = await assignable(db, settings.level, settings.goal)
    if reference and (uid(source["id"]) != str(reference.id) or source["version"] != reference.version):
        conflict("Chương trình mẫu vừa thay đổi. Hãy xem lại đề xuất.")
    proposal = build(source, settings)
    if edits:
        edit_sessions(proposal["sessions"], edits, await snapshots(db))
    return proposal


def health_ack(settings, previous):
    if not settings.healthAccepted and not previous:
        invalid("Hãy xác nhận bạn đã đọc lưu ý sức khỏe.")


async def write_items(db, identifier, row):
    for branch in ("short", "full"):
        for position, item in enumerate(row[branch], start=1):
            await db.execute(
                "INSERT INTO workout_plan_items (plan_session_id,format,[position],item_key,exercise_code,variant_code,sets,"
                "target,rest_seconds,snapshot,modified) VALUES "
                "(:id,:format,:position,:itemKey,:exerciseCode,:variantCode,:sets,:target,:restSeconds,:snapshot,:modified)",
                {**item, "id": identifier, "format": branch.upper(), "position": position,
                 "snapshot": dump(item["snapshot"]), "modified": int(item["modified"])},
            )


def chosen_items(row, length):
    if row["testKind"] or length == "FULL":
        return row["full"]
    if length == "SHORT":
        return row["short"]
    return [{**item, "sets": min(item["sets"] + 1, 10)} if item["snapshot"]["category"] == "MAIN" else item
            for item in row["full"]]


async def sets(db, owner):
    params = {"owner": owner}
    rows = await db.fetch_all("SELECT * FROM workout_custom_sets WHERE user_id=:owner AND deleted_at IS NULL "
                              "ORDER BY updated_at DESC,id", params)
    line_items, days = defaultdict(list), defaultdict(list)
    for row in await db.fetch_all("SELECT i.* FROM workout_custom_set_items i JOIN workout_custom_sets s ON s.id=i.custom_set_id "
                                  "WHERE s.user_id=:owner AND s.deleted_at IS NULL ORDER BY i.[position]", params):
        line_items[uid(row["custom_set_id"])].append(item_view(row))
    for row in await db.fetch_all("SELECT d.* FROM workout_custom_set_days d JOIN workout_custom_sets s ON s.id=d.custom_set_id "
                                  "WHERE s.user_id=:owner AND s.deleted_at IS NULL ORDER BY d.scheduled_date", params):
        days[uid(row["custom_set_id"])].append(iso(row["scheduled_date"]))
    return [{"id": uid(row["id"]), "name": row["name"], "version": row["version"],
             "copiedFrom": uid(row["copied_from_plan_session_id"]), "items": line_items[uid(row["id"])],
             "dates": days[uid(row["id"])]} for row in rows]


async def overview(db, actor, requested=None):
    owner, current = uid(actor["id"]), today()
    if requested and abs((requested - current).days) > 365:
        invalid("Chọn tuần trong khoảng một năm tính từ hôm nay.")
    first = monday(requested or current)
    current_profile = await profile(db, owner)
    history = [plan_view(row) for row in await db.fetch_all(
        "SELECT * FROM workout_plans WHERE user_id=:owner ORDER BY started_at DESC,id DESC", {"owner": owner},
    )]
    plan = next((row for row in history if row["status"] == "ACTIVE"), None)
    plan = plan or next((row for row in history if row["status"] == "COMPLETED"), None)
    workouts = [public_session(row) for row in await sessions(db, plan["id"])] if plan else []
    if current_profile:
        workouts = [{**row, "items": chosen_items(row, current_profile["length"])} for row in workouts]
    custom = await sets(db, owner)
    settings = current_profile or {"trainingDays": []}
    upcoming = next((row for row in workouts if row["sequence"] == plan["nextSequence"]), None) if plan and plan["status"] == "ACTIVE" else None
    trained = await db.fetch_one(
        "SELECT TOP (1) s.id FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id "
        "WHERE p.user_id=:owner AND s.done_on=:day", {"owner": owner, "day": current},
    )
    placements = {}
    if upcoming:
        next_index = upcoming["sequence"] - 1
        day = max(current, date.fromisoformat(plan["startedOn"]))
        while day <= first + timedelta(days=6) and next_index < len(workouts):
            if WEEKDAYS[day.weekday()] in settings["trainingDays"] and (day != current or not trained):
                placements[iso(day)] = workouts[next_index]
                next_index += 1
            day += timedelta(days=1)
    def scheduled(day):
        return [{**row, "date": day} for row in custom if day in row["dates"]]
    days = []
    for offset in range(7):
        day = iso(first + timedelta(days=offset))
        days.append({"date": day, "completed": [row for row in workouts if row["doneOn"] == day],
                     "planned": placements.get(day), "sets": scheduled(day)})
    if trained:
        status = "TRAINED"
    elif upcoming:
        status = "SCHEDULED" if WEEKDAYS[current.weekday()] in settings["trainingDays"] else "REST"
    else:
        status = "COMPLETED" if plan and plan["status"] == "COMPLETED" else "NONE"
    weight = await db.scalar("SELECT weight_kg FROM profiles WHERE user_id=:owner", {"owner": actor["id"]})
    goal = await db.fetch_one("SELECT TOP (1) * FROM goalversions WHERE user_id=:owner AND effective_date<=:at "
                              "ORDER BY effective_date DESC", {"owner": actor["id"], "at": current})
    return {"profile": current_profile, "plan": plan, "sessions": workouts, "history": history, "sets": custom,
            "weekStart": iso(first), "days": days, "today": {"date": iso(current), "kind": status,
            "next": None if trained else upcoming, "sets": scheduled(iso(current))},
            "account": {"weightKg": weight, "goal": goal}}


@router.get("/api/workout/planning")
async def planning_today(actor: Actor, db: DbDep, week: date | None = None):
    return {"data": await overview(db, actor, week)}


@router.post("/api/workout/planning/preview")
async def preview_plan(payload: Preview, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    current = await profile(db, owner)
    health_ack(payload.settings, current)
    proposal = await draft(db, payload.settings, payload.program, payload.edits)
    training_days = payload.settings.trainingDays
    adjacent = any(WEEKDAYS[(WEEKDAYS.index(day) + 1) % 7] in training_days for day in training_days)
    return {"data": {**proposal, "sessions": [public_session(row) for row in proposal["sessions"]],
                     "profileVersion": current["version"] if current else None,
                     "replacing": await active_plan(db, owner), "consecutive": adjacent}}


@router.post("/api/workout/planning/plans", status_code=201)
async def start_plan(payload: Start, actor: Actor, db: DbDep):
    from ..account.reminders import sync_workout_plan_reminder

    owner = uid(actor["id"])
    await lock_user(db, owner)
    signature = digest(payload.model_dump(mode="json"))
    existing = await db.fetch_one("SELECT id,request_hash FROM workout_plans WHERE user_id=:owner AND request_id=:request",
                                  {"owner": owner, "request": str(payload.requestId)})
    if existing:
        if existing["request_hash"] != signature:
            conflict("Lượt gửi lại có dữ liệu khác.")
        return {"data": await get_plan(db, owner, existing["id"])}
    previous = await profile(db, owner)
    if (previous["version"] if previous else None) != payload.profileVersion:
        conflict()
    health_ack(payload.settings, previous)
    active = await active_plan(db, owner)
    replacement = payload.replacing.model_dump(mode="json") if payload.replacing else None
    if replacement != ({"id": active["id"], "version": active["version"]} if active else None):
        conflict()
    if active and not payload.confirmReplace:
        conflict("Hãy xác nhận trước khi thay kế hoạch.")
    if await db.fetch_one("SELECT id FROM workout_runs WHERE user_id=:owner AND status='IN_PROGRESS'", {"owner": owner}):
        conflict("Hãy xử lý buổi tập đang dở trước.")
    await lock_user(db, "workout-content")
    proposal = await draft(db, payload.settings, payload.program, payload.edits)
    if active:
        await db.execute("UPDATE workout_plans SET status='REPLACED',ended_at=:at,version=version+1 WHERE id=:id",
                         {"at": now(), "id": active["id"]})
    settings = await overwrite_profile(db, owner, payload.settings, previous)
    identifier = str(uuid4())
    await db.execute(
        "INSERT INTO workout_plans (id,user_id,program_id,program_version,level,goal,track,status,total_sessions,next_seq_no,"
        "recommendation_reason,version,started_on,started_at,request_id,request_hash) "
        "VALUES (:id,:owner,:program,:programVersion,:level,:goal,:track,'ACTIVE',:total,1,:reason,1,:day,:at,:request,:hash)",
        {"id": identifier, "owner": owner, "program": uid(payload.program.id), "programVersion": payload.program.version,
         "level": settings["level"], "goal": settings["goal"], "track": proposal["track"], "total": len(proposal["sessions"]),
         "reason": proposal["explanation"], "day": today(), "at": now(), "request": str(payload.requestId), "hash": signature},
    )
    for row in proposal["sessions"]:
        session = str(uuid4())
        await db.execute(
            "INSERT INTO workout_plan_sessions (id,plan_id,source_session_id,seq_no,week_no,kind,test_kind,title,minutes,status,origin) "
            "VALUES (:id,:plan,:sourceId,:sequence,:week,:kind,:testKind,:title,:minutes,'PENDING',:origin)",
            {**row, "id": session, "plan": identifier, "kind": "TEST" if row["testKind"] else "NORMAL", "origin": dump(row["origin"])},
        )
        await write_items(db, session, row)
    await sync_workout_plan_reminder(db, owner, settings, today())
    return {"data": await get_plan(db, owner, identifier)}


@router.get("/api/workout/planning/plans/{identifier}")
async def read_plan(identifier: UUID, actor: Actor, db: DbDep):
    plan = await get_plan(db, uid(actor["id"]), str(identifier))
    return {"data": {"plan": plan, "sessions": [public_session(row) for row in await sessions(db, plan["id"])]}}


@router.patch("/api/workout/planning/plans/{identifier}")
async def update_plan(identifier: UUID, payload: Update, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    await lock_user(db, owner)
    plan = await get_plan(db, owner, str(identifier))
    if plan["version"] != payload.version:
        stale(plan["version"])
    if plan["status"] != "ACTIVE":
        conflict("Kế hoạch đã kết thúc.")
    rows = await sessions(db, plan["id"])
    changed = edit_sessions(rows, payload.edits, await snapshots(db))
    for row in rows:
        if row["sequence"] in changed:
            await db.execute("DELETE FROM workout_plan_items WHERE plan_session_id=:id", {"id": row["id"]})
            await write_items(db, row["id"], row)
    await db.execute("UPDATE workout_plans SET version=version+1 WHERE id=:id", {"id": plan["id"]})
    return {"data": {"plan": await get_plan(db, owner, plan["id"]), "sessions": [public_session(row) for row in rows]}}


@router.put("/api/workout/planning/profile")
async def update_profile(payload: Profile, actor: Actor, db: DbDep):
    from ..account.reminders import sync_workout_plan_reminder

    owner = uid(actor["id"])
    await lock_user(db, owner)
    previous = await profile(db, owner)
    if not previous or previous["version"] != payload.version:
        conflict()
    settings = payload.settings
    if await active_plan(db, owner) and (
        settings.level != previous["level"] or settings.goal != previous["goal"]
        or track(settings.sessionsPerWeek) != track(previous["sessionsPerWeek"])
    ):
        conflict("Thay đổi mốc, mục tiêu hoặc nhóm lịch cần lập kế hoạch mới.")
    saved = await overwrite_profile(db, owner, settings, previous)
    if await active_plan(db, owner):
        await sync_workout_plan_reminder(db, owner, saved, today())
    return {"data": saved}


async def write_custom(db, owner, payload, identifier=None):
    await lock_user(db, owner)
    lookup = await snapshots(db)
    items = [copy_selection(item.model_dump(), lookup) for item in payload.items]
    validate_items(items)
    if identifier:
        current = next((row for row in await sets(db, owner) if row["id"] == identifier), None)
        if not current:
            missing()
        if current["version"] != payload.version:
            stale(current["version"])
        await db.execute("UPDATE workout_custom_sets SET name=:name,version=version+1,updated_at=:at WHERE id=:id",
                         {"name": payload.name, "at": now(), "id": identifier})
        await db.execute("DELETE FROM workout_custom_set_items WHERE custom_set_id=:id", {"id": identifier})
        await db.execute("DELETE FROM workout_custom_set_days WHERE custom_set_id=:id", {"id": identifier})
    else:
        identifier = str(uuid4())
        copy = uid(payload.copiedFrom)
        if copy and not await db.fetch_one("SELECT s.id FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id "
                                          "WHERE s.id=:id AND p.user_id=:owner", {"id": copy, "owner": owner}):
            missing()
        await db.execute(
            "INSERT INTO workout_custom_sets (id,user_id,name,version,copied_from_plan_session_id,created_at,updated_at) "
            "VALUES (:id,:owner,:name,1,:copy,:at,:at)",
            {"id": identifier, "owner": owner, "name": payload.name, "copy": copy, "at": now()},
        )
    for position, item in enumerate(items, start=1):
        await db.execute(
            "INSERT INTO workout_custom_set_items (custom_set_id,[position],exercise_code,variant_code,sets,target,"
            "rest_seconds,snapshot) VALUES (:id,:position,:exerciseCode,:variantCode,:sets,:target,:restSeconds,:snapshot)",
            {**item, "id": identifier, "position": position, "snapshot": dump(item["snapshot"])},
        )
    for day in sorted(set(payload.dates)):
        await db.execute("INSERT INTO workout_custom_set_days (custom_set_id,scheduled_date) VALUES (:id,:day)",
                         {"id": identifier, "day": day})
    return next(row for row in await sets(db, owner) if row["id"] == identifier)


@router.post("/api/workout/planning/sets", status_code=201)
async def new_set(payload: Custom, actor: Actor, db: DbDep):
    return {"data": await write_custom(db, uid(actor["id"]), payload)}


@router.put("/api/workout/planning/sets/{identifier}")
async def update_set(identifier: UUID, payload: Custom, actor: Actor, db: DbDep):
    return {"data": await write_custom(db, uid(actor["id"]), payload, str(identifier))}


@router.delete("/api/workout/planning/sets/{identifier}", status_code=204, response_class=Response)
async def delete_set(identifier: UUID, actor: Actor, db: DbDep, version: int = Query(ge=1)):
    owner = uid(actor["id"])
    await lock_user(db, owner)
    row = next((row for row in await sets(db, owner) if row["id"] == str(identifier)), None)
    if row is None:
        missing()
    if row["version"] != version:
        stale(row["version"])
    await db.execute("UPDATE workout_custom_sets SET version=version+1,deleted_at=:at WHERE id=:id",
                     {"at": now(), "id": str(identifier)})
