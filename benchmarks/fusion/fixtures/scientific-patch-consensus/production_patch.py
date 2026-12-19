"""Fingerprint conservative, comparable edits to scientific Python modules."""

import hashlib
import json
import re
from pathlib import PurePosixPath


FILE = re.compile(r"diff --git a/([A-Za-z0-9_./-]+) b/\1")
INDEX = re.compile(r"index [0-9a-f]+\.\.[0-9a-f]+(?: (100644|100755))?")
HUNK = re.compile(r"@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(?: .*)?")


def parse_block(lines):
    header = FILE.fullmatch(lines[0])
    if not header:
        return None
    path = header[1]
    chunks = iter(lines[1:])
    line = next(chunks, None)
    index = INDEX.fullmatch(line or "")
    mode = None
    if index:
        mode = index[1]
        line = next(chunks, None)
    if line != "--- a/" + path or next(chunks, None) != "+++ b/" + path:
        return None
    hunks = []
    old_left = new_left = 0
    changed = False
    for line in chunks:
        hunk = HUNK.fullmatch(line)
        if hunk:
            if old_left or new_left:
                return None
            old_left, new_left = int(hunk[2] or "1"), int(hunk[4] or "1")
            hunks.append([[int(hunk[1]), old_left, int(hunk[3]), new_left], []])
        elif hunks and line[:1] in (" ", "+", "-"):
            old_left -= int(line[0] != "+")
            new_left -= int(line[0] != "-")
            if min(old_left, new_left) < 0:
                return None
            changed |= line[0] != " "
            hunks[-1][1].append(line)
        elif hunks and hunks[-1][1] and line == r"\ No newline at end of file":
            hunks[-1][1].append(line)
        else:
            return None
    if old_left or new_left or not changed:
        return None
    return path, [mode, hunks]


def signature(patch, package):
    if not patch or "\r" in patch or not patch.startswith("diff --git "):
        return ""
    blocks = re.split(r"\n(?=diff --git )", patch.removesuffix("\n"))
    seen = set()
    production = {}
    for block in blocks:
        parsed = parse_block(block.split("\n"))
        if parsed is None:
            return ""
        name, content = parsed
        path = PurePosixPath(name)
        if name in seen or path.is_absolute() or ".." in path.parts or str(path) != name:
            return ""
        seen.add(name)
        if "tests" in path.parts or path.name == "conftest.py" or path.name.startswith("test_"):
            continue
        if path.parts[0] != package or path.suffix != ".py":
            return ""
        production[name] = content
    if not production:
        return ""
    encoded = json.dumps(production, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()
