"""Replay the observed SkyPilot frontier repairs and released pytest labels."""

import argparse
import csv
import hashlib
import json
from collections import defaultdict
from pathlib import Path

from slurm_probe import FIXED, FIXED_SIX, REPLIES, case_ids, run as run_probe

ROOT = Path(__file__).resolve().parent
ACTORS = ("parent", "direct", "reference")


def ballot(raw):
    if not isinstance(raw, list) or not 1 <= len(raw) <= 3:
        return None
    if any(case not in case_ids() for case in raw) or len(set(raw)) != len(raw):
        return None
    return raw


def observations(lines):
    records = {actor: {} for actor in ACTORS}
    for line in lines:
        row = json.loads(line)
        actor, case = row["actor"], row["case"]
        if case not in case_ids() or case in records[actor]:
            raise ValueError(f"unknown or duplicate observation: {actor} {case}")
        code, out, error = REPLIES[case.split(".")[1]]
        expected = {"error": error} if code else {"state": out.strip() or None}
        if expected != row["expected"] or row["passed"] is not (row["actual"] == expected):
            raise ValueError(f"observation disagrees with scenario: {actor} {case}")
        records[actor][case] = row
    if any(set(rows) != set(case_ids()) for rows in records.values()):
        raise ValueError("incomplete observation grid")
    return records


def released(rows):
    labels = defaultdict(dict)
    seen = set()
    unscored = []
    for row in rows:
        node = row["pytest_node"]
        if node in seen:
            raise ValueError(f"duplicate pytest node: {node}")
        seen.add(node)
        values = tuple(row[a] for a in ACTORS)
        if any(value not in {"passed", "failed"} for value in values):
            raise ValueError(f"missing pytest outcome: {node}")
        group, label = row["group"], row["released_label"]
        if group == "unscored" and not label:
            unscored.append(node)
            continue
        if group not in {"FAIL_TO_PASS", "PASS_TO_PASS"} or label != node.split()[0]:
            raise ValueError(f"invalid released label: {node}")
        if labels[group].setdefault(label, values) != values:
            raise ValueError(f"conflicting outcomes for released label: {label}")
    return labels, unscored


def replay(root=ROOT):
    run = json.loads((root / "run.json").read_bytes())
    for name, expected in run["files_sha256"].items():
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"recording changed: {name}")
    records = observations((root / "observations.jsonl").read_text().splitlines())
    with (root / "released.csv").open(newline="") as stream:
        labels, unscored = released(csv.DictReader(stream))
    choices = {name: ballot(raw) for name, raw in run["ballots"].items()}
    if choices != run["sealed_choices"]:
        raise ValueError("ballot disposition differs from the sealed result")

    suites = {"fixed3": FIXED, "fixed6": FIXED_SIX, **choices}
    for name in ("retry", "cross"):
        suites[f"shared+{name}"] = (
            set(choices["shared"]) | set(choices[name])
            if choices["shared"] and choices[name] else None
        )
    results = {}
    for i, actor in enumerate(ACTORS):
        rows = records[actor]
        fast = sum(any("--only-job-state" in cmd for cmd in row["calls"])
                   for case, row in rows.items() if case.startswith("modern."))
        results[actor] = {
            "state_or_error_passes": sum(row["passed"] for row in rows.values()),
            "modern_optimized_queries": fast,
            "released": {g: sum(v[i] == "passed" for v in tests.values())
                         for g, tests in labels.items()},
            "failures_found": {s: sum(not rows[case]["passed"] for case in cases)
                               if cases is not None else None for s, cases in suites.items()},
        }
    return {"programs": results, "unscored_pytest_nodes": unscored,
            "tariff_usd_micros": sum(r["costMicros"] for r in run["calls"])}


def verify_checkout(actor, checkout):
    manifest = json.loads((ROOT / "run.json").read_bytes())
    module = checkout / "sky/adaptors/slurm.py"
    if hashlib.sha256(module.read_bytes()).hexdigest() != manifest["source_sha256"][actor]:
        raise ValueError(f"unexpected module for {actor}")
    recorded = observations((ROOT / "observations.jsonl").read_text().splitlines())[actor]
    actual = run_probe(checkout)
    expected = {case: {k: v for k, v in row.items() if k not in ("actor", "case")}
                for case, row in recorded.items()}
    if actual != expected:
        raise ValueError(f"live observations differ for {actor}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--verify", choices=ACTORS, help="compare the named program with its recording")
    parser.add_argument("--checkout", type=Path, help="SkyPilot checkout for --verify")
    args = parser.parse_args()
    if bool(args.verify) != bool(args.checkout):
        parser.error("--verify and --checkout must be supplied together")
    result = replay()
    if args.verify:
        verify_checkout(args.verify, args.checkout)
    print(json.dumps(result, indent=2))
