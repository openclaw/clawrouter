"""Score the same numeric facts in three archived deep-research reports."""
import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

MARKDOWN = ("gemini", "perplexity", "doubao")
FRONTIER = ("o3", "gemini", "qwen")


def select(row, reports=MARKDOWN):
    answers = [row[name] for name in reports]
    counts = Counter(value for value in answers if value)
    majority = next((value for value, count in counts.items() if count >= 2), "")
    source = row["world_bank"]
    incumbent = answers[0]
    return {
        **{name: row[name] for name in reports},
        "majority": majority,
        "majority_then_first": majority or next((value for value in answers if value), ""),
        "source_checked_pool": source if source and source in answers else incumbent,
        "source_only": source,
    }


def score(rows, reports):
    scores = defaultdict(Counter)
    paired = Counter(rescues=0, harms=0, wrong_to_wrong=0)
    possible = 0
    for row in rows:
        reference = row["reference"]
        choices = select(row, reports)
        for name, choice in choices.items():
            outcome = "missing" if not choice else "exact" if choice == reference else "wrong"
            scores[name][outcome] += 1
        incumbent = choices[reports[0]]
        direct = incumbent == reference
        checked = choices["source_checked_pool"] == reference
        paired["rescues"] += int(checked and not direct)
        paired["harms"] += int(direct and not checked)
        paired["wrong_to_wrong"] += int(not direct and not checked and incumbent != choices["source_checked_pool"])
        possible += int(any(row[r] == reference for r in reports))
    return {"cells": len(rows), "scores": dict(scores), "pool_upper_bound": possible, "checked_vs_incumbent": paired}


def replay():
    with Path(__file__).with_name("observations.csv").open(newline="") as source:
        rows = list(csv.DictReader(source))
    counts = Counter(row["year"] for row in rows)
    supported_countries = {row["country"] for row in rows}
    keys = {(r["country"], r["year"]) for r in rows}
    if len(keys) != len(rows) or any(not r["reference"] for r in rows):
        raise ValueError("duplicate or unscored reference cell")
    uniform = [row for row in rows if counts[row["year"]] == len(supported_countries)]
    return {name: {"all_countries": score(uniform, models), "all_available": score(rows, models)}
            for name, models in (("o3_gemini_qwen", FRONTIER), ("gemini_perplexity_doubao", MARKDOWN))}


if __name__ == "__main__":
    print(json.dumps(replay(), indent=2))
