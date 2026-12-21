"""Enumerate same-family and cross-family frontier retry coverage."""

import argparse
import csv
import hashlib
import io
import json
from collections import Counter
from fractions import Fraction as F
from itertools import combinations_with_replacement
from pathlib import Path

MODELS = ("Opus 5.5", "GPT-6.1 Sol", "Kimi K3.1 Pro", "DeepSeek V4.1 Flash")
PIN = "1209504d38212e12584e0ada1e5934cad603ff0760e7514c15d2c1302160c498"


def mass(a, b, successes, n):
    """Return P(both pass), P(exactly one passes) for the specified draws."""
    pa, pb = F(successes[a], n), F(successes[b], n)
    both = pa * (F(successes[a] - 1, n - 1) if a == b else pb)
    return both, pa + pb - 2 * both


def rank(forecasts):
    return sorted(MODELS, key=lambda m: -forecasts[m])


def strict_threshold(both, discordant, baseline):
    if both + discordant <= baseline:
        return "unreachable"
    if both > baseline:
        return "always"
    return str((baseline - both) / discordant)


def evaluate(path):
    raw = path.read_bytes()
    if hashlib.sha256(raw).hexdigest() != PIN:
        raise ValueError("wrong source bytes")
    rows = [
        r
        for r in csv.DictReader(io.StringIO(raw.decode()))
        if r["benchmark"] == "SWE-bench Verified" and r["block"] == "breadth test tasks"
    ]
    if len(rows) != 25 or len({r["task_id"] for r in rows}) != 25:
        raise ValueError("expected 25 distinct breadth issues")

    counts = Counter()
    rankings = Counter()
    fixed = list(combinations_with_replacement(MODELS, 2))
    fixed_labels = {p: " + ".join(p) for p in fixed}
    singles = Counter()
    totals = {}
    for row in rows:
        sizes = {int(row["replicates_" + m]) for m in MODELS}
        if sizes != {3}:
            raise ValueError("expected three source attempts per model")
        successes = {}
        forecasts = {}
        for m in MODELS:
            rate = F(row["success_" + m])
            k = round(3 * rate)
            p = F(row["predicted_success_" + m])
            if not (0 <= p <= 1 and 0 <= k <= 3 and abs(F(k, 3) - rate) <= F(1, 20000)):
                raise ValueError("invalid prediction or recorded success rate")
            successes[m] = k
            forecasts[m] = p
            singles[m] += F(k, 3)
        first, second = rank(forecasts)[:2]
        singles["forecast winner"] += F(successes[first], 3)
        rankings[first + " > " + second] += 1
        policies = {name: pair for pair, name in fixed_labels.items()}
        policies.update(
            {"repeat winner": (first, first), "ranked pair": (first, second)}
        )
        row_masses = {}
        for name, pair in policies.items():
            both, discordant = mass(*pair, successes, 3)
            if name not in totals:
                totals[name] = Counter()
            totals[name]["both"] += both
            totals[name]["discordant"] += discordant
            row_masses[name] = (both, discordant)
        if row_masses["ranked pair"] != row_masses["repeat winner"]:
            counts["different mass"] += 1
        delta = sum(row_masses["ranked pair"]) - sum(row_masses["repeat winner"])
        counts[
            "higher ceiling"
            if delta > 0
            else "lower ceiling"
            if delta < 0
            else "equal ceiling"
        ] += 1

    base = max(singles.values()) / len(rows)
    out = {}
    for policy, t in totals.items():
        both, discordant = (t[k] / len(rows) for k in ("both", "discordant"))
        out[policy] = {
            "both": str(both),
            "discordant": str(discordant),
            "neither": str(1 - both - discordant),
            "selected": {
                str(q): str(both + q * discordant) for q in (F(1, 2), F(3, 4), F(1))
            },
            "strict_break_even": strict_threshold(both, discordant, base),
        }
    return {
        "issues": len(rows),
        "input_sha256": PIN,
        "ranked_first_two": dict(rankings),
        "paired_tasks": dict(counts),
        "single": {m: str(v / len(rows)) for m, v in singles.items()},
        "single_benchmark": str(base),
        "pairs": out,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("summary", type=Path)
    print(json.dumps(evaluate(p.parse_args().summary), sort_keys=True, indent=2))
