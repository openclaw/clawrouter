"""Measure whether the recorded public checks distinguish discordant repair grades."""

import json
from collections import Counter
from pathlib import Path


def comparisons(checks, attempts):
    """Compare the primary with the next draw in each five-draw panel."""
    if not checks or len(set(checks)) != len(checks):
        raise ValueError("expected unique named checks")
    by_draw = {}
    for attempt in attempts:
        key = (attempt["model"], attempt["draw"])
        passed = attempt["passed"]
        if len(passed) != len(checks) or set(passed) - {"0", "1"}:
            raise ValueError(f"invalid check vector for {key}")
        if type(attempt["resolved"]) is not bool or key in by_draw:
            raise ValueError(f"invalid or duplicate grade for {key}")
        by_draw[key] = attempt
    expected = {(model, draw) for model in ("opus", "sol") for draw in range(5)}
    if set(by_draw) != expected:
        raise ValueError("expected five indexed attempts per model")

    for draw in range(5):
        primary = by_draw["opus", draw]
        for model in ("sol", "opus"):
            peer = by_draw[model, (draw + 1) % 5]
            tied = primary["passed"] == peer["passed"]
            rescue = peer["resolved"] and not primary["resolved"]
            regression = primary["resolved"] and not peer["resolved"]
            yield model, {
                "pairs": 1,
                "identical_checks": tied,
                "primary_solved": primary["resolved"],
                "either_solved": primary["resolved"] or peer["resolved"],
                "available_rescues": rescue,
                "rescues_with_identical_checks": rescue and tied,
                "possible_regressions": regression,
                "regressions_with_identical_checks": regression and tied,
            }


def summarize(issues):
    if not issues:
        raise ValueError("expected at least one issue")
    panels = {"sol": Counter(), "opus": Counter()}
    per_issue = {}
    for issue, record in issues.items():
        counts = {"sol": Counter(), "opus": Counter()}
        for model, comparison in comparisons(record["checks"], record["attempts"]):
            counts[model].update(comparison)
            panels[model].update(comparison)
        per_issue[issue] = counts
    return {"issues": len(issues), "panels": panels, "by_issue": per_issue}


if __name__ == "__main__":
    path = Path(__file__).with_name("probe-observations.json")
    print(json.dumps(summarize(json.loads(path.read_bytes())["issues"]), indent=2))
