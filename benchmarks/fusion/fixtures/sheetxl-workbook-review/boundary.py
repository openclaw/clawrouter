"""Materialize the single predeclared alternative on the pinned headcount workbook."""

import json
import re
import sqlite3
from copy import copy
from datetime import date, timedelta
from io import BytesIO
from pathlib import Path
from zipfile import ZipFile

from audit import Verified, digest, prompt_fields
from source import get_task, inventory
from workbook import Workbook, address

TASK = "59129"
ORIGINAL = "02b3d19e947668448ce9d3c37192cecf1b80d404725ede36fdede0167dc3e70e"
SHEET = "Sheet1"


def snapshot(dates, day, inclusive):
    return sum(
        hire <= day and (term is None or term > day or (inclusive and term == day))
        for hire, term in dates
    )


def sql_snapshots(dates, days):
    # Independent interval join, converting Excel serials to ISO calendar dates.
    def iso(value):
        return (
            (date(1899, 12, 30) + timedelta(days=int(value))).isoformat()
            if value is not None
            else None
        )

    with sqlite3.connect(":memory:") as db:
        db.execute("create table employment(hire text, term text)")
        db.executemany(
            "insert into employment values (?,?)", [(iso(h), iso(t)) for h, t in dates]
        )
        return [
            db.execute(
                "select count(*), count(*) filter (where term is null or term > ?) "
                "from employment where hire <= ? and (term is null or term >= ?)",
                (iso(day),) * 3,
            ).fetchone()
            for day in days
        ]


def replace_value(xml, coordinate, old, new):
    pattern = (
        rb'(<c r="'
        + coordinate.encode()
        + rb'">(?:(?!</c>).)*?<v>)'
        + str(old).encode()
        + rb"(</v></c>)"
    )
    result, count = re.subn(
        pattern, lambda m: m[1] + str(new).encode() + m[2], xml, flags=re.DOTALL
    )
    if count != 1:
        raise ValueError("Unexpected numeric cache at " + coordinate)
    return result


def prepare(cache, dest):
    source = Verified(cache)
    try:
        initial = source.book(TASK, "init")
    finally:
        source.tar.close()
    prompt, path = get_task(cache, inventory(cache), TASK)
    data = path.read_bytes()
    assert digest(data) == ORIGINAL
    before, actor = Workbook(initial), Workbook(data)
    try:
        dates = [
            (
                before.cell(SHEET, "A" + str(i)).value,
                before.cell(SHEET, "B" + str(i)).value,
            )
            for i in range(2, 23)
        ]
        cols = [address(x, 1)[:-1] for x in range(5, 17)]
        days = [before.cell(SHEET, c + "1").value for c in cols]
        paired = [(snapshot(dates, d, True), snapshot(dates, d, False)) for d in days]
        assert paired == sql_snapshots(dates, days)
        sheet_path = actor.paths[SHEET]
        xml = actor.archive.read(sheet_path)
        operator = b"$B$2:$B$22&gt;=E1"
        assert (
            xml.count(operator) == 1
            and actor.cell(SHEET, "E5").formula == "SUM(E2-E3)-E4"
        )
        xml = xml.replace(operator, b"$B$2:$B$22&gt;E1")
        for col, (old, new) in zip(cols, paired, strict=True):
            assert actor.cell(SHEET, col + "2").value == old
            adjustment = int(
                actor.cell(SHEET, col + "3").value + actor.cell(SHEET, col + "4").value
            )
            assert actor.cell(SHEET, col + "5").value == old - adjustment
            if old != new:
                xml = replace_value(xml, col + "2", old, new)
                xml = replace_value(xml, col + "5", old - adjustment, new - adjustment)
        output = BytesIO()
        with ZipFile(output, "w") as book:
            for member in actor.archive.infolist():
                book.writestr(
                    copy(member),
                    xml
                    if member.filename == sheet_path
                    else actor.archive.read(member),
                )
        candidate = output.getvalue()
        decoded = Workbook(candidate)
        try:
            assert [int(decoded.cell(SHEET, c + "2").value) for c in cols] == [
                new for _, new in paired
            ]
            assert set(decoded.archive.namelist()) == set(actor.archive.namelist())
            assert all(
                decoded.archive.read(n) == actor.archive.read(n)
                for n in actor.archive.namelist()
                if n != sheet_path
            )
        finally:
            decoded.close()

        def iso(d):
            return (date(1899, 12, 30) + timedelta(days=int(d))).isoformat()

        packet = {
            "instruction": prompt_fields(prompt)[0],
            "rows": [{"hire": iso(h), "term": iso(t) if t else None} for h, t in dates],
            "monthly_dates": [iso(d) for d in days],
            "choices": [
                {"rule": label, "monthly_headcounts": [p[i] for p in paired]}
                for i, label in enumerate(
                    [
                        "Count through the termination date, then exclude.",
                        "Exclude starting on the termination date.",
                    ]
                )
            ],
        }
        dest.mkdir(mode=0o700, parents=True, exist_ok=True)
        artifacts = {
            "alternative.xlsx": candidate,
            "packet.json": json.dumps(packet, separators=(",", ":")).encode(),
        }
        for name, content in artifacts.items():
            file = dest / name
            if file.exists():
                assert file.read_bytes() == content
            else:
                with file.open("xb") as f:
                    f.write(content)
        print(
            json.dumps(
                {
                    "id": TASK,
                    "original": ORIGINAL,
                    **{k: digest(v) for k, v in artifacts.items()},
                    "months": len(days),
                    "changed": sum(a != b for a, b in paired),
                }
            )
        )
    finally:
        before.close()
        actor.close()


if __name__ == "__main__":
    import sys

    prepare(*(Path(s) for s in sys.argv[1:]))
