from collections import Counter
from datetime import UTC, datetime, timedelta
import math
import re
from uuid import uuid4

from fastapi import APIRouter, Depends, Header, HTTPException
from sqlalchemy.exc import IntegrityError

from ..account import current_user, owner_uuid
from ..account.common import dump_json, load_json, lock_user
from ..db import Db, get_db

router = APIRouter(prefix="/api/workout/motion-leases", tags=["workout"])
UUID_PATTERN = re.compile(r"^[a-fA-F0-9]{8}(?:-[a-fA-F0-9]{4}){3}-[a-fA-F0-9]{12}$")
LEASE_MS = 120_000
MAX_DURATION_MS = 86_400_000
CONTINUOUS = {"walking", "running", "cycling"}
PROFILES = {
    "squat": ("REPS", "squat-1"), "push_up": ("REPS", "push-up-1"), "plank": ("HOLD", "plank-1"),
    "jumping_jack": ("REPS", "jumping-jack-1"), "lunge": ("REPS", "lunge-1"),
    "glute_bridge": ("REPS", "glute-bridge-1"),
}
MODELS = {
    "pose_lite_v1": "59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a",
    "pose_full_v1": "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
}
STATUSES = ("MEETS_CRITERIA", "NEEDS_ADJUSTMENT", "INSUFFICIENT_DATA")
LEGACY_FEEDBACK = ("SHALLOW_RANGE", "BODY_ALIGNMENT", "FAST_REPETITION", "OBSERVATION_GAP")
ISSUES = ("NO_PERSON", "MULTIPLE_PEOPLE", "MISSING_JOINTS", "LOW_CONFIDENCE", "OUT_OF_FRAME", "NEED_SIDE_VIEW", "FRAME_GAP")
ANALYSIS_FIELDS = (
    "captureId", "exerciseCode", "algorithmVersion", "modelId", "modelSha256", "cameraFacing", "startedAt", "endedAt",
    "activeDurationMs", "machineReps", "meetsCriteriaReps", "needsAdjustmentReps", "unassessedReps", "totalFrames",
    "observedFrames", "observationGaps", "meanInferenceMs", "repetitions", "observationIssues", "measurement",
    "profileVersion", "hold",
)
REP_FIELDS = ("index", "status", "startedOffsetMs", "endedOffsetMs", "minJointAngle", "feedbackCodes")
HOLD_FIELDS = ("qualifiedMs", "needsAdjustmentMs", "unobservedMs")
TIMING_FIELDS = ("captureId", "exerciseCode", "activeDurationMs", "startedAt", "endedAt")


def public_profiles():
    return {code: {"mode": mode, "view": "FRONT" if code == "jumping_jack" else "SIDE", "version": version}
            for code, (mode, version) in PROFILES.items()}


def error(status, code, message, fields=None):
    return HTTPException(status, {"code": code, "message": message, "fields": fields or {}})


def invalid(path, message):
    return error(422, "VALIDATION_ERROR", "Vui lòng kiểm tra dữ liệu đã nhập.", {path: message})


def millis():
    return int(datetime.now(UTC).timestamp() * 1000)


def is_uuid(value):
    return isinstance(value, str) and UUID_PATTERN.fullmatch(value) is not None


