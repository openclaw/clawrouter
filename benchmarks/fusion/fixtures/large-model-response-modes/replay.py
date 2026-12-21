"""Replay pre-answer task routing against archived direct and reasoning-prompted responses."""

import argparse
import hashlib
import json
import math
import random
import re
from collections import Counter, defaultdict
from dataclasses import dataclass
from fractions import Fraction
from itertools import combinations
from pathlib import Path

import duckdb

SOURCE_HASH = "bdea01c02d48a077f78c369ab0b1f17b12e1fb28fdd3bc1cfa5271a652054f96"
TRANSFER_HASH = "947168399dd431022e5604a795f70808efc61bf7b7f8c794718139c588efb0f0"
TASKS = ("boolq", "commonsense_qa", "hellaswag", "natural_qa", "squad", "trivia_qa")
FAMILIES = ("deepseek-r1", "mixtral-8x22b-instruct-v0.1", "palmyra-creative-122b")
ARMS = tuple(arm for family in FAMILIES for arm in (family, family + "_think"))
SPLIT_SALT = "fusionfactory-large-views-v1/"


@dataclass(frozen=True)
class Result:
    correct: int
    tokens: int
    ambiguous: bool


def digest(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()


def question_key(query, arm):
    text = " ".join(query.split())
    if arm.endswith("_think"):
        text, n = re.subn(r" Let's think step by step\.?$", "", text)
        if n != 1:
            raise ValueError("unexpected reasoning prompt template")
    return digest(text)


def multiple_answers(task, response):
    if task == "boolq":
        labels = re.findall(r"\b(true|false)\b", response.lower())
    elif task in ("commonsense_qa", "hellaswag"):
        pattern = r"\(([a-e])\)" if task == "commonsense_qa" else r"\(([a-d])\)"
        labels = re.findall(pattern, response.lower())
    else:
        return False
    return len(set(labels)) > 1


def read_archive(path, checksum, prior_keys=frozenset()):
    if hashlib.sha256(path.read_bytes()).hexdigest() != checksum:
        raise ValueError("release checksum mismatch")
    with duckdb.connect() as connection:
        records = connection.execute(
            """
            SELECT task_name, llm, query, ground_truth, performance,
                   input_tokens_num, output_tokens_num, response
            FROM read_parquet(?) WHERE task_name IN (SELECT unnest(?))
                                   AND llm IN (SELECT unnest(?))
            """,
            [str(path), list(TASKS), list(ARMS)],
        ).fetchall()
    groups = defaultdict(dict)
    references, owners = {}, {}
    for task, arm, query, gold, score, inputs, outputs, response in records:
        qid = question_key(query, arm)
        if owners.setdefault(qid, task) != task:
            raise ValueError("same question across workloads")
        key = (task, qid)
        if arm in groups[key] or references.setdefault(key, gold) != gold:
            raise ValueError("duplicate arm or mismatched reference")
        if (inputs is None or outputs is None) and str(response).strip().lower() in {
            "",
            "nan",
            "none",
            "null",
            "error",
        }:
            groups[key][arm] = None
            continue
        if any(
            x is None or not math.isfinite(x) or x < 0 or int(x) != x
            for x in (inputs, outputs)
        ):
            raise ValueError("missing or invalid source token estimate")
        groups[key][arm] = (
            Result(int(score), int(inputs + outputs), multiple_answers(task, response))
            if score in (0, 1) and isinstance(response, str) and response.strip()
            else None
        )
    tasks = {task: {} for task in TASKS}
    excluded = Counter()
    for (task, qid), arms in groups.items():
        if qid in prior_keys:
            excluded["seen_in_first_shard"] += 1
        elif set(arms) != set(ARMS):
            excluded["incomplete_panel"] += 1
        elif None in arms.values():
            excluded["invalid_score_or_response"] += 1
        else:
            tasks[task][qid] = arms
    return tasks, dict(excluded), len(records), set(owners)


def split(tasks):
    calibration, held = {}, {}
    for task, rows in tasks.items():
        keys = sorted(rows, key=lambda qid: digest(SPLIT_SALT + qid))
        midpoint = len(keys) // 2
        if not midpoint:
            raise ValueError("workload has insufficient complete panels")
        calibration[task] = [rows[qid] for qid in keys[:midpoint]]
        held[task] = [rows[qid] for qid in keys[midpoint:]]
    return calibration, held


def totals(results):
    return sum(x.correct for x in results), sum(x.tokens for x in results)


def choose(rows, candidates):
    def rank(arm):
        correct, tokens = totals([row[arm] for row in rows])
        return -correct, tokens, ARMS.index(arm)

    return min(candidates, key=rank)


def fit(calibration):
    def per_task(candidates):
        return {task: choose(rows, candidates) for task, rows in calibration.items()}

    def constant(arm):
        return dict.fromkeys(calibration, arm)

    family_routes = {name: per_task((name, name + "_think")) for name in FAMILIES}

    def family_rank(name):
        choices = family_routes[name]
        correct, tokens = totals(
            [row[choices[t]] for t, rows in calibration.items() for row in rows]
        )
        return -correct, tokens, FAMILIES.index(name)

    pooled = [row for rows in calibration.values() for row in rows]
    best_family = min(FAMILIES, key=family_rank)
    return {
        **{arm: constant(arm) for arm in ARMS},
        "global_fixed": constant(choose(pooled, ARMS)),
        "r1_mode": family_routes[FAMILIES[0]],
        "single_family_mode": family_routes[best_family],
        "family_direct_only": per_task(FAMILIES),
        "family_and_mode": per_task(ARMS),
    }


def evaluate(held, choices):
    per_task = {}
    for task, rows in held.items():
        answers = [r[choices[task]] for r in rows]
        correct, tokens = totals(answers)
        per_task[task] = {"correct": correct, "of": len(rows), "tokens": tokens}
    return {
        "correct": sum(r["correct"] for r in per_task.values()),
        "tokens": sum(r["tokens"] for r in per_task.values()),
        "macro_accuracy": round(
            sum(r["correct"] / r["of"] for r in per_task.values()) / len(per_task), 6
        ),
        "arms": choices,
        "per_task": per_task,
    }


def compare(held, first, second):
    by_task = {
        t: [r[second[t]].correct - r[first[t]].correct for r in rows]
        for t, rows in held.items()
    }
    deltas = [d for group in by_task.values() for d in group]
    # Paired resampling within each workload. The fitted policy and six workloads stay fixed.
    rng = random.Random(20261221)
    draws = sorted(
        sum(sum(rng.choices(ds, k=len(ds))) / len(ds) for ds in by_task.values())
        / len(by_task)
        for _ in range(4000)
    )
    return {
        "wins": deltas.count(1),
        "losses": deltas.count(-1),
        "ties": deltas.count(0),
        "macro_delta": round(
            sum(sum(ds) / len(ds) for ds in by_task.values()) / len(by_task), 6
        ),
        "bootstrap_95": [round(draws[99], 6), round(draws[3899], 6)],
        "net_by_task": {t: sum(ds) for t, ds in by_task.items()},
    }


def blind_mixture(routes):
    """Upper envelope of constant arm probabilities at the task route's token cost."""
    budget = routes["family_and_mode"]["tokens"]
    scores = {
        arm: sum(
            Fraction(r["correct"], r["of"]) for r in routes[arm]["per_task"].values()
        )
        / len(routes[arm]["per_task"])
        for arm in ARMS
    }
    feasible = [{arm: Fraction(1)} for arm in ARMS if routes[arm]["tokens"] <= budget]
    for a, b in combinations(ARMS, 2):
        low, high = sorted((a, b), key=lambda arm: routes[arm]["tokens"])
        lo, hi = routes[low]["tokens"], routes[high]["tokens"]
        if lo < budget < hi:
            share = Fraction(budget - lo, hi - lo)
            feasible.append({low: 1 - share, high: share})
    if not feasible:
        return None
    return max(
        feasible,
        key=lambda mix: (
            sum(p * scores[a] for a, p in mix.items()),
            -sum(p * routes[a]["tokens"] for a, p in mix.items()),
        ),
    )


def expected(choices, routes):
    if choices is None:
        return None

    def weighted(key):
        return round(float(sum(p * routes[a][key] for a, p in choices.items())), 3)

    per_task = routes["family_and_mode"]["per_task"]
    macro = sum(
        sum(p * routes[a]["per_task"][t]["correct"] for a, p in choices.items())
        / r["of"]
        for t, r in per_task.items()
    ) / len(per_task)
    return {
        "probabilities": {a: str(p) for a, p in choices.items()},
        "expected_correct": weighted("correct"),
        "expected_tokens": weighted("tokens"),
        "expected_macro_accuracy": round(float(macro), 6),
    }


def report(path, transfer=None):
    tasks, excluded, records, prior = read_archive(path, SOURCE_HASH)
    calibration, held = split(tasks)
    policies = fit(calibration)
    fit_routes = {
        name: evaluate(calibration, choices) for name, choices in policies.items()
    }
    checksum = SOURCE_HASH
    if transfer is not None:
        checksum = TRANSFER_HASH
        new_tasks, excluded, records, _ = read_archive(transfer, checksum, prior)
        if not all(new_tasks.values()):
            raise ValueError("missing complete transfer workload")
        held = {t: [rows[qid] for qid in sorted(rows)] for t, rows in new_tasks.items()}
    routes = {name: evaluate(held, choices) for name, choices in policies.items()}
    flags = {}
    for task in ("boolq", "commonsense_qa", "hellaswag"):
        flags[task] = {}
        for arm in ARMS:
            answers = [row[arm] for row in held[task]]
            flags[task][arm] = {
                "credited": sum(a.correct for a in answers),
                "credited_with_multiple_labels": sum(
                    a.correct and a.ambiguous for a in answers
                ),
            }
    return {
        "source_sha256": checksum,
        "fit_source_sha256": SOURCE_HASH,
        "archive_rows_in_scope": records,
        "excluded_questions": excluded,
        "calibration_questions": sum(map(len, calibration.values())),
        "test_questions": sum(map(len, held.values())),
        "routes": routes,
        "hindsight_solved_by_any": sum(
            any(x.correct for x in row.values())
            for rows in held.values()
            for row in rows
        ),
        "family_and_mode_vs_baseline": {
            name: compare(held, policies[name], policies["family_and_mode"])
            for name in (
                "global_fixed",
                "single_family_mode",
                "r1_mode",
                "family_direct_only",
                "deepseek-r1_think",
            )
        },
        "source_metric_audit": flags,
        "task_blind_mixtures": {
            "frozen_from_calibration": expected(blind_mixture(fit_routes), routes),
            "retrospective_at_route_cost": expected(blind_mixture(routes), routes),
        },
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parquet", type=Path)
    parser.add_argument(
        "--transfer",
        type=Path,
        help="Evaluate the frozen policies on a disjoint archive shard.",
    )
    args = parser.parse_args()
    print(json.dumps(report(args.parquet, args.transfer), indent=2))
