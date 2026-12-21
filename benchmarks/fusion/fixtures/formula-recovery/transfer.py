"""Use only first inputs from the 912 release with task IDs and evidence disjoint from the pilot."""

import argparse
import json
import tarfile
from collections import Counter
from decimal import Decimal
from hashlib import sha256
from pathlib import Path

from cohort import Verified, book_case, key, save

ARCHIVE = "spreadsheetbench_912_v0.1.tar.gz"
SHA = "9cf7228b54f1edcdd4b372eb736774adf29cb4f804c9920229bac6c154833399"
PILOT = "8b4129103516a55526f46f8ff42a71643bb4fc2cdd94fddce87c185d6bd32c65"


def first_inputs(path, excluded_ids):
    with path.open("rb") as stream:
        h = sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
        if h.hexdigest() != SHA:
            raise ValueError("Unexpected 912 archive")
        stream.seek(0)
        inputs = {}
        all_ids = set()
        with tarfile.open(fileobj=stream, mode="r|gz") as archive:
            for m in archive:
                if m.name == "all_data_912_v0.1/dataset.json":
                    all_ids = {str(r["id"]) for r in json.load(archive.extractfile(m))}
                elif m.isfile() and m.name.endswith("_input.xlsx"):
                    parts = m.name.split("/")
                    if len(parts) != 4 or parts[:2] != [
                        "all_data_912_v0.1",
                        "spreadsheet",
                    ]:
                        continue
                    task = parts[2]
                    if task not in excluded_ids and parts[3] == f"1_{task}_input.xlsx":
                        assert task not in inputs
                        inputs[task] = archive.extractfile(m).read()
        assert len(all_ids) == 912 and inputs.keys() == all_ids - excluded_ids
    return inputs


def signatures(case):
    return {
        tuple(Decimal(x) for x in [*r["fields"].values(), r["value"]])
        for r in [*case["examples"], *case["held"]]
    }


def prepare(cache, pilot):
    raw = pilot.read_bytes()
    assert sha256(raw).hexdigest() == PILOT
    pilot_cases = json.loads(raw)
    seen_rows = set().union(*(signatures(c) for c in pilot_cases))
    archive = Verified(cache)
    try:
        inputs = first_inputs(cache / ARCHIVE, set(archive.rows))
        seen_books = {
            sha256(archive.book(task, "init")).hexdigest() for task in archive.rows
        }
    finally:
        archive.tar.close()
    cases = []
    counts = Counter()
    for task in sorted(inputs, key=key):
        data = inputs[task]
        source = sha256(data).hexdigest()
        if source in seen_books:
            counts["duplicate_workbook"] += 1
            continue
        seen_books.add(source)
        case = book_case(task, data)
        if case is None:
            counts["no_eligible_formula"] += 1
            continue
        rows = signatures(case)
        if seen_rows & rows:
            counts["overlapping_numeric_row"] += 1
            continue
        seen_rows.update(rows)
        cases.append(case)
        counts["included"] += 1
        if len(cases) == 24:
            break
    print("disjoint IDs", len(inputs), "screen", dict(counts))
    return cases


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    for arg in ("cache", "pilot", "destination"):
        parser.add_argument(arg, type=Path)
    a = parser.parse_args()
    save(a.destination, prepare(a.cache, a.pilot))
