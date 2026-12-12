from collections import Counter, defaultdict
from datetime import date as LocalDate, datetime, timedelta, timezone
import re
import unicodedata

from fastapi import APIRouter, Query
from pydantic import Field

from ..planning.common import invalid, iso, json_value, monday, today, uid
from ..planning.recipes import Actor, DbDep, Payload
from .execution import Period, active, base, history
from .planning import overview

router = APIRouter()


def period_bounds(period, date):
    if period == "WEEK":
        first = monday(date)
        return first, first + timedelta(days=6)
    if period == "MONTH":
        first = date.replace(day=1)
        following = (first + timedelta(days=32)).replace(day=1)
        return first, following - timedelta(days=1)
    return date.replace(month=1, day=1), date.replace(month=12, day=31)


def test_items(run):
    if not run["snapshot"].get("testKind"):
        return []
    result = {}
    readings = run["state"]["results"]
    for index, step in enumerate(run["snapshot"]["steps"]):
        snap = step["snapshot"]
        if snap["category"] != "MAIN":
            continue
        key = "/".join((step["exerciseCode"], step["variantCode"], snap["measurement"]))
        row = result.setdefault(key, {"key": key, "name": snap["exerciseName"], "variant": snap["name"],
                                    "unit": snap["measurement"], "target": step["target"], "measured": None})
        analysis = readings[index].get("analysis") if index < len(readings) else None
        if analysis:
            reading = analysis["count"] if snap["measurement"] == "REPS" else analysis["qualified"]
            row["measured"] = max(row["measured"] or 0, reading)
    return list(result.values())


def advice(runs, plan, current):
    if not plan or plan["status"] != "COMPLETED":
        return None
    attempts = [row for row in runs if row["snapshot"].get("planId") == plan["id"] and row["snapshot"].get("testKind") == "FINAL"]
    if not attempts or current > LocalDate.fromisoformat(attempts[0]["startedOn"]) + timedelta(days=14):
        return None
    latest = attempts[0]
    template = next((row for row in attempts if row["source"] == "PLAN"), latest)
    items = test_items(template)
    values = defaultdict(list)
    for run in attempts:
        for item in test_items(run):
            if item["measured"] is not None:
                values[item["key"]].append(item["measured"])
    for item in items:
        item["measured"] = max(values[item["key"]], default=None)
    missing_ai = any(item["measured"] is None for item in items)
    passed = bool(items) and all(item["measured"] is not None and item["measured"] >= item["target"] for item in items)
    level = {"BEGINNER": "MEDIUM", "MEDIUM": "ADVANCED", "ADVANCED": None}[plan["level"]] if passed else None
    return {"type": "RETAKE" if missing_ai else "LEVEL_UP" if level else "REPEAT", "passed": passed, "nextLevel": level,
            "planId": plan["id"], "sessionId": latest["planSessionId"], "items": items,
            "canRetake": missing_ai and len(attempts) < 3 and latest["startedOn"] < iso(current)}


