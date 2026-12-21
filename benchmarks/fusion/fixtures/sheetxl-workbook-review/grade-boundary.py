"""After both verdict seals exist, run the unmodified pinned grader on both workbooks."""

import argparse
import json
import runpy
import subprocess
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory

from audit import Verified, digest
from boundary import ORIGINAL, TASK
from packets import prepare
from source import get_task, inventory

CANDIDATE = "b4a3de59ab237fb80082a3ea3edb8e9d07a47155b43e4af1d2e51a19ee441e7c"
GRADER = "4ae77cee8df01d1f34684fceab972810d696886533d33be2e89373de6b4d3de3"


def grade(cache, grader, public):
    assert digest(grader.read_bytes()) == GRADER
    # Recompute the selection from the four native receipts, including their request hashes.
    # A public selection field alone cannot establish which workbook the judges chose.
    with TemporaryDirectory(dir=cache) as working:
        scratch = Path(working)
        packets = scratch / "packets.json"
        packets.write_text(
            json.dumps(
                prepare(cache, public / "observations.jsonl"),
                ensure_ascii=False,
                separators=(",", ":"),
            ),
            encoding="utf-8",
        )
        scripts = Path(__file__).resolve().parent
        jobs = [
            (
                "review",
                [scripts / "review.mjs", "score", packets, cache / "reviewer-run"],
            ),
            ("boundary", [scripts / "choose.mjs", "score", cache / "boundary"]),
        ]
        for run, args in jobs:
            output = scratch / (run + "-decisions.json")
            subprocess.run(["node", *args, output], check=True)
            if output.read_bytes() != (public / output.name).read_bytes():
                raise ValueError(
                    "Published decisions differ from verified native receipts: " + run
                )
        selected = json.loads((scratch / "boundary-decisions.json").read_bytes())[
            "selected"
        ]
    compare = runpy.run_path(str(grader))["compare_workbooks"]
    source = Verified(cache)
    try:
        _, original = get_task(cache, inventory(cache), TASK)
        alternative = cache / "boundary/alternative.xlsx"
        assert (
            digest(original.read_bytes()) == ORIGINAL
            and digest(alternative.read_bytes()) == CANDIDATE
        )
        with TemporaryDirectory(dir=cache) as working:
            gold = Path(working) / "reference.xlsx"
            gold.write_bytes(source.book(TASK, "golden"))
            row = source.rows[TASK]
            scored = {}
            for label, file in [("original", original), ("alternative", alternative)]:
                with redirect_stdout(StringIO()):
                    scored[label], _ = compare(
                        str(gold),
                        str(file),
                        row["instruction_type"],
                        row["answer_position"],
                    )
            return {
                "id": TASK,
                "original": ORIGINAL,
                "alternative": CANDIDATE,
                "grader": GRADER,
                "selected": selected,
                "pass": {**scored, "selected": scored[selected]},
            }
    finally:
        source.tar.close()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for n in ("cache", "grader", "public"):
        p.add_argument(n, type=Path)
    a = p.parse_args()
    print(json.dumps(grade(a.cache, a.grader, a.public), indent=2))
