"""Read visible XLSX values and formula caches without opening Excel or running formulas."""

import posixpath
import re
import xml.etree.ElementTree as ET
from dataclasses import dataclass
from decimal import Decimal, InvalidOperation
from io import BytesIO
from zipfile import ZipFile

X = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
R = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
A1 = re.compile(r"^\$?([A-Za-z]{1,3})\$?([1-9][0-9]{0,6})$")


def xy(address):
    match = A1.fullmatch(address)
    if not match:
        raise ValueError("unsupported_range")
    col = 0
    for ch in match[1].upper():
        col = col * 26 + ord(ch) - 64
    row = int(match[2])
    if col > 16384 or row > 1048576:
        raise ValueError("unsupported_range")
    return col, row


def address(x, y):
    chars = ""
    while x:
        x, rem = divmod(x - 1, 26)
        chars = chr(rem + 65) + chars
    return chars + str(y)


def targets(spec, old_sheets, new_sheets, limit=4096):
    cells = set()
    for token in spec.split(","):
        sheet, sep, rect = token.strip().rpartition("!")
        if not sep:
            if old_sheets[0] != new_sheets[0]:
                raise ValueError("ambiguous_default_sheet")
            sheet = old_sheets[0]
        else:
            sheet = sheet.strip()
            sheet = sheet.strip("'").replace("''", "'")
        if sheet not in new_sheets:
            raise ValueError("missing_target_sheet")
        edges = rect.strip().split(":")
        if len(edges) > 2:
            raise ValueError("unsupported_range")
        x0, y0 = xy(edges[0])
        x1, y1 = xy(edges[-1])
        if x1 < x0 or y1 < y0:
            raise ValueError("unsupported_range")
        if (x1 - x0 + 1) * (y1 - y0 + 1) > limit:
            raise ValueError("over_range_limit")
        cells.update(
            (sheet, address(x, y)) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)
        )
        if len(cells) > limit:
            raise ValueError("over_range_limit")
    return sorted(cells, key=lambda c: (c[0], xy(c[1])[1], xy(c[1])[0]))


def rich_text(element):
    if element is None:
        return ""
    return "".join(
        t.text or ""
        for t in [*element.findall(X + "t"), *element.findall(X + "r/" + X + "t")]
    )


@dataclass(frozen=True)
class Cell:
    kind: str = "blank"
    value: object = None
    formula: str | None = None

    @property
    def blank(self):
        return self.value is None or self.value == ""


EMPTY = Cell()


class Workbook:
    def __init__(self, data):
        self.archive = ZipFile(BytesIO(data))
        book = ET.fromstring(self.archive.read("xl/workbook.xml"))
        rels = ET.fromstring(self.archive.read("xl/_rels/workbook.xml.rels"))
        paths = {
            r.get("Id"): posixpath.normpath(
                posixpath.join("xl", r.get("Target"))
            ).lstrip("/")
            for r in rels
            if r.get("TargetMode") != "External"
        }
        self.paths = {
            s.get("name"): paths[s.get(R + "id")]
            for s in book.findall(X + "sheets/" + X + "sheet")
        }
        self.sheets = list(self.paths)
        self.loaded = {}
        shared_path = next(
            (
                paths[r.get("Id")]
                for r in rels
                if r.get("Type", "").endswith("/sharedStrings")
            ),
            None,
        )
        self.strings = (
            []
            if shared_path is None
            else [
                rich_text(v)
                for v in ET.fromstring(self.archive.read(shared_path)).findall(X + "si")
            ]
        )

    def sheet(self, name):
        if name not in self.loaded:
            root = ET.fromstring(self.archive.read(self.paths[name]))
            entries = {}
            for cell in root.iterfind(X + "sheetData/" + X + "row/" + X + "c"):
                coord = cell.get("r")
                kind = cell.get("t", "n")
                raw = cell.findtext(X + "v")
                f = cell.find(X + "f")
                formula = None if f is None else f.text or ""
                if kind == "inlineStr":
                    value = rich_text(cell.find(X + "is"))
                    kind = "text"
                elif kind == "s":
                    value = self.strings[int(raw)] if raw not in (None, "") else None
                    kind = "text"
                elif kind == "n" and raw not in (None, ""):
                    try:
                        value = Decimal(raw)
                    except InvalidOperation:
                        value = raw
                else:
                    value = raw
                    if kind == "str":
                        kind = "text"
                if (value is None or value == "") and formula is None:
                    continue
                entries[coord] = Cell(kind, value, formula)
            self.loaded[name] = entries
        return self.loaded[name]

    def cell(self, sheet, coord):
        return self.sheet(sheet).get(coord, EMPTY) if sheet in self.paths else EMPTY

    def close(self):
        self.archive.close()
