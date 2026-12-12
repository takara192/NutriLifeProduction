from collections import Counter
from datetime import UTC, date, datetime, time, timedelta
from decimal import Decimal, ROUND_HALF_UP
import hashlib
from math import ceil, isfinite
import re
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter
from pydantic import Field, StrictBool, StrictInt, field_validator

from ..account import owner_uuid
from ..account.common import dump_json, load_json
from ..planning.recipes import Actor, DbDep
from .health_connect import LOCAL, Payload, lock_actor, parse_stamp, stamp
from .legacy import Workout, create_record, prepare
from .motion import error, invalid, millis, normalize_analysis, normalize_timer, require_keys

router = APIRouter(prefix="/api/workout/training", tags=["Workout training"])
FINAL_STATES = ("COMPLETED", "PARTIAL", "ABANDONED")
NOTES = {
    "SHALLOW_RANGE": "Chú ý biên độ ở pha xuống trong buổi tới.",
    "INCOMPLETE_EXTENSION": "Trở về tư thế trên ổn định sau mỗi lần tập.",
    "HIP_DROPPED": "Giữ hông cùng đường với vai và cổ chân ở pha đẩy lên.",
    "HIP_RAISED": "Đưa hông về cùng đường với vai và cổ chân ở pha đẩy lên.",
}


def camera(code, reps, rest):
    squat = code == "squat"
    return {
        "exerciseCode": code, "targetReps": reps, "restSeconds": rest, "mode": "CAMERA",
        "title": "Squat" if squat else "Chống đẩy", "activityCode": "02056", "met": 3,
        "instruction": (
            "Đặt máy ngang bên hông, thấy vai đến cổ chân. Bắt đầu ở tư thế đứng và trở về tư thế trên sau mỗi lần."
            if squat else
            "Đặt máy ngang bên hông, thấy vai, khuỷu, cổ tay, hông và cổ chân. Bắt đầu ở tư thế tay duỗi."
        ),
    }


def walk(seconds, title="Đi bộ nhẹ", rest=0):
    return {
        "exerciseCode": "walking", "targetSeconds": seconds, "restSeconds": rest, "mode": "TIMER", "title": title,
        "instruction": "Đi chậm trên mặt phẳng ở nhịp thoải mái. Dùng đồng hồ để ghi khoảng thời gian đang đi.",
        "activityCode": "17151", "met": 2.3,
    }


def template(identifier, goal, title, minutes, description, *steps):
    return {"id": identifier, "goal": goal, "title": title, "minutes": minutes, "description": description,
            "steps": list(steps), "equipment": "Không cần dụng cụ"}


LIBRARY = (
    template("consistency-short", "CONSISTENCY", "Toàn thân ngắn", 8,
             "Một hiệp mỗi bài để bắt đầu thói quen tập đều.",
             walk(120, "Đi bộ khởi động"), camera("squat", 5, 45), camera("push_up", 4, 30), walk(120, "Đi bộ thả lỏng")),
    template("consistency-base", "CONSISTENCY", "Toàn thân cơ bản", 14,
             "Hai vòng squat và chống đẩy với thời gian nghỉ giữa các hiệp.",
             walk(180, "Đi bộ khởi động"), camera("squat", 6, 60), camera("push_up", 4, 60),
             camera("squat", 6, 60), camera("push_up", 4, 45), walk(180, "Đi bộ thả lỏng")),
    template("technique-short", "TECHNIQUE", "Tập trung vào squat", 9,
             "Lặp hai hiệp ngắn để chú ý biên độ và tư thế đứng cuối lần.",
             walk(120, "Đi bộ khởi động"), camera("squat", 5, 60), camera("squat", 5, 40), walk(150, "Đi bộ thả lỏng")),
    template("technique-base", "TECHNIQUE", "Kỹ thuật squat và chống đẩy", 15,
             "Hai hiệp mỗi bài để áp dụng góp ý ngay ở hiệp tiếp theo.",
             walk(180, "Đi bộ khởi động"), camera("squat", 6, 75), camera("squat", 6, 75),
             camera("push_up", 5, 75), camera("push_up", 5, 45), walk(180, "Đi bộ thả lỏng")),
    template("endurance-short", "ENDURANCE", "Đi bộ và vận động ngắn", 10,
             "Đi bộ nhẹ xen một hiệp squat.", walk(180, "Đi bộ khởi động"), camera("squat", 6, 45), walk(300)),
    template("endurance-base", "ENDURANCE", "Đi bộ kết hợp toàn thân", 18,
             "Hai chặng đi bộ kết hợp squat và chống đẩy.",
             walk(240, "Đi bộ khởi động"), camera("squat", 8, 45), walk(300),
             camera("push_up", 5, 45), walk(300, "Đi bộ thả lỏng")),
)


