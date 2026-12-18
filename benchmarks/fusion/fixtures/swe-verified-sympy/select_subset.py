"""Choose a donor subset using the public determinant example and original matrix tests."""

import argparse
import hashlib
import importlib.util
import inspect
import json
from pathlib import Path
import random
import signal
import subprocess
import sys
import tempfile

ARCHIVE = "dcb24eb6708e855f1458c633fed28cc285686b67b12d870b3dfff13e1c18a4fc"
PARENT = "sympy-1659712001810f5fc563a443949f8e3bb38af4bd"
HERE = Path(__file__).resolve().parent


def check(function):
    random.seed(0)
    signal.alarm(50)
    try:
        function()
        return "passed"
    except Exception as error:
        return type(error).__name__
    finally:
        signal.alarm(0)


def timeout(signum, frame):
    raise TimeoutError("test exceeded 50 seconds")


def observe(source, suite):
    sys.path.insert(0, str(source))
    import sympy
    if Path(sympy.__file__).resolve() != source / "sympy/__init__.py":
        raise ValueError("wrong SymPy installation")
    signal.signal(signal.SIGALRM, timeout)
    if suite == "public":
        a = sympy.symbols("a")

        def determinant(size):
            matrix = sympy.Matrix([[i + a*j for i in range(size)] for j in range(size)])
            expected = -a if size == 2 else 0
            if (matrix.det() - expected).expand() != 0:
                raise AssertionError("wrong expanded determinant")

        return {f"issue-{n}": check(lambda: determinant(n)) for n in range(1, 8)}

    path = source / "sympy/matrices/tests/test_matrices.py"
    spec = importlib.util.spec_from_file_location("case_tests", path)
    tests = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(tests)
    cases = [(name, value) for name, value in vars(tests).items()
             if name.startswith("test_") and inspect.isfunction(value) and value.__module__ == "case_tests"]
    return {name: check(function) for name, function in cases}


def select(archive):
    from prediction import hunks

    if hashlib.sha256(archive.read_bytes()).hexdigest() != ARCHIVE:
        raise ValueError("unexpected source archive")
    patches = json.loads((HERE / "patches.json").read_text())
    parts = [part for donor in ("opus", "codex") for part in hunks(patches[donor])]
    if len(parts) != 4:
        raise ValueError("expected four donor hunks")
    costs = [sum(line.startswith(("+", "-")) and not line.startswith(("+++ ", "--- "))
                 for line in part.splitlines()) for part in parts]
    baseline, eligible, results = set(), [], {}
    for mask in range(16):
        with tempfile.TemporaryDirectory() as work:
            subprocess.run(["tar", "-xzf", str(archive), "-C", work], check=True)
            source = Path(work) / PARENT
            chosen = [i for i in range(len(parts)) if mask & (1 << i)]
            for i in chosen:
                subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", "-"],
                               cwd=source, text=True, input=parts[i], check=True)
            checks = {}
            for suite in ("public", "original"):
                proc = subprocess.run([sys.executable, "-I", "-B", "-Wignore", str(HERE / "select_subset.py"),
                                       "--observe", suite, str(source)], cwd=work, text=True,
                                      capture_output=True, timeout=600)
                if proc.returncode:
                    raise RuntimeError(f"{suite} check failed for mask {mask}: {proc.stderr[-1200:]}")
                checks[suite] = json.loads(proc.stdout)
            passed = {name for name, status in checks["original"].items() if status == "passed"}
            if mask == 0:
                baseline = passed
                if not baseline:
                    raise ValueError("no passing original matrix tests")
            public = sum(status == "passed" for status in checks["public"].values())
            results[mask] = {"public": public, "preserved": len(baseline & passed)}
            if public == 7 and baseline <= passed:
                eligible.append((sum(costs[i] for i in chosen), len(chosen), mask))
    return {"previously_passing": len(baseline), "outcomes": results,
            "eligible": sorted(mask for _, _, mask in eligible),
            "selected": min(eligible)[2] if eligible else None}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("path", type=Path)
    parser.add_argument("--observe", choices=("public", "original"), help=argparse.SUPPRESS)
    args = parser.parse_args()
    result = observe(args.path.resolve(), args.observe) if args.observe else select(args.path.resolve())
    print(json.dumps(result, indent=2))
