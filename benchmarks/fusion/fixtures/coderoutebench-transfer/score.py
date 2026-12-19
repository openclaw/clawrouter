"""Evaluate the shipped fitter against fixed workers on published train/test splits."""

from collections import defaultdict
from itertools import combinations
import json
from pathlib import Path
import random
from statistics import mean
import subprocess

from build import HERE, MODELS, SEEDS


ROUTER = HERE.parents[3] / "scripts/fusion-domain-router.mjs"


def fit_select(rows, models, domains, margin):
    cases = [{"domain": r["domain"], "id": r["id"], "attempts": 1, "successes": r["accepts"][:len(models)],
              "meanCosts": r["costs"][:len(models)]} for r in rows]
    payload = {"models": models, "cases": cases}
    if margin is not None:
        payload["maxSuccessRateDrop"] = margin
    def run(args, data):
        return json.loads(subprocess.check_output(["node", str(ROUTER), *args], input=json.dumps(data).encode()))
    policy = run(["fit", "-"], payload)
    return {d: models.index(run(["route", "-", d], policy)) for d in domains}


def measure(rows, choices):
    return {"acceptable": sum(r["accepts"][choices[r["domain"]]] for r in rows),
            "mean_cost": mean(r["costs"][choices[r["domain"]]] for r in rows)}


def blind_policy(singles, limit, exact=False):
    options = []
    for m, a in singles.items():
        if a["mean_cost"] == limit or (not exact and a["mean_cost"] < limit):
            options.append((m, m, 1.0, a["acceptable"], a["mean_cost"]))
    for first, second in combinations(singles, 2):
        a, b = singles[first], singles[second]
        if a["mean_cost"] == b["mean_cost"]:
            continue
        weight = (limit - b["mean_cost"]) / (a["mean_cost"] - b["mean_cost"])
        if 0 < weight < 1:
            count = weight * a["acceptable"] + (1 - weight) * b["acceptable"]
            options.append((first, second, weight, count, limit))
    if not options:
        return None
    return max(options, key=lambda x: (x[3], -x[4]))[:3]


def mix(singles, choice):
    if choice is None:
        return None
    first, second, weight = choice
    return {"first": first, "second": second, "first_probability": weight,
            "expected_acceptable": weight * singles[first]["acceptable"] + (1 - weight) * singles[second]["acceptable"],
            "expected_mean_cost": weight * singles[first]["mean_cost"] + (1 - weight) * singles[second]["mean_cost"]}


def paired(rows, policy, baseline):
    strata = defaultdict(list)
    for r in rows:
        d = r["domain"]
        strata[d].append(r["accepts"][policy[d]] - r["accepts"][baseline[d]])
    deltas = [delta for group in strata.values() for delta in group]
    rng = random.Random(20261220)
    draws = sorted(100 * sum(sum(rng.choices(v, k=len(v))) for v in strata.values()) / len(rows)
                   for _ in range(10000))
    return {"wins": deltas.count(1), "losses": deltas.count(-1), "delta_points": 100 * mean(deltas),
            "stratified_bootstrap_95_points": [draws[249], draws[9749]]}


def score(rows, seed, models):
    train = [r for r in rows if seed not in r["test_seeds"]]
    test = [r for r in rows if seed in r["test_seeds"]]
    domains = sorted({r["domain"] for r in rows})
    fixed = {m: dict.fromkeys(domains, i) for i, m in enumerate(models)}
    success = fit_select(train, models, domains, None)
    cost_aware = fit_select(train, models, domains, 0.02)
    singles = {m: measure(test, p) for m, p in fixed.items()}
    result = measure(test, cost_aware)
    exact = mix(singles, blind_policy(singles, result["mean_cost"], exact=True))
    out = {"train": len(train), "test": len(test),
           "choices": {k: {d: models[i] for d, i in p.items()} for k, p in (("success", success), ("cost_aware", cost_aware))},
           "fixed": singles, "reference": measure(test, dict.fromkeys(domains, len(MODELS) - 1)),
           "success": measure(test, success), "cost_aware": result,
           "cost_matched_blind_expected": exact["expected_acceptable"] if exact else None}
    if seed == "137":
        training = {m: measure(train, p) for m, p in fixed.items()}
        train_budget = measure(train, cost_aware)["mean_cost"]
        reference = MODELS[-1]
        full = singles | {reference: out["reference"]}
        out["calibration_blind_under_budget"] = mix(singles, blind_policy(training, train_budget))
        out["heldout_blind_under_budget"] = mix(singles, blind_policy(singles, result["mean_cost"]))
        out["heldout_blind_with_reference_under_budget"] = mix(full, blind_policy(full, result["mean_cost"]))
        out["paired_vs_success"] = paired(test, cost_aware, success)
        best = max(singles, key=lambda m: singles[m]["acceptable"])
        out["paired_vs_best_fixed"] = paired(test, cost_aware, fixed[best])
        out["domain_sizes"] = {d: sum(r["domain"] == d for r in test) for d in domains}
    return out


if __name__ == "__main__":
    rows = [json.loads(l) for l in (HERE / "cases.jsonl").read_bytes().splitlines()]
    print(json.dumps({pool: {s: score(rows, s, models) for s in SEEDS}
                      for pool, models in (("candidates", MODELS[:-1]), ("with_reference", MODELS))}, indent=2))
