"""Regrade sealed numerical draws; emit only checks, hashes and measured usage."""

import argparse
import hashlib
import json
from pathlib import Path

from numeric_study import (
    ARMS,
    anchors,
    attempts,
    batch_item,
    delivered,
    qualified,
    record,
)

# numeric_study installs the shared fixture import path.
# isort: split
from matched_draws import PINS
from matched_report import USAGE, postprocessor
from replay import grade


def native_grades(cache):
    anchor = anchors(cache, "replay")
    retry, observations, _ = attempts(cache, "replay")
    source = qualified(cache)
    batch, metadata = [], {}
    for task, seen in zip(source, observations, strict=True):
        item = batch_item(task)
        ident = item["id"]
        if ident != seen["id"]:
            raise ValueError("unmatched public observation")
        draws = {"anchor": record(anchor, str(ident))}
        if seen["category"] != "pass":
            for arm in ARMS:
                draws[arm] = record(retry, f"{ident}/{arm}")
        metadata[ident] = (task["metadata"]["library"], seen["category"], draws)
        codes = {
            "reference": item.pop("reference"),
            **{k: delivered(r) for k, (_, r) in draws.items()},
        }
        batch.append(
            {
                **item,
                "origin": task["metadata"]["perturbation_origin_id"],
                "codes": codes,
            }
        )
    pp = postprocessor(cache)
    rows = []
    for i in range(0, len(batch), 12):
        result = grade(
            cache,
            {"panel": "matched-draws", "postprocessor": pp, "tasks": batch[i : i + 12]},
        )
        for row in result["rows"]:
            library, category, draws = metadata[row["id"]]
            if (category == "pass") != row["scores"]["anchor"]["public"]:
                raise ValueError("public check changed during native grading")
            row.update(library=library, category=category)
            for arm, (rid, r) in draws.items():
                row["scores"][arm].update(
                    request=rid,
                    answer_sha256=hashlib.sha256(r["answer"].encode()).hexdigest(),
                    stop=r["stop"],
                    **{k: r[k] for k in USAGE},
                )
            rows.append(row)
    if [r["id"] for r in rows] != [r["id"] for r in batch]:
        raise ValueError("native grades are incomplete")
    return {
        "models": PINS,
        "anchorSeal": anchor["seal"],
        "retrySeal": retry["seal"],
        "rows": rows,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    study = native_grades(p.parse_args().cache)
    print(json.dumps(study, separators=(",", ":"), sort_keys=True))
