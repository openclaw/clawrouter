"""Score preference agreement and replay the conditional judge through the vote CLI."""

import csv
import json
import random
import statistics
import subprocess
import tempfile
from collections import Counter, defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
CLI = HERE.parents[3] / "scripts" / "fusion-choice-cascade.mjs"


def jsonl(path, records):
    with path.open("w") as out:
        for row in records:
            print(json.dumps(row), file=out)


def replay(rows, opposite):
    cases = []
    for row in rows:
        b_first = (int(row["key"][:2], 16) % 2 == 1) != opposite
        view = "_b" if b_first else "_a"
        cases.append({**row, **{m: row[m + view] for m in ("gpt", "palm", "gpt_evidence", "palm_evidence")}})
    with tempfile.TemporaryDirectory() as tmp:
        pairs, thirds = Path(tmp) / "pairs.jsonl", Path(tmp) / "thirds.jsonl"
        jsonl(pairs, ({"id": c["key"], "option_count": 2, "first": c["gpt"] or None, "second": c["palm"] or None}
                      for c in cases))
        needed = json.loads(subprocess.check_output(["node", CLI, "plan", pairs]))
        if needed != [c["key"] for c in cases if not c["gpt"] or c["gpt"] != c["palm"]]:
            raise ValueError("unexpected conditional schedule")
        sparse = set(needed)
        jsonl(thirds, ({"id": c["key"], "third": c["gpt_evidence"] or None} for c in cases if c["key"] in sparse))
        results = subprocess.check_output(["node", CLI, "apply", pairs, thirds], text=True)
        for case, result in zip(cases, map(json.loads, results.splitlines()), strict=True):
            case["called"] = case["key"] in sparse
            if result["id"] != case["key"] or result["votes_used"] != 2 + case["called"]:
                raise ValueError("misaligned CLI decision")
            case["mixed"] = result["answer"]
    return cases


def interval(groups):
    # Resample complete instruction clusters. Keep the item-weighted estimand.
    effects = [(sum(b - a for a, b in groups[k]), len(groups[k])) for k in sorted(groups)]
    rng = random.Random(20261220)
    draws = []
    for _ in range(10000):
        sample = rng.choices(effects, k=len(effects))
        draws.append(sum(x[0] for x in sample) / sum(x[1] for x in sample))
    draws.sort()
    return [draws[249], draws[9749]]


def summarize(cases, bootstrap=False):
    counts, groups = Counter(), defaultdict(list)
    for c in cases:
        direct, evidence = c["gpt"] == c["answer"], c["gpt_evidence"] == c["answer"]
        for m in ("gpt", "gpt_evidence", "palm", "palm_evidence", "mixed"):
            counts[m] += c[m] == c["answer"]
        counts["rescued"] += evidence and not direct
        counts["regressed"] += direct and not evidence
        counts["third_calls"] += c["called"]
        counts["logical_mixed_calls"] += 2 + 3 * c["called"]
        groups[c["instruction"]].append((direct, evidence))
    result = {"pairs": len(cases), "instructions": len(groups), **counts}
    for i, name in enumerate(("macro_direct", "macro_evidence")):
        result[name] = statistics.mean(statistics.mean(pair[i] for pair in group) for group in groups.values())
    if bootstrap:
        result["cluster_percentile_interval"] = interval(groups)
    return result


if __name__ == "__main__":
    with (HERE / "votes.csv").open() as src:
        rows = list(csv.DictReader(src))
    results = {}
    for name, opposite in [("primary", False), ("opposite", True)]:
        cases = replay(rows, opposite)
        results[name] = {"all": summarize(cases, bootstrap=not opposite),
                         "splits": {s: summarize([c for c in cases if c["split"] == s])
                                    for s in sorted({c["split"] for c in cases})}}
    print(json.dumps(results, indent=2))
