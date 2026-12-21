"""Record every statement example independently on the two frozen panels."""

import argparse
import hashlib
import json
from pathlib import Path

from archive import LARGER, MODELS, TRANSFER, method_examples, source
from confirmation_inputs import CONFIRM
from grade import run_checks

HOLDOUT = [
    "2791",
    "2808",
    "2810",
    "2844",
    "2845",
    "2849",
    "2850",
    "2857",
    "2867",
    "2876",
    "2878",
    "2879",
    "2891",
    "2893",
    "2915",
    "2916",
    "2919",
    "2952",
    "2955",
    "2979",
    "3151",
    "3154",
    "3163",
    "3164",
    "3166",
    "3171",
    "3176",
    "3195",
    "3207",
    "3209",
    "3211",
    "3213",
    "3219",
    "3220",
    "3221",
    "3223",
    "3225",
    "3227",
    "3242",
    "3262",
]


def grade_examples(cache, *, models=MODELS, panel=None):
    panels = {"original": TRANSFER, "disjoint": HOLDOUT, "confirmation": CONFIRM}
    ids = panels[panel] if panel else TRANSFER + HOLDOUT
    if len(set(TRANSFER + HOLDOUT + CONFIRM)) != 112:
        raise ValueError("panels overlap")
    sources = {m: source(cache, m, False, ids) for m in models}
    baseline = sources.get("gpt4o") or source(cache, "gpt4o", False, ids)
    return grade_records(cache, sources, baseline, ids, panel, method_examples)


def grade_records(cache, sources, baseline, ids, panel, examples_for):
    rows = []
    inputs = []
    for ident in ids:
        g = baseline[ident]
        for records in sources.values():
            if any(
                g[k] != records[ident][k]
                for k in (
                    "question_content",
                    "starter_code",
                    "question_title",
                    "platform",
                )
            ):
                raise ValueError("provider tasks differ")
        examples = examples_for(g)
        if len(examples) < (1 if panel == "confirmation" else 2):
            raise ValueError(f"expected multiple public examples: {ident}")
        positions = {}
        results = {}
        for model, records in sources.items():
            r = records[ident]
            draws = []
            for code, full in zip(r["code_list"], r["graded_list"], strict=True):
                key = hashlib.sha256(code.encode()).hexdigest()
                if key not in positions:
                    positions[key] = len(inputs)
                    inputs.extend((code, ex) for ex in examples)
                draws.append({"start": positions[key], "full": full})
            results[model] = draws
        rows.append(
            {
                "id": ident,
                "panel": panel or ("original" if ident in TRANSFER else "disjoint"),
                "examples": len(examples),
                "models": results,
            }
        )
    checks = run_checks(cache, inputs)
    for row in rows:
        for draws in row["models"].values():
            for d in draws:
                start = d.pop("start")
                d["checks"] = checks[start : start + row["examples"]]
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    group = p.add_mutually_exclusive_group()
    group.add_argument("--larger", choices=("original", "disjoint"))
    group.add_argument("--confirmation", action="store_true")
    args = p.parse_args()
    if args.confirmation:
        rows = grade_examples(
            args.cache, models=("gpt4o", "claude", "r1"), panel="confirmation"
        )
    else:
        rows = grade_examples(
            args.cache, models=LARGER if args.larger else MODELS, panel=args.larger
        )
    for row in rows:
        print(json.dumps(row, separators=(",", ":")))