class TrainingGoal(Payload):
    goal: Literal["CONSISTENCY", "TECHNIQUE", "ENDURANCE"]
    level: Literal["NEW", "RETURNING"]
    minutes: StrictInt = Field(ge=10, le=45)
    days: list[StrictInt] = Field(min_length=1, max_length=7)

    @field_validator("days")
    @classmethod
    def unique_days(cls, values):
        if any(not 1 <= day <= 7 for day in values) or len(set(values)) != len(values):
            raise ValueError("Chọn ngày bạn có thể tập trong tuần.")
        return sorted(values)


class TrainingDate(Payload):
    date: date
    short: StrictBool | None = None


class Revision(Payload):
    revision: StrictInt = Field(ge=1, le=2**31 - 1)


class Reschedule(Revision):
    date: date


def today():
    return datetime.now(LOCAL).date()


def monday(day):
    return day - timedelta(days=day.weekday())


def conflict(message):
    return error(409, "TRAINING_STATE", message)


def check_revision(row, expected):
    if row["revision"] != expected:
        raise conflict("Buổi tập đã thay đổi. Tải lại trước khi tiếp tục.")


def choose_plan(goal, minutes, keep_easy=False):
    options = [item for item in LIBRARY if item["goal"] == goal["goal"]]
    matches = [item for item in options if item["minutes"] <= minutes]
    selected = (matches[0] if keep_easy else matches[-1]) if matches else options[0]
    result = []
    for step in selected["steps"]:
        step = dict(step)
        if step["mode"] == "CAMERA" and goal["level"] == "RETURNING":
            step["targetReps"] += 2
        result.append(step)
    return {**selected, "steps": result}


def whole(value, lower, upper, field):
    if type(value) is not int or not lower <= value <= upper:
        raise invalid(field, "Giá trị nằm ngoài khoảng cho phép.")
    return value


def result_input(raw, step):
    require_keys(raw, ("mode", "reps", "seconds", "analysis", "timer"), "result")
    mode = raw.get("mode")
    if mode == "SKIPPED" and len(raw) == 1:
        return {"mode": mode}
    if step["mode"] == "CAMERA" and mode in ("CAMERA", "MANUAL"):
        reps = whole(raw.get("reps"), 0, 500, "reps")
        if mode == "MANUAL":
            require_keys(raw, ("mode", "reps", "seconds"), "result")
            return {"mode": mode, "reps": reps, "seconds": whole(raw.get("seconds"), 1, 3600, "seconds")}
        require_keys(raw, ("mode", "reps", "analysis"), "result")
        analysis = normalize_analysis(raw.get("analysis"), step["exerciseCode"])
        if not analysis or analysis["algorithmVersion"] != "nm-motion-3" or analysis["captureId"] != step["captureId"]:
            raise invalid("analysis", "Kết quả camera cần thuộc đúng hiệp được giao.")
        return {"mode": mode, "reps": reps, "seconds": ceil(analysis["activeDurationMs"] / 1000), "analysis": analysis}
    if step["mode"] == "TIMER" and mode in ("TIMER", "MANUAL", "WEB_TIMER"):
        seconds = whole(raw.get("seconds"), 1, 3600, "seconds")
        if mode == "TIMER":
            require_keys(raw, ("mode", "seconds", "timer"), "result")
            timer = normalize_timer(raw.get("timer"), step["exerciseCode"])
            if not timer or timer["captureId"] != step["captureId"]:
                raise invalid("timer", "Đồng hồ cần thuộc đúng bước được giao.")
            return {"mode": mode, "seconds": seconds, "timer": timer}
        require_keys(raw, ("mode", "seconds"), "result")
        if mode == "WEB_TIMER" and seconds != step["targetSeconds"]:
            raise invalid("seconds", "Đồng hồ web cần hoàn tất thời lượng được giao.")
        return {"mode": mode, "seconds": seconds}
    raise invalid("mode", "Cách ghi không phù hợp bài được giao.")


