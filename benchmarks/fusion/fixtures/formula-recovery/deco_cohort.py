"""Screen a pinned sample of DECO spreadsheets and seal three-example miss packets."""

import argparse
import json
import zipfile
from collections import Counter
from hashlib import sha256
from pathlib import Path, PurePosixPath

from deferred_cohort import save_dispatch
from score import COHORTS
from source import source_file
from transfer import screen, signatures

REV = "39d72ec07f40dd01065f936eee7e6dce24d0c5f6"
BLOB = "d0f2df5c5c9bda71567e08dddf6e40338d6dc581"
ARCHIVE = "annotated_files/annotated.zip"


def sample(cache):
    tree = {ARCHIVE: {"sha": BLOB, "size": 60591357}}
    path = source_file(
        cache,
        tree,
        ARCHIVE,
        "deco",
        ".zip",
        f"https://raw.githubusercontent.com/ddenron/deco_dataset/{REV}/",
    )
    inputs = {}
    with zipfile.ZipFile(path) as archive:
        candidates = []
        formats = Counter()
        for info in archive.infolist():
            if info.is_dir():
                continue
            member = PurePosixPath(info.filename)
            ext = member.suffix.lower()
            formats[ext] += 1
            if (
                ext != ".xlsx"
                or info.file_size > 1024**2
                or member.name.startswith(("~$", "._"))
                or "__MACOSX" in member.parts
            ):
                continue
            key = sha256(("deco-formula-1/" + info.filename).encode()).hexdigest()
            candidates.append((key, info))
        assert len(candidates) == len({key for key, _ in candidates})
        for key, info in sorted(candidates, key=lambda kv: kv[0])[:192]:
            inputs["deco-" + key] = archive.read(info)
    print(
        "Archive counts:",
        dict(formats),
        "eligible paths:",
        len(candidates),
        "selected:",
        len(inputs),
    )
    return inputs


def prepare(cache, prior):
    cases = []
    for name, path in zip(
        ("pilot", "transfer", "deferred", "calibration"), prior, strict=True
    ):
        raw = path.read_bytes()
        assert sha256(raw).hexdigest() == COHORTS[name]["cohort"]
        cases.extend(json.loads(raw))
    books = {c["source"] for c in cases}
    rows = set().union(*(signatures(c) for c in cases))
    inputs = sample(cache)
    assert {c["id"] for c in cases}.isdisjoint(inputs)
    return screen(inputs, books, rows, limit=24)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("cache", type=Path)
    p.add_argument("destination", type=Path)
    p.add_argument("prior", nargs=4, type=Path, metavar="COHORT")
    a = p.parse_args()
    save_dispatch(a.destination, prepare(a.cache, a.prior))
