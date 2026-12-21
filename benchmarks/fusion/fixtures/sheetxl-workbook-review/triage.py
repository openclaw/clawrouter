"""Select already-delivered sheet-level artifacts for review without a reference workbook."""

import json
import sys
from contextlib import closing
from pathlib import Path

from audit import Verified, digest
from packets import SEAL
from peers import FIXTURE, cell_value, encode, sources
from workbook import Workbook, targets

RANGE_ERRORS = {
    "over_range_limit",
    "unsupported_range",
    "ambiguous_default_sheet",
    "missing_target_sheet",
    "invalid_numeric_value",
}


def cohort():
    data = (FIXTURE / "observations.jsonl").read_bytes()
    assert digest(data) == SEAL
    rows = [
        r
        for r in map(json.loads, data.splitlines())
        if r.get("exclude") == "sheet_level"
    ]
    assert len(rows) == 124
    return rows


def observe(cache):
    cases = cohort()
    paths = sources(cache, cases, authors=("grid",))
    verified = Verified(cache)
    rows = []
    try:
        for r in cases:
            task = r["id"]
            case = verified.rows[task]
            assert case["instruction_type"] == "Sheet-Level Manipulation"
            initial = verified.book(task, "init")
            original = paths[task]["sheetxl"].read_bytes()
            peer = paths[task]["grid"].read_bytes()
            item = {
                "id": task,
                "input": digest(initial),
                "sheetxl": digest(original),
                "grid": digest(peer),
                "review": False,
            }
            with (
                closing(Workbook(initial)) as a,
                closing(Workbook(original)) as b,
                closing(Workbook(peer)) as c,
            ):
                spec = case["answer_position"].strip()
                try:
                    coords = targets(spec, a.sheets, b.sheets)
                    assert targets(spec, a.sheets, c.sheets) == coords
                    differences = sum(
                        cell_value(b.cell(*pos)) != cell_value(c.cell(*pos))
                        for pos in coords
                    )
                    item.update(
                        count=len(coords), different=differences, review=differences > 0
                    )
                except ValueError as exc:
                    if str(exc) not in RANGE_ERRORS:
                        raise
                    item["exclude"] = str(exc)
            rows.append(item)
    finally:
        verified.tar.close()
    return rows


if __name__ == "__main__":
    cache, output = map(Path, sys.argv[1:])
    rows = observe(cache)
    data = encode(rows)
    with output.open("xb") as f:
        f.write(data)
    print(
        "cohort",
        len(rows),
        "qualified",
        sum("exclude" not in r for r in rows),
        "review",
        sum(r["review"] for r in rows),
        "seal",
        digest(data),
    )
