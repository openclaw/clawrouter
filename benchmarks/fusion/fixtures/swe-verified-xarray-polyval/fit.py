"""Fit the patch choice on calibration rows, then score the frozen rule."""

import csv
from itertools import combinations, product
import json
from pathlib import Path

FEATURES = ("index", "name", "rank", "values")


def choose(row, rule):
    if rule is not None and all(row[key] == value for key, value in rule):
        return "gpt"
    return "gemini"


def fit(rows):
    # None always uses Gemini. The empty conjunction always uses GPT.
    choices = [None, ()]
    for size in range(1, len(FEATURES) + 1):
        for keys in combinations(FEATURES, size):
            levels = [sorted({row[key] for row in rows}) for key in keys]
            for values in product(*levels):
                choices.append(tuple(zip(keys, values)))

    def rank(rule):
        misses = sum(not row[choose(row, rule)] for row in rows)
        return misses, len(rule or ()), rule or ()

    return min(choices, key=rank)


def scores(rows, rule):
    return {
        "cases": len(rows),
        "gpt": sum(row["gpt"] for row in rows),
        "gemini": sum(row["gemini"] for row in rows),
        "selected": sum(row[choose(row, rule)] for row in rows),
        "oracle": sum(row["gpt"] or row["gemini"] for row in rows),
    }


def load_cases():
    with Path(__file__).with_name("behavior.csv").open(newline="") as source:
        rows = list(csv.DictReader(source))
    for row in rows:
        for model in ("gpt", "gemini"):
            if row[model] not in ("0", "1"):
                raise ValueError("expected a binary outcome")
            row[model] = row[model] == "1"
    calibration = [row for row in rows if row["split"] == "calibration"]
    held_out = [row for row in rows if row["split"] == "holdout"]
    if len(calibration) != 6 or len(held_out) != 96 or len(rows) != 102:
        raise ValueError("incomplete calibration or holdout cohort")
    levels = {
        "index": ("absent", "date", "duration", "number"),
        "name": ("dimension", "other"),
        "rank": ("matrix", "vector"),
        "values": ("date", "duration", "number"),
        "coefficients": ("bands", "scalar"),
    }
    expected = set(product(*levels.values()))

    def settings(row):
        return tuple(row[key] for key in levels)

    if {settings(row) for row in held_out} != expected:
        raise ValueError("holdout must cover each combination exactly once")
    calibration_settings = {settings(row) for row in calibration}
    if len(calibration_settings) != 6 or not calibration_settings <= expected:
        raise ValueError("invalid calibration settings")
    return calibration, held_out


def main():
    calibration, held_out = load_cases()
    rule = fit(calibration)
    print(json.dumps({
        "switch_to_gpt_when": rule,
        "calibration": scores(calibration, rule),
        "held_out": scores(held_out, rule),
    }, indent=2))


if __name__ == "__main__":
    main()
