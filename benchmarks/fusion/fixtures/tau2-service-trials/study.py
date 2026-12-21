"""Compare corroboration by two peers with two more trials of one service agent."""
import argparse
import hashlib
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path
from statistics import mean

from service_archive import load_domain

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "mega-records"))
from consensus import read_record
from evaluate import compare
from transfer import cluster_interval


CYCLIC = tuple((r, (r + 1) % 4, (r + 2) % 4) for r in range(4))


def is_calibration(domain, task):
    return int.from_bytes(hashlib.sha256(f"{domain}/{task}".encode()).digest(), "big") % 4 == 0


def select(trials):
    def reader(t):
        return {"proposal": t.proposal} if t.proposal else {}
    answer = read_record(["proposal"], [lambda t=t: reader(t) for t in trials], policy="corroborated")
    source = answer["sources"].get("proposal", 0)
    expected = 1 if trials[1].proposal and trials[1].proposal == trials[2].proposal != trials[0].proposal else 0
    if source != expected:
        raise ValueError("early exit changed full-panel source selection")
    return source, answer["calls"]


def usage(trials):
    counts = Counter(trajectories=len(trials), agent_turns=sum(t.agent_turns for t in trials),
                   agent_cost=sum(t.agent_cost for t in trials if t.agent_cost is not None), user_cost=sum(t.user_cost for t in trials),
                   input_tokens=sum(t.input_tokens for t in trials), output_tokens=sum(t.output_tokens for t in trials))

    unknown = sum(t.agent_cost is None for t in trials)
    if unknown:
        counts["unpriced_trajectories"] = unknown
    return counts


def report_usage(counts):
    summary = dict(counts)
    if counts["unpriced_trajectories"]:
        summary["priced_agent_subtotal"] = summary["agent_cost"]
        summary["agent_cost"] = None
    return summary


def arm(panel, tasks, order, triples):
    budget, full_budget, changes = Counter(), Counter(), Counter()
    per_task, ceiling = [], []
    for task in tasks:
        outcomes = []
        for indices in triples:
            draws = [panel[m][task, i] for m, i in zip(order, indices, strict=True)]
            source, calls = select(draws)
            baseline, chosen = draws[0].reward, draws[source].reward
            ceiling.append(max(t.reward for t in draws))
            if source:
                changes["improved" if chosen > baseline else "degraded" if chosen < baseline else "neutral"] += 1
            outcomes.append(chosen)
            budget.update(usage(draws[:calls]))
            full_budget.update(usage(draws))
        per_task.append(mean(outcomes))
    return dict(score=mean(per_task), oracle=mean(ceiling), substitutions=dict(changes),
                early_usage=report_usage(budget), equal_attempt_usage=report_usage(full_budget)), per_task


def paired(candidate, baseline):
    deltas = [a - b for a, b in zip(candidate, baseline, strict=True)]
    return {**compare(candidate, baseline), "task_interval": cluster_interval([[i] for i in range(len(deltas))], deltas)}


def evaluate(domain, panel, triples=CYCLIC):
    models = tuple(panel)
    tasks = sorted({t for t, _ in panel[models[0]]})
    fit = [t for t in tasks if is_calibration(domain, t)]
    test = [t for t in tasks if not is_calibration(domain, t)]
    calibration = {m: mean(panel[m][t, i].reward for t in fit for i in range(4)) for m in models}
    order = sorted(models, key=calibration.get, reverse=True)
    solos, repeats, task_solos, task_repeats = {}, {}, {}, {}
    for m in models:
        per_task = [mean(panel[m][t, i].reward for i in range(4)) for t in test]
        task_solos[m] = per_task
        solos[m] = dict(score=mean(per_task), usage=report_usage(usage([panel[m][t, i] for t in test for i in range(4)])))
        repeats[m], task_repeats[m] = arm(panel, test, [m] * 3, triples)
    mixed, mixed_scores = arm(panel, test, order, triples)
    best_repeat = max(models, key=lambda m: repeats[m]["score"])
    best_solo = max(models, key=lambda m: solos[m]["score"])
    return dict(calibration_tasks=len(fit), held_tasks=len(test), rotations=len(triples) * len(test), order=order,
                calibration=calibration, single=solos, same_model=repeats, mixed=mixed,
                against_calibrated_solo=paired(mixed_scores, task_solos[order[0]]),
                against_calibrated_repeat=paired(mixed_scores, task_repeats[order[0]]),
                best_held_solo=best_solo, against_best_held_solo=paired(mixed_scores, task_solos[best_solo]),
                best_held_repeat=best_repeat, against_best_held_repeat=paired(mixed_scores, task_repeats[best_repeat]))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("cache", type=Path)
    cache = parser.parse_args().cache
    print(json.dumps({d: evaluate(d, load_domain(cache, d)) for d in ("retail", "airline")}, indent=2))
