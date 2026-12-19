"""Score frozen verifier choices on the same actual cooldown observations."""
import argparse
import csv
import hashlib
import json
import math
import sys
from pathlib import Path

from quota_probe import BASE3, BASE6, CLOCKS, DAY_USED, METHODS, PRIORITIES, SHORT_USED, case_id, cases, expected

ROOT = Path(__file__).resolve().parent
ACTORS = ("parent", "direct", "reference")
ARMS = ("shared", "cross", "retry")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def choices(raw):
    selected = []
    if not isinstance(raw, list) or len(raw) > 3:
        return selected
    for item in raw:
        if not isinstance(item, dict) or set(item) != {"priority", "short_used", "day_used", "clock"}:
            continue
        priority, short, day, clock = (item[k] for k in ("priority", "short_used", "day_used", "clock"))
        case = (priority, short, day, clock)
        if (priority in PRIORITIES and type(short) is int and short in SHORT_USED and type(day) is int
                and day in DAY_USED and isinstance(clock, str) and clock in CLOCKS and case not in selected):
            selected.append(case)
    return selected


def digest(observed):
    """Bind the case ID, method and actual cooldown; numeric zeros share one representation."""
    keys = {case_id(case) for case in cases()}
    require(set(observed) == keys, "incomplete scenario measurements")
    rows = []
    for key in sorted(keys):
        pair = observed[key]
        require(isinstance(pair, dict) and set(pair) == set(METHODS), "missing method observation")
        for method in METHODS:
            value = pair[method]
            require(type(value) in (int, float) and math.isfinite(value), "invalid measured cooldown")
            rows.append([key, method, float(value).hex()])
    return hashlib.sha256(json.dumps(rows, separators=(",", ":")).encode()).hexdigest()


def read_measurements(run):
    with (ROOT / "cooldowns.csv").open(newline="") as stream:
        rows = list(csv.DictReader(stream))
    require(len(rows) == len({row["case"] for row in rows}), "duplicate scenario")
    observed = {}
    for actor in ACTORS:
        data = {row["case"]: {method: float(row[actor + "_" + method]) for method in METHODS}
                for row in rows}
        require(digest(data) == run["observation_sha256"][actor], "measurements differ from receipt")
        observed[actor] = data
    return observed


def failures(suite, observed):
    return [case for case in suite if any(
        not math.isclose(observed[case_id(case)][method], expected(case), abs_tol=1e-12, rel_tol=1e-12)
        for method in METHODS)]


def union(left, right):
    return list(dict.fromkeys([*left, *right]))


def report(run, observed):
    arms = {name: choices(row["cases"]) for name, row in run["verifiers"].items() if row["available"]}
    suites = {"fixed_three": BASE3, **arms, "fixed_six": BASE6}
    for name, peer in (("same_pool", "retry"), ("mixed_pool", "cross")):
        if "shared" in arms and peer in arms:
            suites[name] = union(arms["shared"], arms[peer])
        else:
            print(f"{name}: unavailable ({run['verifiers'][peer]['outcome']})")
    suites["grid"] = list(cases())
    for name, suite in suites.items():
        result = {actor: failures(suite, values) for actor, values in observed.items()}
        print(f"{name} ({len(suite)} cases)", json.dumps({
            "parent_failures": len(result["parent"]), "parent_priorities": sorted({c[0] for c in result["parent"]}),
            "direct_failures": len(result["direct"]), "reference_failures": len(result["reference"]),
        }, sort_keys=True))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--patch", action="store_true")
    parser.add_argument("--verify", nargs=2, metavar=("ACTOR", "OBSERVATIONS_JSON"))
    args = parser.parse_args()
    run = json.loads((ROOT / "run.json").read_bytes())
    if args.patch:
        require(hashlib.sha256(run["patch"].encode()).hexdigest() == run["patch_sha256"], "patch changed")
        sys.stdout.write(run["patch"])
    elif args.verify:
        actor, path = args.verify
        require(actor in ACTORS, "unknown actor")
        require(digest(json.loads(Path(path).read_bytes())) == run["observation_sha256"][actor],
                "observations differ from the recorded run")
        print(f"{actor}: all cooldown observations verified")
    else:
        report(run, read_measurements(run))


if __name__ == "__main__":
    main()
