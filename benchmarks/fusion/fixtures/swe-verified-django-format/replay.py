"""Replay locally cached, digest-pinned candidates in an offline test environment."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile


HERE = Path(__file__).resolve().parent
STALE_ROW = "('0.{}1234'.format('0' * 299), 3, '1.234e-300')"


def sha(data):
    return hashlib.sha256(data).hexdigest()


def checked_file(path, digest):
    if sha(path.read_bytes()) != digest:
        raise ValueError(f"hash mismatch for {path.name}")
    return path


def run(python, script, *args, cwd):
    result = subprocess.run(
        [python, "-B", "-s", HERE / script, *args], cwd=cwd, timeout=120,
        env={**os.environ, "TZ": "UTC", "PYTHONHASHSEED": "0"}, capture_output=True, text=True,
    )
    if result.returncode:
        raise RuntimeError(f"{script}: {result.stderr[-2000:]}")
    return json.loads(result.stdout)


def measure(python, case, source, tests, pin, cwd):
    basic = run(python, "observe.py", case, source, cwd=cwd)
    prop = run(python, "properties.py", case, source, cwd=cwd)
    if prop["total"] != pin["properties"] or not 0 <= prop["passed"] <= prop["total"]:
        raise ValueError("incomplete property run")

    def suite():
        result = run(python, "suite.py", source, tests, pin["suite"], cwd=cwd)
        names = result["methods"]
        if len(names) != pin["methods"] or sha(("\n".join(names) + "\n").encode()) != pin["methodsSha256"]:
            raise ValueError("original test selection changed")
        return result["passed"]

    raw = corrected = suite()
    if case == "11206":
        test = tests / "utils_tests/test_numberformat.py"
        original = test.read_bytes()
        if original.count(STALE_ROW.encode()) != 1:
            raise ValueError("stale decimal assertion changed")
        replacement = STALE_ROW.replace("1.234e-300", "0.000")
        try:
            test.write_bytes(original.replace(STALE_ROW.encode(), replacement.encode()))
            corrected = suite()
        finally:
            test.write_bytes(original)
    return {**basic, "propertiesPassed": prop["passed"], "originalSuite": raw, "correctedSuite": corrected}


def replay(folder, python39, python311):
    pins = json.loads((HERE / "inputs.json").read_bytes())
    results = {}
    for issue, pin in pins.items():
        case = issue.split("-")[-1]
        python = python311 if case == "16485" else python39
        archive = checked_file(folder / (issue + ".tar.gz"), pin["source"])
        with tempfile.TemporaryDirectory() as work:
            work = Path(work)
            prefix = "django-" + pin["base"]
            with tarfile.open(archive) as tar:
                selected = (m for m in tar if m.name.startswith((prefix + "/django/", prefix + "/tests/")))
                tar.extractall(work, members=selected, filter="data")
            parent = work / prefix
            tests = parent / "tests"
            baseline = measure(python, case, parent, tests, pin, work)
            if (any(baseline[g] != pin["probes"][g] for g in ("target", "control"))
                    or not baseline["originalSuite"]):
                raise ValueError(f"parent controls changed for {issue}")
            results[issue] = {}
            for model, digest in pin["patches"].items():
                patch = checked_file(folder / f"{issue}.{model}.diff", digest)
                with tempfile.TemporaryDirectory(dir=work) as candidate:
                    candidate = Path(candidate)
                    shutil.copytree(parent / "django", candidate / "django")
                    subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", patch],
                                   cwd=candidate, check=True, env={**os.environ, "GIT_CEILING_DIRECTORIES": str(work)})
                    results[issue][model] = {"patchSha256": digest, **measure(python, case, candidate, tests, pin, work)}
            print(f"verified {issue}", file=sys.stderr, flush=True)
    return results


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folder", type=Path)
    parser.add_argument("--python39", default="python3.9")
    parser.add_argument("--python311", default="python3.11")
    args = parser.parse_args()
    print(json.dumps(replay(args.folder.resolve(), args.python39, args.python311), indent=2))
