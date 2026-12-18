"""Replay frontier selection and two-attempt ceilings using captured public benchmark grades."""

import csv
import itertools
import json
from collections import Counter, defaultdict
from pathlib import Path
from uuid import UUID

from evidence_replay import load_grid
from pair_coverage import issue_rates, summarize
from terminal_observer import STATES

ROOT = Path(__file__).resolve().parent
ARMS = {f"{family}{i}" for family in "OS" for i in range(5)}


def read_csv(name):
    with (ROOT / name).open(newline="") as source:
        return list(csv.DictReader(source))


def load_evidence(rows):
    issues = defaultdict(dict)
    identifiers = set()
    for row in rows:
        issue, arm, state = row["issue"], row["arm"], row["last_summary"]
        trace = UUID(row["trajectory"])
        n = int(row["summaries"])
        if (
            not issue or arm not in ARMS or state not in STATES or arm in issues[issue]
            or trace in identifiers or n < 0 or (n == 0) != (state == "unknown")
        ):
            raise ValueError("invalid or duplicate terminal observation")
        issues[issue][arm] = state
        identifiers.add(trace)
    if not issues or any(set(arms) != ARMS for arms in issues.values()):
        raise ValueError("missing terminal observation")
    return issues


def choose(states, anchor, peer, positive):
    if states[peer] in positive and states[anchor] not in positive:
        return peer
    return anchor


def rotations(evidence, grades, family, peer_family, positive):
    totals = Counter()
    for issue, states in evidence.items():
        for i in range(5):
            anchor = f"{family}{i}"
            peer = f"{peer_family}{(i + 1) % 5}"
            chosen = choose(states, anchor, peer, positive)
            scores = grades[issue]
            totals.update(
                draws=1, primary=scores[anchor], selected=scores[chosen],
                switches=int(chosen != anchor), rescues=int(scores[chosen] > scores[anchor]),
                harms=int(scores[chosen] < scores[anchor]), ceiling=max(scores[anchor], scores[peer]),
            )
    return dict(totals)


def panel_rates(grades):
    rows = [
        issue_rates([scores[f"O{i}"] for i in range(5)], [scores[f"S{i}"] for i in range(5)])
        for scores in grades.values()
    ]
    rates, thresholds = summarize(rows)
    names = {"opus": "opus", "O/O": "two_opus", "O/S": "mixed", "S/S": "two_sol"}
    result = {key: round(float(100 * rates[field]), 3) for key, field in names.items()}
    for field in ("opus", "two_opus"):
        threshold = thresholds[field]
        result[f"correctOnDisagreementsToTie_{field}"] = (
            None if threshold is None else round(float(100 * threshold), 3)
        )
    return {"issues": len(grades), **result}


def report():
    evidence = load_evidence(read_csv("terminal-outcomes.csv"))
    grids, repos = load_grid(read_csv("runner-evidence.csv"))
    cohorts = defaultdict(dict)
    for (cohort, issue), attempts in grids.items():
        scores = {f"O{i}": a.primary for i, a in attempts.items()}
        scores.update({f"S{i}": a.peer for i, a in attempts.items()})
        cohorts[cohort][issue] = scores
    panel = {issue: cohorts["spring"][issue] for issue in evidence}
    rotations_by_rule = {}
    for rule, positive in [("shell", {"pass", "filtered"}), ("unfiltered", {"pass"})]:
        for family, peer in itertools.product("OS", repeat=2):
            rotations_by_rule[f"{rule}/{family}/{peer}"] = rotations(evidence, panel, family, peer, positive)
    july_languages = {r["issue"]: r["language"] for r in read_csv("issues.csv")}
    contexts = {"panel": panel, **cohorts}
    for language in sorted(set(july_languages.values())):
        contexts["july/" + language] = {
            issue: scores for issue, scores in cohorts["july"].items()
            if july_languages[issue] == language
        }
    return {
        "repositories": len({repos["spring", i] for i in panel}),
        "counts": dict(Counter(f"{a[0]}/{v}" for r in evidence.values() for a, v in r.items())),
        "rotations": rotations_by_rule,
        "ceilingsPercent": {name: panel_rates(issues) for name, issues in contexts.items()},
    }


if __name__ == "__main__":
    print(json.dumps(report(), indent=2, sort_keys=True))
