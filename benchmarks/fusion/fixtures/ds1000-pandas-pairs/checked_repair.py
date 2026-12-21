"""Collect and grade matched Qwen repairs using the first public example."""

import argparse
import json
from pathlib import Path

from matched_draws import (
    FAMILIES,
    acquire,
    checked_run,
    key,
    projection,
    requests,
    tasks,
)
from matched_report import postprocessor
from public_errors import ANCHOR, read
from replay import grade

ARMS = ("draft", "example", "repair")


def triggered(cache, part):
    anchors = acquire(cache, part, "replay")
    study = read(f"matched-{part}.json")
    if anchors["seal"] != study["seal"]:
        raise ValueError("original study journal changed")
    rows = {r["id"]: r for r in study["rows"]}
    result = []
    for t in tasks(cache, part):
        ident = t["metadata"]["problem_id"]
        original = rows[ident]["scores"][ANCHOR]
        request_key = anchors["requests"][f"{ident}/{ANCHOR}"]
        if request_key != original["request"]:
            raise ValueError("original anchor differs")
        if not original["public"]:
            result.append((t, anchors["records"][request_key]["answer"]))
    return result


def diagnostics(cache, part):
    batch = [
        {
            "id": t["metadata"]["problem_id"],
            "context": t["code_context"],
            "count": t["metadata"]["test_case_cnt"],
            "anchor": answer,
        }
        for t, answer in triggered(cache, part)
    ]
    return grade(
        cache,
        {"tasks": batch, "postprocessor": postprocessor(cache)},
        runner="feedback_judge.py",
    )


def ask_messages(messages, arm, answer, example):
    parts = [
        "The previous attempt failed one public case. Produce a complete replacement."
    ]
    if arm in ("draft", "repair"):
        parts.extend(
            [
                "Previous attempt:",
                answer if answer is not None else "(no delivered answer)",
            ]
        )
    if arm in ("example", "repair"):
        parts.extend(
            ["Public input:", example["input"], "Expected result:", example["expected"]]
        )
    if arm == "repair":
        parts.extend(["Observed result:", example["actual"]])
    parts.append("Return only the Python code for the requested solution.")
    # One user turn preserves the base model's chat-template convention.
    return [
        messages[0],
        {"role": "user", "content": messages[1]["content"] + "\n\n" + "\n".join(parts)},
    ]


def collect(cache, part, mode):
    data = triggered(cache, part)
    observed = diagnostics(cache, part)
    templates = requests(cache, part)
    jobs, names = {}, {}
    for (t, answer), ex in zip(data, observed, strict=True):
        ident = t["metadata"]["problem_id"]
        if ex["id"] != ident:
            raise ValueError("public example belongs to another task")
        base = templates[f"{ident}/qwen/second"]
        for arm in ARMS:
            req = {**base, "messages": ask_messages(base["messages"], arm, answer, ex)}
            rid = key(req)
            if rid in jobs:
                raise ValueError("duplicate treatment request")
            jobs[rid] = req
            names[f"{ident}/{arm}"] = rid

    def evaluate(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("unexpected repair journal entries")
        return {
            "records": {
                rid: journal.ask(items[rid], project=projection, timeout_seconds=600)
                for rid in sorted(items)
            }
        }

    run = checked_run(
        jobs,
        cache / f"pandas-checked-repair-v1-{part}.jsonl",
        mode,
        models=(FAMILIES["qwen"],),
        evaluate=evaluate,
    )
    return {"seal": run["journal_sha256"], "names": names, "records": run["records"]}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("action", choices=("diagnose", "acquire", "replay"))
    p.add_argument("cache", type=Path)
    p.add_argument("part", choices=("initial", "transfer"))
    args = p.parse_args()
    if args.action == "diagnose":
        out = diagnostics(args.cache, args.part)
    else:
        a = collect(args.cache, args.part, args.action)
        out = {"seal": a["seal"], "requests": len(a["records"])}
    print(json.dumps(out, sort_keys=True, indent=2))
