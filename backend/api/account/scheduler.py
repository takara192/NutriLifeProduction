import asyncio
from datetime import UTC, datetime, timedelta
import os

import httpx

from ..db import Db
from . import fcm
from .common import digest, dump_json, load_json, lock_user, stamp, uid
from .reminders import as_local, occurrences

MESSAGES = {
    "meal_log": ("Nhắc ghi bữa ăn", "Đã đến giờ ghi bữa ăn của bạn"),
    "workout": ("Nhắc tập luyện", "Đã đến giờ tập luyện"),
    "meal_plan": ("Nhắc lập thực đơn", "Đã đến giờ lập thực đơn"),
}


async def allowed_devices(db, rule):
    device_tokens = await db.fetch_all(
        "SELECT p.token FROM pushdevices p JOIN sessions s ON s.id = p.session_id WHERE s.user_id = :owner "
        "AND s.revoked IS NULL AND s.expires > :now", {"owner": rule["user_id"], "now": stamp()},
    )
    return list(dict.fromkeys([*load_json(rule["device_tokens"], []), *(row["token"] for row in device_tokens)]))


async def send_expo(devices, title, body, notification_id):
    if not devices:
        return {}
    if os.getenv("PUSH_PROVIDER", "expo") not in ("expo", "both"):
        return dict.fromkeys(devices, "cancelled")
    batch = devices[:100]
    headers = {}
    if os.getenv("EXPO_ACCESS_TOKEN"):
        headers["Authorization"] = "Bearer " + os.environ["EXPO_ACCESS_TOKEN"]
    try:
        async with httpx.AsyncClient(timeout=8) as client:
            reply = await client.post("https://exp.host/--/api/v2/push/send", headers=headers,
                                      json=[{"to": token, "title": title, "body": body, "sound": "default",
                                             "data": {"notification_id": notification_id}} for token in batch])
            reply.raise_for_status()
        rows = reply.json()["data"]
        results = dict.fromkeys(devices, "pending")
        for device, row in zip(batch, rows):
            if row["status"] == "ok":
                results[device] = "sent"
            elif (row.get("details") or {}).get("error") == "DeviceNotRegistered":
                results[device] = "invalid"
        return results
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return dict.fromkeys(devices, "pending")


async def send_devices(devices, kind, notification_id):
    title, body = MESSAGES.get(kind, ("Nhắc nhở", "Đến giờ nhắc của bạn"))
    expo_devices = [token for token in devices if not token.startswith("FCM:")]
    fcm_devices = [token for token in devices if token.startswith("FCM:")]
    if fcm_devices and os.getenv("PUSH_PROVIDER") in ("fcm", "both"):
        expo, native = await asyncio.gather(send_expo(expo_devices, title, body, notification_id),
                                           asyncio.to_thread(fcm.deliver, fcm_devices, notification_id))
        return {**expo, **{token: "pending" if status == "retry" else status for token, status in native}}
    return {**await send_expo(expo_devices, title, body, notification_id), **dict.fromkeys(fcm_devices, "cancelled")}


async def stage_deliveries(db, notification_id, devices):
    for token in devices:
        params = {"id": uid(), "notification": notification_id, "token": token, "hash": digest(token)}
        await db.execute(
            "INSERT INTO pushdeliveries (id, notification_id, token_hash, token) "
            "SELECT :id, :notification, :hash, :token WHERE NOT EXISTS "
            "(SELECT 1 FROM pushdeliveries WHERE notification_id = :notification AND token_hash = :hash)", params,
        )


def enabled(account):
    return account and account["is_active"] and not account["email_verification_required"]


async def stage_notifications(db, now):
    current = now.replace(second=0, microsecond=0)
    lower, upper = current - timedelta(minutes=5), current + timedelta(minutes=1)
    timezone = as_local(current.date()).tzinfo
    start, end = lower.astimezone(timezone).date(), upper.astimezone(timezone).date()

    def due(item):
        moment = as_local(item["date"], item["time"]).astimezone(UTC)
        return item["rule_id"] is not None and lower <= moment < upper

    all_items = await occurrences(db, None, start, end)
    owners = sorted({item["user_id"] for item in all_items if due(item)})
    await db.session.commit()
    count = 0
    for owner in owners:
        account = await lock_user(db, owner)
        if enabled(account):
            for item in await occurrences(db, owner, start, end):
                if not due(item):
                    continue
                params = {"owner": owner, "rule": item["rule_id"],
                          "when": stamp(as_local(item["date"], item["time"]).astimezone(UTC))}
                existing = await db.fetch_one("SELECT id FROM notifications WHERE user_id = :owner "
                                              "AND reminder_rule_id = :rule AND scheduled_at = :when", params)
                if existing:
                    continue
                rule = await db.fetch_one("SELECT * FROM reminderrules WHERE user_id = :owner AND id = :rule", params)
                notification_id = uid()
                await db.execute(
                    "INSERT INTO notifications (id, user_id, reminder_rule_id, scheduled_at) "
                    "VALUES (:id, :owner, :rule, :when)", {**params, "id": notification_id},
                )
                await stage_deliveries(db, notification_id, await allowed_devices(db, rule))
                count += 1
        await db.session.commit()
    return count, lower, upper


