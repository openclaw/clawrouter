"""Replay the two frozen verifier suites and check independent Engine observations."""
import argparse
import csv
import hashlib
import json
import re
import sys
from pathlib import Path

from event_probe import BASELINE, EVENTS, FAULTS, LIFECYCLES, case_id, grid

ROOT = Path(__file__).resolve().parent
PHASES = ("registered", "before_removal")
VARIANTS = ("direct", *FAULTS)


def require(condition, message):
    if not condition:
        raise ValueError(message)


def parse_cases(rows):
    valid = []
    for row in rows:
        if isinstance(row, dict) and set(row) == {"event", "lifecycle", "history"}:
            value = (row["event"], row["lifecycle"], row["history"])
            if (value[0] in EVENTS and value[1] in LIFECYCLES and type(value[2]) is bool
                    and value not in valid):
                valid.append(value)
    return valid


def load_matrix():
    expected = {case_id(case) for case in grid()}
    with (ROOT / "cases.csv").open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    require(len(rows) == len(expected) and {r["case"] for r in rows} == expected,
            "incomplete or duplicate scenario grid")
    matrix = {}
    for phase in PHASES:
        matrix[phase] = {}
        for variant in VARIANTS:
            column = phase + "_" + variant
            require(all(row[column] in ("match", "differ") for row in rows), "invalid comparison")
            matrix[phase][variant] = {row["case"] for row in rows if row[column] == "differ"}
    for variant in VARIANTS:
        changes = matrix["registered"][variant] ^ matrix["before_removal"][variant]
        require(all("/remove/" in key for key in changes), "non-removal scenario changed")
    return matrix


def observation_digest(observations):
    # Ignite includes Python object addresses in handler-not-found errors.
    normalized = {}
    for case, result in observations.items():
        if "error" in result:
            result = {**result, "detail": re.sub(r"(?<= object at )0x[0-9a-fA-F]+(?=>)",
                                                  "<address>", result["detail"])}
        normalized[case] = result
    encoded = json.dumps(normalized, sort_keys=True, separators=(",", ":"), allow_nan=False)
    return hashlib.sha256(encoded.encode()).hexdigest()


def compare_run(manual, observed, phase, variant, matrix, receipts):
    differences = compare(manual, observed)
    require(observation_digest(manual) == receipts[phase]["manual"], "manual observations changed")
    require(observation_digest(observed) == receipts[phase][variant], "program observations changed")
    require(differences == matrix[phase][variant], "replayed behavior disagrees with the recorded grid")
    return differences


def compare(manual, observed):
    keys = {case_id(case) for case in grid()}
    require(set(manual) == set(observed) == keys, "both runs must cover the entire grid")
    require(all(isinstance(row, dict) and set(row) == {"ok"} for row in manual.values()),
            "manual registration failed")
    for row in observed.values():
        require(isinstance(row, dict) and set(row) in ({"ok"}, {"error", "detail"}),
                "invalid program observation")
    return {key for key in keys if manual[key] != observed[key]}


def suite_score(suite, failures):
    chosen = {case_id(case) for case in suite}
    return {variant: len(chosen & failures[variant]) for variant in VARIANTS}


def released_grades():
    with (ROOT / "released.csv").open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    require(rows and len({r["node"] for r in rows}) == len(rows), "duplicate or empty release")
    groups = ("FAIL_TO_PASS", "PASS_TO_PASS")
    require({row["group"] for row in rows} == set(groups), "unexpected release groups")
    result = {}
    for actor in ("parent", "direct", "reference"):
        require(all(row[actor] in ("passed", "failed") for row in rows), "invalid released outcome")
        result[actor] = {group: sum(row[actor] == "passed" for row in rows if row["group"] == group)
                         for group in groups}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--compare", nargs=4, metavar=("PHASE", "VARIANT", "MANUAL_JSON", "RUN_JSON"))
    parser.add_argument("--patch", action="store_true", help="emit the exact writer edit")
    args = parser.parse_args()
    matrix = load_matrix()
    run = json.loads((ROOT / "run.json").read_bytes())
    if args.patch:
        sys.stdout.write(run["patch"])
        return
    if args.compare:
        phase, variant, manual, observed = args.compare
        require(phase in PHASES and variant in VARIANTS, "unknown phase or variant")
        computed = compare_run(json.loads(Path(manual).read_bytes()), json.loads(Path(observed).read_bytes()),
                               phase, variant, matrix, run["observation_sha256"])
        print(f"{phase} {variant}: {len(computed)} differing scenarios")
        return
    same = parse_cases(run["same_family"]["cases"])
    require(len(same) == len(run["same_family"]["cases"]) == 3, "expected three valid recorded choices")
    for phase in PHASES:
        for name, suite in (("deterministic", BASELINE), ("same_family", same)):
            print(phase, name, json.dumps(suite_score(suite, matrix[phase]), sort_keys=True))
    print("cross_family", run["cross_family"]["admission"])
    print("released", json.dumps(released_grades(), sort_keys=True))


if __name__ == "__main__":
    main()
