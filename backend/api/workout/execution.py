from collections import defaultdict
from datetime import date, datetime, timedelta, timezone
from math import ceil
from time import time
from typing import Annotated, Literal, Union
from uuid import UUID, uuid4
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import Field

from ..planning.common import digest, dump, fail, invalid, iso, json_value, missing, monday, now, today, uid
from ..planning.recipes import Actor, DbDep, Payload
from .adjustments import adjust, undo
from .library import Selection, copy_selection, pose_available, snapshots, validate_items
from .planning import Length, chosen_items, get_plan, lock_user, overview, profile, sessions, sets

router = APIRouter()
base = "/api/workout/execution"
VISIBLE = ("COMPLETED", "PARTIAL")
Period = Literal["WEEK", "MONTH", "YEAR"]
Effort = Literal["EASY", "MEDIUM", "HARD"]
PainArea = Literal["WRIST", "SHOULDER", "BACK", "KNEE", "OTHER"]
Count = Annotated[int, Field(ge=0, le=3600)]
Millis = Annotated[int, Field(ge=0, le=4_102_444_800_000)]
DAY = 86_400_000


class PlanSource(Payload):
    kind: Literal["PLAN", "TEST_RETAKE"]
    planId: UUID
    id: UUID
    length: Length | None = None


class SetSource(Payload):
    kind: Literal["CUSTOM_SET"]
    id: UUID


class FreeSource(Payload):
    kind: Literal["FREE"]
    warmup: bool = False
    items: list[Selection] = Field(min_length=1, max_length=10)


class Start(Payload):
    id: UUID
    device: UUID
    source: Annotated[Union[PlanSource, SetSource, FreeSource], Field(discriminator="kind")]


class Repetition(Payload):
    startMs: int = Field(ge=0, le=3_600_000)
    endMs: int = Field(ge=1, le=3_600_000)
    quality: Literal["qualified", "adjust", "unknown"]
    issues: list[Literal["RANGE", "ALIGNMENT", "VISIBILITY"]] = Field(max_length=3)


class Analysis(Payload):
    version: Literal["pose-rules-1"]
    count: Count
    qualified: Count
    adjust: Count
    unknown: Count
    platform: Literal["WEB", "ANDROID"] | None = None
    model: Literal["pose-landmarker-lite"] | None = None
    averageFps: int | None = Field(None, ge=0, le=240)
    repetitions: list[Repetition] = Field(max_length=300)


class Result(Payload):
    value: Count
    seconds: Count
    analysis: Analysis | None = None


class Feedback(Payload):
    effort: Effort | None = None
    pain: bool
    painArea: PainArea | None = None
    note: str = Field("", max_length=1000)


class Command(Payload):
    commandId: UUID
    action: Literal["TAKE_OVER", "SET", "CONFIRM_LAST", "SKIP", "PAUSE", "RESUME", "FINISH", "CANCEL"]
    device: UUID
    epoch: int = Field(ge=1, le=10**9)
    revision: int = Field(ge=1, le=10**9)
    cursor: int = Field(ge=0, le=1280)
    activeSeconds: int = Field(ge=0, le=86_400)
    recordedMs: Millis | None = None
    value: Count | None = None
    result: Result | None = None
    feedback: Feedback | None = None


class Value(Payload):
    index: int = Field(ge=0, le=1279)
    value: Count


class Journal(Payload):
    revision: int = Field(ge=1, le=10**9)
    undo: bool = False
    remove: bool = False
    effort: Effort | None = None
    pain: bool | None = None
    painArea: PainArea | None = None
    note: str | None = Field(None, max_length=1000)
    values: list[Value] = Field(default_factory=list, max_length=1280)


class Preparation(Payload):
    device: UUID


class Offline(Payload):
    runId: UUID
    preparationId: UUID
    device: UUID
    startedMs: Millis
    commands: list[Command] = Field(max_length=1280)


def millis():
    return int(time() * 1000)


