"""Grade the pinned upstream API model submissions on the same numerical panel."""

import argparse
import hashlib
import json
from pathlib import Path

from numeric_study import batch_item, qualified

# numeric_study installs the shared grader's import path.
# isort: split
from matched_report import postprocessor
from replay import MODELS, PINS, grade, pinned


def baseline(cache):
    tasks = qualified(cache)
    archives = {
        tag: list(map(json.loads, pinned(cache, path, False).splitlines()))
        for tag, path in MODELS.items()
    }
    for answers in archives.values():
        if [a["id"] for a in answers] != list(range(1000)):
            raise ValueError("unexpected upstream submission index")
    batch = []
    fingerprints = {}
    for task in tasks:
        item = batch_item(task)
        ident = item["id"]
        codes = {"reference": item.pop("reference")}
        fingerprints[ident] = {}
        for tag, answers in archives.items():
            assigned = answers[ident]
            if assigned["metadata"] != task["metadata"]:
                raise ValueError(f"task metadata mismatch for {ident}")
            code = assigned["code"]
            if (
                not isinstance(code, list)
                or len(code) != 1
                or not isinstance(code[0], str)
            ):
                raise ValueError(f"expected one archived output for {ident}")
            fingerprints[ident][tag] = hashlib.sha256(code[0].encode()).hexdigest()
            codes[tag] = code
        batch.append(
            {
                **item,
                "origin": task["metadata"]["perturbation_origin_id"],
                "codes": codes,
            }
        )

    pp = postprocessor(cache)
    result = []
    for offset in range(0, len(batch), 12):
        part = batch[offset : offset + 12]
        rows = grade(
            cache, {"panel": "archived-submissions", "tasks": part, "postprocessor": pp}
        )["rows"]
        if [(r["id"], r["origin"]) for r in rows] != [
            (r["id"], r["origin"]) for r in part
        ]:
            raise ValueError("unmatched numerical archive grades")
        for row, task in zip(rows, tasks[offset : offset + len(rows)], strict=True):
            row["library"] = task["metadata"]["library"]
            for tag in archives:
                row["scores"][tag]["answer_sha256"] = fingerprints[row["id"]][tag]
            result.append(row)
    sources = {k: {"path": p, "sha256": PINS[p]} for k, p in MODELS.items()}
    return {"sources": sources, "rows": result}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    study = baseline(parser.parse_args().cache)
    print(json.dumps(study, separators=(",", ":"), sort_keys=True))
