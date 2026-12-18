"""Replay two pinned SWE-bench Verified submissions without running either model."""

import argparse
import hashlib
import json
from bisect import bisect_right
from collections import defaultdict
from decimal import Decimal
from fractions import Fraction
from itertools import combinations
from pathlib import Path


DIGESTS = {
    "opus": "3d2381021e1f1288619084fb4196fd0077d8e6641cf6ba00e52d002d4bdecfc7",
    "gpt": "01c83a9c58b823ff4cb73eb0d5244820317deb5768ac87269dc27093b1e61a94",
}
TRANSFER_DIGESTS = {
    "opus": "c669276c9b7c23ffe967df0d7cc9f1f6406001ae02095761ddb2ac067103430d",
    "gpt": "8bac088fcc87374906a207a3cf93e25df715546ace895b3a588cc075f6353fd1",
}
THRESHOLDS = (None, 10, 20, 40, 80, 160, 0)


def load_submission(filename, digest):
    raw = filename.read_bytes()
    if hashlib.sha256(raw).hexdigest() != digest:
        raise ValueError(f"unexpected submission in {filename.name}")
    return json.loads(raw, parse_float=Decimal)


def score(primary, challenger, issues, threshold):
    cost = Decimal(0)
    resolved = switches = rescued = regressed = 0
    for issue in issues:
        first = primary[issue]
        selected = first
        cost += first["cost"]
        if threshold is not None and first["api_calls"] >= threshold:
            selected = challenger[issue]
            cost += selected["cost"]
            switches += 1
            rescued += selected["resolved"] and not first["resolved"]
            regressed += first["resolved"] and not selected["resolved"]
        resolved += selected["resolved"]
    return {"total": len(issues), "resolved": resolved, "cost": cost,
            "switches": switches, "rescued": rescued, "regressed": regressed}


def compare(models, issues):
    return {name: score(rows, rows, issues, None) for name, rows in models.items()}


def select_threshold(primary, challenger, calibration, cap):
    feasible = []
    for threshold in THRESHOLDS:
        result = score(primary, challenger, calibration, threshold)
        if result["cost"] <= cap:
            feasible.append((threshold, result))
    return min(feasible, key=lambda item: (
        -item[1]["resolved"], item[1]["cost"], item[1]["switches"]))


def overlap(models, issues):
    counts = {"both": 0, "onlyOpus": 0, "onlyGPT": 0, "neither": 0}
    labels = {(True, True): "both", (True, False): "onlyOpus",
              (False, True): "onlyGPT", (False, False): "neither"}
    for issue in issues:
        key = (models["opus"][issue]["resolved"], models["gpt"][issue]["resolved"])
        counts[labels[key]] += 1
    return counts


def family_ceilings(models, transfer, issues):
    runs = {f"{family}-{cohort}": data[family]
            for cohort, data in (("nov", models), ("feb", transfer))
            for family in ("opus", "gpt")}
    solves = {name: {i for i in issues if rows[i]["resolved"]} for name, rows in runs.items()}
    costs = {name: sum(rows[i]["cost"] for i in issues) for name, rows in runs.items()}
    result = {}
    for members in [*combinations(runs, 2), tuple(runs)]:
        union = set().union(*(solves[m] for m in members))
        best = max(len(solves[m]) for m in members)
        result["+".join(members)] = {"oracle": len(union), "bestSolo": best,
                                     "additional": len(union) - best,
                                     "historicalPoolCost": sum(costs[m] for m in members)}
    return result


def fit_repository_routes(models, calibration):
    by_repo = defaultdict(list)
    for issue in calibration:
        repo, _ = issue.rsplit("-", 1)
        by_repo[repo].append(issue)
    routed = []
    for repo, issues in by_repo.items():
        counts = overlap(models, issues)
        if len(issues) < 8 or counts["onlyGPT"] + counts["onlyOpus"] < 4:
            continue
        if counts["onlyGPT"] > counts["onlyOpus"]:
            costs = {model: sum(rows[i]["cost"] for i in issues) for model, rows in models.items()}
            if costs["gpt"] < costs["opus"]:
                routed.append(repo)
    return sorted(routed)


def score_repository_routes(models, routed, issues):
    total_cost = Decimal(0)
    solved = switches = rescues = regressions = 0
    for issue in issues:
        switch = issue.rsplit("-", 1)[0] in routed
        incumbent = models["opus"][issue]
        row = models["gpt"][issue] if switch else incumbent
        total_cost += row["cost"]
        solved += row["resolved"]
        switches += switch
        rescues += row["resolved"] and not incumbent["resolved"]
        regressions += incumbent["resolved"] and not row["resolved"]
    return {"total": len(issues), "resolved": solved, "switches": switches,
            "rescued": rescues, "regressed": regressions, "cost": total_cost}


