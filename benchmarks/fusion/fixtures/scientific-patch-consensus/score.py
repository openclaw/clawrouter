"""Compare fixed-order patch selection with repeated and mixed model attempts."""

import csv
import itertools
from collections import Counter, defaultdict
from pathlib import Path


def choose(first, second, third):
    if first and first == second:
        return 0, 2
    if second and second == third:
        return 1, 3
    return 0, 3


def ordered_draws(pool):
    for runs in itertools.product(range(10), repeat=len(pool)):
        draws = tuple(zip(pool, runs))
        if len(set(draws)) == len(pool):
            yield draws


def score_task(attempts, draws):
    totals = Counter()
    for draw in draws:
        rows = [attempts[key] for key in draw]
        index, calls = (0, 1) if len(rows) == 1 else choose(*(row["signature"] for row in rows))
        passed = [row["resolved"] == "1" for row in rows]
        totals.update({
            "primary": passed[0], "selected": passed[index], "oracle": any(passed),
            "calls": calls, "switched": index != 0,
            "rescued": passed[index] and not passed[0],
            "regressed": passed[0] and not passed[index],
        })
    return {key: count / len(draws) for key, count in totals.items()}


def read_table(path):
    tasks = defaultdict(dict)
    with path.open() as source:
        for row in csv.DictReader(source):
            attempts = tasks[row["issue"]]
            key = row["model"], int(row["run"])
            if key in attempts or row["resolved"] not in {"0", "1"}:
                raise ValueError("invalid or duplicate attempt")
            attempts[key] = row
    expected = set(itertools.product("DS", range(10)))
    if not tasks or any(rows.keys() != expected for rows in tasks.values()):
        raise ValueError("each issue needs ten attempts from both models")
    return tasks


def main():
    tasks = read_table(Path(__file__).with_name("attempts.csv"))
    print("cohort,pool,issues,primary,selected,oracle,calls,switched,rescued,regressed")
    for pool in ["D", "S", "DDD", "DDS", "DSS"]:
        draws = list(ordered_draws(pool))
        scores = {issue: score_task(rows, draws) for issue, rows in tasks.items()}
        for cohort in ["astropy", "scikit-learn", "all"]:
            rows = [row for issue, row in scores.items()
                    if cohort == "all" or issue.startswith(cohort + "__")]
            keys = ["primary", "selected", "oracle", "calls", "switched", "rescued", "regressed"]
            values = [sum(row[k] for row in rows) / len(rows) for k in keys]
            print(",".join([cohort, pool, str(len(rows)), *(f"{x:.6f}" for x in values)]))


if __name__ == "__main__":
    main()
