"""Grade the seven isort callers, including the actual missing-attribute diagnostics."""

import argparse
import ast
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile

from caller import cases, imports


def same_import_sequence_members(source, result):
    def names(text):
        return sorted(ast.dump(n, include_attributes=False) for n in ast.parse(text).body)
    return names(source) == names(result)


def check_diagnostics(outputs, inputs=None):
    if inputs is None:
        inputs = {name: spec[0] for name, spec in cases().items()}
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        files = {}
        for name, text in outputs.items():
            for module in imports(inputs[name]):
                (root / (module + ".pyi")).write_text("tone: int\n")
            filename = name + ".py"
            (root / filename).write_text(text)
            files[filename] = name
        if files:
            command = [
                sys.executable, "-I", "-m", "mypy", "--no-site-packages", "--config-file=",
                "--no-incremental", "--no-error-summary", "--no-pretty", "--show-error-codes",
                "--explicit-package-bases", "--cache-dir", str(root / "cache"), *files,
            ]
            result = subprocess.run(command, cwd=root, text=True, capture_output=True, timeout=120)
            if result.returncode not in (0, 1) or result.stderr:
                raise RuntimeError(result.stderr or result.stdout)
            diagnostics = {name: [] for name in files.values()}
            for line in result.stdout.splitlines():
                filename, _, message = line.partition(":")
                if filename not in files:
                    raise ValueError(f"unexpected checker output: {line}")
                attr = re.search(r'has no attribute "([^"]+)" +\[attr-defined\]', message)
                diagnostics[files[filename]].append(attr[1] if attr else message.strip())
            return {name: sorted(errors) for name, errors in diagnostics.items()}
        return {}


def verify(source):
    fixture = Path(__file__).resolve().parent
    stdout = subprocess.check_output(
        [sys.executable, "-I", "-B", str(fixture / "caller.py"), str(source.resolve())],
        text=True,
    )
    formatted = json.loads(stdout)
    specs = cases()
    outputs = {}
    for name, (text, _, _, _) in specs.items():
        row = formatted[name]
        if row["checks"]["same_imports"] and same_import_sequence_members(text, row["output"]):
            outputs[name] = row["output"]
        else:
            row["checks"]["same_imports"] = False
            row["checks"]["diagnostics"] = False
    for name, errors in check_diagnostics(outputs).items():
        formatted[name]["checks"]["diagnostics"] = errors == sorted(specs[name][3])
    return {name: sorted(k for k, passed in r["checks"].items() if not passed)
            for name, r in formatted.items()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path, nargs="?")
    parser.add_argument("--unformatted", action="store_true")
    args = parser.parse_args()
    if args.unformatted == bool(args.source):
        parser.error("choose a source checkout or --unformatted")
    result = (check_diagnostics({n: spec[0] for n, spec in cases().items()})
              if args.unformatted else verify(args.source))
    print(json.dumps(result, sort_keys=True, indent=2))
