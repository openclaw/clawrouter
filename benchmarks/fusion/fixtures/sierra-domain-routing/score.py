"""Train single-call domain choices on calibration tasks and replay them on held-out tasks."""

from collections import defaultdict
import csv
import json
from pathlib import Path
import random
import subprocess
from statistics import mean


MODELS = ("opus", "gpt")


ROUTER = Path(__file__).resolve().parents[4] / "scripts/fusion-domain-router.mjs"


def split(rows, unit):
    groups = defaultdict(list)
    keys = set()
    for row in rows:
        if row["split_key"] in keys:
            raise ValueError("duplicate task")
        keys.add(row["split_key"])
        groups[row["domain"]].append(row)
    calibration, evaluation = [], []
    for group in groups.values():
        ordered = sorted({r[unit] for r in group})
        half = len(ordered) // 2
        if not half:
            raise ValueError("insufficient domain sample")
        training = set(ordered[:half])
        calibration.extend(r for r in group if r[unit] in training)
        evaluation.extend(r for r in group if r[unit] not in training)
    return calibration, evaluation


def wins(row, model):
    bits = row[model]
    if len(bits) != 4 or set(bits) - {"0", "1"}:
        raise ValueError("invalid trial vector")
    return bits.count("1")


def best(rows):
    return max(MODELS, key=lambda m: sum(wins(r, m) for r in rows))


def fit(calibration, models=MODELS, max_drop=None, extra_domains=()):
    payload = {"models": models, "cases": [
        {"id": r["split_key"], "domain": r["domain"], "attempts": 4,
         "successes": [wins(r, m) for m in models]} for r in calibration]}
    if max_drop is not None:
        payload["maxSuccessRateDrop"] = max_drop
        for case, row in zip(payload["cases"], calibration):
            case["meanCosts"] = [float(row[m + "_mean_agent_cost"]) for m in models]
    def run(args, data):
        return json.loads(subprocess.check_output(["node", str(ROUTER), *args], input=json.dumps(data).encode()))
    policy = run(["fit", "-"], payload)
    domains = sorted({r["domain"] for r in calibration} | set(extra_domains))
    return policy["defaultModel"], {d: run(["route", "-", d], policy) for d in domains}


def contrast(rows, policy, baseline, unit):
    groups = defaultdict(lambda: defaultdict(list))
    gains = losses = 0
    for row in rows:
        chosen = policy[row["domain"]]
        fixed = baseline if isinstance(baseline, str) else baseline[row["domain"]]
        groups[row["domain"]][row[unit]].append(wins(row, chosen) - wins(row, fixed))
        for a, b in zip(row[chosen], row[fixed]):
            gains += a > b
            losses += a < b
    rng = random.Random(20261220)
    denominator = 4 * len(rows)
    strata = [[(sum(v), len(v)) for _, v in sorted(clusters.items())] for clusters in groups.values()]
    draws = []
    for _ in range(10000):
        sample = [cluster for g in strata for cluster in rng.choices(g, k=len(g))]
        draws.append(100 * sum(w for w, n in sample) / (4 * sum(n for w, n in sample)))
    draws.sort()
    return {"delta_points": round(100 * (gains - losses) / denominator, 3),
            "cluster_bootstrap_95_points": [round(draws[i], 3) for i in (249, 9749)],
            "paired_episode_wins_losses": [gains, losses]}


def episode_costs(rows, policy):
    costs = {m: mean(float(r[m + "_mean_agent_cost"]) for r in rows) for m in MODELS}
    costs["domain_policy"] = mean(float(r[policy[r["domain"]] + "_mean_agent_cost"]) for r in rows)
    return costs


def cost_matched_fraction(costs, default):
    gap = costs["opus"] - costs["gpt"]
    if gap == 0:
        return float(default == "opus")
    return min(1.0, max(0.0, (costs["domain_policy"] - costs["gpt"]) / gap))


def mixture(fraction, outcomes, costs):
    return {"opus_probability": fraction,
            "expected_successes": fraction * outcomes["opus"] + (1 - fraction) * outcomes["gpt"],
            "expected_agent_cost": fraction * costs["opus"] + (1 - fraction) * costs["gpt"]}


def evaluate(rows, unit):
    calibration, evaluation = split(rows, unit)
    global_choice, policy = fit(calibration)
    best_single = best(evaluation)
    def summary(subset):
        scores = {m: sum(wins(r, m) for r in subset) for m in MODELS}
        return {"tasks": len(subset), "episodes": 4 * len(subset), **scores,
                "domain_policy": sum(wins(r, policy[r["domain"]]) for r in subset)}
    costs = episode_costs(evaluation, policy)
    calibration_costs = episode_costs(calibration, policy)
    evaluation_scores = summary(evaluation)
    mixture_controls = {
        "calibration_matched": mixture(cost_matched_fraction(calibration_costs, global_choice), evaluation_scores, costs),
        "evaluation_cost_diagnostic": mixture(cost_matched_fraction(costs, global_choice), evaluation_scores, costs),
    }
    by_domain = {d: summary([r for r in evaluation if r["domain"] == d]) for d in policy}
    seen_scenarios = {r["scenario_key"] for r in calibration}
    return {"calibration_scenarios": len(seen_scenarios),
            "evaluation_scenarios": len({r["scenario_key"] for r in evaluation}),
            "eval_tasks_with_seen_scenario": sum(r["scenario_key"] in seen_scenarios for r in evaluation),
            "global_choice": global_choice, "domain_choices": policy, "calibration": summary(calibration),
            "evaluation": evaluation_scores, "per_domain": by_domain, "domain_blind_controls": mixture_controls,
            "vs_calibration_global": contrast(evaluation, policy, global_choice, unit),
            "vs_best_fixed_on_evaluation": contrast(evaluation, policy, best_single, unit),
            "posthoc_domain_ceiling": sum(max(b[m] for m in MODELS) for b in by_domain.values()),
            "one_episode_mean_agent_cost": costs, "cost_ratio_vs_calibration_global": costs["domain_policy"] / costs[global_choice]}


if __name__ == "__main__":
    with Path(__file__).with_name("tasks.csv").open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    print(json.dumps({name: evaluate(rows, unit) for name, unit in
                      (("task_split", "split_key"), ("scenario_split", "scenario_key"))}, indent=2))