def summarize(runs, goal_rows, details, period, reference, current):
    first, last = period_bounds(period, reference)
    selection = [run for run in runs if iso(first) <= run["startedOn"] <= iso(last)]
    groups, chart, tests, weeks = {}, Counter(), [], defaultdict(set)
    for run in runs:
        weeks[monday(LocalDate.fromisoformat(run["startedOn"]))].add(run["startedOn"])
    for run in selection:
        stamp = run["startedOn"]
        week = monday(LocalDate.fromisoformat(stamp))
        slot = stamp if period == "WEEK" else iso(week) if period == "MONTH" else stamp[:7]
        chart[slot] += 1
        test = test_items(run)
        if test:
            previous = {}
            for earlier in runs:
                if earlier["startedMs"] < run["startedMs"]:
                    for item in test_items(earlier):
                        if item["measured"] is not None:
                            previous.setdefault(item["key"], item["measured"])
            tests.append({"id": run["id"], "date": stamp, "title": run["snapshot"]["title"],
                          "items": [{**row, "previousMeasured": previous.get(row["key"])} for row in test]})
        for step, result in zip(run["snapshot"]["steps"], run["state"]["results"]):
            if result["mode"] == "SKIPPED":
                continue
            snapshot = step["snapshot"]
            unit = snapshot["measurement"]
            key = "/".join((step["exerciseCode"], step["variantCode"], unit))
            entry = groups.setdefault(key, {"key": key, "name": snapshot["exerciseName"], "variant": snapshot["name"],
                                           "unit": unit, "confirmed": 0, "best": 0, "quality": {}, "faults": Counter()})
            entry["confirmed"] += result["value"]
            entry["best"] = max(entry["best"], result["value"])
            raw = result.get("analysis")
            if raw:
                point = entry["quality"].setdefault((week, raw["version"]), {
                    "week": iso(week), "version": raw["version"], "qualified": 0, "observed": 0,
                })
                point["qualified"] += raw["qualified"]
                point["observed"] += raw["qualified"] + raw["adjust"]
                entry["faults"].update(fault for rep in raw["repetitions"] for fault in rep["issues"])
    for entry in groups.values():
        entry["quality"] = list(entry["quality"].values())
    this_week = monday(current)
    goals = {iso(row["week_start"]): row["target"] for row in goal_rows}
    target = goals.get(iso(this_week), (details["profile"] or {}).get("sessionsPerWeek"))
    streak = int(bool(target and len(weeks[this_week]) >= target))
    earlier = this_week - timedelta(days=7)
    while iso(earlier) in goals and len(weeks[earlier]) >= goals[iso(earlier)]:
        streak += 1
        earlier -= timedelta(days=7)
    if period == "YEAR":
        slots = [f"{first.year:04d}-{month:02d}" for month in range(1, 13)]
    else:
        cursor, count = (monday(first), 7) if period == "MONTH" else (first, 1)
        slots = []
        while cursor <= last:
            slots.append(iso(cursor))
            cursor += timedelta(days=count)
    estimates = [row["state"]["kcalEstimate"] for row in selection if row["state"].get("kcalEstimate") is not None]
    return {"first": iso(first), "last": iso(last), "count": len(selection),
            "complete": sum(row["status"] == "COMPLETED" for row in selection),
            "planned": sum(row["source"] == "PLAN" for row in selection), "activeSeconds": sum(row["activeSeconds"] for row in selection),
            "kcalEstimate": round(sum(estimates), 1) if estimates else None,
            "week": {"days": len(weeks[this_week]), "target": target, "streak": streak},
            "chart": [[slot, chart[slot]] for slot in slots], "exercises": list(groups.values()),
            "tests": tests, "today": details["today"], "plan": details["plan"],
            "suggestion": advice(runs, details["plan"], current)}


async def progress_view(db, actor, period, reference):
    owner = uid(actor["id"])
    runs = await history(db, owner)
    goals = await db.fetch_all("SELECT week_start,target FROM workout_week_targets WHERE user_id=:owner", {"owner": owner})
    details = await overview(db, actor)
    result = summarize(runs, goals, details, period, reference, today())
    plan = details["plan"]
    if plan and plan["status"] == "ACTIVE" and plan["level"] != "BEGINNER":
        lower = await db.scalar("SELECT COUNT(*) FROM workout_adjustments WHERE plan_id=:id AND direction='LOWER' AND undone_at IS NULL",
                                {"id": plan["id"]})
        if lower >= 3:
            result["suggestion"] = {"type": "LOWER", "nextLevel": "MEDIUM" if plan["level"] == "ADVANCED" else "BEGINNER",
                                    "canRetake": False, "items": []}
    return result, runs


@router.get(base + "/progress")
async def progress(actor: Actor, db: DbDep, date: LocalDate | None = None, period: Period = "WEEK"):
    stats, _ = await progress_view(db, actor, period, date or today())
    return {"data": stats}


