"""Reproduce bounded selection from saved observations, without a model or Docstub."""

import hashlib
import json
from pathlib import Path

import cases

ROOT = Path(__file__).resolve().parent


def read(name):
    return json.loads((ROOT / name).read_bytes())


def selection_inputs(run):
    groups = run["sources"]
    return list(
        dict.fromkeys(
            expression
            for name in ("public", "fixed", "callers", "critic", "peercritic")
            for expression in (groups[name] or [])
        )
    )


def choose(run, records):
    inputs = set(selection_inputs(run))
    required = cases.PUBLIC[0]
    best = "parent"
    best_score = -1
    for actor in run["eligible"]:
        failures = records[actor]["probe_failures"]["selection"]
        if len(failures) != len(set(failures)) or not set(failures) <= inputs:
            raise ValueError("invalid selection observations")
        score = len(inputs) - len(failures)
        if required not in failures and score > best_score:
            best, best_score = actor, score
    return best


def replay():
    run, records, patches = (
        read("run.json"),
        read("observations.json"),
        read("patches.json"),
    )
    upstream = read("upstream.json")
    if (
        hashlib.sha256((ROOT / "protocol.md").read_bytes()).hexdigest()
        != run["protocol_sha256"]
    ):
        raise ValueError("frozen protocol digest mismatch")
    for actor, patch in patches.items():
        if hashlib.sha256(patch.encode()).hexdigest() != run["patch_sha256"][actor]:
            raise ValueError(f"patch digest mismatch: {actor}")
    chosen = choose(run, records)
    if chosen != run["selected"]:
        raise ValueError("selected candidate differs from frozen result")

    def solves(actor):
        return not records[actor]["failed_selectors"]

    selectors = set(upstream["FAIL_TO_PASS"]) | set(upstream["PASS_TO_PASS"])
    for record in records.values():
        if not set(record["failed_selectors"]) <= selectors:
            raise ValueError("unrecognized released selector")
    return {
        "selected": chosen,
        "selected_resolved": solves(chosen),
        "any_eligible_resolved": any(solves(actor) for actor in run["eligible"]),
        "reference_resolved": solves("reference"),
        "known_tariff_micros": sum(
            c["tariff_micros"] for c in run["calls"] if c["tariff_micros"] is not None
        ),
        "unresolved_micros": sum(c["held_micros"] for c in run["calls"]),
    }


if __name__ == "__main__":
    print(json.dumps(replay(), indent=2))
