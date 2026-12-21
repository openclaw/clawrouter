"""Grade archived source returns and exercise the shipped public-check selector."""

import argparse
import json
import subprocess
from pathlib import Path

import feedback
import trial
from corpus import BRIEFS, HERE, context, encode, execute, qualification


def outcomes(ctx, observed):
    passed = [
        encode(a) == encode(e) for a, e in zip(observed, ctx["expected"], strict=True)
    ]
    n = ctx["upstream"]
    public = {f"upstream-{i}": passed[i] for i in ctx["public"]}
    return {
        "checks": public,
        "upstream_passed": sum(passed[:n]),
        "held_upstream_passed": sum(
            passed[i] for i in range(n) if i not in ctx["public"]
        ),
        "transfer_passed": sum(passed[n:]),
        "output_solved": all(passed),
        "errors": sum("error" in r for r in observed),
    }


def candidate_rows(task, ctx, blind, advised):
    cached = {}
    rows = {}
    candidates = {"parent": (ctx["parent"], None, None)}
    for prefix, study in (("", blind), ("feedback/", advised)):
        for label, ident in study["rows"].items():
            task_name, name = label.split("/", 1)
            if task_name == task:
                record = study["records"][ident]
                candidates[prefix + name] = (record["source"], record, ident)
    for label, (source, receipt, ident) in candidates.items():
        if source not in cached:
            cached[source] = outcomes(ctx, execute(task, source, ctx["inputs"]))
        rows[label] = {
            **cached[source],
            "available": source is not None,
            "request": ident,
        }
        if receipt is not None:
            rows[label].update(
                {
                    k: receipt[k]
                    for k in ("prompt_tokens", "output_tokens", "elapsed_ns")
                }
            )
    return rows


def evaluate(cache, blind, advised):
    trial.validate(blind, trial.blind_requests(cache))
    trial.validate(advised, feedback.requests_for(cache, blind))
    declared = json.loads((HERE / "qualification.json").read_bytes())
    tasks = {}
    for task in BRIEFS:
        ctx = context(cache, task)
        if qualification(ctx) != declared[task]:
            raise ValueError("source controls changed: " + task)
        rows = candidate_rows(task, ctx, blind, advised)
        public = {
            label: {k: row[k] for k in ("available", "checks")}
            for label, row in rows.items()
        }
        proc = subprocess.run(
            ["node", str(HERE / "select.mjs")],
            input=encode(public),
            text=True,
            capture_output=True,
            check=True,
        )
        policies = json.loads(proc.stdout)
        for name, path in policies.items():
            calls = [rows[k] for k in path["calls"]]
            candidates = list(path["calls"])
            parts = name.split("/")
            if len(parts) == 3 and parts[1] == "blind":
                candidates = ["first/" + parts[0], "second/" + parts[2]]
            path.update(
                input_tokens=sum(r["prompt_tokens"] for r in calls),
                output_tokens=sum(r["output_tokens"] for r in calls),
                serial_ns=sum(r["elapsed_ns"] for r in calls),
                candidate_contains_solve=any(
                    rows[k]["output_solved"] for k in candidates
                ),
            )
        tasks[task] = {"candidates": rows, "policies": policies}
    return tasks


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    args = p.parse_args()
    studies = [
        json.loads((HERE / f).read_bytes())
        for f in ("blind-results.json", "feedback-results.json")
    ]
    print(json.dumps(evaluate(args.cache, *studies), sort_keys=True, indent=2))