@router.get(base + "/today")
async def home(actor: Actor, db: DbDep):
    current = await active(db, uid(actor["id"]))
    stats, history_rows = await progress_view(db, actor, "WEEK", today())
    upcoming, plan = stats["today"]["next"], stats["plan"]
    plan_info = {"total": plan["total"], "done": min(plan["total"], plan["nextSequence"] - 1)} if plan else None
    if current:
        daily = {"kind": "IN_PROGRESS", "title": current["snapshot"]["title"]}
    else:
        daily = {"kind": stats["today"]["kind"], "title": upcoming["title"] if upcoming else None,
                 "items": len(upcoming.get("items", [])) if upcoming else None,
                 "minutes": upcoming["minutes"] if upcoming else None, "planId": plan["id"] if upcoming else None,
                 "sessionId": upcoming["id"] if upcoming else None}
    latest = history_rows[0] if history_rows else None
    return {"data": {"today": daily, "week": stats["week"], "plan": plan_info,
                     "latest": {"id": latest["id"], "title": latest["snapshot"]["title"],
                                "date": latest["startedOn"]} if latest else None}}


@router.get(base + "/energy")
async def energy(actor: Actor, db: DbDep, to: LocalDate, from_: LocalDate = Query(alias="from")):
    if not from_ <= to <= from_ + timedelta(days=366):
        invalid("Chọn khoảng tối đa một năm.")
    days = defaultdict(float)
    for run in await history(db, uid(actor["id"])):
        amount = run["state"].get("kcalEstimate")
        if amount is not None and iso(from_) <= run["startedOn"] <= iso(to):
            days[run["startedOn"]] += amount
    return {"data": [{"date": key, "estimated": True, "method": "met-weight-duration", "kcal": round(value, 1)}
                     for key, value in sorted(days.items())]}


def week_start(value):
    week = value or monday(today())
    if week.weekday():
        invalid("Tuần phải bắt đầu vào thứ Hai.")
    return week


def week_bounds(week):
    first = datetime.combine(week, datetime.min.time(), timezone(timedelta(hours=7))).astimezone(timezone.utc)
    return {"first": first.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
            "last": (first + timedelta(days=7)).isoformat(timespec="milliseconds").replace("+00:00", "Z")}


def local_started(value):
    return (datetime.fromisoformat(value.replace("Z", "+00:00")) + timedelta(hours=7)).date().isoformat()


async def legacy_week(db, owner, week):
    return await db.fetch_all("SELECT id,name,started_at,duration_seconds FROM workouts WHERE user_id=:owner "
                              "AND deleted_at IS NULL AND started_at>=:first AND started_at<:last ORDER BY started_at DESC,id DESC",
                              {"owner": owner, **week_bounds(week)})


async def guided_week(db, owner, week, exercise=None):
    rows = []
    for run in await history(db, owner, period=(week, week + timedelta(days=6))):
        sets = [(step, result) for step, result in zip(run["snapshot"]["steps"], run["state"]["results"])
                if result["mode"] != "SKIPPED" and (exercise is None or step["exerciseCode"] == exercise)]
        if exercise is None or sets:
            started = datetime.fromtimestamp(run["startedMs"] / 1000, timezone.utc)
            rows.append({"id": run["id"], "name": run["snapshot"]["title"], "kind": "GUIDED", "sets": sets,
                         "started_at": started.isoformat(timespec="milliseconds").replace("+00:00", "Z"),
                         "duration_seconds": run["activeSeconds"]})
    return rows


async def combined_week(db, owner, week, exercise=None):
    if exercise is None:
        legacy = await legacy_week(db, owner, week)
    else:
        legacy = await exercise_rows(db, owner, week, exercise["id"]) if exercise["legacy"] else []
    guided = await guided_week(db, owner, week, exercise["code"] if exercise else None)
    return sorted(legacy + guided, key=lambda row: (row["started_at"], row["id"]), reverse=True)


