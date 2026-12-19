"""Compare alternate whole simulations using matched trial draws per task."""

from collections import defaultdict
import csv
from itertools import permutations, product
import json
from pathlib import Path
import random
from statistics import mean


DISTINCT = tuple(permutations(range(4), 2))
SAME = tuple((i, i) for i in range(4))
ALL = tuple(product(range(4), repeat=2))


def load():
    tasks = defaultdict(dict)
    with Path(__file__).with_name("trials.csv").open(newline="") as stream:
        for row in csv.DictReader(stream):
            trials = tasks[row["task_sha256"]]
            trial = int(row["trial"])
            if trial in trials:
                raise ValueError("duplicate trial")
            pair = {}
            for model in ("opus", "gpt"):
                stop, reward = row[model + "_stop"], row[model + "_reward"]
                if (stop, reward) not in {("user_stop", "0"), ("user_stop", "1"), ("infrastructure_error", "")}:
                    raise ValueError("inconsistent stop and reward")
                pair[model] = int(reward) if reward else None
            trials[trial] = pair
    if len(tasks) != 97 or any(set(t) != set(range(4)) for t in tasks.values()):
        raise ValueError("incomplete trial matrix")
    return [[trials[i] for i in range(4)] for trials in tasks.values()]


def task_scores(trials):
    def best(a, b, pairs):
        return mean(max(trials[i][a] or 0, trials[j][b] or 0) for i, j in pairs)

    def recover(a, b):
        return mean((trials[j][b] or 0) if trials[i][a] is None else trials[i][a] for i, j in DISTINCT)

    scores = {
        "mixed_oracle": best("opus", "gpt", DISTINCT),
        "same_index_mixed_oracle": best("opus", "gpt", SAME),
        "independent_mixed_oracle": best("opus", "gpt", ALL),
    }
    for model, other in (("opus", "gpt"), ("gpt", "opus")):
        scores[model] = mean(t[model] or 0 for t in trials)
        scores[model + "_oracle"] = best(model, model, DISTINCT)
        scores[model + "_attempts"] = 1 + mean(t[model] is None for t in trials)
        scores[model + "_retry_self"] = recover(model, model)
        scores[model + "_retry_peer"] = recover(model, other)
    return scores


def contrast(rows, first, second):
    deltas = [r[first] - r[second] for r in rows]
    rng = random.Random(20261220)
    draws = sorted(sum(rng.choices(deltas, k=len(deltas))) / len(deltas) for _ in range(10000))
    return {"delta_points": round(mean(deltas) * 100, 3),
            "task_bootstrap_95_points": [round(draws[i] * 100, 3) for i in (249, 9749)],
            "tasks_helped_tied_hurt": [sum(v > 0 for v in deltas), deltas.count(0), sum(v < 0 for v in deltas)]}


def summarize(tasks):
    rows = [task_scores(t) for t in tasks]
    return {"tasks": len(rows), "averages": {k: round(mean(r[k] for r in rows), 6) for k in rows[0]},
            "vs_two_opus": contrast(rows, "mixed_oracle", "opus_oracle"),
            "vs_two_gpt": contrast(rows, "mixed_oracle", "gpt_oracle"),
            "gpt_peer_vs_self_recovery": contrast(rows, "gpt_retry_peer", "gpt_retry_self")}


if __name__ == "__main__":
    tasks = load()
    complete = [t for t in tasks if all(v is not None for pair in t for v in pair.values())]
    print(json.dumps({"all_attempts": summarize(tasks), "fully_graded_tasks": summarize(complete)}, indent=2))
