"""Fit on older agents' within-task differences; select new agents' sandbox trials."""
import argparse
from collections import Counter, defaultdict
import hashlib
from itertools import combinations
import json
from pathlib import Path
from statistics import mean

from frontier import load_frontier
from service_archive import load_domain
from study import CYCLIC, cluster_interval


MIXED = ("qwen3.5-397b-a17b_enabled", "gpt-5.2_high", "claude-opus-4-5_high")


def fold(domain, task):
    return int.from_bytes(hashlib.sha256(f"{domain}/{task}".encode()).digest(), "big") % 5


def solve(matrix, target):
    """Eliminate a small positive-definite ridge system without dependencies."""
    rows = [values[:] + [value] for values, value in zip(matrix, target, strict=True)]
    for i, row in enumerate(rows):
        pivot = row[i]
        if pivot <= 0:
            raise ValueError("expected positive definite normal equations")
        for j in range(i, len(row)):
            row[j] /= pivot
        for k, other in enumerate(rows):
            if k != i:
                factor = other[i]
                for j in range(i, len(row)):
                    other[j] -= factor * row[j]
    return tuple(row[-1] for row in rows)


def fit(panel, tasks):
    if not tasks:
        raise ValueError("no training tasks")
    size = len(next(iter(panel.values()))[tasks[0], 0].evidence)
    draws_per_task = 4 * len(panel)
    pairs = draws_per_task * (draws_per_task - 1) // 2
    matrix = [[0.0] * size for _ in range(size)]
    target = [0.0] * size
    for task in tasks:
        draws = [rows[task, i] for rows in panel.values() for i in range(4)]
        for a, b in combinations(draws, 2):
            dx = [x - y for x, y in zip(a.evidence, b.evidence, strict=True)]
            dy = a.reward - b.reward
            for i, x in enumerate(dx):
                target[i] += x * dy
                for j, y in enumerate(dx):
                    matrix[i][j] += x * y
    # Every archived task contributes the same number of pairs, including ties.
    for i in range(size):
        matrix[i][i] += 0.01 * len(tasks) * pairs
    return solve(matrix, target)


def select(keys, scores):
    """Return (source, calls) in fixed query order. A null key never votes."""
    a, b, c = keys
    rank = max(range(3), key=scores.__getitem__)
    agree = 1 if b is not None and b == c and a != b else 0
    match = next((i for i, j in combinations(range(3), 2)
                  if keys[i] is not None and keys[i] == keys[j]), None)
    base_calls = 2 if b is None or b == a else 3
    ranked_source = rank if match is None else match
    return {"single": (0, 1), "corroborated": (agree, base_calls), "process": (rank, 3),
            "hybrid": (ranked_source, 2 if a is not None and a == b else 3),
            "same_calls": (ranked_source if base_calls == 3 else 0, base_calls)}


def evaluate(domain, old, new):
    tasks = sorted({t for t, _ in next(iter(new.values()))})
    if set(tasks) != {t for t, _ in next(iter(old.values()))}:
        raise ValueError("different source and target task id sets")
    fits = [fit(old, [t for t in tasks if fold(domain, t) != f]) for f in range(5)]
    result = {}
    for name, slots in [("mixed", MIXED), *((m, [m] * 3) for m in new)]:
        sums = defaultdict(Counter)
        per_task = defaultdict(list)
        ceiling = []
        for task in tasks:
            rewards = defaultdict(list)
            for indices in CYCLIC:
                draws = [new[m][task, i] for m, i in zip(slots, indices, strict=True)]
                strengths = [sum(w * x for w, x in zip(fits[fold(domain, task)], d.evidence, strict=True))
                             for d in draws]
                selected = select([d.proposal for d in draws], strengths)
                baseline = draws[selected["corroborated"][0]].reward
                ceiling.append(max(d.reward for d in draws))
                for policy, (source, calls) in selected.items():
                    value = draws[source].reward
                    rewards[policy].append(value)
                    sums[policy].update(calls=calls, tokens=sum(d.input_tokens + d.output_tokens for d in draws[:calls]),
                                        improved=int(value > baseline), degraded=int(value < baseline))
            for policy, values in rewards.items():
                per_task[policy].append(mean(values))
        table = {}
        for policy, outcomes in per_task.items():
            delta = [v - b for v, b in zip(outcomes, per_task["corroborated"], strict=True)]
            interval = cluster_interval([[i] for i in range(len(tasks))], delta)
            table[policy] = dict(score=mean(outcomes), vs_agreement=mean(delta), interval=interval, **sums[policy])
        result[name] = dict(tasks=len(tasks), decisions=len(ceiling), oracle=mean(ceiling), policies=table)
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    cache = parser.parse_args().cache
    print(json.dumps({d: evaluate(d, load_domain(cache, d), load_frontier(cache, d))
                      for d in ("retail", "airline")}, indent=2))
