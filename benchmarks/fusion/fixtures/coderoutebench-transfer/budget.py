"""Replay two fixed-budget alternatives on the CodeRouteBench transfer fixture."""

import itertools
import json
from decimal import Decimal
from pathlib import Path
from statistics import mean

from build import SEEDS, SOURCES
from score import blind_policy, measure

HERE = Path(__file__).resolve().parent
MODELS = SOURCES["candidates"]
FLASH = MODELS.index("deepseek-v4-flash")
PRO = MODELS.index("deepseek-v4-pro")


def fit_gate(rows, budget):
    """A purchased second answer replaces the first. Equal first costs stay together."""
    base_cost = sum(row["costs"][FLASH] for row in rows)
    base_grade = sum(row["accepts"][FLASH] for row in rows)
    if base_cost > budget:
        return None
    best = (-base_grade, base_cost, 0, 0, 0)
    policy = ("never", None)
    def price(row):
        return row["costs"][FLASH]

    for direction in ("high", "low"):
        ordered = sorted(rows, key=price, reverse=direction == "high")
        grade, cost, calls = base_grade, base_cost, 0
        for threshold, tied in itertools.groupby(ordered, key=price):
            for row in tied:
                grade += row["accepts"][PRO] - row["accepts"][FLASH]
                cost += row["costs"][PRO]
                calls += 1
            if cost > budget:
                break
            rank = (-grade, cost, calls, direction == "low", threshold)
            if rank < best:
                best, policy = rank, (direction, threshold)
    return policy


def escalate(cost, policy):
    direction, cutoff = policy
    return (direction == "high" and cost >= cutoff) or (direction == "low" and cost <= cutoff)


def pair_report(rows, gate):
    selected = [escalate(row["costs"][FLASH], gate) for row in rows]
    changes = [row["accepts"][PRO] - row["accepts"][FLASH] for row in rows]
    rescues = sum(buy and delta == 1 for buy, delta in zip(selected, changes))
    losses = sum(buy and delta == -1 for buy, delta in zip(selected, changes))
    flash = sum(row["accepts"][FLASH] for row in rows)
    return {
        "escalations": sum(selected), "rescues": rescues, "regressions": losses,
        "acceptable": flash + rescues - losses,
        "mean_cost": mean(row["costs"][FLASH] + (row["costs"][PRO] if buy else 0)
                          for row, buy in zip(rows, selected)),
        "only_flash": changes.count(-1), "only_pro": changes.count(1),
        "both": flash - changes.count(-1),
        "neither": len(rows) - flash - changes.count(1),
    }


def fixed_totals(rows):
    return {model: {"acceptable": sum(row["accepts"][i] for row in rows),
                    "cost": sum(row["costs"][i] for row in rows)}
            for i, model in enumerate(MODELS)}


def budget_table(rows, budget):
    """Enumerate the 5³ deterministic tables once, using the calibration rows only."""
    domains = sorted({row["domain"] for row in rows})
    stats = [fixed_totals([row for row in rows if row["domain"] == d]) for d in domains]
    feasible = []
    for choice in itertools.product(range(len(MODELS)), repeat=len(domains)):
        cells = [values[MODELS[i]] for values, i in zip(stats, choice)]
        cost = sum(cell["cost"] for cell in cells)
        if cost <= budget:
            feasible.append((-sum(cell["acceptable"] for cell in cells), cost, choice))
    return dict(zip(domains, min(feasible)[2])) if feasible else None


def fixed(rows):
    return {m: {"acceptable": v["acceptable"], "mean_cost": v["cost"] / len(rows)}
            for m, v in fixed_totals(rows).items()}


def blind_result(train, test, cap):
    policy = blind_policy(train, cap)
    if policy is None:
        return None
    first, second, raw = policy
    p = Decimal(str(raw))
    return {"first": first, "second": second, "first_probability": p,
            **{key: p * test[first][key] + (1 - p) * test[second][key]
               for key in ("acceptable", "mean_cost")}}


def replay(rows, seed):
    train = [r for r in rows if seed not in r["test_seeds"]]
    test = [r for r in rows if seed in r["test_seeds"]]
    budget = sum(r["costs"][PRO] for r in train)
    gate, table = fit_gate(train, budget), budget_table(train, budget)
    if gate is None or table is None:
        raise ValueError("frozen cohort has no feasible calibration policy")
    baselines, held = fixed(train), fixed(test)
    flash, pro = held[MODELS[FLASH]], held[MODELS[PRO]]
    result = pair_report(test, gate)
    frequency = Decimal(result["escalations"]) / len(test)
    same_spend = ((result["mean_cost"] - flash["mean_cost"]) / pro["mean_cost"]
                  if pro["mean_cost"] else None)
    grade_gap = pro["acceptable"] - flash["acceptable"]
    endpoints = {MODELS[i]: held[MODELS[i]] for i in (FLASH, PRO)}
    deltas = [r["accepts"][table[r["domain"]]] - r["accepts"][PRO] for r in test]
    return {"train": len(train), "test": len(test), "train_mean_cap": budget / len(train),
            "fixed_flash": flash, "fixed_pro": pro,
            "post_answer": {"gate": gate, "train": pair_report(train, gate), "test": result,
                            "blind_same_rate": {"acceptable": flash["acceptable"] + frequency * grade_gap,
                                               "mean_cost": flash["mean_cost"] + frequency * pro["mean_cost"]},
                            "blind_equal_spend_acceptable": flash["acceptable"] + same_spend * grade_gap
                                if same_spend is not None and 0 <= same_spend <= 1 else None,
                            "blind_direct_under_spend": blind_result(endpoints, endpoints, result["mean_cost"])},
            "aggregate": {"choices": {d: MODELS[i] for d, i in table.items()},
                          "train": measure(train, table), "test": measure(test, table),
                          "rescues": deltas.count(1), "regressions": deltas.count(-1),
                          "train_fitted_blind": blind_result(baselines, held, budget / len(train))}}


if __name__ == "__main__":
    cases = [json.loads(line, parse_float=Decimal) for line in (HERE / "cases.jsonl").read_bytes().splitlines()]
    print(json.dumps({seed: replay(cases, seed) for seed in SEEDS}, indent=2, default=float))