def summarize(plan, results, weight):
    weight = float(weight) if weight is not None else None
    if weight is not None and (not isfinite(weight) or not 0 < weight <= 700):
        weight = None
    observed, recorded, measured, achieved = 0, 0, 0, 0
    weighted = Decimal("0")
    errors, titles = Counter(), {}
    poor_observation = False
    for step, result in zip(plan["steps"], results):
        if result["mode"] == "SKIPPED":
            continue
        recorded += 1
        target_hit = (result["reps"] >= step["targetReps"] if step["mode"] == "CAMERA"
                      else result["seconds"] >= step["targetSeconds"])
        achieved += int(target_hit)
        movement = 0
        analysis = result.get("analysis")
        if analysis:
            poor_observation |= (analysis["observedFrames"] * 2 < analysis["totalFrames"]
                                 or analysis["unassessedReps"] > analysis["meetsCriteriaReps"] + analysis["needsAdjustmentReps"])
            for rep in analysis["repetitions"]:
                if rep["status"] != "INSUFFICIENT_DATA":
                    movement += rep["endedOffsetMs"] - rep["startedOffsetMs"]
                    for code in rep["feedbackCodes"]:
                        if code in NOTES:
                            key = (step["exerciseCode"], code)
                            errors[key] += 1
                            titles[key] = step["title"]
        elif result.get("timer"):
            movement = result["timer"]["activeDurationMs"]
        elif result["mode"] == "WEB_TIMER":
            movement = result["seconds"] * 1000
        measured += int(movement > 0)
        observed += movement
        weighted += movement * (Decimal(str(step["met"])) - 1)
    focus = next((key for key, value in errors.most_common() if value >= 2), None)
    total = len(plan["steps"])
    if focus:
        takeaway = f"{titles[focus]} · {NOTES[focus[1]]}"
    elif poor_observation:
        takeaway = "Lần tới hãy đặt máy xa hơn để nhìn rõ các khớp trước khi bắt đầu."
    elif achieved == total:
        takeaway = "Bạn đã đạt mục tiêu của buổi. Tiếp tục buổi được giao theo lịch."
    else:
        takeaway = "Buổi sau, chọn bản ngắn nếu hôm nay bạn chưa có đủ thời gian hoàn thành."
    status = "INSUFFICIENT_OBSERVATION" if not observed else "MISSING_WEIGHT" if weight is None else "ESTIMATED"
    kcal = None
    if status == "ESTIMATED":
        kcal = float((weighted * Decimal(str(weight)) / 3_600_000).quantize(Decimal("0.1"), rounding=ROUND_HALF_UP))
    energy = {"method": "adult-compendium-2024-guided-v1", "status": status, "observedMovementMs": observed,
              "measuredSteps": measured, "recordedSteps": recorded, "weightKg": weight, "activeKcal": kcal}
    return {"achievedSteps": achieved, "recordedSteps": recorded, "totalSteps": total, "takeaway": takeaway,
            "keepEasy": bool(focus or poor_observation), "energy": energy}


async def goal_for(db, owner, day):
    raw = await db.scalar("SELECT TOP (1) data_json FROM dbo.training_goals WHERE user_id = :owner "
                          "AND effective_on <= :day ORDER BY effective_on DESC", {"owner": owner, "day": day.isoformat()})
    return load_json(raw, None)


async def active_session(db, owner):
    return await db.fetch_one("SELECT * FROM dbo.training_sessions WHERE user_id = :owner AND status = 'ACTIVE'",
                              {"owner": owner})


async def own(db, owner, identifier):
    row = await db.fetch_one("SELECT * FROM dbo.training_sessions WHERE id = :id AND user_id = :owner",
                             {"owner": owner, "id": str(identifier)})
    if not row or row["status"] == "VOID":
        raise error(404, "TRAINING_NOT_FOUND", "Không tìm thấy buổi tập theo lịch.")
    return row


