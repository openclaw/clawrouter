"""Replay the eight-slot cohort's Skrub pipeline case without model calls."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
PROGRAMS = ("parent", "direct", "neutral", "grounded", "reference")


def value_digest(value):
    normalized = json.dumps(
        value, sort_keys=True, separators=(",", ":"), ensure_ascii=False
    )
    return hashlib.sha256(normalized.encode()).hexdigest()


def load_records(root=HERE):
    run = json.loads((root / "run.json").read_bytes())
    for name, expected in run["fixture_sha256"].items():
        if hashlib.sha256((root / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"changed fixture: {name}")
    values = {}
    for line in (root / "values.jsonl").read_text().splitlines():
        item = json.loads(line)
        key, value = item["sha256"], item["value"]
        if key in values or value_digest(value) != key:
            raise ValueError("duplicate or changed observed value")
        values[key] = value

    cases = json.loads((root / "cases.json").read_bytes())
    ids = {case["id"] for case in cases}
    if len(ids) != len(cases):
        raise ValueError("duplicate input case")
    records = {actor: {} for actor in PROGRAMS}
    expected_by_case = {}
    with (root / "observations.csv").open(newline="") as stream:
        for row in csv.DictReader(stream):
            actor, case = row["program"], row["case"]
            expected, actual = row["expected"], row["actual"]
            if case not in ids or case in records[actor]:
                raise ValueError(f"unexpected or duplicate observation: {actor} {case}")
            if expected not in values or actual not in values:
                raise ValueError(f"missing observation: {actor} {case}")
            if (
                set(values[expected]) != {"fit", "transform"}
                or expected_by_case.setdefault(case, expected) != expected
            ):
                raise ValueError(f"inconsistent independent expectation: {case}")
            records[actor][case] = (expected, actual)
    if any(set(rows) != ids for rows in records.values()):
        raise ValueError("incomplete program case grid")
    return run, cases, values, records


def replay(root=HERE):
    run, _, _, records = load_records(root)
    suites = {}
    for actor, observations in records.items():
        passed = {
            case: expected == actual
            for case, (expected, actual) in observations.items()
        }
        suites[actor] = {
            "grid_passes": sum(
                ok for case, ok in passed.items() if not case.endswith("-control")
            ),
            "shared_control": passed["shared-control"],
            "cross_proposed_input": passed["cross-control"],
            "released": {"FAIL_TO_PASS": 0, "PASS_TO_PASS": 0},
        }
    seen = set()
    with (root / "released.csv").open(newline="") as stream:
        for row in csv.DictReader(stream):
            if row["label"] in seen:
                raise ValueError(f"duplicate pytest label: {row['label']}")
            seen.add(row["label"])
            for actor in PROGRAMS:
                if row[actor] not in ("passed", "failed"):
                    raise ValueError(f"missing pytest grade: {row['label']}")
                passed = row[actor] == "passed"
                if row["group"] == "unregistered":
                    suites[actor]["unregistered_polars_pipeline"] = passed
                else:
                    suites[actor]["released"][row["group"]] += passed
    return {
        "programs": suites,
        "tariff_micros": sum(c["tariff_micros"] for c in run["calls"]),
    }


def verify(actor, checkout):
    from pipeline_probe import run as run_probe

    manifest, cases, _, records = load_records()
    for name, expected in manifest["source_sha256"][actor].items():
        if hashlib.sha256((checkout / name).read_bytes()).hexdigest() != expected:
            raise ValueError(f"wrong {actor} source: {name}")
    observations = run_probe(checkout, cases)
    actual = {
        row["id"]: (value_digest(row["expected"]), value_digest(row["actual"]))
        for row in observations
    }
    if len(actual) != len(observations) or actual != records[actor]:
        raise ValueError(f"fresh observations differ: {actor}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_mutually_exclusive_group()
    commands.add_argument("--patch", choices=("direct", "neutral", "grounded"))
    commands.add_argument("--verify", choices=PROGRAMS)
    parser.add_argument("--checkout", type=Path)
    args = parser.parse_args()
    if bool(args.checkout) != bool(args.verify):
        parser.error("--verify and --checkout must be supplied together")
    if args.patch:
        manifest, _, _, _ = load_records()
        patch = json.loads((HERE / "patches.json").read_bytes())[args.patch]
        print(patch, end="")
    else:
        if args.verify:
            verify(args.verify, args.checkout)
        print(json.dumps(replay(), indent=2))
