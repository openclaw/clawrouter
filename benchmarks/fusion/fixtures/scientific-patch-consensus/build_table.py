"""Read the pinned run artifacts and write the scientific cohort to stdout."""

import argparse
import csv
import hashlib
import json
import sys
from pathlib import Path

from production_patch import signature


GROUPS = {
    "D": "nano-agent-mistral_devstral-2512__temp0",
    "S": "nano-agent-agentica-org_DeepSWE-Preview__temp0",
}
PACKAGES = {"astropy__astropy": "astropy", "scikit-learn__scikit-learn": "sklearn"}
EXCLUDED = "astropy__astropy-12907"


def package_for(issue):
    return PACKAGES.get(issue.rpartition("-")[0]) if issue != EXCLUDED else None


def checked_read(root, pins, path):
    data = (root / path).read_bytes()
    if hashlib.sha256(data).hexdigest() != pins[path]:
        raise ValueError(f"artifact digest mismatch: {path}")
    return data


def collect(root, pins, tracked):
    roster = None
    rows = []
    for model, group in GROUPS.items():
        for run in range(10):
            prefix = f"{group}/run_{run}/"
            fingerprints = {}
            predictions = checked_read(root, pins, prefix + "preds.jsonl")
            for line in predictions.splitlines():
                record = json.loads(line)
                issue = record["instance_id"]
                package = package_for(issue)
                if not package:
                    continue
                if issue in fingerprints:
                    raise ValueError(f"duplicate prediction: {issue}")
                patch = record["model_patch"]
                if patch is not None and not isinstance(patch, str):
                    raise ValueError(f"invalid patch: {issue}")
                fingerprints[issue] = signature(patch, package, tracked[issue])
            summary_path, = (p for p in pins if p.startswith(prefix) and p.endswith(".json"))
            summary = json.loads(checked_read(root, pins, summary_path))
            ids = {i for i in summary["submitted_ids"] if package_for(i)}
            if len(ids) != 53 or ids != tracked.keys() or (roster is not None and ids != roster):
                raise ValueError("unexpected task inventory")
            roster = ids
            if fingerprints.keys() - ids:
                raise ValueError("unexpected predictions")
            resolved = set(summary["resolved_ids"])
            empty = set(summary["empty_patch_ids"])
            errors = set(summary["error_ids"])
            for issue in sorted(ids):
                rows.append((issue, model, run, fingerprints.get(issue, ""), int(issue in resolved),
                             int(issue in empty), int(issue in errors), int(issue in fingerprints)))
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path, help="local artifact tree at the pinned revision")
    args = parser.parse_args()
    with Path(__file__).with_name("artifacts.csv").open() as source:
        pins = {row["path"]: row["sha256"] for row in csv.DictReader(source)}
    tracked = {}
    with Path(__file__).with_name("parent-files.csv").open() as source:
        for row in csv.DictReader(source):
            if row["blob"]:
                tracked.setdefault(row["issue"], set()).add(row["path"])
    rows = collect(args.root, pins, tracked)
    writer = csv.writer(sys.stdout, lineterminator="\n")
    writer.writerow(["issue", "model", "run", "signature", "resolved", "empty", "error", "present"])
    writer.writerows(rows)
