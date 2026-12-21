"""Compute answer-specific public-example coverage without consulting official verdicts."""

import argparse
import hashlib
import json
from fractions import Fraction
from math import ceil
from pathlib import Path

from archive import TRANSFER, method_examples, source
from confirmation_inputs import CONFIRM
from grade import HERE, run_container
from grade_examples import HOLDOUT
from judge import PRELUDE

PANELS = {"original": TRANSFER, "disjoint": HOLDOUT, "confirmation": CONFIRM}


def coverage(cache, panel):
    ids = PANELS[panel]
    records = source(cache, "r1", False, ids)
    rows, jobs, positions = [], [], {}
    for ident in ids:
        record = records[ident]
        cases = method_examples(record)
        indices = []
        for code in record["code_list"]:
            key = (ident, hashlib.sha256(code.encode()).hexdigest())
            if key not in positions:
                positions[key] = len(jobs)
                jobs.append((code, cases))
            indices.append((key[1], positions[key]))
        rows.append((ident, indices))
    traces = run_container(
        cache,
        {"jobs": jobs, "prelude": PRELUDE},
        (HERE / "branch_judge.py").read_text(),
    )
    if len(traces) != len(jobs):
        raise ValueError("incomplete branch traces")
    result = []
    for ident, indices in rows:
        draws = [{"codeSha256": key, **traces[idx]} for key, idx in indices]
        result.append({"id": ident, "draws": draws})
    return result


def cutoff(rows):
    values = []
    for row in rows:
        for draw in row["draws"]:
            n = draw["decisions"]
            if n is not None and all(v == "pass" for v in draw["checks"]):
                values.append(
                    Fraction(2 * n - draw["covered"], 2 * n) if n else Fraction(0)
                )
    threshold = sorted(values)[ceil(3 * len(values) / 4) - 1]
    return {
        "valid": len(values),
        "numerator": threshold.numerator,
        "denominator": threshold.denominator,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("panel", choices=PANELS)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    traces = coverage(args.cache, args.panel)
    result = {"panel": args.panel, "rows": traces}
    if args.panel == "original":
        result["cutoff"] = cutoff(traces)
    elif not (HERE / "branch-original.json").is_file():
        p.error("freeze calibration coverage before transfer")
    print(json.dumps(result, separators=(",", ":")))