def local_day(value):
    return datetime.fromtimestamp(value / 1000, timezone.utc).astimezone(ZoneInfo("Asia/Ho_Chi_Minh")).date()


def conflict(message):
    fail(409, "WORKOUT_STATE", message)


def run_view(row):
    if not row:
        return None
    return {"id": uid(row["id"]), "source": row["source"], "planSessionId": uid(row["plan_session_id"]),
            "startedOn": iso(row["started_on"]), "status": row["status"], "startedMs": row["started_ms"],
            "updatedMs": row["updated_ms"], "device": uid(row["device"]), "epoch": row["epoch"], "revision": row["revision"],
            "activeSeconds": row["active_seconds"], "weightKg": float(row["weight_kg"]) if row["weight_kg"] else None,
            "snapshot": json_value(row["snapshot"]), "state": json_value(row["state"])}


async def lookup_run(db, owner, identifier):
    row = await db.fetch_one("SELECT * FROM workout_runs WHERE user_id=:owner AND id=:id AND deleted_at IS NULL",
                             {"owner": owner, "id": identifier})
    if not row:
        missing()
    return row


async def active(db, owner):
    return run_view(await db.fetch_one("SELECT * FROM workout_runs WHERE user_id=:owner AND status='IN_PROGRESS' "
                                      "AND deleted_at IS NULL", {"owner": owner}))


async def history(db, owner, day=None, source=None, status=None, *, period=None):
    dates = "AND started_on BETWEEN :first AND :last " if period else ""
    params = {"owner": owner, "day": day, "source": source, "status": status}
    if period:
        params.update(first=period[0], last=period[1])
    rows = await db.fetch_all("SELECT * FROM workout_runs WHERE user_id=:owner AND status IN ('COMPLETED','PARTIAL') "
                              "AND deleted_at IS NULL AND (:day IS NULL OR started_on=:day) "
                              "AND (:source IS NULL OR source=:source) AND (:status IS NULL OR status=:status) "
                              + dates + "ORDER BY started_ms DESC,id DESC", params)
    return [run_view(row) for row in rows]


def freeze(items):
    return [{**item, "index": index, "set": position, "side": side,
             "rest": 5 if side == "LEFT" else item["restSeconds"],
             "ai": bool(item["snapshot"]["category"] == "MAIN" and item["snapshot"].get("aiPlanned")
                        and pose_available(item["exerciseCode"], item["variantCode"]))}
            for index, item in enumerate(items) for position in range(1, item["sets"] + 1)
            for side in (("LEFT", "RIGHT") if item["snapshot"].get("counting") == "PER_SIDE" else ("TOTAL",))]


async def scheduled_session(db, owner, day):
    return await db.fetch_one("SELECT TOP (1) s.id FROM workout_plan_sessions s JOIN workout_plans p ON p.id=s.plan_id "
                              "WHERE p.user_id=:owner AND s.done_on=:day", {"owner": owner, "day": day})


