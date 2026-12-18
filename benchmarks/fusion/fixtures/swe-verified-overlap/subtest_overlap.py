"""Measure per-test complementarity of two submitted patches on jointly unresolved issues."""

import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import sys

from replay import DIGESTS, load_submission

HERE = Path(__file__).resolve().parent
REGISTRY_SHA = "a45b1fe4e2f0c8390b2b2938ac83e92ed5979000856808f3679c07812e9e6dcd"
GROUPS = {"fix": "FAIL_TO_PASS", "keep": "PASS_TO_PASS"}
CELLS = ("both", "opus_only", "gpt_only", "neither")
FIELDS = ["issue", "opus_status", "gpt_status", "opus_sha256", "gpt_sha256",
          *(f"{group}_{cell}" for group in GROUPS for cell in CELLS)]


def names(values):
    if not isinstance(values, list) or any(not isinstance(x, str) or not x for x in values):
        raise ValueError("expected a list of test names")
    if len(set(values)) != len(values):
        raise ValueError("duplicate test names")
    return set(values)


def observe(report, issue, expected):
    # Some submissions wrap the report by issue ID. Others publish the body directly.
    if isinstance(report, dict) and set(report) == {issue}:
        report = report[issue]
    if not isinstance(report, dict) or report.get("resolved") is not False:
        return "no_failed_grade", {}
    if report.get("patch_successfully_applied") is not True:
        return "no_applied_patch", {}
    tests = report.get("tests_status")
    if not isinstance(tests, dict):
        return "no_test_outcomes", {}
    passed = {}
    for group, key in GROUPS.items():
        result = tests.get(key)
        if not isinstance(result, dict) or set(result) != {"success", "failure"}:
            return "incomplete_group", {}
        try:
            success, failure = names(result["success"]), names(result["failure"])
        except ValueError:
            return "invalid_test_names", {}
        if success & failure or success | failure != expected[group]:
            return "registry_mismatch", {}
        passed[group] = success
    if all(passed[group] == required for group, required in expected.items()):
        return "grade_mismatch", {}
    return "qualified", passed


def collect(directory):
    import pyarrow.parquet as pq

    path = directory / "official.parquet"
    with path.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != REGISTRY_SHA:
            raise ValueError("unexpected Verified registry")
        file.seek(0)
        registry = pq.read_table(file, columns=["instance_id", *GROUPS.values()]).to_pylist()
    submissions = {model: load_submission(directory / f"{model}.json", digest)
                   for model, digest in DIGESTS.items()}
    opus, gpt = submissions["opus"], submissions["gpt"]
    if len(registry) != 500 or set(opus) != set(gpt) or set(opus) != {r["instance_id"] for r in registry}:
        raise ValueError("expected the matched 500-issue submissions")
    for task in sorted(registry, key=lambda row: row["instance_id"]):
        issue = task["instance_id"]
        if opus[issue]["resolved"] or gpt[issue]["resolved"]:
            continue
        expected = {group: names(json.loads(task[key])) for group, key in GROUPS.items()}
        if not expected["fix"]:
            raise ValueError(f"no registered repair targets for {issue}")
        row = dict.fromkeys(FIELDS, "")
        row["issue"] = issue
        passed = {}
        for model in submissions:
            source = directory / "reports" / f"{model}--{issue}.json"
            if not source.is_file():
                row[f"{model}_status"] = "missing_report"
                continue
            data = source.read_bytes()
            row[f"{model}_sha256"] = hashlib.sha256(data).hexdigest()
            row[f"{model}_status"], passed[model] = observe(json.loads(data), issue, expected)
        if all(row[f"{model}_status"] == "qualified" for model in submissions):
            for group, universe in expected.items():
                a, b = passed["opus"][group], passed["gpt"][group]
                cells = (a & b, a - b, b - a, universe - (a | b))
                row.update({f"{group}_{name}": len(cell) for name, cell in zip(CELLS, cells)})
        yield row


def summarize(rows):
    counts = Counter()
    complete = []
    for row in rows:
        counts["jointly_unresolved"] += 1
        if any(row[f"{model}_status"] != "qualified" for model in DIGESTS):
            counts["unknown"] += 1
            continue
        counts["qualified"] += 1
        cells = {f"{g}_{c}": int(row[f"{g}_{c}"]) for g in GROUPS for c in CELLS}
        counts["different_fix_pass_sets"] += cells["fix_opus_only"] + cells["fix_gpt_only"] > 0
        counts["each_adds_fix_tests"] += cells["fix_opus_only"] > 0 and cells["fix_gpt_only"] > 0
        counts["all_fix_tests_in_union"] += cells["fix_neither"] == 0
        counts["both_preserve_all"] += all(cells[f"keep_{c}"] == 0 for c in CELLS if c != "both")
        if cells["fix_neither"] == cells["keep_neither"] == 0:
            complete.append(row["issue"])
    return {**counts, "all_required_tests_in_union": complete}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--collect", type=Path, metavar="DIRECTORY",
                        help="project the pinned registry, submissions and saved report files to CSV")
    args = parser.parse_args()
    if args.collect:
        writer = csv.DictWriter(sys.stdout, fieldnames=FIELDS, lineterminator="\n")
        writer.writeheader()
        writer.writerows(collect(args.collect))
    else:
        with (HERE / "subtest-overlap.csv").open(newline="") as file:
            print(json.dumps(summarize(csv.DictReader(file)), indent=2))