def effort_rank(counts, calls):
    return Fraction(bisect_right(counts, calls), len(counts))


def score_effort(models, issues, counts, *, always_escalate=False, always_replace=False):
    total_cost = Decimal(0)
    resolved = escalated = switches = rescued = regressed = 0
    for issue in issues:
        primary = models["opus"][issue]
        selected = primary
        total_cost += primary["cost"]
        rank = effort_rank(counts["opus"], primary["api_calls"])
        if always_escalate or rank >= Fraction(4, 5):
            challenger = models["gpt"][issue]
            escalated += 1
            total_cost += challenger["cost"]
            if always_replace or rank - effort_rank(counts["gpt"], challenger["api_calls"]) >= Fraction(1, 4):
                selected = challenger
                switches += 1
                rescued += challenger["resolved"] and not primary["resolved"]
                regressed += primary["resolved"] and not challenger["resolved"]
        resolved += selected["resolved"]
    return {"total": len(issues), "resolved": resolved, "escalated": escalated,
            "switches": switches, "rescued": rescued, "regressed": regressed, "cost": total_cost}


def effort_comparison(models, heldout, counts):
    return {
        "gated": score_effort(models, heldout, counts),
        "replaceOnEscalation": score_effort(models, heldout, counts, always_replace=True),
        "alwaysCallBoth": score_effort(models, heldout, counts, always_escalate=True),
    }


def calibration_counts(models, calibration):
    return {name: sorted(rows[issue]["api_calls"] for issue in calibration)
            for name, rows in models.items()}


def replay(models, transfer=None):
    issues = sorted(models["opus"])
    if len(issues) != 500 or issues != sorted(models["gpt"]):
        raise ValueError("expected the same 500 issues")
    calibration, heldout = [], []
    for issue in issues:
        fold = hashlib.sha256(issue.encode()).digest()[0] % 2
        (heldout if fold else calibration).append(issue)
    fit = compare(models, calibration)
    best = min(models, key=lambda name: (-fit[name]["resolved"], fit[name]["cost"]))
    cheapest = min(models, key=lambda name: (fit[name]["cost"], -fit[name]["resolved"]))
    policies = {}
    for name, first, cap in [
        ("strong-first", best, fit[best]["cost"] * Decimal("1.25")),
        ("cheap-first", cheapest, fit[best]["cost"]),
    ]:
        second = next(model for model in models if model != first)
        threshold, learned = select_threshold(models[first], models[second], calibration, cap)
        policies[name] = {"primary": first, "secondary": second, "threshold": threshold,
                          "fit": learned, "test": score(models[first], models[second], heldout, threshold)}
    report = {"all": compare(models, issues), "overlap": overlap(models, issues), "calibration": fit,
              "heldout": compare(models, heldout), "heldoutOverlap": overlap(models, heldout),
              "policies": policies}
    if transfer is not None:
        if any(sorted(rows) != issues for rows in transfer.values()):
            raise ValueError("transfer cohort must cover the same issue IDs")
        frozen = {}
        for name, policy in policies.items():
            primary = transfer[policy["primary"]]
            challenger = transfer[policy["secondary"]]
            frozen[name] = score(primary, challenger, heldout, policy["threshold"])
        routed = fit_repository_routes(models, calibration)
        counts = calibration_counts(models, calibration)
        report["effortSelection"] = {"november": effort_comparison(models, heldout, counts),
                                     "february": effort_comparison(transfer, heldout, counts),
                                     "februaryRecalibrated": effort_comparison(
                                         transfer, heldout, calibration_counts(transfer, calibration))}
        report["familyCeilings"] = family_ceilings(models, transfer, issues)
        report["repositoryRouting"] = {"gptRepositories": routed,
                                       "november": score_repository_routes(models, routed, heldout),
                                       "february": score_repository_routes(transfer, routed, heldout)}
        report["transfer"] = {"overlap": overlap(transfer, issues), "heldout": compare(transfer, heldout),
                              "heldoutOverlap": overlap(transfer, heldout), "policies": frozen}
    return report


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("opus", type=Path)
    parser.add_argument("gpt", type=Path)
    parser.add_argument("--transfer", nargs=2, metavar=("OPUS", "GPT"), type=Path,
                        help="apply the fitted policies unchanged to the February cohort")
    args = parser.parse_args()
    models = {name: load_submission(getattr(args, name), digest) for name, digest in DIGESTS.items()}
    transfer = None
    if args.transfer:
        transfer = {name: load_submission(filename, TRANSFER_DIGESTS[name])
                    for name, filename in zip(("opus", "gpt"), args.transfer)}
    report = replay(models, transfer)
    print(json.dumps(report, indent=2, default=str))