async def run_content(db, owner, source, day):
    if isinstance(source, SetSource):
        match = next((row for row in await sets(db, owner) if row["id"] == str(source.id)), None)
        if not match:
            missing()
        return {"title": match["name"], "reference": match["id"], "steps": freeze(match["items"])}
    if isinstance(source, PlanSource):
        plan = await get_plan(db, owner, str(source.planId))
        match = next((row for row in await sessions(db, plan["id"]) if row["id"] == str(source.id)), None)
        if not match:
            missing()
        if source.kind == "PLAN":
            if plan["status"] != "ACTIVE" or plan["nextSequence"] != match["sequence"] or match["status"] != "PENDING":
                conflict("Buổi này không còn là buổi tiếp theo.")
            if await scheduled_session(db, owner, day):
                conflict("Bạn đã tập buổi kế hoạch trong ngày này.")
        else:
            attempts = await db.fetch_all(
                "SELECT started_on FROM workout_runs WHERE plan_session_id=:id AND source IN ('PLAN','TEST_RETAKE') "
                "AND status<>'CANCELLED'", {"id": match["id"]},
            )
            if (plan["status"] != "COMPLETED" or match["testKind"] != "FINAL" or len(attempts) >= 3
                    or any(iso(row["started_on"]) >= iso(day) for row in attempts)):
                conflict("Mỗi lần kiểm tra lại cách ít nhất một ngày, tối đa hai lần.")
        settings = await profile(db, owner) or {}
        items = chosen_items(match, source.length or settings.get("length", "FULL"))
        if not items:
            conflict("Buổi này chưa có bài cho độ dài đã chọn.")
        return {"title": match["title"], "reference": match["sourceId"], "planId": plan["id"], "planSessionId": match["id"],
                "testKind": match["testKind"], "sequence": match["sequence"], "steps": freeze(items)}
    lookup = await snapshots(db)
    items = [copy_selection(item.model_dump(), lookup) for item in source.items]
    if source.warmup:
        for category in ("WARMUP", "COOLDOWN"):
            entry = next((row for row in lookup.values() if row["category"] == category and row["measurement"] == "SECONDS"), None)
            if entry:
                items.insert(0 if category == "WARMUP" else len(items),
                             {"exerciseCode": entry["exerciseCode"], "variantCode": entry["code"], "target": 20,
                              "restSeconds": 5, "sets": 1, "snapshot": entry})
    validate_items(items)
    return {"title": "Tập tự do", "steps": freeze(items)}


async def remember_target(db, actor, owner, day):
    settings = await profile(db, owner) or {}
    count = settings.get("sessionsPerWeek")
    params = {"owner": owner, "week": monday(day), "count": count}
    if count and not await db.fetch_one("SELECT target FROM workout_week_targets WHERE user_id=:owner AND week_start=:week", params):
        await db.execute("INSERT INTO workout_week_targets (user_id,week_start,target) VALUES (:owner,:week,:count)", params)
    weight = await db.scalar("SELECT weight_kg FROM profiles WHERE user_id=:id", {"id": actor["id"]})
    return weight or settings.get("weightKg")


async def insert_run(db, owner, identifier, device, kind, snapshot, weight, stamp, signature, status):
    await db.execute(
        "INSERT INTO workout_runs (id,user_id,source,plan_session_id,started_on,started_ms,updated_ms,status,device,epoch,"
        "revision,active_seconds,weight_kg,snapshot,state,start_hash) "
        "VALUES (:id,:owner,:kind,:session,:day,:stamp,:stamp,:status,:device,1,1,0,:weight,:snapshot,:state,:hash)",
        {"id": identifier, "owner": owner, "kind": kind, "session": snapshot.get("planSessionId"),
         "day": local_day(stamp), "stamp": stamp, "status": status, "device": device, "weight": weight,
         "snapshot": dump(snapshot), "state": dump({"cursor": 0, "results": [], "paused": False, "feedback": None}),
         "hash": signature},
    )


