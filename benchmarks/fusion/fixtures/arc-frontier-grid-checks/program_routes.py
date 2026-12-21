"""Evaluate executable demonstration-based routing on both official ARC editions."""

import argparse
import csv
import hashlib
import io
import json
from collections import Counter, defaultdict
from decimal import Decimal
from fractions import Fraction
from pathlib import Path

from cell_repair import MODELS as LARGE
from cell_repair import read_sources
from grid_programs import grid, hypotheses
from replay import FIELDS, MODELS, read_rows, shape, source_rows

HIGH, PEER = "high", "peer"


def bundle(boards):
    return tuple(grid(b) if shape(b) else None for b in boards)


def select(policy, possible, request):
    if policy in (HIGH, PEER):
        return request(policy)
    if policy == "invalid_fallback":
        answer = request(PEER)
        return request(HIGH) if None in answer else answer
    if policy not in ("unique", "peer_on_ambiguity", "peer_confirms"):
        raise ValueError("unknown serving policy")
    if len(possible) == 1 and policy != "peer_confirms":
        return next(iter(possible))
    if possible and policy in ("peer_on_ambiguity", "peer_confirms"):
        answer = request(PEER)
        if answer in possible:
            return answer
    return request(HIGH)


def dispatch(policy, possible, panel):
    used = []

    def request(model):
        if model in used:
            raise ValueError("duplicate call")
        used.append(model)
        return panel[model][0]

    answer = select(policy, possible, request)
    return answer, tuple(used)


def evaluate(tasks, panels):
    decisions = {}
    proposals = {}
    coverage = Counter(no_plan=0, unique=0, ambiguous=0)
    for key, task in sorted(tasks.items()):
        possible = hypotheses(task["train"], [x["input"] for x in task["test"]])
        proposals[key] = possible
        coverage[
            "no_plan"
            if not possible
            else "unique"
            if len(possible) == 1
            else "ambiguous"
        ] += 1
        row = {}
        for policy in (
            HIGH,
            PEER,
            "invalid_fallback",
            "unique",
            "peer_on_ambiguity",
            "peer_confirms",
        ):
            row[policy] = dispatch(policy, possible, panels[key])
        decisions[key] = row
    totals = defaultdict(Counter)
    balanced = defaultdict(Fraction)
    prices = defaultdict(Decimal)
    missing_price = Counter()
    for key, row in decisions.items():
        gold = bundle(ex["output"] for ex in tasks[key]["test"])
        high = row[HIGH][0]
        if proposals[key]:
            coverage["possible_contains_key"] += gold in proposals[key]
        for policy, (answer, used) in row.items():
            t = totals[policy]
            correct = sum(a == g for a, g in zip(answer, gold, strict=True))
            base = sum(a == g for a, g in zip(high, gold, strict=True))
            balanced[policy] += Fraction(correct, len(gold))
            t["boards"] += len(gold)
            t["exact_boards"] += correct
            t["all_exact_tasks"] += correct == len(gold)
            t["rescued_boards"] += sum(
                b != g and a == g for b, a, g in zip(high, answer, gold, strict=True)
            )
            t["lost_boards"] += sum(
                b == g and a != g for b, a, g in zip(high, answer, gold, strict=True)
            )
            t["improved_tasks"] += correct > base
            t["worsened_tasks"] += correct < base
            t["unserved_by_models"] += not used
            if policy == "unique" and len(proposals[key]) == 1:
                t["unique_correct_tasks"] += answer == gold
            for model in used:
                _, calls, tokens, price = panels[key][model]
                t["calls"] += calls
                t[model + "_calls"] += calls
                t["tokens"] += tokens
                if price is None:
                    missing_price[policy] += calls
                else:
                    prices[policy] += price
    return {
        "puzzles": len(tasks),
        "hypotheses": dict(coverage),
        "routes": {
            k: {
                **v,
                "puzzle_balanced_pct": round(float(100 * balanced[k] / len(tasks)), 4),
                "recorded_cost_usd": None if missing_price[k] else str(prices[k]),
            }
            for k, v in totals.items()
        },
    }


def second_edition(root):
    reference = Path(__file__).with_name("observations.csv")
    rows, _ = source_rows(root)
    rendered = io.StringIO()
    writer = csv.writer(rendered, lineterminator="\n")
    writer.writerow(FIELDS)
    writer.writerows(rows)
    if rendered.getvalue().encode() != reference.read_bytes():
        raise ValueError("ARC-AGI-2 source differs from published coverage or scoring")
    evidence = read_rows(reference)
    tasks, panels = {}, {}
    binding = hashlib.sha256()
    for key in sorted({key for key, _ in evidence}):
        task = json.loads((root / "tasks" / (key + ".json")).read_bytes())
        tasks[key] = task
        panels[key] = {}
        for who, worker in ((HIGH, "gpt"), (PEER, "claude")):
            data = json.loads((root / MODELS[worker] / (key + ".json")).read_bytes())
            answers = [None] * len(task["test"])
            for pair in data:
                attempt = pair["attempt_1"]
                idx = attempt["metadata"]["pair_index"]
                answers[idx] = attempt["answer"]
            metrics = [evidence[key, i][worker, 1] for i in range(len(answers))]
            known = all(r.cost is not None and r.cost > 0 for r in metrics)
            price = sum(r.cost for r in metrics) if known else None
            panels[key][who] = (
                bundle(answers),
                len(answers),
                sum(r.tokens for r in metrics),
                price,
            )
        binding.update(
            json.dumps(
                [key, task, {k: v[0] for k, v in panels[key].items()}], sort_keys=True
            ).encode()
            + b"\n"
        )
    checksum = binding.hexdigest()
    if checksum != "6aef63fb6a1f7c166c8231a1c472168d93fbd173c5c7e7d5449c10670269ad33":
        raise ValueError("pinned ARC-AGI-2 source grids changed")
    return tasks, panels, checksum


def study(first, second):
    v1, models = read_sources(first)
    panels = {
        key: {
            role: (bundle(panel[name][0]), 1, panel[name][1], panel[name][2])
            for role, name in ((HIGH, LARGE[0]), (PEER, LARGE[2]))
        }
        for key, panel in models.items()
    }
    v2, next_panels, binding = second_edition(second)
    canonical = lambda task: json.dumps(task, sort_keys=True, separators=(",", ":"))
    return {
        "arc1": evaluate(v1, panels),
        "arc2": evaluate(v2, next_panels),
        "arc2_content_sha256": binding,
        "shared_ids": len(v1.keys() & v2.keys()),
        "shared_exact_tasks": len(
            set(map(canonical, v1.values())) & set(map(canonical, v2.values()))
        ),
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("arc1", type=Path)
    parser.add_argument("arc2", type=Path)
    args = parser.parse_args()
    print(json.dumps(study(args.arc1, args.arc2), indent=2))
