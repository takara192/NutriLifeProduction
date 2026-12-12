from datetime import UTC, datetime, timedelta
from uuid import uuid4

from fastapi import HTTPException
import pytest

from api.workout import motion, training


def sample_timer(capture_id=None):
    end = datetime.now(UTC) - timedelta(minutes=2)
    start = end - timedelta(seconds=120)
    return {"captureId": capture_id or str(uuid4()), "exerciseCode": "walking", "activeDurationMs": 120_000,
            "startedAt": motion.iso_millisecond(start), "endedAt": motion.iso_millisecond(end)}


def test_assigned_timer_cannot_be_replaced_by_other_capture():
    timer = sample_timer()
    step = {**training.walk(120), "captureId": timer["captureId"]}
    assert training.result_input({"mode": "TIMER", "seconds": 120, "timer": timer}, step)["timer"] == timer
    with pytest.raises(HTTPException, match="Đồng hồ cần thuộc đúng bước được giao"):
        training.result_input({"mode": "TIMER", "seconds": 120, "timer": sample_timer()}, step)
    with pytest.raises(HTTPException, match="thời lượng được giao"):
        training.result_input({"mode": "WEB_TIMER", "seconds": 119}, step)


def test_legacy_plan_selection_and_observational_energy():
    goal = {"goal": "CONSISTENCY", "level": "RETURNING"}
    full = training.choose_plan(goal, 30)
    short = training.choose_plan(goal, 30, keep_easy=True)
    assert (full["id"], short["id"]) == ("consistency-base", "consistency-short")
    assert short["steps"][1]["targetReps"] == 7
    results = [{"mode": "MANUAL", "seconds": 120}, {"mode": "MANUAL", "seconds": 10, "reps": 5}]
    report = training.summarize(short, results, 70)
    assert report["recordedSteps"] == 2
    assert report["energy"]["status"] == "INSUFFICIENT_OBSERVATION"
    results[0]["timer"] = sample_timer()
    report = training.summarize(short, results, 70)
    assert report["energy"]["observedMovementMs"] == 120_000
    assert report["energy"]["activeKcal"] == 3.0


def test_camera_hold_breakdown_preserves_active_duration():
    timer = sample_timer()
    analysis = {"captureId": timer["captureId"], "exerciseCode": "plank", "algorithmVersion": "nm-motion-2",
                "modelId": "pose_lite_v1", "modelSha256": motion.MODELS["pose_lite_v1"], "cameraFacing": "SIDE",
                "startedAt": timer["startedAt"], "endedAt": timer["endedAt"], "activeDurationMs": 120_000,
                "machineReps": 0, "meetsCriteriaReps": 0, "needsAdjustmentReps": 0, "unassessedReps": 0,
                "totalFrames": 100, "observedFrames": 85, "observationGaps": 2, "meanInferenceMs": 3.2,
                "repetitions": [], "measurement": "HOLD", "profileVersion": "plank-1",
                "hold": {"qualifiedMs": 110_000, "needsAdjustmentMs": 5000, "unobservedMs": 5000}}
    with pytest.raises(HTTPException, match="cameraFacing"):
        motion.normalize_analysis(analysis, "plank")
    analysis["cameraFacing"] = "BACK"
    assert motion.normalize_analysis(analysis, "plank")["hold"] == analysis["hold"]
    analysis["hold"]["unobservedMs"] -= 1
    with pytest.raises(HTTPException, match="plank không có số lần"):
        motion.normalize_analysis(analysis, "plank")
