"""Replay conditional panel votes with the repository's two-stage choice CLI."""

import csv
import json
import math
import subprocess
import tempfile
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLI = HERE.parents[3] / "scripts" / "fusion-choice-cascade.mjs"
ARMS = ("third_model", "repeat", "reverse", "repeat_reverse")


def write_jsonl(path, records):
    with path.open("w") as out:
        for row in records:
            print(json.dumps(row), file=out)


def make_case(row, other_orientation):
    b_first = (int(row["key"][:2], 16) % 2 == 1) != other_orientation
    view, other = ("b", "a") if b_first else ("a", "b")
    return {
        "key": row["key"], "instruction": row["instruction"], "split": row["split"], "gold": row["answer"],
        "primary": row["gpt_" + view], "peer": row["llama_" + view], "third_model": row["falcon_" + view],
        "repeat": row["repeat_" + view], "reverse": row["gpt_" + other], "repeat_reverse": row["repeat_" + other],
        "same_text": row["same_text_" + view] == "1",
    }


def run_cli(*args):
    return subprocess.check_output(["node", CLI, *args], text=True)


def replay(cases):
    with tempfile.TemporaryDirectory() as temp:
        pairs = Path(temp) / "pairs.jsonl"
        write_jsonl(pairs, ({"id": c["key"], "option_count": 2, "first": c["primary"] or None,
                             "second": c["peer"] or None} for c in cases))
        needed = json.loads(run_cli("plan", pairs))
        if needed != [c["key"] for c in cases if not c["primary"] or c["primary"] != c["peer"]]:
            raise ValueError("unexpected conditional call schedule")
        sparse = set(needed)
        for arm in ARMS:
            thirds = Path(temp) / "thirds.jsonl"
            write_jsonl(thirds, ({"id": c["key"], "third": c[arm] or None} for c in cases if c["key"] in sparse))
            results = [json.loads(s) for s in run_cli("apply", pairs, thirds).splitlines()]
            for case, result in zip(cases, results, strict=True):
                called = case["key"] in sparse
                if result["id"] != case["key"] or result["votes_used"] != 2 + called:
                    raise ValueError("incomplete or misaligned CLI response")
                case["called"] = called
                case["vote_" + arm] = result["answer"]


def paired(a, b):
    # Exact two-sided sign test on non-tied correctness outcomes.
    n = a + b
    return min(1.0, 2 * sum(math.comb(n, k) for k in range(min(a, b) + 1)) / 2 ** n)


def summarize(cases):
    counts = Counter()
    correct = Counter()
    changes = {arm: Counter(rescued=0, regressed=0) for arm in ARMS}
    for c in cases:
        gold = c["gold"]
        primary_right = c["primary"] == gold
        counts["third_calls"] += c["called"]
        counts["repeat_text_equal"] += c["same_text"]
        counts["repeat_vote_changed"] += c["primary"] != c["repeat"]
        counts["reversed_vote_changed"] += c["primary"] != c["reverse"]
        if not c["called"]:
            counts["agreed_wrong"] += not primary_right
            for arm in ARMS:
                counts["agreed_wrong_" + arm + "_right"] += not primary_right and c[arm] == gold
        for role in ("primary", "peer", *ARMS):
            correct[role] += c[role] == gold
        for arm in ARMS:
            right = c["vote_" + arm] == gold
            correct["vote_" + arm] += right
            changes[arm]["rescued"] += right and not primary_right
            changes[arm]["regressed"] += primary_right and not right
    third = changes["third_model"]
    return {"pairs": len(cases), "instructions": len({c["instruction"] for c in cases}), **counts,
            "logical_calls": 2 * len(cases) + counts["third_calls"], "correct": correct, "versus_primary": changes,
            "third_model_paired_p": paired(third["rescued"], third["regressed"])}


def main():
    with (HERE / "votes.csv").open() as src:
        rows = list(csv.DictReader(src))
    result = {}
    for other in (False, True):
        cases = [make_case(row, other) for row in rows]
        replay(cases)
        splits = sorted({c["split"] for c in cases})
        result["opposite" if other else "primary"] = {
            "all": summarize(cases),
            "splits": {s: summarize([c for c in cases if c["split"] == s]) for s in splits},
        }
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
