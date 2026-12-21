"""Observe a sealed anchor on its public input and score a frozen retry gate."""

import argparse
import json
from pathlib import Path

from matched_draws import acquire, tasks
from matched_report import USAGE, policies, postprocessor
from replay import HERE, grade

CATEGORIES = {"pass", "unavailable", "assertion", "syntax", "exception", "timeout"}
ANCHOR = "qwen/first"


def observe(cache, part):
    archive = acquire(cache, part, "replay")
    batch, keys = [], {}
    for task in tasks(cache, part):
        meta = task["metadata"]
        ident = meta["problem_id"]
        key = archive["requests"][f"{ident}/{ANCHOR}"]
        keys[ident] = key
        batch.append(
            {
                "id": ident,
                "count": meta["test_case_cnt"],
                "context": task["code_context"],
                "anchor": archive["records"][key]["answer"],
                "reference": task["reference_code"],
            }
        )
    result = grade(
        cache,
        {
            "panel": "matched-public-errors",
            "tasks": batch,
            "postprocessor": postprocessor(cache),
        },
    )
    for row in result:
        row["request"] = keys[row["id"]]
    return {"part": part, "seal": archive["seal"], "rows": result}


def read(name):
    return json.loads((HERE / name).read_bytes())


def panel(part):
    grades, observations = (
        read(f"matched-{part}.json"),
        read(f"public-errors-{part}.json"),
    )
    if (
        observations["part"] != grades["part"]
        or grades["part"] != part
        or observations["seal"] != grades["seal"]
    ):
        raise ValueError("panel or journal mismatch")
    rows = grades["rows"]
    if len(observations["rows"]) != len(rows) or len({r["id"] for r in rows}) != len(
        rows
    ):
        raise ValueError("invalid panel inventory")
    selected = policies(rows)
    cases = []
    for row, observed in zip(rows, observations["rows"], strict=True):
        anchor = row["scores"][ANCHOR]
        category = observed["category"]
        if (
            category not in CATEGORIES
            or observed["request"] != anchor["request"]
            or observed["id"] != row["id"]
            or (category == "pass") != anchor["public"]
            or (category == "unavailable") != (not anchor["available"])
        ):
            raise ValueError("public observation differs from sealed grade")
        plans = {
            peer: selected[f"qwen/{peer}"][str(row["id"])] for peer in ("qwen", "llama")
        }
        cases.append((row, category, plans))
    return cases


def fit(cases):
    net = {}
    for row, category, plans in cases:
        if category != "pass":
            scores = row["scores"]
            chosen = scores[plans["llama"]["choice"]]
            net[category] = (
                net.get(category, 0)
                + int(all(chosen["held"]))
                - int(all(scores[ANCHOR]["held"]))
            )
    return {
        "netHeldByCategory": net,
        "dispatch": sorted(c for c, n in net.items() if n > 0),
    }


def measure(cases, dispatch, peer="llama"):
    total = dict.fromkeys(("calls", "switches", "held", "full", *USAGE), 0)
    wins, losses = [], []
    for row, category, plans in cases:
        scores, plan = row["scores"], plans[peer]
        choice, reads = (
            (plan["choice"], plan["reads"])
            if category in dispatch
            else (ANCHOR, [ANCHOR])
        )
        held = all(scores[choice]["held"])
        if held != all(scores[ANCHOR]["held"]):
            (wins if held else losses).append(row["id"])
        total["held"] += held
        total["full"] += scores[choice]["full"]
        total["calls"] += len(reads)
        total["switches"] += choice != ANCHOR
        for label in reads:
            for metric in USAGE:
                total[metric] += scores[label][metric]
    return {**total, "wins": wins, "losses": losses}


def thin(direct, always, selected, metric):
    extra = always[metric] - direct[metric]
    rate = (selected[metric] - direct[metric]) / extra if extra else 0
    if not 0 <= rate <= 1:
        raise ValueError("invalid thinning rate")
    numeric = {
        k: round(direct[k] + rate * (v - direct[k]), 6)
        for k, v in always.items()
        if isinstance(v, int)
    }
    return {"dispatchProbability": rate, **numeric}


def score(cases, dispatch):
    direct = measure(cases, set())
    always = measure(cases, CATEGORIES - {"pass"})
    selected = measure(cases, dispatch)
    return {
        "tasks": len(cases),
        "direct": direct,
        "allFailures": always,
        "selected": selected,
        "sameCheckpointSelected": measure(cases, dispatch, "qwen"),
        "uniformSameCalls": thin(direct, always, selected, "calls"),
        "uniformSameTime": thin(direct, always, selected, "elapsed_ns"),
        "observedCategories": {
            k: sum(c == k for _, c, _ in cases) for k in sorted(CATEGORIES)
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    subs = parser.add_subparsers(dest="action", required=True)
    obs = subs.add_parser("observe")
    obs.add_argument("cache", type=Path)
    obs.add_argument("part", choices=("initial", "transfer"))
    subs.add_parser("fit")
    subs.add_parser("score")
    args = parser.parse_args()
    if args.action == "observe":
        result = observe(args.cache, args.part)
    else:
        initial = panel("initial")
        frozen = fit(initial)
        if args.action == "fit":
            result = frozen
        else:
            if frozen != read("public-errors-fit.json"):
                raise ValueError("calibration differs from frozen decision")
            result = {
                p: score(rows, frozen["dispatch"])
                for p, rows in (("initial", initial), ("transfer", panel("transfer")))
            }
    print(json.dumps(result, indent=2, sort_keys=True))
