"""Replay the recorded writers and optionally the pinned SWE-rebench release tests."""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
TESTS = (
    "test_instrument", "test_utils_merge", "test_device",
    "test_quality_control", "test_aind_generic",
)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def apply(repo, patch):
    subprocess.run(["git", "apply", "--no-index", "-"], input=patch, text=True,
                   cwd=repo, check=True, env={**os.environ, "GIT_CEILING_DIRECTORIES": str(repo.parent)})


def release_grade(repo, labels):
    boot = (
        'import pathlib, sys; repo = pathlib.Path.cwd(); '
        'sys.path[:0] = [str(repo / "src"), str(repo)]; '
        'from aind_data_schema.components import devices; '
        'assert pathlib.Path(devices.__file__).resolve().is_relative_to(repo); '
        'import pytest; sys.exit(pytest.main(sys.argv[1:]))'
    )
    run = subprocess.run(
        [sys.executable, "-I", "-B", "-c", boot, "--no-header", "-rA",
         "--tb=line", "--color=no", "-p", "no:cacheprovider", "-W", "ignore::DeprecationWarning",
         *(f"tests/{name}.py" for name in TESTS)],
        cwd=repo, capture_output=True, text=True, timeout=180,
        env={**os.environ, "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1", "PYTEST_ADDOPTS": ""},
    )
    if run.returncode not in (0, 1):
        raise RuntimeError(run.stdout[-2000:] + run.stderr[-2000:])
    statuses = {}
    for line in run.stdout.splitlines():
        status, _, rest = line.partition(" ")
        if status in {"PASSED", "FAILED"}:
            statuses[rest.split(" - ", 1)[0]] = status
    return [sum(statuses[node] == "PASSED" for node in group) for group in labels]


def replay(archive, release_row):
    case = json.loads((HERE / "case.json").read_text())
    with archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != case["archiveSha256"]:
            raise ValueError("source archive SHA-256 mismatch")
        stream.seek(0)
        with tempfile.TemporaryDirectory() as root:
            with tarfile.open(fileobj=stream, mode="r:gz") as tar:
                tar.extractall(root, filter="data")
            repo = Path(root) / ("aind-data-schema-" + case["base"])
            target = repo / case["file"]
            original = target.read_bytes()
            if digest(original) != case["parentSha256"]:
                raise ValueError("source module SHA-256 mismatch")
            apply(repo, (HERE / "reference.patch").read_text())
            reference = Path(root) / "reference.py"
            reference.write_bytes(target.read_bytes())
            target.write_bytes(original)
            artifacts = Path(root) / "programs"
            artifacts.mkdir()
            output = subprocess.check_output(
                ["node", HERE / "workflow.mjs", repo, reference, artifacts, sys.executable],
                text=True, timeout=300,
            )
            results = json.loads(output)
            review = subprocess.check_output(
                [sys.executable, "-I", "-B", HERE / "review.py", repo, artifacts, reference],
                text=True, timeout=120,
            )
            results["reviewers"] = json.loads(review)
            if release_row:
                row = json.loads(release_row.read_text())
                labels = [row["FAIL_TO_PASS"], row["PASS_TO_PASS"]]
                if (row["instance_id"] != case["instance"] or row["base_commit"] != case["base"]
                        or digest(row["test_patch"].encode()) != case["testPatchSha256"]
                        or digest(json.dumps(labels).encode()) != case["releaseLabelsSha256"]):
                    raise ValueError("release row does not match pinned benchmark")
                target.write_bytes(original)
                apply(repo, row["test_patch"])
                by_digest = {}
                for name, score in results["programs"].items():
                    sha = score["sha256"]
                    if sha not in by_digest:
                        source = (artifacts / sha).read_bytes()
                        if digest(source) != sha:
                            raise ValueError("materialized program SHA-256 mismatch")
                        target.write_bytes(source)
                        by_digest[sha] = release_grade(repo, labels)
                    score["release"] = by_digest[sha]
                    if name in case["expected"] and score["release"] != case["expected"][name]["release"]:
                        raise ValueError(f"release grade mismatch for {name}")
            return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--release-row", type=Path)
    args = parser.parse_args()
    print(json.dumps(replay(args.archive, args.release_row), indent=2))
