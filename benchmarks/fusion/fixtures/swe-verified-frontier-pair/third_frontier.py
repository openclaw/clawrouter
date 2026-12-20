"""Measure the additional selectable repairs from a third published frontier attempt."""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path

from score import HERE, load_cohort, repository


FIELDS = ("patch_is_None", "patch_exists", "patch_successfully_applied", "resolved")
STATUS_FILE = HERE / "codex-5-2-status.csv"


def read_status(path, tasks):
    rows = {}
    with path.open(newline="") as stream:
        reader = csv.reader(stream)
        if next(reader, []) != ["instance", *FIELDS]:
            raise ValueError("unexpected status columns")
        for row in reader:
            if len(row) != 5 or row[0] in rows or any(v not in {"0", "1"} for v in row[1:]):
                raise ValueError("invalid or duplicate status row")
            rows[row[0]] = dict(zip(FIELDS, (v == "1" for v in row[1:]), strict=True))
    if set(rows) != set(tasks):
        raise ValueError("incomplete third submission")
    return rows


def verify_reports(rows, reports):
    for task, expected in rows.items():
        report = json.loads((reports / task / "report.json").read_bytes())
        if any(type(report.get(k)) is not bool or report[k] != v for k, v in expected.items()):
            raise ValueError(f"published report disagrees on {task}")


def fold(task):
    return int.from_bytes(hashlib.sha256(task.encode()).digest(), "big") % 5


def grade_router(arms, models):
    tasks = sorted(arms[models[0]])
    choices = Counter()
    passed = 0
    for held_out in range(5):
        totals = Counter()
        by_repo = defaultdict(Counter)
        for task in tasks:
            if fold(task) != held_out:
                for model in models:
                    solved = arms[model][task]["resolved"]
                    totals[model] += solved
                    by_repo[repository(task)][model] += solved
        default = max(models, key=totals.__getitem__)
        for task in tasks:
            if fold(task) == held_out:
                counts = by_repo[repository(task)]
                best = max(models, key=counts.__getitem__)
                selected = best if counts[best] >= counts[default] + 2 else default
                choices[selected] += 1
                passed += arms[selected][task]["resolved"]
    return {"passed": passed, "choices": dict(choices)}


def score_third(pair, codex):
    arms = {**pair, "codex": codex}
    cells = Counter()
    fallback = []
    for task, row in codex.items():
        cells[tuple(arms[m][task]["resolved"] for m in ("opus", "gpt", "codex"))] += 1
        if row["patch_is_None"] or not row["patch_exists"] or not row["patch_successfully_applied"]:
            fallback.append(task)
    return {
        "tasks": len(codex),
        "solves": {m: sum(r["resolved"] for r in rows.values()) for m, rows in arms.items()},
        "pairOracle": sum(n for (o, g, _), n in cells.items() if o or g),
        "tripleOracle": sum(n for wins, n in cells.items() if any(wins)),
        "thirdOnly": cells[False, False, True],
        "codexFallbackCount": len(fallback),
        "codexToOpusDelta": sum(pair["opus"][t]["resolved"] - codex[t]["resolved"] for t in fallback),
        "repositoryPair": grade_router(arms, ("opus", "gpt")),
        "repositoryTriple": grade_router(arms, ("opus", "gpt", "codex")),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("opus", type=Path)
    parser.add_argument("gpt", type=Path)
    parser.add_argument("--reports", type=Path, help="verify every CSV row against a local copy of the official Codex logs")
    args = parser.parse_args()
    pair = load_cohort((args.opus, args.gpt), "pins.json", 500)
    codex = read_status(STATUS_FILE, pair["opus"])
    if args.reports:
        verify_reports(codex, args.reports)
    print(json.dumps(score_third(pair, codex), indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
