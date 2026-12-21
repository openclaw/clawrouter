"""Score complete selected workbooks after validating the frozen source-only decisions."""

import argparse
import json
import runpy
from collections import Counter
from contextlib import closing, redirect_stdout
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory

from audit import Verified, digest
from openpyxl import load_workbook
from peers import AUTHORS, FIXTURE, cases, encode, observe, sources
from regrade import GRADER
from workbook import Workbook, targets


def canonical(official, reference, path, coords):
    with closing(load_workbook(path, data_only=True)) as book:
        return all(
            s in reference.sheetnames
            and s in book.sheetnames
            and official["compare_cell_value"](reference[s][c].value, book[s][c].value)
            for s, c in coords
        )


def measure(cache, grader, decisions, seal):
    assert digest(grader.read_bytes()) == GRADER
    raw = decisions.read_bytes()
    assert digest(raw) == seal and encode(observe(cache)) == raw
    chosen = [json.loads(line) for line in raw.splitlines()]
    source = Verified(cache)
    official = runpy.run_path(str(grader))
    files = sources(cache, cases())
    base = {
        r["id"]: r["replay"]
        for r in map(json.loads, (FIXTURE / "regrades.jsonl").read_text().splitlines())
    }
    try:
        with TemporaryDirectory(dir=cache) as working:
            gold = Path(working) / "reference.xlsx"
            for choice in chosen:
                task = choice["id"]
                row = source.rows[task]
                expected = source.book(task, "golden")
                gold.write_bytes(expected)
                strict, normalized, exceptions = {}, {}, {}
                with closing(
                    load_workbook(BytesIO(expected), data_only=True)
                ) as reference:
                    # Resolve omitted sheet names from the workbook supplied to the author.
                    with closing(Workbook(source.book(task, "init"))) as initial:
                        coords = targets(
                            row["answer_position"].strip(),
                            initial.sheets,
                            initial.sheets,
                        )
                    for author, path in files[task].items():
                        assert digest(path.read_bytes()) == choice["files"][author]
                        try:
                            with redirect_stdout(StringIO()):
                                strict[author], _ = official["compare_workbooks"](
                                    str(gold),
                                    str(path),
                                    row["instruction_type"],
                                    row["answer_position"],
                                )
                        except (
                            AttributeError,
                            ValueError,
                            KeyError,
                            IndexError,
                        ) as exc:
                            strict[author] = False
                            exceptions[author] = type(exc).__name__
                        normalized[author] = canonical(
                            official, reference, path, coords
                        )
                assert strict["sheetxl"] == base[task]
                yield {
                    "id": task,
                    "selected": choice["selected"],
                    "strict": strict,
                    "canonical": normalized,
                    **({"exceptions": exceptions} if exceptions else {}),
                }
    finally:
        source.tar.close()


def report(rows):
    def summarize(sample, metric):
        counts = Counter()
        for row in sample:
            scores = row[metric]
            selected = scores[row["selected"]]
            for author in AUTHORS:
                counts[author] += scores[author]
            counts["selected"] += selected
            counts["oracle"] += any(scores.values())
            counts["rescue"] += selected and not scores["sheetxl"]
            counts["harm"] += scores["sheetxl"] and not selected
            counts["switch"] += row["selected"] != "sheetxl"
        return {"n": len(sample), **counts}

    return {
        metric: {
            name: summarize(subset, metric)
            for name, subset in [
                ("all", rows),
                *[
                    (
                        str(bit),
                        [
                            r
                            for r in rows
                            if int(digest(r["id"].encode())[:2], 16) % 2 == bit
                        ],
                    )
                    for bit in (0, 1)
                ],
            ]
        }
        for metric in ("strict", "canonical")
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    subs = p.add_subparsers(dest="mode", required=True)
    run = subs.add_parser("grade")
    for k in ("cache", "grader", "decisions", "output"):
        run.add_argument(k, type=Path)
    run.add_argument("seal")
    show = subs.add_parser("report")
    show.add_argument("observations", type=Path)
    a = p.parse_args()
    if a.mode == "grade":
        rows = list(measure(a.cache, a.grader, a.decisions, a.seal))
        with a.output.open("xb") as f:
            f.write(encode(rows))
    else:
        rows = [json.loads(l) for l in a.observations.read_bytes().splitlines()]
    print(json.dumps(report(rows), indent=2))
