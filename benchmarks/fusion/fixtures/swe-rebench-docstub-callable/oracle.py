"""Independently check bounded annotation proposals; expressions are never evaluated."""

import ast
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

PRELUDE = (
    "from collections.abc import Callable, Iterable, Iterator, Sequence, Mapping, Collection, Set\n"
    "import collections.abc\nimport typing\nfrom typing import Any, Optional, Union, List, Dict, Tuple, Concatenate, ParamSpec\n"
    "from wsgiref.types import WSGIEnvironment, StartResponse\nP = ParamSpec('P')\n"
)
BUILTINS = {
    "float",
    "int",
    "str",
    "bool",
    "bytes",
    "complex",
    "list",
    "set",
    "dict",
    "tuple",
    "frozenset",
    "type",
    "object",
}
KNOWN = set(re.findall(r"\b[A-Z][A-Za-z]*\b", PRELUDE)) | BUILTINS
ALLOWED = (
    ast.Expression,
    ast.Subscript,
    ast.Name,
    ast.Load,
    ast.List,
    ast.Tuple,
    ast.Constant,
    ast.BinOp,
    ast.BitOr,
    ast.Attribute,
)


def structure(text):
    if (
        not isinstance(text, str)
        or not 0 < len(text) <= 200
        or not re.fullmatch(r"[A-Za-z0-9_., |\[\]]+", text)
        or "__" in text
    ):
        return None
    try:
        expr = ast.parse(text, mode="eval")
    except (ValueError, SyntaxError):
        return None
    nodes = list(ast.walk(expr))
    if len(nodes) > 80 or any(not isinstance(n, ALLOWED) for n in nodes):
        return None
    if any(
        isinstance(n, ast.Constant) and n.value is not None and n.value is not Ellipsis
        for n in nodes
    ):
        return None
    attrs = [ast.unparse(n) for n in nodes if isinstance(n, ast.Attribute)]
    if any(
        a != "collections.abc"
        and not re.fullmatch(r"(?:typing|collections\.abc)\.[A-Z][A-Za-z0-9]*", a)
        for a in attrs
    ):
        return None
    names = {n.id for n in nodes if isinstance(n, ast.Name)}
    extra = names - KNOWN - {"typing", "collections"}
    if any(
        not re.fullmatch(r"[A-Z][A-Za-z0-9]{0,35}", s) or s.startswith("Probe")
        for s in extra
    ):
        return None
    return expr, extra


def labels(expressions):
    valid = {s: structure(s) for s in dict.fromkeys(expressions)}
    admitted = [s for s in valid if valid[s] is not None]
    result = dict.fromkeys(valid)
    if not admitted:
        return result
    extras = sorted(set().union(*(valid[s][1] for s in admitted)))
    lines = PRELUDE.splitlines() + [f"class {s}: pass" for s in extras]
    mapping = {}
    for i, s in enumerate(admitted):
        lines.append(f"type Probe{i} = {s}")
        mapping[len(lines)] = s
        result[s] = True
    with tempfile.TemporaryDirectory() as tmp:
        p = Path(tmp)
        (p / "probe.py").write_text("\n".join(lines) + "\n")
        r = subprocess.run(
            [
                sys.executable,
                "-I",
                "-B",
                "-m",
                "mypy",
                "--config-file=/dev/null",
                "--python-version=3.12",
                "--no-incremental",
                "--cache-dir=/dev/null",
                "--no-error-summary",
                "--no-pretty",
                "--no-color-output",
                "probe.py",
            ],
            cwd=p,
            text=True,
            capture_output=True,
            check=False,
            timeout=90,
        )
        if r.returncode not in (0, 1):
            raise RuntimeError(r.stderr[-400:])
        bad = 0
        for line in r.stdout.splitlines():
            match = re.fullmatch(r"probe\.py:(\d+)(?::\d+)?: error: .*", line)
            if match and int(match[1]) in mapping:
                result[mapping[int(match[1])]] = False
                bad += 1
            elif line and ": note:" not in line:
                raise RuntimeError(f"unexpected checker output: {line[:180]}")
        if (r.returncode == 1) != (bad > 0):
            raise RuntimeError("unclassified checker result")
    return result


def symbols(text):
    class Collect(ast.NodeVisitor):
        def __init__(self):
            self.leaves = set()

        def visit_Attribute(self, node):
            self.leaves.add(ast.unparse(node))

        def visit_Name(self, node):
            self.leaves.add(node.id)

    c = Collect()
    c.visit(ast.parse(text, mode="eval"))
    return sorted(c.leaves)


def canonical(text, renames=None):
    class Normalize(ast.NodeTransformer):
        def rename(self, node):
            s = ast.unparse(node)
            return (
                ast.parse(renames[s], mode="eval").body
                if renames and s in renames
                else node
            )

        visit_Name = rename
        visit_Attribute = rename

    return ast.dump(
        Normalize().visit(ast.parse(text, mode="eval")), include_attributes=False
    )


if __name__ == "__main__":
    print(json.dumps(labels(json.loads(Path(sys.argv[1]).read_bytes()))))
