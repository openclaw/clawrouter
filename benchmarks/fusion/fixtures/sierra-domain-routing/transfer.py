"""Score model substitutions and a caller-selected calibration accuracy margin."""

import csv
import json
from pathlib import Path
from statistics import mean

from build_transfer import COHORTS
from score import contrast, fit, split, wins


HERE = Path(__file__).resolve().parent
COLD = "banking_knowledge"


def read_transfer():
    groups = {name: [] for name in COHORTS}
    with (HERE / "transfer-tasks.csv").open(newline="") as stream:
        for row in csv.DictReader(stream):
            cohort = row["cohort"]
            models, _ = COHORTS[cohort]
            out = {k: row[k] for k in ("domain", "split_key", "scenario_key")}
            out["complete"] = True
            for model, side in zip(models, ("first", "second")):
                bits, cost = row[side], row[side + "_mean_agent_cost"]
                if len(bits) != 4 or set(bits) - set("x01"):
                    raise ValueError("invalid reward vector")
                out["complete"] &= "x" not in bits
                out[model] = bits.replace("x", "0")
                out[model + "_mean_agent_cost"] = float(cost) if cost else None
            groups[cohort].append(out)
    return groups


def measured(rows, selector):
    successes = sum(wins(r, selector[r["domain"]]) for r in rows)
    costs = [r[selector[r["domain"]] + "_mean_agent_cost"] for r in rows]
    return {"successes": successes, "mean_cost": mean(costs) if all(c is not None for c in costs) else None}


def evaluate(rows, models, policies):
    domains = {r["domain"] for r in rows}
    fixed = {m: dict.fromkeys(domains, m) for m in models}
    choices = fixed | policies
    scores = {key: measured(rows, p) for key, p in choices.items()}
    best = max(models, key=lambda m: scores[m]["successes"])
    graded = [r for r in rows if r["complete"]]
    costed = [r for r in rows if all(r[m + "_mean_agent_cost"] is not None for m in models)]
    out = {"tasks": len(rows), "episodes": 4 * len(rows), "scores": scores,
           "complete_tasks": len(graded), "complete_scores": {key: measured(graded, p)["successes"] for key, p in choices.items()} if graded else {},
           "fully_costed_tasks": len(costed), "best_fixed": best,
           "per_domain_scores": {d: {key: measured([r for r in rows if r["domain"] == d], p)["successes"]
                                     for key, p in choices.items()} for d in sorted(domains)}}
    primary = policies.get("cost_aware", policies["refit"])
    out["vs_best_fixed"] = contrast(rows, primary, best, "scenario_key")
    if "cost_aware" in policies:
        out["vs_success_only"] = contrast(rows, primary, policies["refit"], "scenario_key")
    if costed:
        measurements = {k: measured(costed, p) for k, p in choices.items()}
        a, b = (measurements[m] for m in models)
        target = measured(costed, primary)
        diff = a["mean_cost"] - b["mean_cost"]
        share = (target["mean_cost"] - b["mean_cost"]) / diff if diff else None
        out["fully_costed_scores"] = measurements
        out["cost_matched_blind_expected_successes"] = (
            share * a["successes"] + (1 - share) * b["successes"] if share is not None and 0 <= share <= 1 else None)
    return out


def run(rows, models, priced, frozen=None):
    familiar = [r for r in rows if r["domain"] != COLD]
    cold = [r for r in rows if r["domain"] == COLD]
    calibration, evaluation = split(familiar, "scenario_key")
    training = [r for r in calibration if not priced or all(r[m + "_mean_agent_cost"] is not None for m in models)]
    extra = (COLD,) if cold else ()
    default, refit = fit(training, models, extra_domains=extra)
    policies, defaults = {"refit": refit}, {"refit": default}
    if priced:
        defaults["cost_aware"], policies["cost_aware"] = fit(training, models, max_drop=0.02, extra_domains=extra)
    if frozen:
        policies["frozen_swap"] = frozen
    out = {"models": models, "calibration_tasks": len(calibration), "training_tasks": len(training),
           "training_by_domain": {
               d: {m: measured([r for r in training if r["domain"] == d], {d: m}) for m in models}
               for d in sorted({r["domain"] for r in training})},
           "training_totals": {m: sum(wins(r, m) for r in training) for m in models},
           "policies": policies, "defaults": defaults, "known": evaluate(evaluation, models, policies)}
    if cold:
        out["cold"] = evaluate(cold, models, policies)
    return out


def report():
    groups = read_transfer()
    out = {k: run(v, COHORTS[k][0], k != "open", {"telecom": "sonnet"} if k == "feb_telecom" else None)
           for k, v in groups.items()}
    with (HERE / "tasks.csv").open(newline="") as stream:
        old = list(csv.DictReader(stream))
    for row in old:
        row["complete"] = True
        for m in ("opus", "gpt"):
            row[m + "_mean_agent_cost"] = float(row[m + "_mean_agent_cost"])
    out["original_pair"] = run(old, ("opus", "gpt"), True)
    return out


if __name__ == "__main__":
    print(json.dumps(report(), indent=2))