@router.get("/api/workout/reports/workouts/weekly")
async def weekly_report(actor: Actor, db: DbDep, weekStart: LocalDate | None = None):
    week = week_start(weekStart)
    groups = defaultdict(list)
    for row in await combined_week(db, uid(actor["id"]), week):
        groups[local_started(row["started_at"])].append(row["duration_seconds"])
    days = [{"date": iso(week + timedelta(days=offset)), "workoutCount": len(items), "recordedDurationSeconds": sum(items)}
            for offset in range(7) for items in [groups[iso(week + timedelta(days=offset))]]]
    return {"data": {"weekStart": iso(week), "timeZone": "Asia/Ho_Chi_Minh",
                     "workoutCount": sum(row["workoutCount"] for row in days),
                     "recordedDayCount": sum(bool(row["workoutCount"]) for row in days),
                     "recordedDurationSeconds": sum(row["recordedDurationSeconds"] for row in days), "days": days}}


def fold(value):
    return "".join(char for char in unicodedata.normalize("NFD", value.casefold().replace("đ", "d"))
                   if not unicodedata.combining(char))


def evidence(row):
    return {"id": uid(row["id"]), "title": row["name"], "startedAt": row["started_at"],
            "kind": row.get("kind", "LEGACY")}


async def exercise_rows(db, owner, week, identifier):
    return await db.fetch_all("SELECT TOP (26) w.id,w.name,w.started_at,w.duration_seconds FROM workouts w WHERE w.user_id=:owner "
                              "AND w.deleted_at IS NULL AND w.started_at>=:first AND w.started_at<:last AND EXISTS "
                              "(SELECT 1 FROM workout_exercises e WHERE e.workout_id=w.id AND e.exercise_type_id=:type) "
                              "ORDER BY w.started_at DESC,w.id DESC", {"owner": owner, "type": identifier, **week_bounds(week)})


async def exercise_catalog(db):
    legacy = await db.fetch_all("SELECT id,code,name FROM exercise_types WHERE is_active=1")
    catalog = await db.fetch_all("SELECT code,name FROM workout_catalog_exercises WHERE active=1")
    entries = {row["code"]: {**row, "legacy": True} for row in legacy}
    for row in catalog:
        entries.setdefault(row["code"], {**row, "legacy": False, "id": "guided:" + row["code"]})
    return sorted(entries.values(), key=lambda row: fold(row["name"]))


@router.get("/api/workout/progress/exercises")
async def progress_exercises(_actor: Actor, db: DbDep):
    return {"data": [{"id": row["id"], "name": row["name"]} for row in await exercise_catalog(db)]}


