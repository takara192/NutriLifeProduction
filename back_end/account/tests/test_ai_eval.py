import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).parent))
import ai_eval  # noqa: E402
from nutrimate.gemini import Extraction  # noqa: E402


def perfect(sentence):
    case = next(c for c in ai_eval.CASES if c[0] == sentence)
    return Extraction(sessions_per_week=case[1], free_days=case[2], reminder_times=case[3], missing_fields=case[4])


def test_dataset_has_enough_distinct_labelled_sentences():
    assert len(ai_eval.CASES) >= 10 and len({c[0] for c in ai_eval.CASES}) == len(ai_eval.CASES)


def test_scoring_gives_full_marks_to_a_perfect_extractor():
    assert ai_eval.evaluate(perfect)[0] == 1.0


def test_scoring_penalises_wrong_answers_and_failures():
    assert ai_eval.evaluate(lambda sentence: None)[0] == 0.0
    # Right on everything except one session count: loses exactly one field.
    def one_slip(sentence):
        plan = perfect(sentence)
        if sentence == ai_eval.CASES[0][0]:
            plan.sessions_per_week = 4
        return plan
    rate, _ = ai_eval.evaluate(one_slip)
    assert rate == pytest.approx(1 - 1 / (len(ai_eval.CASES) * len(ai_eval.FIELDS)))


def test_null_sessions_is_scored_as_missing_even_if_not_listed():
    case = next(c for c in ai_eval.CASES if c[1] is None)
    plan = Extraction(sessions_per_week=None, free_days=case[2], reminder_times=case[3],
                      missing_fields=[m for m in case[4] if m != "sessions_per_week"])
    assert all(ai_eval.grade(case, plan).values())


def test_live_gemini_extraction_accuracy_is_above_80_percent():
    # Opt-in: it spends real quota, so merely having a key in .env must not trigger it.
    if os.getenv("RUN_LIVE_AI_EVAL") != "1" or not os.getenv("GEMINI_API_KEY"):
        pytest.skip("live Gemini test; run `py tests/ai_eval.py` (or set RUN_LIVE_AI_EVAL=1 with a key)")
    from nutrimate.routers.goals import extract_plan
    rate, results = ai_eval.evaluate(ai_eval.paced(extract_plan))
    wrong = [(c[0], [n for n, ok in g.items() if not ok]) for c, g in results if not all(g.values())]
    assert rate >= ai_eval.PASS_MARK, f"{rate:.1%}; wrong: {wrong}"


def test_paced_calls_are_spaced_apart(monkeypatch):
    import time as clock
    elapsed = 0.0
    stamps = []

    def advance(seconds):
        nonlocal elapsed
        elapsed += seconds

    with monkeypatch.context() as fake_clock:
        fake_clock.setattr(clock, "monotonic", lambda: elapsed)
        fake_clock.setattr(clock, "sleep", advance)
        call = ai_eval.paced(lambda sentence: stamps.append(clock.monotonic()), delay=0.15)
        for sentence in ("a", "b", "c"):
            call(sentence)

    assert stamps == pytest.approx([0, 0.15, 0.30])
