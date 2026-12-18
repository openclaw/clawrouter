"""Rebuild recorded edits from local Git objects and compare their observable behavior."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile

FIXTURE = Path(__file__).resolve().parent


def sha256(text):
    return hashlib.sha256(text.encode()).hexdigest()


def apply(source, edits):
    lines = source.splitlines(keepends=True)
    last = len(lines)
    for edit in reversed(edits):
        start = edit["start"] - 1
        end = start + len(edit["before"])
        if not 0 <= start <= end <= last or lines[start:end] != edit["before"]:
            raise ValueError("source edit does not match its recorded context")
        lines[start:end] = edit["after"]
        last = start
    return "".join(lines)


def probe(directory, package, source):
    candidate = Path(directory) / "candidate.cjs"
    candidate.write_text(source, encoding="utf-8")
    output = subprocess.check_output(
        ["node", str(FIXTURE / "matrix.cjs"), package, str(candidate)],
        cwd=directory, timeout=15,
        env={"PATH": os.environ["PATH"], "LANG": "C"},
    )
    return json.loads(output)


def agreement(actual, reference):
    if len(actual) != len(reference):
        raise ValueError("observation count differs")
    groups = {}
    for row, control in zip(actual, reference):
        if row["group"] != control["group"] or row["key"] != control["key"]:
            raise ValueError("observation identity differs")
        count = groups.setdefault(row["group"], [0, 0])
        count[0] += row["digest"] == control["digest"]
        count[1] += 1
    return groups


def main():
    report = json.loads((FIXTURE / "results.json").read_text())
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("package", choices=report["packages"])
    parser.add_argument("repository", type=Path)
    args = parser.parse_args()
    task = report["packages"][args.package]
    sources = {}
    for name in ("parent", "reference"):
        source = subprocess.check_output(
            ["git", "-C", str(args.repository), "show", task[name] + ":index.js"],
            env={**os.environ, "GIT_NO_LAZY_FETCH": "1"},
        ).decode()
        if sha256(source) != task["sourceSha256"][name]:
            raise ValueError("revision differs for " + name)
        sources[name] = source
    with tempfile.TemporaryDirectory(prefix="fusion-source-windows-") as directory:
        reference = probe(directory, args.package, sources["reference"])
        count = len(reference["checks"])
        if sum(reference["checks"]) != task["visibleControls"]["revision"] or sum(reference["checks"]) != count:
            raise ValueError("upstream reference failed the behavior controls")
        parent_row = {
            "id": "parent", "sha256": task["sourceSha256"]["parent"], "edits": [],
            "visiblePassed": task["visibleControls"]["parent"], **task["parentGrade"],
        }
        for row in [parent_row, *task["arms"], *task["retrospective"]]:
            label = row["id"]
            if row["edits"] is None:
                print(label, row["status"])
                continue
            source = apply(sources[row.get("donor", "parent")], row["edits"])
            if sha256(source) != row["sha256"]:
                raise ValueError("candidate digest differs for " + label)
            sources[label] = source
            result = probe(directory, args.package, source)
            visible = sum(result["checks"])
            if len(result["checks"]) != count or visible != row.get("visiblePassed", count):
                raise ValueError("behavior score differs for " + label)
            observed = agreement(result["observations"], reference["observations"])
            if observed != row["referenceAgreement"]:
                raise ValueError("reference agreement differs for " + label)
            print(label, f"{visible}/{count} behavior checks", observed)


if __name__ == "__main__":
    main()