@router.get("/api/workout/progress/exercises/{identifier}")
async def exercise_history(identifier: str, actor: Actor, db: DbDep, weekStart: LocalDate | None = None):
    exercise = next((row for row in await exercise_catalog(db) if row["id"] == identifier), None)
    if not exercise:
        if identifier.startswith("guided:"):
            catalog = await db.fetch_one("SELECT code,name FROM workout_catalog_exercises WHERE code=:id", {"id": identifier[7:]})
            exercise = {**catalog, "id": identifier, "legacy": False} if catalog else None
        else:
            legacy = await db.fetch_one("SELECT id,code,name FROM exercise_types WHERE id=:id", {"id": identifier})
            exercise = {**legacy, "legacy": True} if legacy else None
    if not exercise:
        invalid("Bài tập không tồn tại.")
    owner, week = uid(actor["id"]), week_start(weekStart)
    rows = await combined_week(db, owner, week, exercise)
    totals = dict.fromkeys(("confirmedReps", "recordedSeconds", "confirmedSets", "cameraSets", "meetsCriteriaReps",
                            "needsAdjustmentReps", "unassessedReps", "qualifiedHoldMs", "unobservedHoldMs"), 0)
    for row in rows[:25]:
        if row.get("kind") == "GUIDED":
            for step, result in row["sets"]:
                totals["confirmedSets"] += 1
                totals["recordedSeconds"] += result["seconds"]
                reps = step["snapshot"]["measurement"] == "REPS"
                if reps:
                    totals["confirmedReps"] += result["value"]
                if raw := result.get("analysis"):
                    totals["cameraSets"] += 1
                    if reps:
                        totals["meetsCriteriaReps"] += raw["qualified"]
                        totals["needsAdjustmentReps"] += raw["adjust"]
                        totals["unassessedReps"] += raw["unknown"]
                    else:
                        totals["qualifiedHoldMs"] += raw["qualified"] * 1000
                        totals["unobservedHoldMs"] += raw["unknown"] * 1000
            continue
        items = await db.fetch_all("SELECT id,continuous_seconds FROM workout_exercises WHERE workout_id=:id AND exercise_type_id=:type",
                                   {"id": row["id"], "type": identifier})
        for item in items:
            totals["recordedSeconds"] += item["continuous_seconds"] or 0
            for entry in await db.fetch_all("SELECT s.reps,s.duration_seconds,A.data_json FROM workout_sets s "
                                            "LEFT JOIN workout_set_analyses A ON A.workout_set_id=s.id "
                                            "WHERE s.workout_exercise_id=:id", {"id": item["id"]}):
                totals["confirmedSets"] += 1
                totals["confirmedReps"] += entry["reps"] or 0
                totals["recordedSeconds"] += entry["duration_seconds"] or 0
                raw = json_value(entry["data_json"])
                if raw:
                    totals["cameraSets"] += 1
                    for key in ("meetsCriteriaReps", "needsAdjustmentReps", "unassessedReps"):
                        totals[key] += raw.get(key, 0)
                    totals["qualifiedHoldMs"] += (raw.get("hold") or {}).get("qualifiedMs", 0)
                    totals["unobservedHoldMs"] += (raw.get("hold") or {}).get("unobservedMs", 0)
    return {"data": {"exercise": {key: exercise[key] for key in ("id", "code", "name")},
                     "totals": totals, "workouts": [evidence(row) for row in rows[:25]],
                     "truncated": len(rows) > 25}}


class Question(Payload):
    question: str = Field(min_length=1, max_length=250)
    weekStart: LocalDate | None = None


@router.post("/api/workout/progress/questions")
async def answer(payload: Question, actor: Actor, db: DbDep):
    owner, week, text = uid(actor["id"]), week_start(payload.weekStart), fold(payload.question)
    info = {"scope": "INTERNAL", "weekStart": iso(week), "evidence": [], "truncated": False}
    recent = re.search("gan nhat|lan cuoi", text)
    duration = re.search("bao lau|thoi luong|tong.*phut|may phut", text)
    count = re.search("bao nhieu buoi|may buoi|so buoi", text)
    exercises = await exercise_catalog(db)
    exercise = next((row for row in exercises if len(fold(row["name"])) > 2 and fold(row["name"]) in text), None)
    by_exercise = exercise if re.search("lich su|hiep|tap", text) else None
    if re.search("tuan truoc|tuan sau|thang|hom qua|nam nay", text):
        message = "Hãy chọn tuần cần xem ở phía trên, rồi gửi lại câu hỏi."
    elif recent or duration or count or by_exercise:
        rows = await combined_week(db, owner, week, by_exercise)
        if recent:
            message = "Đây là buổi gần nhất trong tuần." if rows else "Chưa có buổi tập nội bộ nào trong tuần này."
        elif by_exercise:
            message = f"Đây là các buổi có {exercise['name']} trong tuần." if rows else "Chưa có buổi nào ghi bài này."
        elif count:
            message = f"Tuần này bạn đã ghi {len(rows)} buổi tập nội bộ."
        else:
            minutes = sum(row["duration_seconds"] for row in rows) / 60
            message = f"Tổng thời lượng đã ghi trong tuần này là {minutes:.1f} phút."
        info["evidence"] = [evidence(row) for row in rows[:1 if recent else 25]]
        info["truncated"] = not recent and len(rows) > 25
    else:
        message = "Bạn có thể hỏi số buổi tập, thời lượng, lần tập gần nhất hoặc lịch sử một bài trong tuần đã chọn."
    return {"data": {**info, "message": message}}
