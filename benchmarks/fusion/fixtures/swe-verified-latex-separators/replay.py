"""Grade eight pinned programs on a historical SymPy issue and render their outputs."""

import argparse
import hashlib
import importlib.util
import itertools
import json
import os
from pathlib import Path
import random
import subprocess
import sys
import tarfile
import tempfile

HERE = Path(__file__).resolve().parent
SOURCE = "sympy/printing/latex.py"
GROUPS = ("FAIL_TO_PASS", "PASS_TO_PASS")


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def registered(tree, groups):
    sys.path.insert(0, str(tree))
    import sympy

    if Path(sympy.__file__).resolve() != tree / "sympy/__init__.py":
        raise ValueError("wrong SymPy source")
    path = tree / "sympy/printing/tests/test_latex.py"
    spec = importlib.util.spec_from_file_location("historical_tests", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    counts = {}
    for group, names in groups.items():
        passed = 0
        for name in names:
            test = getattr(module, name)
            random.seed(0)
            try:
                test()
            except Exception:
                continue
            passed += 1
        counts[group] = passed
    return counts


def apply(tree, patch):
    subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", "-"],
                   cwd=tree, input=patch, check=True,
                   env={**os.environ, "GIT_CEILING_DIRECTORIES": str(tree.parent)})


def measure(args):
    import pyarrow.parquet as pq
    from policy import block
    from renderer import render

    data = json.loads((HERE / "programs.json").read_bytes())
    inputs = {"archive": args.archive, "parquet": args.parquet, "opus": args.opus, "gpt": args.gpt}
    for key, path in inputs.items():
        if digest(path.read_bytes()) != data["sha256"][key]:
            raise ValueError(f"wrong {key} input")
    row, = pq.read_table(args.parquet, columns=["base_commit", "patch", "test_patch", *GROUPS],
                         filters=[("instance_id", "=", data["issue"])]).to_pylist()
    if row["base_commit"] != data["base"]:
        raise ValueError("wrong parent")
    groups = {g: json.loads(row[g]) if isinstance(row[g], str) else row[g] for g in GROUPS}
    if args.menu:
        choices = itertools.product(("literal", "word", "pad"), ("same", "blank", "spacecmd", "dot"))
        replacements = {f"{ordinary}/{numeric}": block(ordinary, numeric) for ordinary, numeric in choices}
        arms = replacements
    else:
        replacements = dict(data["replacement"])
        for arm, choice in data["policy_choices"].items():
            replacements[arm] = block(**choice)
        arms = data["source_sha256"]

    results = {}
    for arm in arms:
        with tempfile.TemporaryDirectory() as temp:
            with tarfile.open(args.archive) as archive:
                archive.extractall(temp, filter="data")
            tree = Path(temp) / ("sympy-" + data["base"])
            file = tree / SOURCE
            if arm in ("opus", "gpt"):
                apply(tree, inputs[arm].read_bytes())
            elif arm == "reference":
                apply(tree, row["patch"].encode())
            elif arm != "parent":
                text = file.read_text()
                if text.count(data["old"]) != 1:
                    raise ValueError("unexpected edit anchor")
                file.write_text(text.replace(data["old"], replacements[arm]))
            if arm in data["source_sha256"] and digest(file.read_bytes()) != data["source_sha256"][arm]:
                raise ValueError(f"wrong {arm} source")
            apply(tree, row["test_patch"].encode())
            env = {**os.environ, "PYTHONHASHSEED": "0"}
            def child(script, mode, stdin=None):
                result = subprocess.run([args.python, "-B", HERE / script, mode, tree],
                                        input=stdin, env=env, check=True, capture_output=True, timeout=600)
                return json.loads(result.stdout)
            counts = child("replay.py", "registered", json.dumps(groups).encode())
            layouts = render(child("renderer.py", "emit"))
            if args.menu:
                results[arm] = [counts["FAIL_TO_PASS"], counts["PASS_TO_PASS"],
                                sum(passed for passed, total in layouts.values())]
            else:
                results[arm] = {"registered": counts, "rendered": layouts}
    return results


if __name__ == "__main__":
    if len(sys.argv) == 3 and sys.argv[1] == "registered":
        result = registered(Path(sys.argv[2]).resolve(), json.load(sys.stdin))
    else:
        parser = argparse.ArgumentParser(description=__doc__)
        parser.add_argument("--menu", action="store_true", help="replay all twelve policies after selection")
        for name in ("archive", "parquet", "opus", "gpt"):
            parser.add_argument("--" + name, type=Path, required=True)
        parser.add_argument("--python", required=True, help="Python 3.9.6 with mpmath 1.3.0")
        result = measure(parser.parse_args())
    print(json.dumps(result, ensure_ascii=False, sort_keys=True, indent=2))