async def recent(db, owner, cutoff=None):
    row = await db.fetch_one(
        "SELECT TOP (1) workout_id, summary_json FROM dbo.training_sessions WHERE user_id = :owner "
        "AND summary_json IS NOT NULL AND status IN ('COMPLETED', 'PARTIAL') AND finished_at <= :cutoff "
        "ORDER BY finished_at DESC, id", {"owner": owner, "cutoff": stamp(cutoff)},
    )
    return {"workoutId": row["workout_id"], **load_json(row["summary_json"], {})} if row else None


def present(row):
    return {
        "id": row["id"], "plannedOn": row["planned_on"], "scheduledOn": row["scheduled_on"],
        "status": row["status"], "revision": row["revision"], "goal": load_json(row["goal_json"], {}),
        "plan": load_json(row["plan_json"], {}), "results": load_json(row["results_json"], []),
        "workoutId": row["workout_id"], "summary": load_json(row["summary_json"], None),
        "restUntil": row["rest_until"], "serverNow": millis(),
    }


def slot(row):
    plan = load_json(row["plan_json"], {})
    return {"date": row["planned_on"], "scheduledOn": row["scheduled_on"],
            "id": None if row["status"] == "VOID" else row["id"], "status": row["status"],
            "title": plan["title"], "minutes": plan["minutes"]}


@router.get("")
async def training(actor: Actor, db: DbDep, weekStart: date | None = None):
    current = today()
    week = weekStart or monday(current)
    if week.weekday():
        raise invalid("weekStart", "Chọn ngày thứ Hai bắt đầu tuần (YYYY-MM-DD).")
    owner = owner_uuid(actor["id"])
    end = week + timedelta(days=6)
    goal = await goal_for(db, owner, end)
    from_day, to_day = week.isoformat(), end.isoformat()
    rows = await db.fetch_all(
        "SELECT * FROM dbo.training_sessions WHERE user_id = :owner AND planned_on BETWEEN :start AND :end ORDER BY scheduled_on",
        {"owner": owner, "start": from_day, "end": to_day},
    )
    recommendation = await recent(db, owner, datetime.combine(end + timedelta(days=1), time.min, LOCAL))
    projected = {}
    if goal:
        plan = choose_plan(goal, goal["minutes"], bool(recommendation and recommendation.get("keepEasy")))
        for day in goal["days"]:
            day_iso = (week + timedelta(days=day - 1)).isoformat()
            projected[day_iso] = {"date": day_iso, "scheduledOn": day_iso, "id": None,
                                  "status": "MISSED" if day_iso < current.isoformat() else "PLANNED",
                                  "title": plan["title"], "minutes": plan["minutes"]}
    projected.update({row["planned_on"]: slot(row) for row in rows})
    schedule = sorted(projected.values(), key=lambda item: item["scheduledOn"])
    active = await active_session(db, owner)
    return {"data": {"today": current, "week": week, "goal": goal, "schedule": schedule, "library": LIBRARY,
                     "recommendation": recommendation, "activeSession": slot(active) if active else None,
                     "completed": sum(item["status"] == "COMPLETED" for item in schedule),
                     "partial": sum(item["status"] == "PARTIAL" for item in schedule)}}


