"""Replay jsonargparse-707 models, public observations and registered tests in the evaluator."""

import argparse
from collections import Counter
from contextlib import chdir, redirect_stderr, redirect_stdout
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile

BASE = "e90e8e088cfd006ca416dd4ad2df742f63d4fdd8"
FIXTURE = Path(__file__).resolve().parent


def checked(text, digest):
    if hashlib.sha256(text.encode()).hexdigest() != digest:
        raise ValueError("input differs from the frozen issue")


def check_row(row):
    if row["instance_id"] != "omni-us__jsonargparse-707" or row["base_commit"] != BASE:
        raise ValueError("wrong issue or parent")
    checked(row["patch"], "aa09514bd25407a741515e252260adecae3115ed07bad8ec8087e642c1ba71c3")
    checked(row["test_patch"], "a302184f87f742f5238c89e40f30dbbdb4e66382801f055a70aef118547d50a1")
    groups = [row[k] for k in ("FAIL_TO_PASS", "PASS_TO_PASS")]
    groups = [json.loads(x) if isinstance(x, str) else x for x in groups]
    checked(json.dumps(groups, separators=(",", ":")), "b67f75b0562e52b53361c53decac1ed63f710ee577c1ede2e65df89e307a0c96")
    return groups


def apply(patch):
    if patch:
        subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", "-"], text=True, input=patch, check=True)


class Reports:
    def __init__(self):
        self.phases = {}

    def pytest_runtest_logreport(self, report):
        self.phases.setdefault(report.nodeid, {})[report.when] = report.outcome

    def result(self, name):
        phases = self.phases[name]
        for outcome in ("failed", "skipped"):
            if outcome in phases.values():
                return outcome
        if all(phases.get(k) == "passed" for k in ("setup", "call", "teardown")):
            return "passed"
        raise ValueError(f"incomplete test phases for {name!r}")


def grade(groups):
    import pytest
    import jsonargparse
    if Path(jsonargparse.__file__).resolve() != Path.cwd() / "jsonargparse/__init__.py":
        raise RuntimeError("pytest loaded the wrong source tree")
    fix, keep = groups
    reports = Reports()
    with tempfile.TemporaryFile(mode="w+") as log, redirect_stdout(log), redirect_stderr(log):
        rc = int(pytest.main(["--rootdir=.", "-q", "-p", "no:cacheprovider", *fix, *keep], plugins=[reports]))
        if rc not in (0, 1):
            log.seek(0)
            raise RuntimeError(f"pytest exited {rc}: {log.read()[-1200:]}")
    if set(reports.phases) != set(fix + keep):
        raise ValueError("registered and executed tests differ")
    return {k: Counter(reports.result(n) for n in nodes) for k, nodes in (("fix", fix), ("preservation", keep))}


def replay(repo, row, patch):
    groups = check_row(row)
    with tempfile.TemporaryDirectory() as work, tempfile.TemporaryFile(dir=work) as archive:
        subprocess.run(["git", "-c", f"safe.directory={repo}", "-C", repo, "archive", BASE], stdout=archive, check=True)
        archive.seek(0)
        subprocess.run(["tar", "-xf", "-", "-C", work], stdin=archive, check=True)
        with chdir(work):
            apply(patch)
            Path("observe.py").write_bytes((FIXTURE / "behavior.py").read_bytes())
            results = {}
            for suite in ("public", "grid"):
                proc = subprocess.run([sys.executable, "-B", "observe.py", suite], capture_output=True,
                                      text=True, check=True, timeout=60)
                results[suite] = json.loads(proc.stdout)
            apply(row["test_patch"])
            sys.path.insert(0, work)
            try:
                results["registry"] = grade(groups)
            finally:
                sys.path.pop(0)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("task", type=Path, help="pinned SWE-rebench JSON row")
    parser.add_argument("repo", type=Path, help="local jsonargparse Git repository containing the parent")
    parser.add_argument("candidate", choices=["parent", "reference", "model"])
    args = parser.parse_args()
    row = json.loads(args.task.read_text())
    patch = {"parent": "", "reference": row["patch"], "model": "".join(json.loads((FIXTURE / "model-patch.json").read_text()))}[args.candidate]
    print(json.dumps({"candidate": args.candidate, **replay(args.repo.resolve(), row, patch)}, sort_keys=True))
