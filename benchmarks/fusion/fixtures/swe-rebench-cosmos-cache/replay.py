"""Reproduce the public selection before joining the held-out and release grades."""

import argparse
import csv
import hashlib
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARMS = ("direct", "fresh", "peer")
PROGRAMS = ("parent", "direct", "reference")


def read(path):
    return json.loads(path.read_bytes())


def programs(root):
    run, patches = read(root / "run.json"), read(root / "patches.json")
    if [call["arm"] for call in run["calls"]] != list(ARMS) or set(patches) != {
        "direct"
    }:
        raise ValueError("incomplete three-writer comparison")
    mapping = {"parent": "parent", "reference": "reference"}
    for call in run["calls"]:
        if type(call["cost_micros"]) is not int or call["cost_micros"] < 0:
            raise ValueError("invalid call cost")
        program = call["program"]
        if program not in {"direct", "parent"}:
            raise ValueError("unknown delivered program")
        patch = patches.get(program, "")
        if hashlib.sha256(patch.encode()).hexdigest() != call["patch_sha256"]:
            raise ValueError("patch digest mismatch")
        if bool(patch) != (call["outcome"] == "applied"):
            raise ValueError("incorrect fallback")
        mapping[call["arm"]] = program
    direct, fresh, peer = run["calls"]
    if (
        direct["model"] != fresh["model"]
        or peer["model"].split("/")[0] == direct["model"].split("/")[0]
    ):
        raise ValueError("incorrect writer controls")
    if direct["request_sha256"] != fresh["request_sha256"]:
        raise ValueError("fresh retry changed the request")
    if len({call["messages_sha256"] for call in (direct, fresh, peer)}) != 1:
        raise ValueError("worker contexts differ")
    return run, patches, mapping


def behaviors(data, suite, size):
    baseline = data["parent"][suite]
    if len(baseline) != size:
        raise ValueError("incomplete behavior suite")
    expected = {name: row["expected"] for name, row in baseline.items()}
    scores = {}
    for actor in PROGRAMS:
        rows = data[actor][suite]
        if {name: row["expected"] for name, row in rows.items()} != expected:
            raise ValueError("changed expectations")
        scores[actor] = sum(row["expected"] == row["actual"] for row in rows.values())
    return scores


def release(root):
    counts = {actor: {"fix": 0, "preserve": 0} for actor in PROGRAMS}
    totals = {"fix": 0, "preserve": 0}
    seen = set()
    with (root / "released.csv").open(newline="") as stream:
        reader = csv.DictReader(stream)
        if reader.fieldnames != ["label", "group", *PROGRAMS]:
            raise ValueError("unexpected release columns")
        for row in reader:
            label, group = row["label"], row["group"]
            if not label or label in seen or group not in totals:
                raise ValueError("duplicate or invalid release label")
            seen.add(label)
            totals[group] += 1
            for actor in PROGRAMS:
                if row[actor] not in {"passed", "failed", "skipped", "xfail", "error"}:
                    raise ValueError("invalid or missing native outcome")
                counts[actor][group] += row[actor] == "passed"
    if totals != {"fix": 2, "preserve": 128}:
        raise ValueError("incomplete released labels")
    return counts


def replay(root=HERE):
    run, _, mapping = programs(root)
    data = read(root / "observations.json")
    public = behaviors(data, "public", 8)
    selected = max(("parent", *ARMS), key=lambda arm: public[mapping[arm]])
    if selected != run["selected"]:
        raise ValueError("published selection disagrees with public scores")
    hidden, grades = behaviors(data, "hidden", 7), release(root)
    results = {
        arm: {"public": public[actor], "hidden": hidden[actor], **grades[actor]}
        for arm, actor in mapping.items()
    }
    return {
        "selected": selected,
        "results": results,
        "tariff_micros": sum(c["cost_micros"] for c in run["calls"]),
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--patch", choices=ARMS)
    args = parser.parse_args()
    if args.patch:
        _, patches, mapping = programs(HERE)
        print(patches.get(mapping[args.patch], ""), end="")
    else:
        print(json.dumps(replay(), indent=2))


if __name__ == "__main__":
    main()
