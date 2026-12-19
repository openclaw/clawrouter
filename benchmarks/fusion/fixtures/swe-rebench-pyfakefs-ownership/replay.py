"""Replay two single-writer policies and a cross-provider fallback on the ninth cohort issue."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

from adapter_probe import run as probe_adapters
from ownership_probe import run as probe_ownership

HERE = Path(__file__).resolve().parent
PROGRAMS = ("parent", "trace", "owner", "reference")
ARMS = ("trace", "owner", "peer")


def read(path):
    return json.loads(path.read_bytes())


def normalize(rows):
    result = {}
    for case, row in rows.items():
        actual = row["actual"]
        if isinstance(actual, dict) and "error" in actual:
            actual = {"error": actual["error"]}
        result[case] = {"expected": row["expected"], "actual": actual}
    return result


def release_counts(root):
    counts = {
        environment: dict.fromkeys(PROGRAMS, 0) for environment in ("linux", "mac")
    }
    fields = [
        "label",
        *[f"{environment}_{actor}" for environment in counts for actor in PROGRAMS],
    ]
    seen = set()
    with (root / "released.csv").open(newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != fields:
            raise ValueError("unexpected release columns")
        for row in reader:
            label = row["label"]
            if not label or label in seen:
                raise ValueError("missing or duplicate release label")
            seen.add(label)
            for env, actors in counts.items():
                for actor in actors:
                    status = row[f"{env}_{actor}"]
                    if status not in {"passed", "failed"}:
                        raise ValueError("invalid native status")
                    actors[actor] += status == "passed"
    if len(seen) != 28:
        raise ValueError("incomplete release module")
    return counts


def load_trial(root):
    run = read(root / "run.json")
    edits = read(root / "patches.json")
    if tuple(call["arm"] for call in run["calls"]) != ARMS or set(edits) != set(ARMS):
        raise ValueError("incomplete worker comparison")
    for call in run["calls"]:
        arm = call["arm"]
        patch = edits[arm]
        if (patch is not None) != (call["edit_outcome"] == "applied"):
            raise ValueError("incorrect patch disposition")
        expected_program = arm if patch is not None else "parent"
        if run["program"][arm] != expected_program:
            raise ValueError("incorrect fallback")
        if hashlib.sha256((patch or "").encode()).hexdigest() != call["patch_sha256"]:
            raise ValueError("changed worker output")
        if sum(span["end"] - span["start"] + 1 for span in call["source"]) != 44:
            raise ValueError("unmatched source allowance")
    if sum(call["cost_micros"] for call in run["calls"]) != run["total_micros"]:
        raise ValueError("call cost mismatch")
    return run, edits


def replay(root=HERE):
    run, _ = load_trial(root)
    obs = read(root / "observations.json")
    if set(obs) != set(PROGRAMS):
        raise ValueError("incomplete observations")
    grades = {}
    for actor in PROGRAMS:
        grades[actor] = {}
        for suite, size in (("public", 16), ("adjacent", 8)):
            rows = obs[actor][suite]
            expected = {case: row["expected"] for case, row in rows.items()}
            baseline = {
                case: row["expected"] for case, row in obs["parent"][suite].items()
            }
            if len(rows) != size or expected != baseline:
                raise ValueError("inconsistent public cases")
            grades[actor][suite] = sum(
                row["expected"] == row["actual"] for row in rows.values()
            )
    selected = next(
        (arm for arm in ARMS if grades[run["program"][arm]]["public"] == 16), "trace"
    )
    if run["selected"] != selected:
        raise ValueError("published choice disagrees with public gate")
    for environment, counts in release_counts(root).items():
        for actor in PROGRAMS:
            grades[actor][environment] = counts[actor]
    return {
        "selected": selected,
        "programs": grades,
        "arm_programs": run["program"],
        "cost_micros": run["total_micros"],
    }


def verify(actor, checkout):
    run, _ = load_trial(HERE)
    program = run["program"].get(actor, actor)
    for name, digest in run["source_sha256"][program].items():
        if hashlib.sha256((checkout / name).read_bytes()).hexdigest() != digest:
            raise ValueError(f"unexpected source for {actor}: {name}")
    expected = read(HERE / "observations.json")[program]
    if normalize(probe_ownership(checkout)) != expected["public"]:
        raise ValueError("reported handle behavior differs")
    if normalize(probe_adapters(checkout)) != expected["adjacent"]:
        raise ValueError("adjacent adapter behavior differs")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    modes = parser.add_mutually_exclusive_group()
    modes.add_argument("--patch", choices=ARMS)
    modes.add_argument("--verify", choices=(*ARMS, "parent", "reference"))
    parser.add_argument("--checkout", type=Path)
    args = parser.parse_args()
    if bool(args.verify) != bool(args.checkout):
        parser.error("--verify and --checkout must be used together")
    if args.patch:
        _, edits = load_trial(HERE)
        print(edits[args.patch] or "", end="")
    else:
        if args.verify:
            verify(args.verify, args.checkout.resolve())
        print(json.dumps(replay(), indent=2))


if __name__ == "__main__":
    main()
