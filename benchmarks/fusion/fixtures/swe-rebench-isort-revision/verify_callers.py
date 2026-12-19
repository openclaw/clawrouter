"""Grade the seven isort callers, including the actual missing-attribute diagnostics."""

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


def verify(source):
    fixture = Path(__file__).resolve().parent
    output = subprocess.check_output(
        [sys.executable, "-I", "-B", str(fixture / "caller.py"), str(source.resolve())],
        text=True,
    )
    formatted = json.loads(output)
    specs = cases()
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        files = {}
        for name, (text, _, _, _) in specs.items():
            for module in imports(text):
                (root / (module + ".pyi")).write_text("tone: int\n")
            row = formatted[name]
            if not row["checks"]["same_imports"] or not same_import_sequence_members(text, row["output"]):
                row["checks"]["same_imports"] = False
                row["checks"]["diagnostics"] = False
                continue
            filename = name + ".py"
            (root / filename).write_text(row["output"])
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
            for name, errors in diagnostics.items():
                formatted[name]["checks"]["diagnostics"] = sorted(errors) == sorted(specs[name][3])
    return {name: sorted(k for k, passed in r["checks"].items() if not passed)
            for name, r in formatted.items()}


if __name__ == "__main__":
    print(json.dumps(verify(Path(sys.argv[1])), sort_keys=True, indent=2))
