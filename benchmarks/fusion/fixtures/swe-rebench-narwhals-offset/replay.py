"""Replay real date-offset repairs on the pinned Narwhals source and optionally grade released tests."""
import argparse
import ast
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent


def digest(data):
    return hashlib.sha256(data).hexdigest()


def window_methods(repo):
    # Both methods partition by a constant; other broadcast implementations use different operations.
    returns = {"self.over([lit(1)], [])", "self.over([self._F.lit(1)], [])"}
    matches = {}
    for path in sorted((repo / "narwhals").glob("_*/expr.py")):
        for node in ast.walk(ast.parse(path.read_text())):
            if not isinstance(node, ast.FunctionDef) or node.name != "broadcast" or len(node.body) != 1:
                continue
            row = node.body[0]
            if isinstance(row, ast.Return) and row.value and ast.unparse(row.value) in returns:
                matches[path.parent.name] = {"path": str(path.relative_to(repo)), "line": row.lineno}
    if set(matches) != {"_duckdb", "_spark_like"}:
        raise ValueError("unexpected sibling method inventory")
    return {"spark": matches["_spark_like"], "duck": matches["_duckdb"]}


def release_grade(root, labels):
    nodes = labels[0] + labels[1]
    boot = ("import pathlib,sys; root=pathlib.Path.cwd();sys.path.insert(0,str(root));import narwhals;"
            "assert pathlib.Path(narwhals.__file__).resolve()==root/'narwhals/__init__.py';"
            "import pytest;sys.exit(pytest.main(sys.argv[1:]))")
    run = subprocess.run(
        [sys.executable, "-I", "-B", "-c", boot, "-o", "addopts=", "--no-header", "-rA", "--tb=line",
         "--color=no", "-p", "no:cacheprovider", "-p", "pytest_env.plugin", *nodes],
        cwd=root, env={**os.environ, "PYTEST_DISABLE_PLUGIN_AUTOLOAD": "1", "PYTEST_ADDOPTS": "", "POLARS_MAX_THREADS": "2"},
        capture_output=True, text=True, timeout=210,
    )
    verdicts = dict((node, status) for status, node in re.findall(r"^(PASSED|FAILED|ERROR|XPASS|XFAIL|SKIPPED) (tests/\S+)",
                                                                  run.stdout, re.MULTILINE))
    if run.returncode not in (0, 1) or set(verdicts) != set(nodes):
        raise ValueError(f"release run returned {run.returncode} and {len(verdicts)}/{len(nodes)} named results")
    return [sum(verdicts[n] == "PASSED" for n in group) for group in labels]


def replay(archive, release_row):
    case = json.loads((HERE / "case.json").read_text())
    with tempfile.TemporaryDirectory() as temp, archive.open("rb") as stream:
        if hashlib.file_digest(stream, "sha256").hexdigest() != case["archiveSha256"]:
            raise ValueError("source archive SHA-256 mismatch")
        stream.seek(0)
        with tarfile.open(fileobj=stream, mode="r:gz") as tar:
            tar.extractall(temp, filter="data")
        root = Path(temp) / ("narwhals-" + case["base"])
        methods = Path(temp) / "methods.json"
        methods.write_text(json.dumps(window_methods(root)))
        artifacts = Path(temp) / "programs"
        out = json.loads(subprocess.check_output(
            ["node", HERE / "workflow.mjs", root, artifacts, sys.executable, methods],
            text=True, timeout=900, cwd=temp,
        ))
        if release_row:
            row = json.loads(release_row.read_text())
            labels = [row["FAIL_TO_PASS"], row["PASS_TO_PASS"]]
            if (row["instance_id"] != case["instance"] or row["base_commit"] != case["base"]
                    or digest(row["test_patch"].encode()) != case["testPatchSha256"]
                    or digest(json.dumps(labels).encode()) != case["labelsSha256"]):
                raise ValueError("wrong release row")
            subprocess.run(["git", "apply", "--no-index", "-"], input=row["test_patch"], text=True,
                           cwd=root, env={**os.environ, "GIT_CEILING_DIRECTORIES": temp}, check=True)
            grades = {}
            for name, files in out["digests"].items():
                key = tuple(sorted(files.items()))
                if key not in grades:
                    for path, sha in files.items():
                        content = (artifacts / sha).read_bytes()
                        if digest(content) != sha:
                            raise ValueError("wrong materialized source")
                        (root / path).write_bytes(content)
                    grades[key] = release_grade(root, labels)
                out["scores"][name]["release"] = grades[key]
        expected = json.loads((HERE / "expected.json").read_text())
        keys = {name: digest("".join(files[k] for k in sorted(files)).encode())
                for name, files in out["digests"].items()}
        scores = {name: {k: v for k, v in row.items() if k != "release" or release_row}
                  for name, row in expected["scores"].items()}
        if keys != expected["keys"] or out["policies"] != expected["policies"] or out["scores"] != scores:
            raise ValueError("replayed source digests, selections or grades differ from the recorded run")
        return out


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--release-row", type=Path)
    args = parser.parse_args()
    print(json.dumps(replay(args.archive, args.release_row), indent=2))
