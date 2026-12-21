"""Compute behavior signatures on unlabeled inputs for all original draw positions."""

import argparse
import hashlib
import json
import re
from pathlib import Path

from archive import method_examples, source
from confirmation_inputs import CONFIRM, confirmation_inputs
from grade import HERE, run_container
from grade_examples import HOLDOUT
from judge import PRELUDE
from probes import probes

MODELS = ("gpt4o", "claude", "r1")


def fingerprint(cache, *, ids=HOLDOUT, generate=probes):
    archives = {m: source(cache, m, False, ids) for m in MODELS}
    jobs = []
    rows = []
    for ident in ids:
        base = archives["gpt4o"][ident]
        case = method_examples(base)[0]
        kind = {bool: "bool", int: "int", list: "indices", str: "str"}[
            type(case["expected"])
        ]
        arguments = generate(ident)
        raw = json.dumps(arguments, separators=(",", ":")).encode()
        row = {
            "id": ident,
            "input_sha256": hashlib.sha256(raw).hexdigest(),
            "distinct_inputs": len({json.dumps(args) for args in arguments}),
            "models": {},
        }
        indices = {}
        for m, records in archives.items():
            record = records[ident]
            if any(
                record[k] != base[k]
                for k in ("question_content", "starter_code", "platform")
            ):
                raise ValueError("unaligned problems")
            draws = []
            for code in record["code_list"]:
                if code not in indices:
                    indices[code] = len(jobs)
                    jobs.append(
                        [
                            code,
                            case["method"],
                            kind,
                            bool(case.get("unordered")),
                            arguments,
                        ]
                    )
                draws.append(indices[code])
            row["models"][m] = draws
        rows.append(row)
    signatures = run_container(
        cache,
        {"prelude": PRELUDE, "jobs": jobs},
        (HERE / "behavior_judge.py").read_text(),
    )
    if len(signatures) != len(jobs) or any(
        s is not None and not re.fullmatch("[0-9a-f]{64}", s) for s in signatures
    ):
        raise ValueError("invalid signatures")
    for row in rows:
        for m, indices in row["models"].items():
            row["models"][m] = [signatures[i] for i in indices]
    return rows


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("--confirmation", action="store_true")
    a = p.parse_args()
    rows = (
        fingerprint(a.cache, ids=CONFIRM, generate=confirmation_inputs)
        if a.confirmation
        else fingerprint(a.cache)
    )
    for row in rows:
        print(json.dumps(row, separators=(",", ":")))
