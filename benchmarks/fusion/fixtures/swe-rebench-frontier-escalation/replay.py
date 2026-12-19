"""Verify the frozen routing decisions and independently compare released pytest grades."""
import argparse
import hashlib
import json
import sys
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent
GROUPS = ("FAIL_TO_PASS", "PASS_TO_PASS")
ACTORS = ("parent", "direct", "reference")


def digest(data):
    return hashlib.sha256(data).hexdigest()


def read_json(path):
    return json.loads(path.read_bytes())


def require(condition, message):
    if not condition:
        raise ValueError(message)


def decision(gate):
    checks = [check["passed"] for check in gate["results"].values()]
    require(checks and all(type(check) is bool for check in checks), "invalid gate checks")
    require(all(checks) is gate["passed"], "gate summary disagrees with observed checks")
    return "direct" if gate["passed"] else "escalate"


def grade(groups, outcomes):
    """Count and bind every released label. The digest includes its class and status."""
    rows = []
    counts = {}
    seen = set()
    for group in GROUPS:
        labels = groups[group]
        require(isinstance(labels, list) and labels, f"empty or invalid {group}")
        counts[group] = Counter()
        for label in sorted(labels):
            require(label not in seen, f"duplicate released label: {label}")
            seen.add(label)
            status = outcomes.get(label)
            require(status in {"PASSED", "FAILED", "SKIPPED", "ERROR", "XFAIL"},
                    f"missing or invalid outcome: {label}")
            counts[group][status] += 1
            rows.append([group, label, status])
    return {"counts": counts, "sha256": digest(json.dumps(rows, separators=(",", ":")).encode())}


def pytest_statuses(log):
    # Match the pinned SWE-rebench parse_log_pytest key (first whitespace-delimited token).
    statuses = {}
    for line in log.splitlines():
        if line.startswith("FAILED"):
            line = line.replace(" - ", " ")
        fields = line.split()
        if len(fields) > 1 and line.startswith(("PASSED", "FAILED", "SKIPPED", "ERROR", "XFAIL")):
            statuses[fields[1]] = fields[0]
    return statuses


def verify(records, cohort):
    require(digest((ROOT / "cohort.json").read_bytes()) == records["cohort_sha256"],
            "frozen cohort changed")
    require(digest((ROOT / "sampling.md").read_bytes()) == cohort["protocol_sha256"],
            "cohort sampling protocol changed")
    instances = cohort["instances"]
    require(len(instances) == len({slot["repo"] for slot in instances}) == 24,
            "expected a fixed cohort of 24 distinct repositories")
    cases = records["cases"]
    require(list(cases) == ["scipy", "holoviews"], "expected both pilot cases in order")
    require([case["instance_id"] for case in cases.values()] ==
            [slot["instance_id"] for slot in instances[:len(cases)]], "cohort order changed")
    for (name, case), slot in zip(cases.items(), instances):
        require(slot["base_commit"] == case["base_commit"], "base changed")
        gate_path = ROOT / f"{name}-gate.json"
        seal = case["choice"]
        require(digest(gate_path.read_bytes()) == seal["gate_sha256"], "gate changed")
        require(digest((ROOT / f"{name}-protocol.md").read_bytes()) == seal["protocol_sha256"],
                "protocol changed")
        gate = read_json(gate_path)
        require(decision(gate) == seal["route"] and (seal["route"] == "escalate") is seal["trigger_planner"],
                "sealed route disagrees with gate")
        require(gate["source_sha256"] == seal["selected_sha256"] == case["source_sha256"]["direct"],
                "selected source changed")
        require(digest(case["patch"].encode()) == case["patch_sha256"], "patch changed")
        for group in GROUPS:
            totals = [sum(case["grades"][actor]["counts"][group].values()) for actor in ACTORS]
            require(len(set(totals)) == 1 and totals[0] > 0, "unequal grade coverage")


def release_groups(parquet, case, expected_hash):
    with parquet.open("rb") as stream:
        require(hashlib.file_digest(stream, "sha256").hexdigest() == expected_hash,
                "unexpected release file")
    import pyarrow.parquet as pq  # Only the external release comparison needs PyArrow.
    row, = pq.read_table(parquet, columns=["base_commit", *GROUPS],
                         filters=[("instance_id", "=", case["instance_id"])]).to_pylist()
    require(row["base_commit"] == case["base_commit"], "unexpected task base")
    return {k: json.loads(row[k]) if isinstance(row[k], str) else row[k] for k in GROUPS}


def main():
    records = read_json(ROOT / "results.json")
    cohort = read_json(ROOT / "cohort.json")
    verify(records, cohort)
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="command")
    patch = sub.add_parser("patch", help="print the exact direct writer patch")
    patch.add_argument("case", choices=records["cases"])
    compare = sub.add_parser("grade", help="compare an independent run with its recorded result")
    compare.add_argument("case", choices=records["cases"])
    compare.add_argument("actor", choices=ACTORS)
    compare.add_argument("--release", type=Path, required=True)
    source = compare.add_mutually_exclusive_group(required=True)
    source.add_argument("--pytest-log", type=Path, help="pytest -rA output for the released parser")
    source.add_argument("--node-report", type=Path, help="JSON with a pytest node ID to status outcomes map")
    args = parser.parse_args()
    if args.command == "patch":
        sys.stdout.write(records["cases"][args.case]["patch"])
    elif args.command == "grade":
        case = records["cases"][args.case]
        groups = release_groups(args.release, case, cohort["dataset_sha256"])
        if args.pytest_log:
            outcomes = pytest_statuses(args.pytest_log.read_text())
        else:
            outcomes = {k: v.upper() for k, v in read_json(args.node_report)["outcomes"].items()}
        computed = grade(groups, outcomes)
        require(computed == case["grades"][args.actor], "released outcomes differ from recorded evidence")
        print(json.dumps(computed))
    else:
        for name, case in records["cases"].items():
            direct = case["grades"]["direct"]["counts"]
            print(f"{name}: {case['choice']['route']}, {direct}, {case['tariff_micros']} tariff micros")


if __name__ == "__main__":
    main()
