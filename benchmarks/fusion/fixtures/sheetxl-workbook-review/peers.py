"""Freeze a choice between complete submitted workbooks, with no reference access."""

import argparse
import json
from concurrent.futures import ThreadPoolExecutor
from contextlib import ExitStack, closing
from decimal import Decimal
from pathlib import Path

from audit import Verified, digest
from packets import SEAL
from source import get_task, inventory, source_file
from workbook import Workbook, targets

SOURCES = {
    "grid": (
        "GRID-is/spreadsheetbench-results",
        "713f6462763bcb940c748c834ae7a536d19d50e6",
        "verified_400/submission/outputs/",
    ),
    "leni": (
        "arnabdastidar/leni-spreadsheetbench-submission",
        "e1bd43ea9a49e9ec8ba4db547e8fbe1c2c30e6f5",
        "outputs/",
    ),
}
AUTHORS = ("sheetxl", "grid", "leni")
FIXTURE = Path(__file__).resolve().parent


def cases():
    raw = (FIXTURE / "observations.jsonl").read_bytes()
    assert digest(raw) == SEAL
    return [r for r in map(json.loads, raw.splitlines()) if "exclude" not in r]


def sources(cache, cohort, authors=("grid", "leni")):
    archives = {}
    for author in authors:
        repo, revision, prefix = SOURCES[author]
        tree = inventory(cache, repo, revision)
        names = {}
        for name in tree:
            if not name.startswith(prefix) or not name.endswith(".xlsx"):
                continue
            filename = name.removeprefix(prefix)
            task = (
                filename.removesuffix("-output.xlsx")
                if author == "grid"
                else filename.split("__", 1)[0]
            )
            assert task not in names
            names[task] = name
        assert len(names) == 400
        archives[author] = (
            tree,
            names,
            f"https://raw.githubusercontent.com/{repo}/{revision}/",
        )
    tree = inventory(cache)
    paths = {}
    downloads = {}
    for row in cohort:
        task = row["id"]
        _, original = get_task(cache, tree, task)
        paths[task] = {"sheetxl": original}
        for author, (objects, names, raw) in archives.items():
            name = names[task]
            sha = objects[name]["sha"]
            downloads.setdefault(sha, (objects, name, raw))
            paths[task][author] = cache / ("out-" + sha + ".xlsx")

    def qualify(item):
        objects, name, raw = item
        source_file(cache, objects, name, "out", ".xlsx", raw)

    with ThreadPoolExecutor(max_workers=6) as pool:
        for _ in pool.map(qualify, downloads.values()):
            pass
    return paths


def cell_value(cell):
    if cell.blank:
        return ("blank", None)
    # Decimal equality handles equivalent numeric XML spellings. Never coerce strings or booleans.
    if cell.kind == "n" and not isinstance(cell.value, Decimal):
        raise ValueError("invalid_numeric_value")
    return (cell.kind, cell.value)


def select(vectors):
    return (
        "grid"
        if vectors["grid"] == vectors["leni"] and vectors["grid"] != vectors["sheetxl"]
        else "sheetxl"
    )


def observe(cache):
    cohort = cases()
    paths = sources(cache, cohort)
    verified = Verified(cache)
    result = []
    try:
        for row in cohort:
            task = row["id"]
            data = {a: p.read_bytes() for a, p in paths[task].items()}
            item = {
                "id": task,
                "files": {a: digest(blob) for a, blob in data.items()},
                "selected": "sheetxl",
            }
            assert item["files"]["sheetxl"] == row["output"]
            initial = verified.book(task, "init")
            assert digest(initial) == row["input"]
            with ExitStack() as stack:
                a = stack.enter_context(closing(Workbook(initial)))
                books = {
                    n: stack.enter_context(closing(Workbook(d)))
                    for n, d in data.items()
                }
                spec = verified.rows[task]["answer_position"].strip()
                try:
                    coords = targets(spec, a.sheets, books["sheetxl"].sheets)
                    assert len(coords) == row["count"]
                    for w in books.values():
                        assert targets(spec, a.sheets, w.sheets) == coords
                    states = {
                        n: [cell_value(w.cell(*c)) for c in coords]
                        for n, w in books.items()
                    }
                except ValueError as exc:
                    if str(exc) not in (
                        "ambiguous_default_sheet",
                        "missing_target_sheet",
                        "invalid_numeric_value",
                    ):
                        raise
                    item["exclude"] = str(exc)
                else:
                    item["equal"] = {
                        left + "_" + right: states[left] == states[right]
                        for left, right in [
                            ("sheetxl", "grid"),
                            ("sheetxl", "leni"),
                            ("grid", "leni"),
                        ]
                    }
                    item["selected"] = select(states)
            result.append(item)
    finally:
        verified.tar.close()
    return result


def encode(rows):
    return "".join(json.dumps(r, separators=(",", ":")) + "\n" for r in rows).encode()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("cache", type=Path)
    p.add_argument("output", type=Path)
    a = p.parse_args()
    predictions = observe(a.cache)
    raw = encode(predictions)
    with a.output.open("xb") as f:
        f.write(raw)
    print(
        len(predictions),
        "selected",
        sum(r["selected"] == "grid" for r in predictions),
        "excluded",
        sum("exclude" in r for r in predictions),
        "seal",
        digest(raw),
    )