def iso_millisecond(value: datetime):
    return value.astimezone(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


def expires_at(epoch):
    return iso_millisecond(datetime.fromtimestamp(int(epoch) / 1000, UTC))


def require_keys(value, fields, path):
    if not isinstance(value, dict):
        raise invalid(path, "Cần dữ liệu dạng đối tượng.")
    for key in value:
        if key not in fields:
            raise invalid(f"{path}.{key}", "Trường không được hỗ trợ.")


def number(value, path, minimum, maximum, *, integer=True):
    if not isinstance(value, (int, float)) or isinstance(value, bool) or not minimum <= value <= maximum:
        raise invalid(path, "Giá trị nằm ngoài phạm vi hợp lệ.")
    if isinstance(value, float) and (not math.isfinite(value) or integer and not value.is_integer()):
        raise invalid(path, "Giá trị nằm ngoài phạm vi hợp lệ.")
    return int(value) if integer else value


def check_range(raw, path, *, utc_required):
    try:
        start, end = raw.get("startedAt"), raw.get("endedAt")
        if not isinstance(start, str) or not isinstance(end, str):
            raise ValueError
        if utc_required and not (start.endswith("Z") and end.endswith("Z")):
            raise ValueError
        lower, upper = datetime.fromisoformat(start), datetime.fromisoformat(end)
        if lower.tzinfo is None:
            lower = lower.replace(tzinfo=UTC)
        if upper.tzinfo is None:
            upper = upper.replace(tzinfo=UTC)
        if upper <= lower or upper > datetime.now(UTC) + timedelta(minutes=5):
            raise ValueError
    except (TypeError, ValueError, OverflowError):
        raise invalid(path, "Khoảng thời gian ghi không hợp lệ.") from None
    elapsed = number(raw.get("activeDurationMs"), f"{path}.activeDurationMs", 1, MAX_DURATION_MS)
    if elapsed > (upper - lower).total_seconds() * 1000 + 1000:
        raise invalid(f"{path}.activeDurationMs", "Thời lượng thực hiện không khớp khoảng ghi.")
    return {"startedAt": iso_millisecond(lower), "endedAt": iso_millisecond(upper), "activeDurationMs": elapsed}


def normalize_timer(raw, code, path="timer"):
    if raw is None:
        return None
    require_keys(raw, TIMING_FIELDS, path)
    if code not in CONTINUOUS or raw.get("exerciseCode") != code or not is_uuid(raw.get("captureId")):
        raise invalid(path, "Dữ liệu đồng hồ không phù hợp hoạt động.")
    timing = check_range(raw, path, utc_required=False)
    return {"captureId": raw["captureId"], "exerciseCode": code, **timing}


def repetition(item, position, elapsed, allowed_feedback, coaching, previous_end, path):
    require_keys(item, REP_FIELDS, path)
    status = item.get("status")
    if type(item.get("index")) not in (int, float) or item["index"] != position or status not in STATUSES:
        raise invalid(path, "Thứ tự hoặc phân loại không hợp lệ.")
    begin = number(item.get("startedOffsetMs"), f"{path}.startedOffsetMs", 0, elapsed)
    end = number(item.get("endedOffsetMs"), f"{path}.endedOffsetMs", begin + 1, elapsed)
    if begin < previous_end:
        raise invalid(path, "Các lần lặp không được chồng thời gian.")
    angle = number(item.get("minJointAngle"), f"{path}.minJointAngle", 0, 180, integer=False)
    feedback = item.get("feedbackCodes")
    if (not isinstance(feedback, list) or any(code not in allowed_feedback for code in feedback)
            or len(set(feedback)) != len(feedback) or status == "MEETS_CRITERIA" and feedback
            or status == "NEEDS_ADJUSTMENT" and not feedback):
        raise invalid(f"{path}.feedbackCodes", "Mã phản hồi không khớp phân loại.")
    if coaching:
        valid = feedback == ["OBSERVATION_GAP"] if status == "INSUFFICIENT_DATA" else (
            "OBSERVATION_GAP" not in feedback and 300 <= end - begin <= 15000
        )
        if not valid:
            raise invalid(f"{path}.feedbackCodes", "Kết quả quan sát hoặc thời lượng lần tập không hợp lệ.")
    return {"index": position, "status": status, "startedOffsetMs": begin, "endedOffsetMs": end,
            "minJointAngle": angle, "feedbackCodes": sorted(feedback)}


def normalize_analysis(raw, code, path="analysis"):
    if raw is None:
        return None
    require_keys(raw, ANALYSIS_FIELDS, path)
    if not is_uuid(raw.get("captureId")):
        raise invalid(f"{path}.captureId", "Cần mã lần ghi camera hợp lệ.")
    if code not in PROFILES or raw.get("exerciseCode") != code:
        raise invalid(f"{path}.exerciseCode", "Kết quả camera không thuộc bài này.")
    mode, profile = PROFILES[code]
    algorithm, model = raw.get("algorithmVersion"), raw.get("modelId")
    if (algorithm not in ("nm-motion-1", "nm-motion-2", "nm-motion-3") or not isinstance(model, str)
            or model not in MODELS or raw.get("modelSha256") != MODELS[model]):
        raise invalid(f"{path}.modelId", "Mô hình hoặc phiên bản phân tích không được hỗ trợ.")
    coaching = algorithm == "nm-motion-3"
    versioned = algorithm != "nm-motion-1"
    if (not versioned or coaching) and code not in ("squat", "push_up"):
        raise invalid(f"{path}.profileVersion", "Cấu hình bài không khớp phiên bản phân tích.")
    if versioned and (raw.get("measurement") != mode or raw.get("profileVersion") != profile):
        raise invalid(f"{path}.profileVersion", "Cấu hình bài không khớp phiên bản phân tích.")
    if not versioned and any(raw.get(key) is not None for key in ("measurement", "profileVersion", "hold")):
        raise invalid(f"{path}.measurement", "Phiên bản cũ không có cấu hình mới.")
    if raw.get("cameraFacing") not in ("FRONT", "BACK"):
        raise invalid(f"{path}.cameraFacing", "Cần hướng camera.")
    timing = check_range(raw, path, utc_required=True)
    elapsed = timing["activeDurationMs"]
    keys = ("machineReps", "meetsCriteriaReps", "needsAdjustmentReps", "unassessedReps")
    counts = {key: number(raw.get(key), f"{path}.{key}", 0, 500) for key in keys}
    if counts["machineReps"] != sum(counts[key] for key in keys[1:]):
        raise invalid(f"{path}.machineReps", "Tổng phân loại phải khớp số lần máy đếm.")
    total = number(raw.get("totalFrames"), f"{path}.totalFrames", 1, 10_000_000)
    observed = number(raw.get("observedFrames"), f"{path}.observedFrames", 1, total)
    gaps = number(raw.get("observationGaps"), f"{path}.observationGaps", 0, total)
    latency = number(raw.get("meanInferenceMs"), f"{path}.meanInferenceMs", 0, 60_000, integer=False)
    revisions = raw.get("repetitions")
    if not isinstance(revisions, list) or len(revisions) != counts["machineReps"]:
        raise invalid(f"{path}.repetitions", "Thiếu kết quả từng lần máy đếm.")
    allowed_feedback = LEGACY_FEEDBACK
    if coaching:
        allowed_feedback = ("SHALLOW_RANGE", "OBSERVATION_GAP", "INCOMPLETE_EXTENSION")
        if code == "push_up":
            allowed_feedback += ("HIP_DROPPED", "HIP_RAISED")
    repetitions, previous_end = [], -1
    for index, item in enumerate(revisions, start=1):
        normalized = repetition(item, index, elapsed, allowed_feedback, coaching, previous_end, f"{path}.repetitions[{index - 1}]")
        repetitions.append(normalized)
        previous_end = normalized["endedOffsetMs"]
    status_counts = Counter(rep["status"] for rep in repetitions)
    if any(status_counts[status] != counts[key] for status, key in zip(STATUSES, keys[1:])):
        raise invalid(f"{path}.repetitions", "Phân loại từng lần không khớp tổng.")
    analysis = {
        "captureId": raw["captureId"], "exerciseCode": code, "algorithmVersion": algorithm, "modelId": model,
        "modelSha256": MODELS[model], "cameraFacing": raw["cameraFacing"], **timing, **counts,
        "totalFrames": total, "observedFrames": observed, "observationGaps": gaps, "meanInferenceMs": latency,
        "repetitions": repetitions,
    }
    issues = raw.get("observationIssues")
    if issues is not None:
        require_keys(issues, ISSUES, f"{path}.observationIssues")
        analysis["observationIssues"] = {key: number(value, f"{path}.observationIssues.{key}", 1, total)
                                         for key, value in sorted(issues.items())}
        if sum(analysis["observationIssues"].values()) > total:
            raise invalid(f"{path}.observationIssues", "Tổng khung có vấn đề vượt số khung đã xử lý.")
    if versioned:
        analysis.update(measurement=mode, profileVersion=profile)
    raw_hold = raw.get("hold")
    if mode == "HOLD":
        require_keys(raw_hold, HOLD_FIELDS, f"{path}.hold")
        hold = {key: number(raw_hold.get(key), f"{path}.hold.{key}", 0, elapsed) for key in HOLD_FIELDS}
        if counts["machineReps"] or sum(hold.values()) != elapsed:
            raise invalid(f"{path}.hold", "Thời gian giữ phải khớp thời gian chủ động; plank không có số lần.")
        analysis["hold"] = hold
    elif raw_hold is not None:
        raise invalid(f"{path}.hold", "Bài đếm lần không có kết quả giữ tư thế.")
    return analysis


async def attach_immutable(db, table, target_column, owner, target, value, conflict):
    if value is None:
        return
    params = {"capture": value["captureId"], "owner": owner, "target": target, "json": dump_json(value)}
    found = await db.fetch_all(
        f"SELECT user_id, {target_column}, data_json FROM {table} WHERE capture_id = :capture OR {target_column} = :target",
        params,
    )
    if found:
        first = found[0]
        if (len(found) != 1 or first["user_id"] != owner or first[target_column] != target
                or load_json(first["data_json"], {}) != value):
            raise conflict
        return
    try:
        async with db.atomic():
            await db.execute(f"INSERT INTO {table} (capture_id, user_id, {target_column}, data_json) "
                             "VALUES (:capture, :owner, :target, :json)", params)
    except IntegrityError:
        raise conflict from None


async def attach_analysis(db, owner, set_id, analysis):
    await attach_immutable(
        db, "workout_set_analyses", "workout_set_id", owner, set_id, analysis,
        error(409, "ANALYSIS_IMMUTABLE", "Kết quả máy đã lưu được giữ nguyên; chỉ chỉnh số lần xác nhận hoặc tạo hiệp mới."),
    )


async def attach_timer(db, owner, entry_id, timer):
    await attach_immutable(
        db, "activity_timers", "workout_exercise_id", owner, entry_id, timer,
        error(409, "TIMER_IMMUTABLE", "Giữ kết quả đồng hồ gốc; chỉ sửa thời lượng xác nhận."),
    )


async def active_lease(db, owner, now):
    return await db.fetch_one("SELECT * FROM motion_leases WHERE user_id = :owner AND expires_at > :now",
                             {"owner": owner, "now": now})


def private_lease(capture, token, expires):
    return {"data": {"captureId": capture, "leaseToken": token, "expiresAt": expires_at(expires)}}


@router.get("/current")
async def current(user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    row = await active_lease(db, owner_uuid(user["id"]), millis())
    return {"data": {"captureId": row["capture_id"], "draftId": row["draft_id"],
                     "expiresAt": expires_at(row["expires_at"])} if row else None}


@router.post("")
async def start(body: dict, user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    require_keys(body, ("captureId", "controllerId", "draftId", "draftRevision"), "captureId")
    capture, controller = body.get("captureId"), body.get("controllerId")
    draft, revision = body.get("draftId"), body.get("draftRevision")
    if not is_uuid(capture) or not is_uuid(controller):
        raise invalid("captureId", "Cần phiên ghi camera và thiết bị điều khiển hợp lệ.")
    if draft is not None and (not is_uuid(draft) or type(revision) is not int or not 1 <= revision <= 2**31 - 1):
        raise invalid("draftId", "Cần mã nháp và phiên bản hợp lệ cùng nhau.")
    if draft is None and revision is not None:
        raise invalid("draftId", "Cần mã nháp và phiên bản hợp lệ cùng nhau.")
    owner = owner_uuid(user["id"])
    await lock_user(db, user["id"])
    now = millis()
    row = await active_lease(db, owner, now)
    if row and (row["capture_id"] != capture or row["controller_id"] != controller):
        raise error(409, "CAMERA_CONTROLLED_ELSEWHERE",
                    "Tài khoản đang có hiệp camera trên thiết bị khác. Kết thúc hiệp đó hoặc chờ phiên điều khiển hết hạn.")
    if draft:
        saved = await db.fetch_one(
            "SELECT revision, deleted_at, completed_workout_id FROM workout_drafts WHERE id = :draft AND user_id = :owner",
            {"draft": draft, "owner": owner},
        )
        if not saved or saved["deleted_at"] or saved["completed_workout_id"]:
            raise error(404, "DRAFT_NOT_FOUND", "Không tìm thấy bản nháp.")
        if saved["revision"] != revision:
            raise error(409, "REVISION_CONFLICT", "Bản nháp đã thay đổi; mở lại bản mới trước khi ghi camera.")
    token, expires = (row["lease_token"] if row else str(uuid4())), now + LEASE_MS
    params = {"capture": capture, "controller": controller, "draft": draft, "owner": owner, "token": token, "expires": expires}
    touched = await db.execute(
        "UPDATE motion_leases SET capture_id = :capture, controller_id = :controller, lease_token = :token, "
        "draft_id = :draft, expires_at = :expires WHERE user_id = :owner", params,
    )
    if not touched:
        await db.execute(
            "INSERT INTO motion_leases (user_id, capture_id, controller_id, lease_token, draft_id, expires_at) "
            "VALUES (:owner, :capture, :controller, :token, :draft, :expires)", params,
        )
    return private_lease(capture, token, expires)


@router.put("/{capture_id}")
async def renew(capture_id: str, lease: str | None = Header(default=None, alias="X-Motion-Lease"),
                user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    owner = owner_uuid(user["id"])
    await lock_user(db, user["id"])
    now = millis()
    row = await active_lease(db, owner, now)
    if not row or row["capture_id"] != capture_id or row["lease_token"] != lease:
        raise error(409, "CAMERA_LEASE_LOST",
                    "Phiên điều khiển camera đã hết hạn. Tạm dừng và kết nối lại trước khi tiếp tục.")
    expires = now + LEASE_MS
    await db.execute("UPDATE motion_leases SET expires_at = :expires WHERE user_id = :owner AND lease_token = :token",
                     {"owner": owner, "token": lease, "expires": expires})
    return private_lease(capture_id, lease, expires)


@router.delete("/{capture_id}")
async def release(capture_id: str, lease: str | None = Header(default=None, alias="X-Motion-Lease"),
                  user=Depends(current_user), db: Db = Depends(get_db, scope='function')):
    if lease:
        await lock_user(db, user["id"])
        await db.execute("DELETE FROM motion_leases WHERE user_id = :owner AND capture_id = :capture AND lease_token = :token",
                         {"owner": owner_uuid(user["id"]), "capture": capture_id, "token": lease})
    return {"data": {"released": True}}
