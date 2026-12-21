"""Check whether archived grades reproduce on the exact public workbooks and ranges."""

import argparse
import json
import runpy
from contextlib import redirect_stdout
from io import BytesIO, StringIO
from pathlib import Path
from tempfile import TemporaryDirectory

from audit import Verified, digest
from openpyxl import load_workbook
from packets import SEAL
from source import PREFIX, get_task, inventory, source_file

GRADER = "4ae77cee8df01d1f34684fceab972810d696886533d33be2e89373de6b4d3de3"


def replay(cache, grader, public):
    assert digest(grader.read_bytes()) == GRADER
    assert digest((public / "observations.jsonl").read_bytes()) == SEAL
    official = runpy.run_path(str(grader))
    rows = [
        json.loads(s) for s in (public / "observations.jsonl").read_text().splitlines()
    ]
    reviews = {
        r["id"]: r
        for r in json.loads((public / "review-decisions.json").read_bytes())["rows"]
    }
    tree, source = inventory(cache), Verified(cache)
    published = json.loads(
        source_file(
            cache, tree, PREFIX + "eval_single_sheetxl.json", "grade", ".json"
        ).read_bytes()
    )
    labels = {str(r["id"]): bool(r["hard_restriction"]) for r in published}
    out = []
    try:
        with TemporaryDirectory(dir=cache) as working:
            gold = Path(working) / "reference.xlsx"
            for observed in rows:
                if "exclude" in observed:
                    continue
                task = observed["id"]
                row = source.rows[task]
                expected = source.book(task, "golden")
                gold.write_bytes(expected)
                _, submitted = get_task(cache, tree, task)
                assert digest(submitted.read_bytes()) == observed["output"]
                item = {"id": task, "published": labels[task]}
                try:
                    with redirect_stdout(StringIO()):
                        item["replay"], _ = official["compare_workbooks"](
                            str(gold),
                            str(submitted),
                            row["instruction_type"],
                            row["answer_position"],
                        )
                except (ValueError, KeyError, IndexError, AttributeError) as exc:
                    item.update(replay=False, exception=type(exc).__name__)
                named = {
                    model: r["cell"]
                    for model, r in reviews.get(task, {}).items()
                    if model in ("llama", "qwen") and r["verdict"] == "review"
                }
                if named:
                    # Every reviewed task in this study targets one sheet, verified by the source reader.
                    gt, pred = (
                        load_workbook(BytesIO(expected), data_only=True),
                        load_workbook(submitted, data_only=True),
                    )
                    try:
                        sheets = {
                            token.strip().rsplit("!", 1)[0].strip("'")
                            if "!" in token
                            else gt.sheetnames[0]
                            for token in row["answer_position"].split(",")
                        }
                        assert len(sheets) == 1
                        sheet = sheets.pop()
                        item["cited_cell_differs"] = {
                            m: not official["compare_cell_value"](
                                gt[sheet][c].value, pred[sheet][c].value
                            )
                            for m, c in named.items()
                        }
                    finally:
                        gt.close()
                        pred.close()
                out.append(item)
    finally:
        source.tar.close()
    return out


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for name in ("cache", "grader", "public"):
        p.add_argument(name, type=Path)
    a = p.parse_args()
    for row in replay(a.cache, a.grader, a.public):
        print(json.dumps(row, separators=(",", ":")))
