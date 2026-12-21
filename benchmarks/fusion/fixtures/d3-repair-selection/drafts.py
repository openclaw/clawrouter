"""Acquire or replay the twelve registered local whole-module edits."""

import argparse
import json
import sys
from pathlib import Path

from cases import BRIEFS, HERE, source

sys.path.insert(0, str(HERE.parent / "prospective-writer-critic"))
from study import PINS, ask, checked_run, key, native_projection, sha
from whole_file import EDIT, FAMILIES, changes, materialize, module_text


def requests(cache):
    result = {}
    for task, brief in BRIEFS.items():
        parent = source(cache, task, "parent")
        prompt = f"Repair this JavaScript module. {brief}\n{EDIT}\n\nOriginal module:\n{parent}"
        for draw in ("first", "second"):
            for family, model in FAMILIES.items():
                req = ask(model, [{"role": "user", "content": prompt}])
                del req["format"]
                req["options"]["num_predict"] = 2048
                if draw == "second":
                    req["options"].update(temperature=0.35, seed=113)
                result[f"{task}/{draw}/{family}"] = req
    return result


def acquire(cache, mode):
    return collect_requests(cache, mode, requests(cache), "d3-drafts.jsonl")


def collect_requests(cache, mode, jobs, journal_name):
    rows = {key(req): req for req in jobs.values()}

    def collect(items, journal):
        if not journal.done.keys() <= items.keys():
            raise ValueError("foreign receipt")
        records = {}
        for family in ("qwen", "llama"):
            for label, req in jobs.items():
                if label.split("/")[-1] != family:
                    continue
                record = journal.ask(
                    req, project=native_projection, timeout_seconds=600
                )
                code = module_text(record)
                task = label.split("/")[0]
                parent = source(cache, task, "parent")
                delta = changes(parent, code)
                if materialize(parent, delta) != code:
                    raise ValueError("lossy source delta")
                records[label] = {
                    "request": key(req),
                    "patch": delta,
                    "source_sha256": sha(code.encode()) if code is not None else None,
                    **{
                        k: record[k]
                        for k in (
                            "model",
                            "stop",
                            "prompt_tokens",
                            "output_tokens",
                            "elapsed_ns",
                        )
                    },
                }
        return {"records": records}

    return {
        "models": PINS,
        **checked_run(
            rows,
            cache / journal_name,
            mode,
            models=tuple(FAMILIES.values()),
            evaluate=collect,
        ),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("mode", choices=["acquire", "replay"])
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    print(json.dumps(acquire(args.cache, args.mode), sort_keys=True, indent=2))
