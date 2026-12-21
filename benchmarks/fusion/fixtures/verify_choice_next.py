"""Replay a caller's partial-ballot loop against its already-verified pair-first decisions."""

import argparse
import json
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

CLI = Path(__file__).resolve().parents[3] / "scripts/fusion-choice-cascade.mjs"
ROLES = ("first", "second", "third")


def verify(records, path):
    sources = {r["id"]: r for r in records}
    if len(sources) != len(records):
        raise ValueError("duplicate qualification row")
    pending = {
        r["id"]: {k: r[k] for k in ("id", "option_count", "option_labels") if k in r}
        for r in records
    }
    calls, baseline = Counter(), Counter()
    saved_tokens = 0
    has_cost = all("tokens" in r for r in records)
    for _ in range(4):
        if not pending:
            break
        with path.open("w") as f:
            for row in pending.values():
                print(json.dumps(row), file=f)
        output = subprocess.check_output(
            [
                "node",
                CLI,
                "next",
                path,
                "--tie-break",
                "third",
                "--review-mentioned-options",
            ]
        )
        decisions = [json.loads(line) for line in output.splitlines()]
        if [d["id"] for d in decisions] != list(pending):
            raise ValueError("unexpected batch order or size")
        for decision in decisions:
            qid = decision["id"]
            row, source = pending[qid], sources[qid]
            used = {role for role in ROLES if role in row}
            allowed = ROLES[: source["pair_calls"]]
            if decision["votes_used"] != len(used):
                raise ValueError("unaccounted vote")
            if "next" in decision:
                role = decision["next"]
                if role not in allowed or role in used:
                    raise ValueError("extra or repeated worker")
                row[role] = source[role]
                calls[role] += 1
            else:
                if decision["answer"] != source["expected"]:
                    raise ValueError("decision changed")
                baseline.update(allowed)
                if has_cost:
                    saved_tokens += sum(
                        source["tokens"][role] for role in allowed if role not in used
                    )
                del pending[qid]
    if pending:
        raise ValueError("incomplete schedule")
    return {
        "cases": len(records),
        "pair_calls": dict(baseline),
        "next_calls": dict(calls),
        **({"saved_tokens": saved_tokens} if has_cost else {}),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scratch", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(dir=args.scratch) as tmp:
        print(
            json.dumps(
                verify(
                    [json.loads(line) for line in sys.stdin],
                    Path(tmp) / "partial.jsonl",
                )
            )
        )
