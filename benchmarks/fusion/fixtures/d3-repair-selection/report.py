"""Grade sealed drafts and replay the shipped selector on each public panel."""

import argparse
import json
import re
import subprocess
from pathlib import Path

import drafts
from cases import BRIEFS, HERE, grade, source
from qualify import qualify


def rows_for(cache, task, receipts, jobs, controls):
    parent = source(cache, task, "parent")
    tests = source(cache, task, "tests")
    result = {"parent": {**controls["parent"], "available": True}}
    grades = {}
    for label, req in jobs.items():
        name, draw, family = label.split("/")
        if name != task:
            continue
        r = receipts[label]
        if r["request"] != drafts.key(req) or r["model"] != req["model"]:
            raise ValueError("wrong request")
        code = drafts.materialize(parent, r["patch"])
        if (drafts.sha(code.encode()) if code is not None else None) != r[
            "source_sha256"
        ] or (code is not None and r["stop"] != "stop"):
            raise ValueError("invalid source receipt")
        if any(
            type(r[k]) is not int or r[k] < 0
            for k in ("prompt_tokens", "output_tokens", "elapsed_ns")
        ):
            raise ValueError("invalid usage")
        if code not in grades:
            grades[code] = grade(code, task, tests)
        result[draw + "/" + family] = {
            **grades[code],
            "available": code is not None,
            **{
                k: r[k]
                for k in (
                    "prompt_tokens",
                    "output_tokens",
                    "elapsed_ns",
                    "source_sha256",
                )
            },
        }
    return result


def policies(rows, count):
    public = {
        k: {field: v[field] for field in ("public", "available")}
        for k, v in rows.items()
    }
    run = subprocess.run(
        ["node", str(HERE / "select.mjs")],
        input=json.dumps({"candidates": public, "count": count}),
        text=True,
        capture_output=True,
        check=True,
    )
    out = json.loads(run.stdout)
    for name, path in out.items():
        parts = name.split("/")
        pool = ["first/" + parts[0]]
        if len(parts) == 2:
            pool.append("second/" + parts[1])
        selected = rows[path["selected"]]
        path.update(
            candidates_contain_solve=any(rows[k]["solved"] for k in pool),
            solved=selected["solved"],
            upstream_passed=sum(selected["upstream"].values()),
            input_tokens=sum(rows[k]["prompt_tokens"] for k in path["calls"]),
            output_tokens=sum(rows[k]["output_tokens"] for k in path["calls"]),
            serial_ns=sum(rows[k]["elapsed_ns"] for k in path["calls"]),
        )
    for family in ("llama", "qwen"):
        label = "first/" + family
        raw = rows[label]
        out["direct/" + family] = {
            "selected": label,
            "calls": [label],
            "solved": raw["solved"],
            "candidates_contain_solve": raw["solved"],
            "upstream_passed": sum(raw["upstream"].values()),
            "input_tokens": raw["prompt_tokens"],
            "output_tokens": raw["output_tokens"],
            "serial_ns": raw["elapsed_ns"],
        }
    return out


def evaluate(cache, study):
    jobs = drafts.requests(cache)
    if (
        study["models"] != drafts.PINS
        or study["records"].keys() != jobs.keys()
        or not re.fullmatch("[a-f0-9]{64}", study["journal_sha256"])
    ):
        raise ValueError("unexpected archive")
    controls = qualify(cache, False)
    if controls != json.loads((HERE / "qualification.json").read_bytes()):
        raise ValueError("upstream source qualification changed")
    out = {}
    for task in BRIEFS:
        rows = rows_for(cache, task, study["records"], jobs, controls[task])
        for row in rows.values():
            row["solved"] = all(row["public"]) and all(row["upstream"].values())
        out[task] = {
            "candidates": rows,
            "two": policies(rows, 2),
            "five": policies(rows, 5),
        }
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    print(
        json.dumps(
            evaluate(args.cache, json.loads((HERE / "drafts.json").read_bytes())),
            sort_keys=True,
            indent=2,
        )
    )
