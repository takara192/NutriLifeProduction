from datetime import date

import pytest
from fastapi import HTTPException

from .execution import Result, freeze, outcome, record_result
from .planning import Settings, build
from .progress import summarize


def movement():
    return {"exerciseCode": "lunge", "variantCode": "reverse", "sets": 1, "target": 10, "restSeconds": 30,
            "snapshot": {"category": "MAIN", "counting": "PER_SIDE", "measurement": "REPS", "aiPlanned": True,
                         "exerciseName": "Lunge", "name": "Reverse", "met": 4}}


def output(quality="qualified"):
    return Result(value=1, seconds=5, analysis={"version": "pose-rules-1", "count": 1, "qualified": 1,
                                               "adjust": 0, "unknown": 0,
                                               "repetitions": [{"startMs": 500, "endMs": 900, "quality": quality, "issues": []}]})


def test_ai_quality_is_recomputed_and_result_can_be_confirmed_by_user():
    left, right = freeze([movement()])
    assert left["side"] == "LEFT" and left["rest"] == 5
    assert right["side"] == "RIGHT" and right["rest"] == 30
    assert record_result(left, output())["mode"] == "AI"
    with pytest.raises(HTTPException, match="Tổng đánh giá tư thế"):
        record_result(left, output(quality="adjust"))


def test_skipped_main_set_makes_completion_partial():
    steps = freeze([movement()])
    run = {"snapshot": {"steps": steps}, "state": {"cursor": 2, "results": [
        {"mode": "NORMAL", "value": 10}, {"mode": "SKIPPED"},
    ]}}
    assert outcome(run, "FINISH") == "PARTIAL"
    run["state"]["results"][1] = {"mode": "AI", "value": 10}
    assert outcome(run, "FINISH") == "COMPLETED"


def test_plan_final_assessment_and_streak_count_distinct_days():
    session = {"sourceId": "6a7d5872-4769-4647-adfc-0078c2d1c51d", "title": "Tập", "minutes": 15,
               "full": [movement()], "short": [movement()]}
    settings = Settings(level="BEGINNER", goal="STRENGTH", sessionsPerWeek=2,
                        trainingDays=["MON", "THU"], length="FULL", healthAccepted=True)
    program = {"id": "3c9e0ede-d6b2-42d1-bd04-fc72dc0fe879", "version": 1, "title": "Chương trình",
               "content": {"weeks": [{"fullBody": [session, session]} for _ in range(4)], "assessment": session}}
    result = build(program, settings)
    assert len(result["sessions"]) == 8
    assert result["sessions"][-1]["testKind"] == "FINAL"
    assert result["sessions"][-1]["short"] == []
    stamp = "2026-12-07"
    runs = [{"id": f"run-{index}", "source": "PLAN", "status": "COMPLETED", "startedOn": stamp, "startedMs": index,
             "activeSeconds": 10, "snapshot": {"steps": []}, "state": {"results": []}} for index in (1, 2)]
    report = summarize(runs, [], {"profile": {"sessionsPerWeek": 2}, "today": {}, "plan": None},
                       "WEEK", date.fromisoformat(stamp), date.fromisoformat(stamp))
    assert report["count"] == 2
    assert report["week"] == {"days": 1, "target": 2, "streak": 0}
