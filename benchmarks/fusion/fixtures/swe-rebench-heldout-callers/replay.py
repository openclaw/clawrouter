"""Rebuild the frozen selection decisions and compare them with the archived grades."""

import hashlib
import json
from pathlib import Path

from dependency_removal import cases as graph_cases
from import_comments import inputs as import_cases
from selection import choices


ROOT = Path(__file__).resolve().parent
DRAWS = {family + str(i) for family in "OS" for i in range(5)}
CONTRACTS = {
    "fromager": (graph_cases, ("nodes", "outgoing", "incoming", "serialized_nodes")),
    "isort": (import_cases, ("imports", "directives", "idempotent")),
}


def expand(project, groups):
    cases, metrics = CONTRACTS[project]
    expected = {
        f"{phase}/{case}/{check}"
        for phase, rows in cases().items() for case in rows for check in metrics
    }
    result = {}
    for group in groups:
        failures = set(group["failed"])
        if len(failures) != len(group["failed"]) or not failures <= expected:
            raise ValueError(f"invalid observations for {project}")
        for actor in group["sources"]:
            if actor in result:
                raise ValueError(f"duplicate {project} source {actor}")
            result[actor] = {
                phase: {
                    case: {check: f"{phase}/{case}/{check}" not in failures for check in metrics}
                    for case in phase_cases
                }
                for phase, phase_cases in cases().items()
            }
    if set(result) != DRAWS | {"parent", "reference"}:
        raise ValueError(f"incomplete {project} observations")
    return result


def replay(study):
    decisions = {}
    scores = {}
    for project, rows in study["projects"].items():
        observed = expand(project, rows["observations"])
        attempts = rows["attempts"]
        if set(attempts) != DRAWS:
            raise ValueError(f"incomplete archive for {project}")
        decisions[project] = choices({a: observed[a]["public"] for a in attempts})
        scores[project] = {}
        for actor, attempt in attempts.items():
            held = observed[actor]["withheld"]
            scores[project][actor] = {
                "heldout": sum(all(checks.values()) for checks in held.values()),
                "registered_solve": attempt["resolved"],
            }
    blob = json.dumps(decisions, sort_keys=True, indent=2).encode()
    if hashlib.sha256(blob).hexdigest() != study["choice_sha256"]:
        raise ValueError("selection differs from the decisions sealed before grading")
    return decisions, scores


if __name__ == "__main__":
    decisions, scores = replay(json.loads((ROOT / "study.json").read_bytes()))
    for project, rows in decisions.items():
        print(project, sum(r["attempted"] for r in rows), "peer requests in", len(rows), "comparisons")
        print(json.dumps(scores[project], sort_keys=True))
