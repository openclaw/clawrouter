"""Replay two pinned SWE-bench Verified submissions without running either model."""

import argparse
import hashlib
import json
from decimal import Decimal
from pathlib import Path


DIGESTS = {
    "opus": "3d2381021e1f1288619084fb4196fd0077d8e6641cf6ba00e52d002d4bdecfc7",
    "gpt": "01c83a9c58b823ff4cb73eb0d5244820317deb5768ac87269dc27093b1e61a94",
}
THRESHOLDS = (None, 10, 20, 40, 80, 160, 0)


def load_submission(model, filename):
    raw = filename.read_bytes()
    if hashlib.sha256(raw).hexdigest() != DIGESTS[model]:
        raise ValueError(f"unexpected {model} submission")
    return json.loads(raw, parse_float=Decimal)


def score(primary, challenger, issues, threshold):
    cost = Decimal(0)
    resolved = switches = rescued = regressed = 0
    for issue in issues:
        first = primary[issue]
        selected = first
        cost += first["cost"]
        if threshold is not None and first["api_calls"] >= threshold:
            selected = challenger[issue]
            cost += selected["cost"]
            switches += 1
            rescued += selected["resolved"] and not first["resolved"]
            regressed += first["resolved"] and not selected["resolved"]
        resolved += selected["resolved"]
    return {"total": len(issues), "resolved": resolved, "cost": cost,
            "switches": switches, "rescued": rescued, "regressed": regressed}


def compare(models, issues):
    return {name: score(rows, rows, issues, None) for name, rows in models.items()}


def select_threshold(primary, challenger, calibration, cap):
    feasible = []
    for threshold in THRESHOLDS:
        result = score(primary, challenger, calibration, threshold)
        if result["cost"] <= cap:
            feasible.append((threshold, result))
    return min(feasible, key=lambda item: (
        -item[1]["resolved"], item[1]["cost"], item[1]["switches"]))


def overlap(models, issues):
    counts = {"both": 0, "onlyOpus": 0, "onlyGPT": 0, "neither": 0}
    labels = {(True, True): "both", (True, False): "onlyOpus",
              (False, True): "onlyGPT", (False, False): "neither"}
    for issue in issues:
        key = (models["opus"][issue]["resolved"], models["gpt"][issue]["resolved"])
        counts[labels[key]] += 1
    return counts


def replay(models):
    issues = sorted(models["opus"])
    if len(issues) != 500 or issues != sorted(models["gpt"]):
        raise ValueError("expected the same 500 issues")
    calibration, heldout = [], []
    for issue in issues:
        fold = hashlib.sha256(issue.encode()).digest()[0] % 2
        (heldout if fold else calibration).append(issue)
    fit = compare(models, calibration)
    best = min(models, key=lambda name: (-fit[name]["resolved"], fit[name]["cost"]))
    cheapest = min(models, key=lambda name: (fit[name]["cost"], -fit[name]["resolved"]))
    policies = {}
    for name, first, cap in [
        ("strong-first", best, fit[best]["cost"] * Decimal("1.25")),
        ("cheap-first", cheapest, fit[best]["cost"]),
    ]:
        second = next(model for model in models if model != first)
        threshold, learned = select_threshold(models[first], models[second], calibration, cap)
        policies[name] = {"primary": first, "secondary": second, "threshold": threshold,
                          "fit": learned, "test": score(models[first], models[second], heldout, threshold)}
    return {"all": compare(models, issues), "overlap": overlap(models, issues), "calibration": fit,
            "heldout": compare(models, heldout), "heldoutOverlap": overlap(models, heldout),
            "policies": policies}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("opus", type=Path)
    parser.add_argument("gpt", type=Path)
    args = parser.parse_args()
    report = replay({name: load_submission(name, getattr(args, name)) for name in DIGESTS})
    print(json.dumps(report, indent=2, default=str))
