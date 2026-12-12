from math import ceil, floor
from uuid import uuid4

from ..planning.common import dump, fail, json_value, now, uid
from .library import snapshots


def reached(run):
    results = run["state"]["results"]
    return run["status"] == "COMPLETED" and all(
        step["snapshot"]["category"] != "MAIN" or index < len(results) and results[index].get("value", 0) >= step["target"]
        for index, step in enumerate(run["snapshot"]["steps"])
    )


def direction(current, previous):
    feedback = current["state"]["feedback"] or {}
    if feedback.get("pain"):
        return "PAIN"
    effort = feedback.get("effort")
    if not previous or (previous["state"]["feedback"] or {}).get("effort") != effort:
        return None
    if effort == "HARD":
        return "LOWER"
    if effort == "EASY" and reached(current) and reached(previous):
        return "RAISE"
    return None


async def apply(db, change, values):
    await db.execute(
        "UPDATE workout_plan_items SET target=:target,sets=:sets,rest_seconds=:rest,variant_code=:variant,snapshot=:snapshot "
        "WHERE plan_session_id=:session AND format=:format AND item_key=:key",
        {**change, **values, "snapshot": dump(values["snapshot"])},
    )


async def adjust(db, owner, run):
    snapshot = run["snapshot"]
    if snapshot["testKind"]:
        return None
    plan_id, sequence = snapshot["planId"], snapshot["sequence"]
    prior = await db.fetch_one(
        "SELECT r.state,r.snapshot,r.status FROM workout_runs r JOIN workout_plan_sessions s ON s.id=r.plan_session_id "
        "WHERE r.user_id=:owner AND r.source='PLAN' AND s.plan_id=:plan AND s.seq_no=:seq "
        "AND r.status IN ('COMPLETED','PARTIAL') AND r.deleted_at IS NULL",
        {"owner": owner, "plan": plan_id, "seq": sequence - 1},
    )
    if prior:
        prior = {**prior, "state": json_value(prior["state"]), "snapshot": json_value(prior["snapshot"])}
    reason = direction(run, prior)
    if reason is None:
        return None
    movement = "RAISE" if reason == "RAISE" else "LOWER"
    earlier = await db.fetch_all("SELECT sequence_no,changes FROM workout_adjustments WHERE plan_id=:plan "
                                 "AND direction=:direction AND undone_at IS NULL ORDER BY sequence_no DESC",
                                 {"plan": plan_id, "direction": movement})
    if reason != "PAIN" and earlier and earlier[0]["sequence_no"] >= sequence - 2:
        return None
    rows = await db.fetch_all("SELECT i.*,s.seq_no FROM workout_plan_items i JOIN workout_plan_sessions s "
                              "ON s.id=i.plan_session_id WHERE s.plan_id=:plan AND s.status='PENDING' AND s.test_kind IS NULL "
                              "ORDER BY s.seq_no,i.[position]", {"plan": plan_id})
    catalog = (await snapshots(db)).values()
    reduced = {change["exercise"] for record in earlier for change in json_value(record["changes"])}
    changes = []
    for row in rows:
        exercise = json_value(row["snapshot"])
        if exercise["category"] != "MAIN":
            continue
        before = {"target": row["target"], "sets": row["sets"], "rest": row["rest_seconds"],
                  "variant": row["variant_code"], "snapshot": exercise}
        after = before.copy()
        seconds = exercise["measurement"] == "SECONDS"
        if movement == "RAISE":
            after["target"] = min(300 if seconds else 100, max(row["target"] + (5 if seconds else 1), ceil(row["target"] * 1.1)))
        elif row["exercise_code"] in reduced:
            easier = max((entry for entry in catalog if entry["exerciseCode"] == row["exercise_code"]
                          and entry["measurement"] == exercise["measurement"] and entry.get("counting") == exercise.get("counting")
                          and entry["difficulty"] < exercise["difficulty"]), key=lambda entry: entry["difficulty"], default=None)
            if easier:
                after.update(variant=easier["code"], snapshot=easier)
            else:
                after["sets"] = max(1, after["sets"] - 1)
        else:
            after["target"] = min(row["target"], max(10 if seconds else 3, floor(row["target"] * .8)))
        if reason == "PAIN" and row["seq_no"] == sequence + 1:
            after["rest"] = min(600, after["rest"] + 30)
        if before == after:
            continue
        change = {"session": uid(row["plan_session_id"]), "format": row["format"], "key": row["item_key"],
                  "exercise": row["exercise_code"], "before": before, "after": after}
        await apply(db, change, after)
        changes.append(change)
    if not changes:
        return None
    identifier = str(uuid4())
    await db.execute("INSERT INTO workout_adjustments (id,run_id,plan_id,sequence_no,direction,changes) "
                     "VALUES (:id,:run,:plan,:number,:direction,:changes)",
                     {"id": identifier, "run": run["id"], "plan": plan_id, "number": sequence,
                      "direction": movement, "changes": dump(changes)})
    await db.execute("UPDATE workout_plans SET version=version+1 WHERE id=:id", {"id": plan_id})
    return {"id": identifier, "direction": movement, "reason": reason, "suggestLower": movement == "LOWER" and len(earlier) >= 2,
            "changes": [{"name": change["after"]["snapshot"]["exerciseName"],
                         "before": change["before"]["target"], "after": change["after"]["target"]} for change in changes[:3]]}


async def undo(db, owner, run):
    adjustment = await db.fetch_one(
        "SELECT a.* FROM workout_adjustments a JOIN workout_plans p ON p.id=a.plan_id WHERE a.run_id=:id "
        "AND p.user_id=:owner AND p.status='ACTIVE' AND a.undone_at IS NULL", {"id": run["id"], "owner": owner},
    )
    if not adjustment:
        fail(409, "WORKOUT_STATE", "Điều chỉnh này không còn hoàn tác được.")
    changes = json_value(adjustment["changes"])
    restored = 0
    for change in changes:
        item = await db.fetch_one(
            "SELECT i.* FROM workout_plan_items i JOIN workout_plan_sessions s ON s.id=i.plan_session_id "
            "WHERE i.plan_session_id=:session AND i.format=:format AND i.item_key=:key AND s.status='PENDING' "
            "AND NOT EXISTS (SELECT 1 FROM workout_runs r WHERE r.plan_session_id=s.id AND r.status='IN_PROGRESS')", change,
        )
        target = change["after"]
        if item and all(item[column] == target[key] for column, key in (
            ("target", "target"), ("sets", "sets"), ("rest_seconds", "rest"), ("variant_code", "variant"),
        )):
            await apply(db, change, change["before"])
            restored += 1
    await db.execute("UPDATE workout_adjustments SET undone_at=:at WHERE id=:id", {"at": now(), "id": adjustment["id"]})
    await db.execute("UPDATE workout_plans SET version=version+1 WHERE id=:id", {"id": adjustment["plan_id"]})
    run["state"]["adjustment"] = {**run["state"]["adjustment"], "undone": True, "restored": restored,
                                 "skipped": len(changes) - restored}
