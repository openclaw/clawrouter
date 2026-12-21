"""Regrade sealed model returns and replay the shipped public-check cascade."""

import argparse
import json
import subprocess
from pathlib import Path

from contract_checks import check
from library import (
    HERE,
    METHODS,
    PUBLIC,
    encode,
    observed,
    pinned,
    replace,
    transfer,
    upstream,
)
from panel import qualify
from writers import requests, validate

USAGE = ("prompt_tokens", "output_tokens", "elapsed_ns")


def matches(actual, expected):
    return [encode(a) == encode(b) for a, b in zip(actual, expected, strict=True)]


def grade(cache, task, module, qualification, cases, gold):
    checks = matches(
        observed(module, task, PUBLIC[task]), qualification["public_expected"]
    )
    upstream_checks = upstream(cache, module, task)
    transfer_checks = matches(observed(module, task, cases), gold)
    return {
        "available": module is not None,
        "contract": check(module, task),
        "checks": {f"public-{i}": passed for i, passed in enumerate(checks)},
        "failed_upstream": [
            name for name, passed in upstream_checks.items() if not passed
        ],
        "failed_transfer": [
            i for i, passed in enumerate(transfer_checks) if not passed
        ],
        "upstream_passed": sum(upstream_checks.values()),
        "transfer_passed": sum(transfer_checks),
        "solved": all(checks)
        and all(upstream_checks.values())
        and all(transfer_checks),
    }


def summarize(rows, plans, public_rows):
    totals = {}
    for task, policies in plans.items():
        for policy, replay in policies.items():
            total = totals.setdefault(
                policy,
                {
                    "solved": [],
                    "pair_contains_solve": [],
                    "public_pass_hidden_fail": [],
                    "calls": 0,
                    **dict.fromkeys(USAGE, 0),
                },
            )
            selected = rows[task][replay["selected"]]
            if selected["solved"]:
                total["solved"].append(task)
            elif all(public_rows[task][replay["selected"]]["checks"].values()):
                total["public_pass_hidden_fail"].append(task)
            if any(rows[task][label]["solved"] for label in replay["labels"]):
                total["pair_contains_solve"].append(task)
            total["calls"] += len(replay["calls"])
            for label in replay["calls"]:
                for field in USAGE:
                    total[field] += rows[task][label][field]
    return totals


def decisions(replay):
    return (
        replay["selected"],
        replay["calls"],
        [s["accepted"] for s in replay["steps"]],
    )


def report(cache):
    controls = qualify(cache)
    if controls != json.loads((HERE / "qualification.json").read_bytes()):
        raise ValueError("qualification changed")
    public = {
        task: {
            "expected": c["public_expected"],
            "before": c["public_before"],
            "trace": c["trace"],
        }
        for task, c in controls.items()
    }
    if public != json.loads((HERE / "public-evidence.json").read_bytes()):
        raise ValueError("writer evidence differs from the public execution")
    archive = json.loads((HERE / "responses.json").read_bytes())
    validate(archive, requests(cache))
    rows = {}
    for task in METHODS:
        parent = pinned(cache, task, "parent")
        fixed = pinned(cache, task, "fixed")
        cases = transfer(task)
        gold = observed(fixed, task, cases)
        candidates = {"parent": (parent, {}), "upstream-fixed": (fixed, {})}
        for name, ident in archive["rows"].items():
            problem, label = name.split("/", 1)
            if problem == task:
                record = archive["records"][ident]
                candidates[label] = (
                    replace(parent, task, record["source"]),
                    {"request": ident, **{k: record[k] for k in USAGE}},
                )
        rows[task] = {}
        graded = {}
        for label, (module, usage) in candidates.items():
            if module not in graded:
                graded[module] = grade(cache, task, module, controls[task], cases, gold)
            rows[task][label] = {**graded[module], **usage}
        if rows[task]["parent"]["solved"] or not rows[task]["upstream-fixed"]["solved"]:
            raise ValueError("historical controls differ")
    if not all(
        candidates["upstream-fixed"]["contract"] for candidates in rows.values()
    ):
        raise ValueError("supplementary public contract rejects the upstream fix")
    primary = replay(rows, extra_contract=False)
    supplement = replay(rows, extra_contract=True)
    # Store complete primary decisions and only changed decisions for the extra check.
    changed = {
        task: {
            policy: after
            for policy, after in policies.items()
            if decisions(after) != decisions(primary["replays"][task][policy])
        }
        for task, policies in supplement["replays"].items()
    }
    return {
        "candidates": rows,
        **primary,
        "with_contract": {"changed_replays": changed, "totals": supplement["totals"]},
    }


def replay(rows, extra_contract):
    public_rows = {}
    for task, candidates in rows.items():
        public_rows[task] = {}
        for label, row in candidates.items():
            if label == "upstream-fixed":
                continue
            checks = dict(row["checks"])
            if extra_contract:
                checks["contract"] = row["contract"]
            public_rows[task][label] = {"available": row["available"], "checks": checks}
    policy_run = subprocess.run(
        ["node", HERE / "select.mjs"],
        input=encode(public_rows),
        text=True,
        capture_output=True,
        check=True,
    )
    plans = json.loads(policy_run.stdout)
    return {"replays": plans, "totals": summarize(rows, plans, public_rows)}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(report(parser.parse_args().cache), sort_keys=True, indent=2))
