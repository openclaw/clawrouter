"""Compare fixed workers and both lazy fallback orders on paired language recognition outcomes."""
import json
import random
from collections import defaultdict
from pathlib import Path
from build import PAIRS

HERE = Path(__file__).resolve().parent


def confidence(groups):
    if len(groups) < 2:
        return None
    samples = [(sum(v), len(v)) for _, v in sorted(groups.items())]
    rng = random.Random(20261220)
    draws = []
    for _ in range(3000):
        sample = rng.choices(samples, k=len(samples))
        draws.append(sum(v for v, _ in sample) / sum(n for _, n in sample))
    draws.sort()
    return [draws[74], draws[2924]]


def score(rows, first, mode, intervals=True):
    peer = 1 - first
    n = len(rows)
    if not n:
        raise ValueError("empty cohort")
    probes = changes = missed = rescued = lost = 0
    fixed = [0, 0]
    line = [0, 0, 0]
    line_common = line_rescues = line_regressions = 0
    possible = 0
    random_probe_gain = 0
    groups = defaultdict(list)
    rescued_groups = set()
    rescued_sources = defaultdict(int)
    for row in rows:
        outcome = row[mode][first]
        if outcome not in ("first", "peer", "unresolved"):
            raise ValueError("unexpected writing-system outcome")
        probe = outcome != "first"
        switched = outcome == "peer"
        probes += probe
        changes += switched
        missed += outcome == "unresolved"
        grades = row["grades"]
        a, b = grades[first][0], grades[peer][0]
        pick = peer if switched else first
        chosen = grades[pick][0]
        if row["peer_ok"][first][0 if mode == "strict" else 1]:
            random_probe_gain += int(b) - int(a)
        fixed[0] += a
        fixed[1] += b
        possible += not a and b
        rescued += not a and chosen
        lost += a and not chosen
        group = ((row["source"], row["family"]) if row["task"] == "crosslingual"
                 else (row["source"], row["lang"], row["id"]))
        groups[group].append(int(chosen) - int(a))
        if not a and chosen:
            rescued_groups.add(group)
            rescued_sources[row["source"]] += 1
        x, y = grades[first][1], grades[peer][1]
        if None not in (x, y):
            line_common += 1
            line_selected = grades[pick][1]
            line = [line[0] + x, line[1] + y, line[2] + line_selected]
            line_rescues += not x and line_selected
            line_regressions += x and not line_selected
    return {"requests": n, "first_pass": fixed[0], "peer_pass": fixed[1], "selected_pass": fixed[0] + rescued - lost,
            "rescues": rescued, "regressions": lost, "second_calls": probes, "switches": changes, "unresolved_probes": missed,
            "logical_calls": n + probes, "always_fetch_calls": 2*n, "either_pass": fixed[0] + possible,
            "random_probe_expected": fixed[0] + probes * random_probe_gain / n,
            "random_switch_expected": fixed[0] + changes * (fixed[1] - fixed[0]) / n,
            "analysis_groups": len(groups), "rescued_groups": len(rescued_groups), "rescues_by_source": dict(rescued_sources), "delta_fraction_interval": confidence(groups) if intervals else None,
            "lines": {"comparable": line_common, "first_pass": line[0], "peer_pass": line[1], "selected_pass": line[2],
                      "rescues": line_rescues, "regressions": line_regressions}}


def report(rows, coverage):
    out = {}
    if {r["pair"] for r in rows} != set(range(len(PAIRS))):
        raise ValueError("unexpected or absent pair")
    for i, models in enumerate(PAIRS):
        data = [r for r in rows if r["pair"] == i]
        c = coverage[str(i)]
        keys = {(r["task"], r["source"], r["lang"], r["id"]) for r in data}
        if len(keys) != len(data) or len(data) != c["supported"] or len(data) + c["unsupported"] != c["paired_nonblank"]:
            raise ValueError("wrong coverage")
        by_task = {}
        for task in sorted({r["task"] for r in data}):
            cohort = [r for r in data if r["task"] == task]
            by_task[task] = {model: {mode: score(cohort, j, mode, intervals=task == "crosslingual") for mode in ("strict", "loose")}
                             for j, model in enumerate(models)}
        out[" / ".join(models)] = {"coverage": c, "tasks": by_task}
    return out


if __name__ == "__main__":
    data = [json.loads(line) for line in (HERE / "cases.jsonl").read_bytes().splitlines()]
    print(json.dumps(report(data, json.loads((HERE / "coverage.json").read_bytes())), indent=2))