@router.post(base, status_code=201)
async def start_run(payload: Start, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    identifier = str(payload.id)
    await lock_user(db, owner)
    signature = digest(payload.model_dump(mode="json", exclude_none=True))
    previous = await db.fetch_one("SELECT * FROM workout_runs WHERE id=:id", {"id": identifier})
    if previous:
        if previous["user_id"] != owner or previous["start_hash"] != signature or previous["deleted_at"]:
            conflict("Mã buổi đã được sử dụng.")
        return {"data": run_view(previous)}
    if await active(db, owner):
        conflict("Hãy xử lý buổi tập đang dở trước.")
    stamp = millis()
    day = local_day(stamp)
    snapshot = await run_content(db, owner, payload.source, day)
    weight = await remember_target(db, actor, owner, day)
    await insert_run(db, owner, identifier, str(payload.device), payload.source.kind, snapshot, weight, stamp, signature, "IN_PROGRESS")
    return {"data": run_view(await lookup_run(db, owner, identifier))}


def record_result(step, result):
    reps = step["snapshot"]["measurement"] == "REPS"
    raw = result.analysis
    if raw:
        if (not step["ai"] or raw.qualified + raw.adjust + raw.unknown != raw.count
                or (not reps and raw.count != result.seconds) or len(raw.repetitions) != (raw.count if reps else 0)):
            invalid("Kết quả AI không khớp bài hoặc hiệp.")
        prior, counts = 0, defaultdict(int)
        for rep in raw.repetitions:
            if not prior <= rep.startMs < rep.endMs <= result.seconds * 1000:
                invalid("Mốc thời gian của lần lặp không hợp lệ.")
            prior = rep.endMs
            counts[rep.quality] += 1
        if reps and any(counts[key] != getattr(raw, key) for key in ("qualified", "adjust", "unknown")):
            invalid("Tổng đánh giá tư thế không khớp.")
    elif result.value > step["target"] or (not reps and result.value > result.seconds):
        invalid("Số xác nhận vượt thời lượng hoặc mục tiêu.")
    return {"mode": "AI" if raw else "NORMAL", "value": result.value, "seconds": result.seconds,
            "analysis": raw.model_dump(mode="json", exclude_none=True) if raw else None}


def outcome(run, action):
    if action == "CANCEL":
        return "CANCELLED"
    state, steps = run["state"], run["snapshot"]["steps"]
    selected = [(step, state["results"][index] if index < len(state["results"]) else {})
                for index, step in enumerate(steps) if step["snapshot"]["category"] == "MAIN"]
    done = {step["index"] for step, result in selected if result.get("value", 0) > 0}
    if not done:
        return "CANCELLED"
    complete = state["cursor"] == len(steps) and all(
        step["index"] in done and result.get("mode") != "SKIPPED" for step, result in selected
    )
    return "COMPLETED" if complete else "PARTIAL"


def kcal(run):
    weight = run["weightKg"]
    amounts = [step["snapshot"]["met"] * weight * result["seconds"] / 3600
               for step, result in zip(run["snapshot"]["steps"], run["state"]["results"]) if weight
               and step["snapshot"].get("met") and result.get("seconds") and result["mode"] != "SKIPPED"]
    return round(sum(amounts), 1) if amounts else None


async def advance(db, owner, run):
    from ..account.reminders import sync_workout_plan_reminder

    snapshot = run["snapshot"]
    plan = await get_plan(db, owner, snapshot["planId"])
    rows = await sessions(db, plan["id"])
    session = next((row for row in rows if row["id"] == snapshot["planSessionId"]), None)
    if not session or plan["status"] != "ACTIVE" or plan["nextSequence"] != session["sequence"] or session["status"] != "PENDING":
        conflict("Buổi này không còn là buổi tiếp theo.")
    if await scheduled_session(db, owner, date.fromisoformat(run["startedOn"])):
        conflict("Bạn đã tập buổi kế hoạch trong ngày này.")
    result = "DONE" if run["status"] == "COMPLETED" else "PARTIAL"
    await db.execute("UPDATE workout_plan_sessions SET status=:status,workout_id=:run,done_on=:day WHERE id=:id",
                     {"status": result, "run": run["id"], "day": run["startedOn"], "id": session["id"]})
    ended = plan["total"] == plan["nextSequence"]
    await db.execute("UPDATE workout_plans SET status=:status,next_seq_no=next_seq_no+1,version=version+1,ended_at=:at WHERE id=:id",
                     {"status": "COMPLETED" if ended else "ACTIVE", "at": now() if ended else None, "id": plan["id"]})
    if ended:
        await sync_workout_plan_reminder(db, owner, None, today())


async def transition(db, owner, identifier, payload, *, offline=False):
    run = run_view(await lookup_run(db, owner, identifier))
    stamp = millis()
    command_id = str(payload.commandId)
    signature = digest(payload.model_dump(mode="json", exclude_none=True))
    params = {"id": identifier, "command": command_id}
    previous = await db.fetch_one("SELECT hash FROM workout_run_commands WHERE run_id=:id AND command_id=:command", params)
    if previous:
        if previous["hash"] != signature:
            conflict("Nội dung gửi lại đã thay đổi.")
        return run
    if run["revision"] != payload.revision:
        conflict("Buổi tập đã thay đổi. Hãy tải lại.")
    if run["status"] != "IN_PROGRESS" and not (offline and run["status"] == "SYNCING"):
        conflict("Buổi tập đã kết thúc.")
    action = payload.action
    state = run["state"]
    if action == "TAKE_OVER":
        run["device"] = str(payload.device)
        run["epoch"] += 1
        state["paused"] = True
    else:
        if run["device"] != str(payload.device) or run["epoch"] != payload.epoch:
            conflict("Buổi đã chuyển sang thiết bị khác.")
        closing = action in ("FINISH", "CANCEL")
        recorded = payload.recordedMs
        dated = (recorded is not None and state.get("recordedMs", run["startedMs"]) <= recorded <= stamp
                 and iso(local_day(recorded)) == run["startedOn"])
        if not closing and iso(today()) != run["startedOn"] and not dated:
            conflict("Buổi đã sang ngày. Chỉ có thể lưu phần đã tập hoặc hủy.")
        if payload.cursor != state["cursor"]:
            conflict("Vị trí hiệp đã thay đổi.")
        elapsed = (recorded if dated else stamp) - run["startedMs"]
        if (not run["activeSeconds"] <= payload.activeSeconds <= ceil(elapsed / 1000)
                or not dated and payload.activeSeconds - run["activeSeconds"] > ceil((stamp - run["updatedMs"]) / 1000) + 1):
            invalid("Thời gian hoạt động không hợp lệ.")
        run["activeSeconds"] = payload.activeSeconds
        if recorded is not None:
            state["recordedMs"] = recorded
        if action in ("SET", "SKIP"):
            if payload.cursor >= len(run["snapshot"]["steps"]) or state["paused"]:
                conflict("Hiệp không thể ghi ở trạng thái này.")
            if action == "SET":
                observed = sum(row.get("seconds", 0) for row in state["results"])
                if not payload.result or observed + payload.result.seconds > payload.activeSeconds:
                    invalid("Thiếu kết quả hoặc thời lượng các hiệp vượt thời gian buổi.")
                result = record_result(run["snapshot"]["steps"][payload.cursor], payload.result)
            else:
                result = {"mode": "SKIPPED"}
            state["results"].append(result)
            state["cursor"] += 1
        elif action == "CONFIRM_LAST":
            last = state["results"][-1] if state["results"] else {}
            if last.get("mode") != "NORMAL" or payload.value is None or payload.value > last["value"]:
                invalid("Chỉ có thể giảm số đã ghi cho hiệp Thông thường vừa thực hiện.")
            last["value"] = payload.value
        elif action in ("PAUSE", "RESUME"):
            state["paused"] = action == "PAUSE"
        elif closing:
            run["status"] = outcome(run, action)
            if run["source"] == "PLAN" and run["status"] in VISIBLE and not (payload.feedback and payload.feedback.effort):
                invalid("Chọn cảm nhận của bạn trước khi lưu.")
            state["feedback"] = payload.feedback.model_dump(mode="json", exclude_none=True) if payload.feedback else None
            state["kcalEstimate"] = kcal(run)
            reference = run["snapshot"].get("reference")
            if run["status"] in VISIBLE and reference:
                prior = next((row for row in await history(db, owner)
                              if row["source"] == run["source"] and row["snapshot"].get("reference") == reference), None)
                if prior:
                    state["previous"] = {key: prior[key] for key in ("id", "startedOn", "activeSeconds")}
            if run["source"] == "PLAN" and run["status"] in VISIBLE:
                await advance(db, owner, run)
                state["adjustment"] = await adjust(db, owner, run)
    await db.execute("UPDATE workout_runs SET status=:status,device=:device,epoch=:epoch,revision=revision+1,updated_ms=:at,"
                     "active_seconds=:activeSeconds,state=:state WHERE id=:id", {**run, "at": stamp, "state": dump(state)})
    await db.execute("INSERT INTO workout_run_commands (run_id,command_id,hash) VALUES (:id,:command,:hash)",
                     {**params, "hash": signature})
    return run_view(await lookup_run(db, owner, identifier))


@router.post(base + "/{identifier}/commands")
async def update_run(identifier: UUID, payload: Command, actor: Actor, db: DbDep):
    owner = uid(actor["id"])
    await lock_user(db, owner)
    return {"data": await transition(db, owner, str(identifier), payload)}


@router.get(base)
async def active_run(actor: Actor, db: DbDep):
    return {"data": await active(db, uid(actor["id"]))}


@router.get(base + "/journal")
async def get_journal(actor: Actor, db: DbDep, date: date | None = None,
                      source: Literal["PLAN", "CUSTOM_SET", "FREE", "TEST_RETAKE", "EXTRA"] | None = None,
                      status: Literal["COMPLETED", "PARTIAL"] | None = None):
    return {"data": await history(db, uid(actor["id"]), date, source, status)}


@router.post(base + "/offline/preparations")
async def prepare(payload: Preparation, actor: Actor, db: DbDep):
    owner, device, stamp = uid(actor["id"]), str(payload.device), millis()
    await lock_user(db, owner)
    current = await overview(db, actor)
    candidates = []
    if current["plan"] and current["plan"]["status"] == "ACTIVE":
        for row in [entry for entry in current["sessions"] if entry["status"] == "PENDING"][:3]:
            candidates.append(("PLAN", {"title": row["title"], "reference": row["sourceId"], "planId": current["plan"]["id"],
                                        "planSessionId": row["id"], "testKind": row["testKind"], "sequence": row["sequence"],
                                        "steps": freeze(row["items"])}))
    for row in current["sets"][:20]:
        candidates.append(("CUSTOM_SET", {"title": row["name"], "reference": row["id"], "steps": freeze(row["items"])}))
    await db.execute("DELETE FROM workout_offline_preparations WHERE user_id=:owner AND device=:device AND created_ms<:at",
                     {"owner": owner, "device": device, "at": stamp - 14 * DAY})
    weight = current["account"]["weightKg"] or (current["profile"] or {}).get("weightKg")
    output = []
    for kind, snapshot in candidates:
        identifier = str(uuid4())
        await db.execute("INSERT INTO workout_offline_preparations (id,user_id,device,source,snapshot,weight_kg,created_ms) "
                         "VALUES (:id,:owner,:device,:kind,:snapshot,:weight,:at)",
                         {"id": identifier, "owner": owner, "device": device, "kind": kind, "snapshot": dump(snapshot),
                          "weight": weight, "at": stamp})
        output.append({"id": identifier, "source": kind, "snapshot": snapshot, "expiresAt": stamp + 7 * DAY})
    return {"data": output}


@router.post(base + "/offline/sync")
async def sync(payload: Offline, actor: Actor, db: DbDep):
    owner, device, identifier = uid(actor["id"]), str(payload.device), str(payload.runId)
    await lock_user(db, owner)
    row = await db.fetch_one("SELECT * FROM workout_offline_preparations WHERE user_id=:owner AND device=:device AND id=:id",
                             {"id": str(payload.preparationId), "owner": owner, "device": device})
    if not row:
        missing()
    signature = digest(payload.model_dump(mode="json", exclude_none=True))
    if row["used_run"]:
        if uid(row["used_run"]) != identifier or row["request_hash"] != signature:
            conflict("Gói đồng bộ đã được sử dụng.")
        return {"data": run_view(await lookup_run(db, owner, identifier))}
    started = payload.startedMs
    stamp, day = millis(), local_day(started)
    if not row["created_ms"] <= started <= min(stamp, row["created_ms"] + 7 * DAY) or stamp - started > 7 * DAY:
        invalid("Gói tập offline đã hết hạn đồng bộ.")
    current = await active(db, owner)
    closing = payload.commands and payload.commands[-1].action in ("FINISH", "CANCEL")
    if current and not closing:
        conflict("Có buổi đang dở trên thiết bị khác.")
    kind, snapshot = row["source"], json_value(row["snapshot"])
    if kind == "PLAN":
        plan = await get_plan(db, owner, snapshot["planId"])
        session = next((entry for entry in await sessions(db, plan["id"]) if entry["id"] == snapshot["planSessionId"]), None)
        if (not session or plan["status"] != "ACTIVE" or plan["nextSequence"] != session["sequence"]
                or session["status"] != "PENDING" or await scheduled_session(db, owner, day)
                or current and current["planSessionId"] == session["id"]):
            kind, snapshot["testKind"], snapshot["convertedFromPlan"] = "EXTRA", None, True
    await insert_run(db, owner, identifier, device, kind, snapshot, row["weight_kg"], started, signature, "SYNCING")
    prior = started
    for entry in payload.commands:
        if (str(entry.device) != device or entry.epoch != 1 or entry.action == "TAKE_OVER" or entry.recordedMs is None
                or not prior <= entry.recordedMs <= stamp
                or entry.action not in ("FINISH", "CANCEL") and local_day(entry.recordedMs) != day):
            invalid("Tiến độ offline không thuộc thiết bị hoặc ngày tập.")
        prior = entry.recordedMs
        await transition(db, owner, identifier, entry, offline=True)
    await db.execute("UPDATE workout_runs SET status='IN_PROGRESS' WHERE id=:id AND status='SYNCING'", {"id": identifier})
    await db.execute("UPDATE workout_offline_preparations SET used_run=:run,request_hash=:hash WHERE id=:id",
                     {"id": str(payload.preparationId), "run": identifier, "hash": signature})
    return {"data": run_view(await lookup_run(db, owner, identifier))}


@router.patch(base + "/{identifier}")
async def edit_journal(identifier: UUID, payload: Journal, actor: Actor, db: DbDep):
    owner, key = uid(actor["id"]), str(identifier)
    await lock_user(db, owner)
    run = run_view(await lookup_run(db, owner, key))
    if run["status"] not in VISIBLE:
        missing()
    if run["revision"] != payload.revision:
        conflict("Nhật ký đã thay đổi.")
    if payload.remove:
        await db.execute("UPDATE workout_runs SET deleted_at=:at,revision=revision+1 WHERE id=:id", {"at": now(), "id": key})
        return {"data": None}
    if payload.undo:
        await undo(db, owner, run)
    fields = {"effort", "note", "pain", "painArea"} & payload.model_fields_set
    if (fields or payload.values) and today() > date.fromisoformat(run["startedOn"]) + timedelta(days=7):
        conflict("Chỉ sửa nhật ký trong vòng 7 ngày kể từ ngày tập.")
    state = run["state"]
    if fields:
        state["feedback"] = {**(state["feedback"] or {}), **payload.model_dump(include=fields)}
        if state["feedback"].get("pain") is False:
            state["feedback"].pop("painArea", None)
    for entry in payload.values:
        if entry.index >= len(state["results"]) or state["results"][entry.index]["mode"] == "SKIPPED":
            invalid("Không thể sửa hiệp chưa ghi.")
        result = state["results"][entry.index]
        step = run["snapshot"]["steps"][entry.index]
        ceiling = min(step["target"], result["seconds"]) if step["snapshot"]["measurement"] == "SECONDS" else step["target"]
        if result["mode"] == "NORMAL" and entry.value > ceiling:
            invalid("Số xác nhận vượt giới hạn của hiệp.")
        result["value"] = entry.value
    await db.execute("UPDATE workout_runs SET state=:state,revision=revision+1 WHERE id=:id", {"id": key, "state": dump(state)})
    return {"data": run_view(await lookup_run(db, owner, key))}


@router.get(base + "/{identifier}")
async def read_run(identifier: UUID, actor: Actor, db: DbDep):
    return {"data": run_view(await lookup_run(db, uid(actor["id"]), str(identifier)))}
