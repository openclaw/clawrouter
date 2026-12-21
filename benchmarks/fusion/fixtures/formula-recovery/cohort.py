"""Derive value-only packets and separate untouched target rows from pinned input workbooks."""

import argparse
import json
import re
import sys
from collections import defaultdict
from contextlib import closing
from decimal import Decimal
from hashlib import sha256
from io import BytesIO
from pathlib import Path

from openpyxl import load_workbook
from openpyxl.utils import column_index_from_string, get_column_letter

sys.path.insert(
    0, str(Path(__file__).resolve().parent.parent / "sheetxl-workbook-review")
)
sys.path.insert(0, str(Path(__file__).resolve().parents[4] / "scripts"))
from audit import Verified
from fusion_formula_recovery import matches, parse
from workbook import Workbook, xy


def key(*data):
    return sha256(
        json.dumps(
            ["formula-recovery-1", *data], ensure_ascii=True, separators=(",", ":")
        ).encode()
    ).hexdigest()


REF = r"\$?([A-Z]{1,3})([1-9][0-9]*)"
RANGE = re.compile(REF + ":" + REF)
CELL = re.compile(REF)


def row_expression(formula, row):
    if (
        not isinstance(formula, str)
        or not formula.startswith("=")
        or len(formula) > 256
    ):
        return None
    text = formula[1:].upper().replace(" ", "")
    if not re.fullmatch(r"[A-Z0-9$().:+*/,\-]+", text):
        return None

    def expand(m):
        a, y, b, z = m.groups()
        first, last = column_index_from_string(a), column_index_from_string(b)
        if y != z or int(y) != row or not 0 <= last - first <= 5:
            raise ValueError
        return ",".join(get_column_letter(x) + y for x in range(first, last + 1))

    def field(m):
        if int(m[2]) != row:
            raise ValueError
        return m[1]

    try:
        return CELL.sub(field, RANGE.sub(expand, text))
    except ValueError:
        return None


def num(cell):
    return (
        cell is not None
        and cell.kind == "n"
        and isinstance(cell.value, Decimal)
        and cell.value.is_finite()
    )


def book_case(task, data):
    from warnings import catch_warnings, simplefilter

    groups = defaultdict(dict)
    with closing(Workbook(data)) as book:
        with catch_warnings():
            simplefilter("ignore", UserWarning)
            expanded = load_workbook(
                BytesIO(data), read_only=True, data_only=False, keep_links=False
            )
        try:
            for sheet in book.sheets:
                cells = book.sheet(sheet)
                wanted = {
                    coord
                    for coord, c in cells.items()
                    if c.formula is not None and num(c)
                }
                if not wanted:
                    continue
                # Stream shared-formula expansion without parsing unrelated pivot caches.
                worksheet = expanded[sheet]
                worksheet.reset_dimensions()
                coordinates = [xy(coord) for coord in wanted]
                formulas = {
                    c.coordinate: c.value
                    for row in worksheet.iter_rows(
                        max_row=max(y for _, y in coordinates),
                        max_col=max(x for x, _ in coordinates),
                    )
                    for c in row
                    if c.data_type == "f" and c.coordinate in wanted
                }
                for coord, cell in cells.items():
                    if coord not in formulas:
                        continue
                    col, y = xy(coord)
                    fields = {}
                    for x in range(max(1, col - 8), col):
                        name = get_column_letter(x)
                        source = cells.get(name + str(y))
                        if num(source):
                            fields[name] = str(source.value)
                    fields = dict(list(fields.items())[-6:])
                    if not fields:
                        continue
                    formula = formulas[coord]
                    expr = row_expression(formula, y)
                    if not expr or not any(
                        re.search(r"\b" + k + r"\b", expr) for k in fields
                    ):
                        continue
                    row = {"fields": fields, "value": str(cell.value)}
                    if not matches(parse(expr), row):
                        continue
                    ident = (sheet, col, expr, tuple(fields))
                    signature = tuple(Decimal(v) for v in fields.values())
                    groups[ident].setdefault(signature, (y, row))
        finally:
            expanded.close()
    options = []
    for (sheet, col, expr, fields), source in groups.items():
        rows = list(source.values())
        if len(rows) < 5 or len({Decimal(r["value"]) for _, r in rows}) < 3:
            continue
        options.append((key(task, sheet, col, expr, fields), sheet, col, expr, rows))
    if not options:
        return None
    group, sheet, col, expr, rows = min(options, key=lambda x: x[0])
    ordered = sorted(rows, key=lambda yr: key(task, group, yr[0]))
    # No target-row information is sent in the model request.
    samples = [r for _, r in ordered[:3]]
    held = [r for _, r in ordered[3:]]
    return {
        "id": task,
        "source": sha256(data).hexdigest(),
        "group": group,
        "relation": expr,
        "target_column": get_column_letter(col),
        "examples": samples,
        "held": held,
        "positions": [y for y, _ in ordered],
    }


def prepare(cache, limit=32):
    archive = Verified(cache)
    all_cases = []
    seen_books = set()
    seen_packets = set()
    try:
        for task in sorted(archive.rows, key=key):
            data = archive.book(task, "init")
            source = sha256(data).digest()
            if source in seen_books:
                continue
            seen_books.add(source)
            case = book_case(task, data)
            if case is None:
                continue
            signature = key(case["examples"])
            if signature in seen_packets:
                continue
            seen_packets.add(signature)
            all_cases.append(case)
            if len(all_cases) == limit:
                break
    finally:
        archive.tar.close()
    return all_cases


def packet(case):
    return {"examples": case["examples"]}


def encoded(obj):
    return json.dumps(obj, separators=(",", ":"), ensure_ascii=True).encode()


def save(folder, rows):
    folder.mkdir(exist_ok=True, parents=True, mode=0o700)
    for name, obj in [
        ("cohort.json", rows),
        ("visible.json", [{"id": r["id"], "packet": packet(r)} for r in rows]),
    ]:
        dest = folder / name
        raw = encoded(obj)
        if dest.exists():
            assert raw == dest.read_bytes()
        else:
            with dest.open("xb") as f:
                f.write(raw)
        print(name, len(rows), sha256(raw).hexdigest())
    print(
        "relations",
        len({r["relation"] for r in rows}),
        "hidden rows",
        sum(len(r["held"]) for r in rows),
    )


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("cache", type=Path)
    p.add_argument("folder", type=Path)
    a = p.parse_args()
    rows = prepare(a.cache)
    save(a.folder, rows)
