"""Compare the blinded decisions with both label conventions reported by SheetXL."""

import json
import sys
from collections import Counter
from operator import itemgetter
from pathlib import Path

from audit import FLAGS, digest
from packets import SEAL, select
from source import PREFIX, inventory, source_file

# The pinned run README explicitly identifies these as passing under metadata tolerance.
TOLERATED = {"283-32", "130-9", "45944", "49300"}


def matrix(rows, failed, trigger):
    counts = Counter((r["id"] in failed, bool(trigger(r))) for r in rows)
    return {
        key: counts[event]
        for key, event in [
            ("tp", (True, True)),
            ("fp", (False, True)),
            ("fn", (True, False)),
            ("tn", (False, False)),
        ]
    }


def summarize(cache, observations, decisions):
    source = observations.read_bytes()
    assert digest(source) == SEAL
    observations = [json.loads(line) for line in source.splitlines()]
    tree = inventory(cache)
    published = source_file(
        cache, tree, PREFIX + "eval_single_sheetxl.json", "grade", ".json"
    )
    grades = {
        str(r["id"]): r["hard_restriction"] for r in json.loads(published.read_bytes())
    }
    failed = {task for task, g in grades.items() if g == 0}
    assert len(failed) == 16 and TOLERATED <= failed
    rows = json.loads(decisions.read_bytes())["rows"]
    assert len(rows) == len({r["id"] for r in rows}) == 21
    assert select(observations, grades) == {r["id"]: r["group"] for r in rows}
    triggers = {
        model: (lambda row, m=model: row[m]["verdict"] == "review")
        for model in ("llama", "qwen")
    }
    triggers["either"] = lambda r: any(
        r[m]["verdict"] == "review" for m in ("llama", "qwen")
    )
    triggers["same_cell"] = lambda r: (
        all(r[m]["verdict"] == "review" for m in ("llama", "qwen"))
        and r["llama"]["cell"] == r["qwen"]["cell"]
    )
    report = {}
    for name, failures in [
        ("published", failed),
        ("metadata_tolerant", failed - TOLERATED),
    ]:
        eligible = [r for r in observations if "exclude" not in r]
        groups = {}
        for group in ("blind", "enriched"):
            sample = [r for r in rows if r["group"] == group]
            groups[group] = {
                k: matrix(sample, failures, fn) for k, fn in triggers.items()
            }
        report[name] = {
            "failures": sum(r["id"] in failures for r in eligible),
            "flags": {f: matrix(eligible, failures, itemgetter(f)) for f in FLAGS},
            "review": groups,
        }
    report["decisions"] = {
        group: {
            m: dict(Counter(r[m]["verdict"] for r in rows if r["group"] == group))
            for m in ("llama", "qwen")
        }
        for group in ("blind", "enriched")
    }
    report["tokens"] = {
        m: {k: sum(r[m][k] for r in rows) for k in ("input", "output")}
        for m in ("llama", "qwen")
    }
    return report


if __name__ == "__main__":
    print(json.dumps(summarize(*(Path(p) for p in sys.argv[1:])), indent=2))
