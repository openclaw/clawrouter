"""Replay the public-check decisions and only then join archived official grades."""

import csv
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARMS = ("O0", "O1", "O2", "S1")


def decisions(rows):
    by_issue = defaultdict(dict)
    for row in rows:
        issue, probe = row["issue"], row["probe"]
        if probe in by_issue[issue] or not probe.startswith(("target/", "control/")):
            raise ValueError(f"invalid probe for {issue}: {probe}")
        by_issue[issue][probe] = {
            k: {"0": False, "1": True}[row[k]] for k in ("parent", "reference", *ARMS)
        }
    selected = {}
    for issue, tests in sorted(by_issue.items()):
        targets = [
            r
            for probe, r in tests.items()
            if probe.startswith("target/") and r["reference"]
        ]
        controls = [
            r
            for probe, r in tests.items()
            if probe.startswith("control/") and r["parent"] and r["reference"]
        ]
        qualified = any(not r["parent"] for r in targets)
        passing = {a: all(r[a] for r in targets + controls) for a in ARMS}
        selected[issue] = {
            peer: peer if qualified and passing[peer] and not passing["O0"] else "O0"
            for peer in ("S1", "O1")
        }
    return selected


def main():
    with (HERE / "probes.csv").open() as f:
        choices = decisions(csv.DictReader(f))
    grades = defaultdict(dict)
    with (HERE / "attempts.csv").open() as f:
        for row in csv.DictReader(f):
            issue, arm = row["issue"], row["draw"]
            if arm in grades[issue]:
                raise ValueError(f"duplicate grade for {issue}/{arm}")
            grades[issue][arm] = {"0": 0, "1": 1}[row["solved"]]
    if grades.keys() != choices.keys() or any(
        set(v) != set(ARMS) for v in grades.values()
    ):
        raise ValueError("probe and grade coverage differ")
    for peer in ("S1", "O1"):
        selected = sum(grades[i][pair[peer]] for i, pair in choices.items())
        switches = sum(pair[peer] != "O0" for pair in choices.values())
        available = sum(max(v["O0"], v[peer]) for v in grades.values())
        print(
            f"O0 vs {peer}: selected {selected}/{len(choices)}, switches {switches}, at least one passing candidate {available}"
        )


if __name__ == "__main__":
    main()
