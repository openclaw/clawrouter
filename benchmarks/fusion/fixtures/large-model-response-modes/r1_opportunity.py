"""Compare confirmed revisions and budgeted substitution with a 671B family."""

import argparse
import json
import math
from collections import Counter, defaultdict
from pathlib import Path

import duckdb
from choices import load_cases, official_index, paired
from deferred import REVISION, everyday_index, load_everyday
from replay import digest
from strong_member import MIXTRAL, REFEREE, SHARDS, route_totals

DIRECT = "deepseek-r1"


def decision(answer, *calls):
    return {"answer": answer, "used": calls}


def confirmation(direct, revised, witness):
    differs = direct is None or (revised is not None and revised != direct)
    initial = [DIRECT, REFEREE]
    if differs:
        initial.append(MIXTRAL)
    answer = (
        revised if differs and revised is not None and revised == witness else direct
    )
    needs_revision = witness is not None and witness != direct
    early = [DIRECT, MIXTRAL]
    if needs_revision:
        early.append(REFEREE)
    early_answer = witness if needs_revision and revised == witness else direct
    return {
        "confirmed": decision(answer, *initial),
        "witness_first": decision(early_answer, *early),
        "fill_final_abstention": decision(
            witness if answer is None else answer, *initial
        ),
    }


def batches(cases, lead):
    groups = defaultdict(list)
    for c in cases:
        groups[c["task"]].append((c["id"], c["arms"][lead]))
    picked = {"priority": set(), "random": set(), "abstention": set()}
    for group in groups.values():
        shuffled = sorted(
            group, key=lambda pair: digest("r1-opportunity-v1/" + pair[0])
        )
        priority = sorted(
            shuffled,
            key=lambda pair: (
                0 if pair[1]["answer"] is None else 1 if pair[1]["multiple"] else 2
            ),
        )
        quota = len(group) // 5
        picked["priority"].update(q for q, _ in priority[:quota])
        picked["random"].update(q for q, _ in shuffled[:quota])
        picked["abstention"].update(q for q, arm in group if arm["answer"] is None)
    return picked


def evaluate(cases, incumbent):
    if not cases:
        return {"cases": 0}
    directions = {"r1_leads": (DIRECT, REVISION), "palmyra_leads": (REVISION, DIRECT)}
    picks = {name: batches(cases, first) for name, (first, _) in directions.items()}
    decisions, opportunities = [], Counter()
    opportunities_by_task = defaultdict(Counter)
    losses_by_task = defaultdict(Counter)
    task_counts = Counter(c["task"] for c in cases)
    for c in cases:
        arms, gold = c["arms"], c["gold"]
        d, r, w = (arms[k]["answer"] for k in (DIRECT, REFEREE, MIXTRAL))
        row = confirmation(d, r, w)
        if row["confirmed"]["answer"] != row["witness_first"]["answer"]:
            raise ValueError("witness-first schedule changed a decision")
        for model in (DIRECT, REFEREE, MIXTRAL, REVISION):
            row[model] = decision(arms[model]["answer"], model)
        for name, (first, second) in directions.items():
            a, b = arms[first]["answer"], arms[second]["answer"]
            for strategy, ids in picks[name].items():
                reviewed = c["id"] in ids
                row[name + "_" + strategy] = decision(
                    b if reviewed and b is not None else a,
                    *((first, second) if reviewed else (first,)),
                )
            opportunities_by_task[c["task"]][name] += a != gold and b == gold
            losses_by_task[c["task"]][name] += a == gold and b is not None and b != gold
        opportunities["either_r1_correct"] += gold in (d, r)
        opportunities["any_of_three_correct"] += gold in (d, r, w)
        opportunities["witness_only_correct"] += gold == w and gold not in (d, r)
        opportunities["neither_r1_correct"] += gold not in (d, r)
        decisions.append(row)
    routes = route_totals(cases, decisions)
    comparison = {}
    for name, (first, _) in directions.items():
        for candidate, base in (
            ("priority", "random"),
            ("priority", None),
            ("abstention", None),
        ):
            baseline = name + "_" + base if base else first
            comparison[name + "_" + candidate + "_vs_" + baseline] = paired(
                cases, decisions, baseline, name + "_" + candidate
            )
    for base in (DIRECT, REFEREE, "confirmed"):
        candidate = "fill_final_abstention" if base == "confirmed" else "confirmed"
        comparison[candidate + "_vs_" + base] = paired(
            cases, decisions, base, candidate
        )
    ceiling = {
        name: routes[first]["correct"]
        + sum(
            min(count // 5, opportunities_by_task[task][name])
            for task, count in task_counts.items()
        )
        for name, (first, _) in directions.items()
    }
    random_baseline = {}
    for name, (first, _) in directions.items():
        mean = routes[first]["correct"]
        variance = 0.0
        for task, n in task_counts.items():
            k = n // 5
            wins, losses = opportunities_by_task[task][name], losses_by_task[task][name]
            delta = (wins - losses) / n
            mean += k * delta
            if n > 1:
                variance += k * (n - k) / (n - 1) * ((wins + losses) / n - delta**2)
        random_baseline[name] = {
            "expected_correct": round(mean, 3),
            "sd_correct": round(math.sqrt(variance), 3),
        }
    return {
        "random_quota_baseline": random_baseline,
        "cases": len(cases),
        "routes": routes,
        "paired": comparison,
        "opportunities": dict(opportunities),
        "budget_oracle_correct": ceiling,
        "published_incumbent": incumbent,
    }


def study(cache):
    published = json.loads(
        Path(__file__).with_name("agreement-observations.json").read_bytes()
    )
    result = {}
    with duckdb.connect() as con:
        for cohort, index, loader in (
            ("everyday", everyday_index(con, cache / "official"), load_everyday),
            ("science", official_index(con, cache / "official"), load_cases),
        ):
            prior = set()
            for shard, path, checksum in SHARDS:
                cases, ids, coverage = loader(con, cache / path, checksum, index, prior)
                prior.update(ids)
                key = cohort + "_" + shard
                if published[key]["coverage"] != coverage:
                    raise ValueError("incumbent population differs")
                result[key] = evaluate(
                    cases, published[key]["routes"]["flag_palmyra"]["correct"]
                )
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    print(json.dumps(study(parser.parse_args().cache), indent=2))