async def claim_notification(db, item, until):
    account = await lock_user(db, item["user_id"])
    if not enabled(account):
        return None
    row = await db.fetch_one("SELECT * FROM notifications WITH (UPDLOCK, HOLDLOCK) WHERE id = :id", {"id": item["id"]})
    if not row or row["sent_at"] or (row["claim_until"] and row["claim_until"] > stamp()):
        return None
    rule = await db.fetch_one("SELECT * FROM reminderrules WHERE id = :id AND user_id = :owner",
                              {"id": row["reminder_rule_id"], "owner": row["user_id"]})
    if not rule or not rule["is_active"] or rule["deleted_at"]:
        await db.execute("DELETE FROM notifications WHERE id = :id", {"id": row["id"]})
        return None
    valid = set(await allowed_devices(db, rule))
    values = {"id": row["id"]}
    deliveries = await db.fetch_all("SELECT id, token, status FROM pushdeliveries WHERE notification_id = :id", values)
    if not deliveries:
        await stage_deliveries(db, row["id"], valid)
        deliveries = await db.fetch_all("SELECT id, token, status FROM pushdeliveries WHERE notification_id = :id", values)
    targets = []
    for delivery in deliveries:
        if delivery["status"] == "pending":
            if delivery["token"] in valid:
                targets.append(delivery["token"])
                await db.execute("UPDATE pushdeliveries SET attempts = attempts + 1 WHERE id = :id",
                                 {"id": delivery["id"]})
            else:
                await db.execute("UPDATE pushdeliveries SET status = 'cancelled' WHERE id = :id", {"id": delivery["id"]})
    if not targets:
        await db.execute("UPDATE notifications SET sent_at = :now, claim_until = NULL WHERE id = :id",
                         {**values, "now": stamp()})
        return None
    await db.execute("UPDATE notifications SET claim_until = :until WHERE id = :id", {**values, "until": until})
    return rule, targets


async def finalize_notification(db, row, rule, targets, until, results):
    await lock_user(db, row["user_id"])
    params = {"id": row["id"], "until": until}
    if not await db.fetch_one("SELECT id FROM notifications WHERE id = :id AND claim_until = :until", params):
        return
    gone, pending = set(), False
    for value in targets:
        result = results.get(value, "pending")
        pending |= result == "pending"
        if result == "invalid":
            gone.add(value)
            await db.execute("DELETE FROM pushdevices WHERE token_hash = :hash", {"hash": digest(value)})
        await db.execute(
            "UPDATE pushdeliveries SET status = :result, last_error = :error WHERE notification_id = :id AND token_hash = :hash",
            {"id": row["id"], "hash": digest(value), "result": result,
             "error": "temporary_push_failure" if result == "pending" else None},
        )
    if gone:
        current = await db.fetch_one("SELECT device_tokens FROM reminderrules WHERE id = :id", {"id": rule["id"]})
        if current:
            kept = [value for value in load_json(current["device_tokens"], []) if value not in gone]
            await db.execute("UPDATE reminderrules SET device_tokens = :tokens WHERE id = :id",
                             {"id": rule["id"], "tokens": dump_json(kept)})
    await db.execute("UPDATE notifications SET sent_at = :sent, claim_until = NULL WHERE id = :id AND claim_until = :until",
                     {**params, "sent": None if pending else stamp()})


async def run_reminder_scheduler(db: Db, now=None, send=send_devices):
    count, lower, upper = await stage_notifications(db, now or datetime.now(UTC))
    pending = await db.fetch_all(
        "SELECT id, user_id FROM notifications WHERE sent_at IS NULL AND scheduled_at >= :start "
        "AND scheduled_at < :end ORDER BY scheduled_at, id", {"start": stamp(lower), "end": stamp(upper)},
    )
    await db.session.commit()
    for item in pending:
        until = stamp(datetime.now(UTC) + timedelta(seconds=45))
        claim = await claim_notification(db, item, until)
        await db.session.commit()
        if claim:
            rule, targets = claim
            results = await send(targets, rule["type"], item["id"])
            await finalize_notification(db, item, rule, targets, until, results)
            await db.session.commit()
    return count
