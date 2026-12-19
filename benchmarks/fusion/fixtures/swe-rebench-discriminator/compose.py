"""Transfer one second-stage revision onto a first-stage candidate using Git's three-way merge."""
import argparse
import difflib
import hashlib
import json
from pathlib import Path
import subprocess

FILES = ("src/datamodel_code_generator/parser/base.py", "src/datamodel_code_generator/parser/jsonschema.py")


def compose(ours, base, theirs):
    conflicts = []
    result = {}
    digest = hashlib.sha256()
    for filename in FILES:
        sources = [str(root / filename) for root in (ours, base, theirs)]
        merged = subprocess.run(["git", "merge-file", "-p", *sources], capture_output=True)
        if merged.returncode < 0 or merged.returncode > 127:
            raise RuntimeError(merged.stderr.decode(errors="replace"))
        if merged.returncode:
            conflicts.append(filename)
            continue
        result[filename] = merged.stdout
        digest.update(filename.encode() + b"\0" + hashlib.sha256(merged.stdout).digest())
    if conflicts:
        return {"conflicts": conflicts, "patch": ""}
    patch = []
    for filename, after in result.items():
        before = (ours / filename).read_bytes().splitlines(True)
        patch.extend(difflib.diff_bytes(difflib.unified_diff, before, after.splitlines(True),
                                       fromfile=("a/" + filename).encode(), tofile=("b/" + filename).encode()))
    return {"conflicts": [], "digest": digest.hexdigest(), "patch": b"".join(patch).decode()}


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("ours", type=Path, help="first-stage candidate checkout")
    parser.add_argument("base", type=Path, help="handoff/directA checkout")
    parser.add_argument("theirs", type=Path, help="second-stage candidate checkout")
    args = parser.parse_args()
    print(json.dumps(compose(args.ours, args.base, args.theirs)))
