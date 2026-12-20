"""Compare observed handoffs with the best task-blind mixture of fixed configurations under their mean cost."""
import csv
import json
from collections import defaultdict
from dataclasses import dataclass
from fractions import Fraction
from itertools import combinations
from pathlib import Path

HERE = Path(__file__).resolve().parent


@dataclass(frozen=True)
class Point:
    name: str
    cost: Fraction
    score: Fraction


@dataclass(frozen=True)
class Mixture:
    score: Fraction
    cost: Fraction
    lower: str
    upper: str
    upper_probability: Fraction


def best_control(controls, budget):
    """Under one expected-cost constraint, a best mixture uses at most two points."""
    feasible = [Mixture(p.score, p.cost, p.name, p.name, Fraction(0)) for p in controls if p.cost <= budget]
    for a, b in combinations(sorted(controls, key=lambda p: p.cost), 2):
        if a.cost < budget < b.cost:
            share = (budget - a.cost) / (b.cost - a.cost)
            feasible.append(Mixture(a.score + share * (b.score - a.score), budget, a.name, b.name, share))
    return min(feasible, key=lambda m: (-m.score, m.cost, m.lower, m.upper)) if feasible else None


def load_rows():
    with (HERE / "observations.csv").open(newline="") as source:
        return list(csv.DictReader(source))


def comparison(rows):
    panels = defaultdict(list)
    unique = set()
    for r in rows:
        key = tuple(r[k] for k in ("table", "suite", "start", "effort", "finish"))
        if key in unique or not r["start"]:
            raise ValueError("missing identity or duplicate observation")
        unique.add(key)
        name = r["start"] + (f" ({r['effort']})" if r["effort"] else "")
        if r["finish"]:
            name += " → " + r["finish"]
        p = Point(name, Fraction(r["cost_usd"]), Fraction(r["score_pct"]))
        if p.cost < 0 or not 0 <= p.score <= 100:
            raise ValueError("invalid cost or accuracy")
        panels[(r["table"], r["suite"])].append((r, p))

    results = []
    for (table, suite), group in panels.items():
        controls = [p for r, p in group if not r["finish"]]
        if not controls:
            raise ValueError("missing fixed runs")
        # Give the control every benefit of the last displayed digit.
        optimistic = [Point(p.name, max(0, p.cost - Fraction(1, 200)), min(100, p.score + Fraction(1, 20)))
                      for p in controls]
        for r, handoff in group:
            if not r["finish"]:
                continue
            mix = best_control(controls, handoff.cost)
            upper = best_control(optimistic, handoff.cost + Fraction(1, 200))
            lower_score = max(0, handoff.score - Fraction(1, 20))
            results.append(dict(table=int(table), suite=suite, handoff=handoff.name, fixed_choices=len(controls),
                observed_pct=float(handoff.score), mean_api_usd=float(handoff.cost),
                best_fixed_any_price_pct=float(max(p.score for p in controls)),
                expected_control_pct=None if mix is None else float(mix.score),
                difference_pp=None if mix is None else float(handoff.score - mix.score),
                lower=None if mix is None else mix.lower, upper=None if mix is None else mix.upper,
                upper_probability=None if mix is None else float(mix.upper_probability),
                control_mean_api_usd=None if mix is None else float(mix.cost),
                lower_difference_after_rounding=None if upper is None else float(lower_score - upper.score)))
    return results


if __name__ == "__main__":
    print(json.dumps(comparison(load_rows()), indent=2))
