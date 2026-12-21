"""Record every statement example independently on the two frozen panels."""

import argparse
import hashlib
import json
from pathlib import Path

from archive import MODELS, TRANSFER, method_examples, source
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


def grade_examples(cache):
    ids = TRANSFER + HOLDOUT
    if len(set(ids)) != 80:
        raise ValueError("panels overlap")
    sources = {m: source(cache, m, False, ids) for m in MODELS}
    rows = []
    inputs = []
    for ident in ids:
        g = sources["gpt4o"][ident]
        c = sources["claude"][ident]
        if any(
            g[k] != c[k]
            for k in ("question_content", "starter_code", "question_title", "platform")
        ):
            raise ValueError("provider tasks differ")
        examples = method_examples(g)
        if len(examples) < 2:
            raise ValueError(f"expected multiple public examples: {ident}")
        positions = {}
        models = {}
        for model, records in sources.items():
            r = records[ident]
            draws = []
            for code, full in zip(r["code_list"], r["graded_list"], strict=True):
                key = hashlib.sha256(code.encode()).hexdigest()
                if key not in positions:
                    positions[key] = len(inputs)
                    inputs.extend((code, ex) for ex in examples)
                draws.append({"start": positions[key], "full": full})
            models[model] = draws
        rows.append(
            {
                "id": ident,
                "panel": "original" if ident in TRANSFER else "disjoint",
                "examples": len(examples),
                "models": models,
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
    for row in grade_examples(p.parse_args().cache):
        print(json.dumps(row, separators=(",", ":")))
