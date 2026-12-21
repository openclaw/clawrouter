"""Acquire or replay matched independent edits against the exact same original method."""

import argparse
import json
import sys
from pathlib import Path

from library import BRIEFS, DRIVERS, HERE, METHODS, PUBLIC, definition, encode, pinned

sys.path.insert(0, str(HERE.parent / "quixbugs-public-checks"))
from trial import FAMILIES, acquire, validate

VIEWS = ("first", "repeat", "trace")


def requests(cache):
    evidence = json.loads((HERE / "public-evidence.json").read_bytes())
    result = {}
    for task, (cls, method) in METHODS.items():
        parent = pinned(cache, task, "parent")
        code = definition(parent, task)
        context = ""
        if task == "difflib":
            context = (
                next(line for line in parent.splitlines() if line.startswith("Match ="))
                + "\n"
            )
        details = evidence[task]
        examples = [
            {"input": c, "expected": e["value"], "observed": b["value"]}
            for c, e, b in zip(
                PUBLIC[task], details["expected"], details["before"], strict=True
            )
        ]
        base = (
            f"Repair {task}.{cls}.{method} in Python. {BRIEFS[task]} "
            "The target is a method of the existing class. Other methods and globals are unchanged. "
            "Return only one complete def with the original name. You may omit its docstring and comments.\n"
            f"Module context:\n{context}Current method:\n{code}\nPublic caller (case is its argument):\n{DRIVERS[task]}"
            f"\nPublic examples:\n{encode(examples)}"
        )
        for view in VIEWS:
            prompt = base
            if view == "trace":
                tr = details["trace"]
                prompt += (
                    "\nRecorded CPython execution of the original target on public example 1. "
                    "Rows give event, one-based line relative to def, changed local values, and return preview where present. "
                    "Line events precede execution. Head and tail omit intervening events when the total is larger.\n"
                    + encode({k: tr[k] for k in ("events", "head", "tail")})
                )
            for family, model in FAMILIES.items():
                result[f"{task}/{view}/{family}"] = {
                    "model": model,
                    "messages": [{"role": "user", "content": prompt}],
                    "stream": False,
                    "think": False,
                    "options": {
                        "temperature": 0 if view == "first" else 0.35,
                        "seed": 37 if view == "first" else 113,
                        "num_ctx": 8192,
                        "num_predict": 1536,
                    },
                    "keep_alive": "2m",
                }
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=("acquire", "replay"))
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    jobs = requests(args.cache)
    result = acquire(args.cache, args.mode, "library-trace-drafts", jobs)
    validate(result, jobs)
    print(json.dumps(result, sort_keys=True, indent=2))
