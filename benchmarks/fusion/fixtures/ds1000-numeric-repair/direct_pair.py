"""Complete the missing blind Llama draws, then natively grade both lead directions."""

import argparse
import hashlib
import json
from pathlib import Path

from numeric_study import (
    anchors,
    attempts,
    batch_item,
    capture,
    delivered,
    key,
    original_messages,
    qualified,
    read,
    record,
    request,
)

# numeric_study installs the shared grader's import path.
# isort: split
from matched_report import USAGE, postprocessor
from replay import grade


def complete(cache, mode):
    tasks = qualified(cache)
    anchor = anchors(cache, "replay")
    retries, _, _ = attempts(cache, "replay")
    new = {}
    previous = {}
    for task in tasks:
        ident = task["metadata"]["problem_id"]
        req = request("llama", 113, original_messages(task))
        old_name = f"{ident}/llamaBlind"
        if old_name in retries["names"]:
            rid, result = record(retries, old_name)
            if rid != key(req):
                raise ValueError("old blind draw has different inputs")
            previous[ident] = (rid, result)
        else:
            new[str(ident)] = req
    if (len(tasks), len(previous), len(new)) != (80, 19, 61):
        raise ValueError("unexpected complement of previously requested Llama draws")
    added = capture(cache, "llama-direct-complement", mode, new)
    if set(added["records"]) & set(retries["records"]):
        raise ValueError("complement would duplicate a sealed draw")
    llama = previous | {int(i): record(added, i) for i in new}
    seals = {
        "anchor": anchor["seal"],
        "retries": retries["seal"],
        "complement": added["seal"],
    }
    return tasks, anchor, llama, seals


def supplementary_pair(extra, draws):
    row = extra["row"]
    if extra["baseRuntime"]["scores"]["llama"]["status"] != "missing_module":
        raise ValueError("supplement has no corresponding base runtime dependency gap")
    for name, request_field in (("qwen", "request"), ("llama", "llamaRequest")):
        rid, draw = draws[name]
        answer_hash = hashlib.sha256(draw["answer"].encode()).hexdigest()
        if (rid, answer_hash) != (extra[request_field], extra["localAnswers"][name]):
            raise ValueError("supplement grades different local answers")
    return {
        "id": row["id"],
        "origin": row["origin"],
        "runtime": "archive-sympy.json",
        "scores": {
            "reference": row["scores"]["reference"],
            "qwen": row["scores"]["local"],
            "llama": row["scores"]["llama"],
        },
    }


def regrade(cache, material):
    tasks, anchor, llama, seals = material
    metadata = {}
    batch = []
    for task in tasks:
        item = batch_item(task)
        ident = item["id"]
        draws = {"qwen": record(anchor, str(ident)), "llama": llama[ident]}
        metadata[ident] = task["metadata"]["library"], draws
        batch.append(
            {
                **{k: v for k, v in item.items() if k != "reference"},
                "origin": task["metadata"]["perturbation_origin_id"],
                "codes": {
                    "reference": item["reference"],
                    **{k: delivered(v) for k, (_, v) in draws.items()},
                },
            }
        )
    pp = postprocessor(cache)
    rows = []
    extra = read("archive-sympy.json")
    for start in range(0, len(batch), 12):
        subset = batch[start : start + 12]
        standard = [item for item in subset if item["id"] != extra["row"]["id"]]
        graded = grade(
            cache, {"panel": "matched-draws", "postprocessor": pp, "tasks": standard}
        )["rows"]
        if len(standard) != len(subset):
            ident = extra["row"]["id"]
            position = next(i for i, item in enumerate(subset) if item["id"] == ident)
            graded.insert(position, supplementary_pair(extra, metadata[ident][1]))
        if [(r["id"], r["origin"]) for r in graded] != [
            (r["id"], r["origin"]) for r in subset
        ]:
            raise ValueError("graded pair does not match task")
        for row in graded:
            library, draws = metadata[row["id"]]
            for name, (rid, draw) in draws.items():
                row["scores"][name].update(
                    request=rid,
                    answer_sha256=hashlib.sha256(draw["answer"].encode()).hexdigest(),
                    stop=draw["stop"],
                    **{k: draw[k] for k in USAGE},
                )
            row["library"] = library
            rows.append(row)
    return {"seals": seals, "rows": rows}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("complete", "grade"))
    parser.add_argument("cache", type=Path)
    parser.add_argument("--acquire", action="store_true")
    args = parser.parse_args()
    if args.acquire and args.stage != "complete":
        parser.error("--acquire is only valid with complete")
    data = complete(args.cache, "acquire" if args.acquire else "replay")
    result = data[3] if args.stage == "complete" else regrade(args.cache, data)
    print(json.dumps(result, sort_keys=True, separators=(",", ":")))
