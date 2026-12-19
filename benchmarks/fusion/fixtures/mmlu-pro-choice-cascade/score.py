"""Replay disagreement-triggered answer fusion on held-out multiple-choice items."""

import argparse
import csv
import json
import math
from collections import Counter
from pathlib import Path


MODELS = ("mistral", "deepseek", "hanami")


def calibration(row):
    return int(row["key"][:2], 16) % 3 == 0


def rank(rows):
    return sorted(MODELS, key=lambda m: sum(r[m] == r["answer"] for r in rows), reverse=True)


def fit(rows):
    order = rank(rows)
    subjects = {}
    for subject in sorted({r["subject"] for r in rows}):
        group = [r for r in rows if r["subject"] == subject]
        odds = {}
        for model in MODELS:
            valid = [r for r in group if r[model]]
            correct = sum(r[model] == r["answer"] for r in valid)
            odds[model] = (correct + 1) / (len(valid) - correct + 1)
        subjects[subject] = {"primary": rank(group)[0], "odds": odds}
    return order, subjects


def vote(letters):
    counts = Counter(letter for letter in letters if letter)
    return max(counts, key=counts.get) if counts else ""


def decisions(answers, options, order, settings):
    letters = [answers[m] for m in order]
    agree = bool(letters[0]) and letters[0] == letters[1]
    full = vote(letters)
    scores = {}
    for m in order:
        letter = answers[m]
        if letter:
            weight = math.log((options - 1) * settings["odds"][m])
            scores[letter] = scores.get(letter, 0.0) + weight
    weighted = max(scores, key=scores.get) if scores else ""
    return {
        **answers,
        "global_primary": letters[0],
        "subject_primary": answers[settings["primary"]],
        "cascade": letters[0] if agree else full,
        "three_votes": full,
        "weighted": weighted,
    }, 2 if agree else 3


def evaluate(rows, order, by_subject):
    scores = Counter()
    rescued = Counter()
    regressed = Counter()
    third = 0
    for row in rows:
        answers = {m: row[m] for m in MODELS}
        selected, calls = decisions(answers, int(row["options"]), order, by_subject[row["subject"]])
        if selected["cascade"] != selected["three_votes"]:
            raise ValueError("cascade decision differs from full vote")
        third += int(calls == 3)
        baseline = selected["global_primary"] == row["answer"]
        for policy, prediction in selected.items():
            correct = prediction == row["answer"]
            scores[policy] += correct
            rescued[policy] += correct and not baseline
            regressed[policy] += baseline and not correct
        scores["any_correct"] += row["answer"] in answers.values()
    return dict(items=len(rows), correct=scores, rescued=rescued, regressed=regressed, third_calls=third)


def run(rows):
    train = [row for row in rows if calibration(row)]
    holdout = [row for row in rows if not calibration(row)]
    order, settings = fit(train)
    results = {"all": evaluate(holdout, order, settings)}
    for subject in settings:
        results[subject] = evaluate([r for r in holdout if r["subject"] == subject], order, settings)
    return dict(calibration=len(train), order=order, subjects=settings, results=results)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("table", nargs="?", type=Path, default=Path(__file__).with_name("choices.csv"))
    with parser.parse_args().table.open() as source:
        print(json.dumps(run(list(csv.DictReader(source))), indent=2))
