"""Grade the frozen sheet-level review queue and its equal-size random control."""

import argparse
import json
import runpy
from collections import Counter
from contextlib import closing, redirect_stdout
from io import BytesIO, StringIO
from math import comb
from pathlib import Path
from tempfile import TemporaryDirectory

from audit import Verified, digest
from peers import FIXTURE, encode, sources
from report import matrix
from source import PREFIX, inventory, source_file
from triage import cohort, observe
from workbook import Workbook, targets

FROZEN = "2e7aacfa0643ab5ebd7313f1a60b49f68d51b64d42864bf8876acbf6f2a4b9fc"


def grade(cache, grader):
    from openpyxl import load_workbook
    from peer_grades import canonical
    from regrade import GRADER

    raw = (FIXTURE / "triage-observations.jsonl").read_bytes()
    assert digest(raw) == FROZEN and encode(observe(cache)) == raw
    assert digest(grader.read_bytes()) == GRADER
    official = runpy.run_path(str(grader))
    published = source_file(
        cache, inventory(cache), PREFIX + "eval_single_sheetxl.json", "grade", ".json"
    )
    labels = {
        str(r["id"]): bool(r["hard_restriction"])
        for r in json.loads(published.read_bytes())
    }
    verified = Verified(cache)
    paths = sources(cache, cohort(), authors=("grid",))
    try:
        with TemporaryDirectory(dir=cache) as working:
            gold = Path(working) / "reference.xlsx"
            for row in map(json.loads, raw.splitlines()):
                task = row["id"]
                case = verified.rows[task]
                score = {"id": task, "review": row["review"], "strict": labels[task]}
                if "exclude" in row:
                    yield {**score, "exclude": row["exclude"]}
                    continue
                gold_bytes = verified.book(task, "golden")
                gold.write_bytes(gold_bytes)
                original = paths[task]["sheetxl"]
                for author, path in paths[task].items():
                    assert digest(path.read_bytes()) == row[author]
                    try:
                        with redirect_stdout(StringIO()):
                            passed, _ = official["compare_workbooks"](
                                str(gold),
                                str(path),
                                case["instruction_type"],
                                case["answer_position"],
                            )
                    except (AttributeError, ValueError, KeyError, IndexError) as exc:
                        passed = False
                        score[author + "_exception"] = type(exc).__name__
                    if author == "sheetxl":
                        assert passed == score["strict"]
                    else:
                        score["peer_strict"] = passed
                with (
                    closing(Workbook(verified.book(task, "init"))) as a,
                    closing(Workbook(original.read_bytes())) as b,
                    closing(
                        load_workbook(BytesIO(gold_bytes), data_only=True)
                    ) as reference,
                ):
                    coords = targets(
                        case["answer_position"].strip(), a.sheets, b.sheets
                    )
                    assert len(coords) == row["count"]
                    score["canonical"] = canonical(
                        official, reference, original, coords
                    )
                    score["peer_canonical"] = canonical(
                        official, reference, paths[task]["grid"], coords
                    )
                yield score
    finally:
        verified.tar.close()


def metrics(rows, key):
    failures = {r["id"] for r in rows if not r[key]}
    m = matrix(rows, failures, lambda r: r["review"])
    n = len(rows)
    k = len(failures)
    reviewed = m["tp"] + m["fp"]
    expected = reviewed * k / n
    # Randomly inspect the same number of distinct artifacts without replacement.
    p = sum(
        comb(k, x) * comb(n - k, reviewed - x)
        for x in range(max(m["tp"], reviewed - (n - k)), min(k, reviewed) + 1)
    ) / comb(n, reviewed)
    return {
        "n": n,
        **m,
        "expected_random": expected,
        "one_sided_p": p,
        "precision": m["tp"] / reviewed if reviewed else None,
        "recall": m["tp"] / k if k else None,
    }


def report(rows):
    eligible = [r for r in rows if "exclude" not in r]
    return {
        "comparable_strict": metrics(eligible, "strict"),
        "comparable_canonical": metrics(eligible, "canonical"),
        "all_delivered_strict": metrics(rows, "strict"),
        "comparable_authors": {
            k: {
                "sheetxl": sum(r[k] for r in eligible),
                "grid": sum(r["peer_" + k] for r in eligible),
                "both_failed": sum(not r[k] and not r["peer_" + k] for r in eligible),
                "both_failed_in_agreement": sum(
                    not r[k] and not r["peer_" + k] and not r["review"]
                    for r in eligible
                ),
            }
            for k in ("strict", "canonical")
        },
        "excluded": dict(Counter(r["exclude"] for r in rows if "exclude" in r)),
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sub = p.add_subparsers(dest="mode", required=True)
    run = sub.add_parser("grade")
    for k in ("cache", "grader", "output"):
        run.add_argument(k, type=Path)
    sub.add_parser("report").add_argument("input", type=Path)
    a = p.parse_args()
    if a.mode == "grade":
        rows = list(grade(a.cache, a.grader))
        with a.output.open("xb") as f:
            f.write(encode(rows))
    else:
        rows = [json.loads(l) for l in a.input.read_bytes().splitlines()]
    print(json.dumps(report(rows), indent=2))
