"""List independent one-hunk rollbacks, or emit a selected candidate to stdout."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile


def read_source(path):
    if not path.is_file():
        raise ValueError(f"expected a regular source file: {path}")
    with path.open("rb") as stream:
        data = stream.read(256 * 1024 + 1)
    if len(data) > 256 * 1024 or b"\0" in data:
        raise ValueError("expected a UTF-8 source file of at most 256 KiB")
    data.decode("utf-8")
    return data


def line_offset(start, count):
    # Git represents an empty range by the line immediately before it.
    return start - 1 if count else start


def rollback_hunks(parent, draft):
    parent_hash = hashlib.sha256(parent).hexdigest()
    draft_hash = hashlib.sha256(draft).hexdigest()
    result = {"parentSha256": parent_hash, "draftSha256": draft_hash, "hunks": []}
    if parent == draft:
        return result

    with tempfile.TemporaryDirectory(prefix="fusion-hunks-") as directory:
        root = Path(directory)
        (root / "parent").write_bytes(parent)
        (root / "draft").write_bytes(draft)
        diff = subprocess.run(
            ["git", "-c", "core.autocrlf=false", "-c", "core.attributesfile=/dev/null",
             "diff", "--no-index", "--no-color", "--no-ext-diff", "--no-textconv",
             "--text", "--diff-algorithm=myers", "--no-indent-heuristic",
             "--inter-hunk-context=0", "--unified=3", "--", "parent", "draft"],
            cwd=root, capture_output=True, check=False,
        )
    if diff.returncode != 1:
        raise ValueError("Git could not compare the two source snapshots")

    header = rb"^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@"
    for old_start, old_count, new_start, new_count in re.findall(header, diff.stdout, re.M):
        coords = [int(old_start), int(old_count or b"1"), int(new_start), int(new_count or b"1")]
        identity = f"{parent_hash}:{draft_hash}:" + ",".join(map(str, coords))
        result["hunks"].append({
            "id": hashlib.sha256(identity.encode("ascii")).hexdigest(),
            "parentStart": coords[0], "parentCount": coords[1],
            "draftStart": coords[2], "draftCount": coords[3],
        })
    if not result["hunks"]:
        raise ValueError("Git returned no text hunks for different source bytes")
    return result


def restored_source(parent, draft, hunks):
    # Split only at LF, as Git does. Preserve CRLF and the final line ending.
    before = re.findall(rb"[^\n]*\n|[^\n]+$", parent)
    after = re.findall(rb"[^\n]*\n|[^\n]+$", draft)
    for hunk in reversed(hunks):
        old = line_offset(hunk["parentStart"], hunk["parentCount"])
        new = line_offset(hunk["draftStart"], hunk["draftCount"])
        after[new:new + hunk["draftCount"]] = before[old:old + hunk["parentCount"]]
    return b"".join(after)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("parent", type=Path, help="original source file")
    parser.add_argument("draft", type=Path, help="complete model-generated source file")
    parser.add_argument("--restore", metavar="ID", help="emit the draft with one listed hunk reverted")
    args = parser.parse_args()
    try:
        parent, draft = read_source(args.parent), read_source(args.draft)
        result = rollback_hunks(parent, draft)
        if restored_source(parent, draft, result["hunks"]) != parent:
            raise ValueError("Git's hunk ranges did not reproduce the original bytes")
        if args.restore is None:
            print(json.dumps(result, indent=2))
            return
        for hunk in result["hunks"]:
            if args.restore == hunk["id"]:
                sys.stdout.buffer.write(restored_source(parent, draft, [hunk]))
                return
        raise ValueError("unknown hunk ID for these source snapshots")
    except (ValueError, OSError) as error:
        parser.error(str(error))


if __name__ == "__main__":
    main()
