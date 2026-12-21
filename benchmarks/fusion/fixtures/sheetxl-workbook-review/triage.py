"""Select already-delivered sheet-level artifacts for review without a reference workbook."""

import argparse
import json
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


def compare_returns(initial, original, peer, spec):
    """Compare typed, cached values in the complete target and return locations only."""
    try:
        coords = targets(spec, initial.sheets, original.sheets)
        assert targets(spec, initial.sheets, peer.sheets) == coords
        different = [
            pos
            for pos in coords
            if cell_value(original.cell(*pos)) != cell_value(peer.cell(*pos))
        ]
    except ValueError as exc:
        if str(exc) not in RANGE_ERRORS:
            raise
        return {"status": "unavailable", "reason": str(exc)}
    return {
        "status": "review" if different else "agree",
        "checked": len(coords),
        "different": len(different),
        "first_differences": [{"sheet": s, "cell": c} for s, c in different[:8]],
    }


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
                result = compare_returns(a, b, c, case["answer_position"].strip())
                if result["status"] == "unavailable":
                    item["exclude"] = result["reason"]
                else:
                    item.update(
                        count=result["checked"],
                        different=result["different"],
                        review=result["status"] == "review",
                    )
            rows.append(item)
    finally:
        verified.tar.close()
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    sub = parser.add_subparsers(dest="mode", required=True)
    compare = sub.add_parser(
        "compare",
        help="Inspect two returned local workbooks against the caller's target",
    )
    for arg in ("initial", "original", "peer"):
        compare.add_argument(arg, type=Path)
    compare.add_argument("target")
    acquire = sub.add_parser(
        "observe", help="Rebuild the 124-task benchmark prediction file"
    )
    acquire.add_argument("cache", type=Path)
    acquire.add_argument("output", type=Path)
    args = parser.parse_args()
    if args.mode == "compare":
        with (
            closing(Workbook(args.initial.read_bytes())) as a,
            closing(Workbook(args.original.read_bytes())) as b,
            closing(Workbook(args.peer.read_bytes())) as c,
        ):
            print(json.dumps(compare_returns(a, b, c, args.target), indent=2))
        raise SystemExit(0)
    cache, output = args.cache, args.output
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
