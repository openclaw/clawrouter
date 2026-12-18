"""Build one SWE-bench prediction from a frontier repair or a subset of four donor hunks."""

import argparse
import difflib
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile

HERE = Path(__file__).resolve().parent
ISSUE = "sympy__sympy-13877"
SOURCES = {
    "sympy/matrices/matrices.py": "3711f5b4bcc715aad523b6ca353765358168000ae3d4992df0797e2113c79f31",
    "sympy/core/exprtools.py": "b6bf1fa166d2172a8d5bbb78b91a1fec6153fe899e24f9af238fa1751f907df1",
}


def hunks(lines):
    header, body = [], []
    for line in lines:
        if line.startswith(("diff --git ", "@@ ")):
            if body:
                yield "".join(header + body)
            body = []
            if line.startswith("diff --git "):
                header = []
        if body or line.startswith("@@ "):
            body.append(line)
        else:
            header.append(line)
    if body:
        yield "".join(header + body)


def donor_mix(source, patches, mask):
    parts = [hunk for donor in ("opus", "codex") for hunk in hunks(patches[donor])]
    if len(parts) != 4 or not 0 <= mask < 16:
        raise ValueError("expected a subset of the four archived hunks")
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch)
        originals = {}
        for name, digest in SOURCES.items():
            data = (source / name).read_bytes()
            if hashlib.sha256(data).hexdigest() != digest:
                raise ValueError(f"source differs from the pinned SymPy parent: {name}")
            originals[name] = data.decode().splitlines(keepends=True)
            path = root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_bytes(data)
        for index, hunk in enumerate(parts):
            if mask & (1 << index):
                subprocess.run(["git", "apply", "--no-index", "--whitespace=nowarn", "-"],
                               input=hunk, text=True, cwd=root, check=True)
        changes = []
        for name in sorted(SOURCES):
            after = (root / name).read_text().splitlines(keepends=True)
            changes.extend(difflib.unified_diff(originals[name], after, f"a/{name}", f"b/{name}"))
        return "".join(changes)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("candidate", choices=["opus", "codex", "astra", "sol", *(f"mask-{i}" for i in range(16))])
    parser.add_argument("--source", type=Path, help="original SymPy source tree, required for hunk subsets")
    args = parser.parse_args()
    patches = json.loads((HERE / "patches.json").read_text())
    if args.candidate.startswith("mask-"):
        if args.source is None:
            parser.error("--source is required for a hunk subset")
        patch = donor_mix(args.source, patches, int(args.candidate[5:]))
    else:
        patch = "".join(patches[args.candidate])
    print(json.dumps({"instance_id": ISSUE, "model_name_or_path": f"fusion-{args.candidate}", "model_patch": patch}))


if __name__ == "__main__":
    main()
