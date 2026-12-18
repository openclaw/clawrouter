"""Observe whether a named pytest witness appears in the published grade and runs."""

import argparse
import json
from pathlib import Path
import sys


def file_of(node):
    if not isinstance(node, str):
        raise ValueError("expected a pytest node ID")
    path, separator, test = node.partition("::")
    if (not separator or not test or not path.endswith(".py") or path.startswith("-")
            or Path(path).is_absolute() or ".." in Path(path).parts):
        raise ValueError(f"expected a repository-relative pytest node ID: {node!r}")
    return path


def contains(selector, node):
    # An unparameterized function can designate all its parameter cases.
    return node == selector or ("[" not in selector.partition("::")[2]
                                and node.startswith(selector + "["))


def declared_nodes(row, group):
    nodes = row[group]
    if isinstance(nodes, str):
        nodes = json.loads(nodes)
    if not isinstance(nodes, list):
        raise ValueError(f"expected a list for {group}")
    for node in nodes:
        file_of(node)
    return nodes


class Witness:
    def __init__(self, row, node, include_witness_file=False):
        self.node = node
        self.path = file_of(node)
        self.groups = {name: declared_nodes(row, name) for name in ("FAIL_TO_PASS", "PASS_TO_PASS")}
        files = {file_of(n) for group in self.groups.values() for n in group}
        if include_witness_file:
            files.add(self.path)
        self.files = sorted(files)
        self.collection = []
        self.cases = {}

    def pytest_collectreport(self, report):
        collector = report.nodeid
        encloses = (collector == self.path or self.node.startswith(collector + "::")
                    or self.path.startswith(collector + "/") or not collector)
        if encloses and (report.outcome != "passed" or collector == self.path):
            self.collection.append({"node": collector, "outcome": report.outcome})

    def pytest_collection_finish(self, session):
        for item in session.items:
            if contains(self.node, item.nodeid):
                self.cases[item.nodeid] = []

    def pytest_runtest_logreport(self, report):
        if contains(self.node, report.nodeid):
            phase = {"phase": report.when, "outcome": report.outcome}
            if hasattr(report, "wasxfail"):
                phase["wasxfail"] = True
            self.cases.setdefault(report.nodeid, []).append(phase)

    def result(self):
        return {
            "witness": self.node,
            "declared": {group: [n for n in nodes if contains(self.node, n) or contains(n, self.node)]
                         for group, nodes in self.groups.items()},
            "collectors": self.collection,
            "cases": {
                n: {"declared_in": [g for g, nodes in self.groups.items() if any(contains(k, n) for k in nodes)],
                    "phases": phases}
                for n, phases in self.cases.items()
            },
        }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", type=Path, help="SWE-rebench task row (JSON)")
    parser.add_argument("witness", help="issue-facing pytest node ID, optionally parameterized")
    parser.add_argument("--out", type=Path, required=True, help="new JSON report path")
    parser.add_argument("--include-witness-file", action="store_true",
                        help="also collect the witness file when no declared test selects it")
    args = parser.parse_args()
    row = json.loads(args.task.read_text())
    witness = Witness(row, args.witness, args.include_witness_file)
    instance, base = row["instance_id"], row["base_commit"]
    if not witness.files:
        parser.error("no registered test files selected")
    if args.out.exists():
        parser.error("report path already exists")
    import pytest

    sys.path.insert(0, str(Path.cwd()))
    status = pytest.main(["--rootdir=.", "-p", "no:cacheprovider", *witness.files], plugins=[witness])
    report = {"instance_id": instance, "base_commit": base, "pytest_exit": int(status),
              "include_witness_file": args.include_witness_file, "selected_files": witness.files, **witness.result()}
    with args.out.open("x") as out:
        json.dump(report, out, indent=2)
        out.write("\n")
    return int(status)


if __name__ == "__main__":
    raise SystemExit(main())