@router.put("/goal")
async def set_goal(body: TrainingGoal, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    goal = body.model_dump()
    params = {"owner": owner, "day": today().isoformat(), "goal": dump_json(goal)}
    changed = await db.execute(
        "UPDATE dbo.training_goals SET data_json = :goal WHERE user_id = :owner AND effective_on = :day", params,
    )
    if not changed:
        await db.execute(
            "INSERT INTO dbo.training_goals (user_id, effective_on, data_json) VALUES (:owner, :day, :goal)", params,
        )
    return {"data": goal}


@router.post("/sessions")
async def assign(body: TrainingDate, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    current = today()
    goal = await goal_for(db, owner, current)
    if not goal:
        raise invalid("goal", "Đặt mục tiêu tập trước.")
    week, day = monday(current), body.date
    if day.isoweekday() not in goal["days"] or not week <= day <= week + timedelta(days=13):
        raise invalid("date", "Chọn một buổi được giao trong tuần này hoặc tuần tới.")
    values = {"owner": owner, "day": day.isoformat()}
    existing = await db.fetch_one("SELECT * FROM dbo.training_sessions WHERE user_id = :owner AND planned_on = :day", values)
    if existing:
        if existing["status"] == "VOID":
            raise conflict("Buổi đã xóa khỏi nhật ký.")
        if existing["status"] != "PLANNED" or not body.short:
            return {"data": present(existing)}
    elif await db.fetch_one("SELECT id FROM dbo.training_sessions WHERE user_id = :owner AND scheduled_on = :day", values):
        raise conflict("Ngày đó đã có buổi khác.")
    recommended = await recent(db, owner)
    snapshot_goal = load_json(existing["goal_json"], {}) if existing else goal
    plan = choose_plan(snapshot_goal, 10 if body.short else snapshot_goal["minutes"],
                       bool(recommended and recommended.get("keepEasy")))
    plan["steps"] = [{**item, "captureId": str(uuid4())} for item in plan["steps"]]
    identifier = existing["id"] if existing else str(uuid4())
    values.update(id=identifier, goal=dump_json(snapshot_goal), plan=dump_json(plan))
    if existing:
        await db.execute("UPDATE dbo.training_sessions SET plan_json = :plan, revision = revision + 1 "
                         "WHERE id = :id AND user_id = :owner", values)
    else:
        await db.execute(
            "INSERT INTO dbo.training_sessions (id, user_id, planned_on, scheduled_on, status, revision, "
            "goal_json, plan_json, results_json) VALUES (:id, :owner, :day, :day, 'PLANNED', 1, :goal, :plan, N'[]')", values,
        )
    return {"data": present(await own(db, owner, identifier))}


@router.get("/sessions/{identifier}")
async def detail(identifier: UUID, actor: Actor, db: DbDep):
    return {"data": present(await own(db, owner_uuid(actor["id"]), identifier))}


@router.put("/sessions/{identifier}/schedule")
async def schedule(identifier: UUID, body: Reschedule, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    row = await own(db, owner, identifier)
    check_revision(row, body.revision)
    if row["status"] != "PLANNED":
        raise conflict("Chỉ dời lịch cho buổi chưa bắt đầu.")
    day = body.date
    if day.isoformat() == row["scheduled_on"]:
        return {"data": present(row)}
    goal = load_json(row["goal_json"], {})
    params = {"owner": owner, "id": row["id"], "day": day.isoformat()}
    occupied = await db.fetch_one("SELECT id FROM dbo.training_sessions WHERE user_id = :owner AND scheduled_on = :day", params)
    if day < today() or monday(day) != monday(date.fromisoformat(row["planned_on"])) or occupied or day.isoweekday() in goal["days"]:
        raise invalid("date", "Chọn một ngày còn trống trong tuần của buổi tập.")
    await db.execute("UPDATE dbo.training_sessions SET scheduled_on = :day, revision = revision + 1 "
                     "WHERE id = :id AND user_id = :owner", params)
    return {"data": present(await own(db, owner, identifier))}


@router.post("/sessions/{identifier}/start")
async def start(identifier: UUID, body: Revision, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    row = await own(db, owner, identifier)
    if row["status"] == "ACTIVE":
        return {"data": present(row)}
    check_revision(row, body.revision)
    if row["status"] != "PLANNED" or row["scheduled_on"] > today().isoformat():
        raise conflict("Buổi chưa đến ngày hoặc đã kết thúc.")
    if await active_session(db, owner):
        raise conflict("Hoàn tất buổi đang tập trước khi bắt đầu buổi khác.")
    await db.execute("UPDATE dbo.training_sessions SET status = 'ACTIVE', started_at = :now, revision = revision + 1 "
                     "WHERE id = :id AND user_id = :owner", {"owner": owner, "id": row["id"], "now": stamp()})
    return {"data": present(await own(db, owner, identifier))}


@router.get("/sessions/{identifier}/capture")
async def capture(identifier: UUID, actor: Actor, db: DbDep):
    session = present(await own(db, owner_uuid(actor["id"]), identifier))
    index = len(session["results"])
    if (session["status"] != "ACTIVE" or index >= len(session["plan"]["steps"])
            or (session["restUntil"] or 0) > millis()):
        raise conflict("Bước tập hiện tại chưa thể mở.")
    return {"data": {"index": index, **session["plan"]["steps"][index]}}


@router.put("/sessions/{identifier}/steps/{index}")
async def submit_result(identifier: UUID, index: str, body: dict, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    row = await own(db, owner, identifier)
    session = present(row)
    steps, results = session["plan"]["steps"], session["results"]
    if not re.fullmatch(r"0|[1-9][0-9]{0,2}", index) or int(index) >= len(steps):
        raise invalid("index", "Chỉ số bước không hợp lệ.")
    offset, now = int(index), millis()
    step = steps[offset]
    entry = result_input(body, step)
    if offset < len(results) and {key: value for key, value in results[offset].items() if key != "completedAt"} == entry:
        return {"data": session}
    if session["status"] != "ACTIVE" or offset != len(results) or (session["restUntil"] or 0) > now:
        raise conflict("Bước đã đổi hoặc còn thời gian nghỉ. Tải lại buổi tập.")
    since = max(int(parse_stamp(row["started_at"]).timestamp() * 1000), session["restUntil"] or 0,
                results[-1].get("completedAt", 0) if results else 0)
    if entry["mode"] == "WEB_TIMER" and now - since + 1500 < entry["seconds"] * 1000:
        raise conflict("Đồng hồ chưa đủ thời gian. Chờ kết thúc bước rồi xác nhận lại.")
    rest_until = (
        now + step["restSeconds"] * 1000
        if entry["mode"] != "SKIPPED" and offset + 1 < len(steps) and step["restSeconds"] > 0 else None
    )
    await db.execute("UPDATE dbo.training_sessions SET results_json = :results, rest_until = :rest, revision = revision + 1 "
                     "WHERE id = :id AND user_id = :owner",
                     {"id": row["id"], "owner": owner, "rest": rest_until,
                      "results": dump_json([*results, {**entry, "completedAt": now}])})
    return {"data": present(await own(db, owner, identifier))}


def workout_for(row, session):
    exercises, duration = [], 0
    for step, entry in zip(session["plan"]["steps"], session["results"]):
        if entry["mode"] == "SKIPPED":
            continue
        duration += entry["seconds"]
        item = {"exerciseTypeId": step["exerciseCode"]}
        if step["mode"] == "CAMERA":
            item["sets"] = [{"confirmedReps": entry["reps"], "recordedDurationSeconds": entry["seconds"],
                              "analysis": entry.get("analysis")}]
        else:
            item.update(continuousDurationSeconds=entry["seconds"], sets=[], timer=entry.get("timer"))
        exercises.append(item)
    return Workout(name=session["plan"]["title"], startedAt=parse_stamp(row["started_at"]),
                   recordedDurationSeconds=duration, items=exercises) if exercises else None


@router.post("/sessions/{identifier}/finish")
async def finish(identifier: UUID, body: Revision, actor: Actor, db: DbDep):
    owner = await lock_actor(db, actor)
    row = await own(db, owner, identifier)
    if row["status"] in FINAL_STATES:
        return {"data": present(row)}
    check_revision(row, body.revision)
    if row["status"] != "ACTIVE":
        raise conflict("Bắt đầu buổi trước khi kết thúc.")
    session = present(row)
    weight = await db.scalar("SELECT weight_kg FROM dbo.profiles WHERE user_id = :id", {"id": actor["id"]})
    summary = summarize(session["plan"], session["results"], weight)
    journal = workout_for(row, session)
    workout_id = None
    if journal:
        prepared, types = await prepare(db, journal)
        key = "guided-" + row["id"]
        payload_hash = hashlib.sha256(row["results_json"].encode()).hexdigest()
        logged, _ = await create_record(db, owner, key, payload_hash, prepared, types)
        workout_id = logged["id"]
        await db.execute("UPDATE dbo.workouts SET coach_energy_json = :energy WHERE id = :id AND user_id = :owner",
                         {"id": workout_id, "owner": owner, "energy": dump_json(summary["energy"])})
    status = ("COMPLETED" if summary["achievedSteps"] == summary["totalSteps"] else
              "PARTIAL" if summary["recordedSteps"] else "ABANDONED")
    await db.execute(
        "UPDATE dbo.training_sessions SET status = :status, finished_at = :now, rest_until = NULL, workout_id = :workout, "
        "summary_json = :summary, revision = revision + 1 WHERE id = :id AND user_id = :owner",
        {"owner": owner, "id": row["id"], "status": status, "now": stamp(), "workout": workout_id,
         "summary": dump_json(summary)},
    )
    return {"data": present(await own(db, owner, identifier))}
